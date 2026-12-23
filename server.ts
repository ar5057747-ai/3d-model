import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { downloadModelSafely, getAdapter, listEngineStatuses } from './server/adapters/registry.ts';
import { analyzeCharacterImages, isGeminiConfigured, type ImageInputBlock } from './server/gemini.ts';
import {
  deleteProjectById,
  detectImageMime,
  ensureStorageDirs,
  getProjectById,
  getStorageMode,
  readProjects,
  readStoredImageBase64,
  resolveConfinedFile,
  saveModelBinary,
  saveReferenceImageFromDataUrl,
  upsertProject,
} from './server/storage.ts';
import {
  DEFAULT_GENERATION_SETTINGS,
  DEFAULT_REFINEMENT_SETTINGS,
  type ApiHealthResponse,
  type CharacterProject,
  type EngineId,
  type GenerationJob,
  type GenerationSettings,
  type ReferenceImageMeta,
  type ReferenceSlot,
  type RefinementSettings,
} from './src/shared/types.ts';

dotenv.config();
ensureStorageDirs();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Basic security headers (compatible with AI Studio iframe embedding)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Configurable CORS allowlist so a static GitHub Pages frontend can call this backend securely
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.length > 0 && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(express.json({ limit: '30mb' }));

function safeId(value: unknown): string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(value) ? value : '';
}

function readBundledPresetImage(assetPath: string): { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string } | null {
  const normalized = assetPath.startsWith('./') ? assetPath.slice(1) : assetPath;
  if (!normalized.startsWith('/src/assets/images/')) return null;
  const filename = path.basename(normalized);
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null;
  const baseDir = path.resolve(process.cwd(), 'src/assets/images');
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(baseDir + path.sep) || !fs.existsSync(resolved)) return null;
  const buffer = fs.readFileSync(resolved);
  const mimeType = detectImageMime(buffer);
  if (!mimeType) return null;
  return { mimeType, data: buffer.toString('base64') };
}

function applyAnalysisToRefinement(
  base: RefinementSettings,
  project: CharacterProject
): RefinementSettings {
  const a = project.analysis;
  if (!a) return base;
  const primaryGarment = a.clothing[0];
  const secondaryGarment = a.clothing[1];
  const hasCape = a.clothing.some((c) => /cape|cloak|mantle/i.test(c.name));
  const hasPauldrons = a.clothing.some((c) => /pauldron|shoulder/i.test(c.name));
  const hasVisor = a.accessories.some((ac) => /visor|goggle|helm|mask/i.test(ac.name));
  const hasBeltPack = a.accessories.some((ac) => /belt|pouch|pack|holster|strap/i.test(ac.name));
  const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
  const validHex = (hex: string | undefined, fallback: string) =>
    typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : fallback;

  return {
    ...base,
    heightScale: clamp((a.estimatedHeightCm || 178) / 178, 0.85, 1.18),
    buildWidth:
      a.bodyProportions.build === 'slender'
        ? 0.9
        : a.bodyProportions.build === 'heavy'
          ? 1.16
          : a.bodyProportions.build === 'heroic'
            ? 1.12
            : 1.0,
    shoulderScale: clamp(a.bodyProportions.shoulderRatio || 1.04, 0.86, 1.25),
    hairVolume: clamp(a.hair.volume || 1.0, 0.6, 1.4),
    hairStyle: a.hair.style,
    skinColor: validHex(a.faceStructure.skinToneHex, base.skinColor),
    hairColor: validHex(a.hair.colorHex, base.hairColor),
    primaryColor: validHex(primaryGarment?.primaryColorHex || a.colorPalette.primaryHex, base.primaryColor),
    primaryRoughness: clamp(primaryGarment?.roughnessEstimate ?? base.primaryRoughness, 0.08, 0.98),
    primaryMetalness: clamp(primaryGarment?.metalnessEstimate ?? base.primaryMetalness, 0, 1),
    secondaryColor: validHex(
      secondaryGarment?.primaryColorHex || a.colorPalette.secondaryHex,
      base.secondaryColor
    ),
    secondaryRoughness: clamp(
      secondaryGarment?.roughnessEstimate ?? base.secondaryRoughness,
      0.08,
      0.98
    ),
    secondaryMetalness: clamp(
      secondaryGarment?.metalnessEstimate ?? base.secondaryMetalness,
      0,
      1
    ),
    accentColor: validHex(a.colorPalette.accentHex, base.accentColor),
    metalColor: validHex(a.colorPalette.metalHex, base.metalColor),
    hasCape,
    hasPauldrons,
    hasVisor,
    hasBeltPack,
  };
}

// -----------------------------------------------------------------------------
// API Routes
// -----------------------------------------------------------------------------

app.get('/api/health', (_req: Request, res: Response) => {
  const engines = listEngineStatuses();
  const payload: ApiHealthResponse = {
    status: 'ok',
    service: 'sengra-ai-backend',
    geminiConfigured: isGeminiConfigured(),
    storageMode: getStorageMode(),
    enginesConfiguredCount: engines.filter((e) => e.configured).length,
    timestamp: new Date().toISOString(),
  };
  res.json(payload);
});

app.get('/api/engines', (_req: Request, res: Response) => {
  res.json({
    geminiConfigured: isGeminiConfigured(),
    engines: listEngineStatuses(),
  });
});

app.get('/api/files/:kind/:filename', (req: Request, res: Response) => {
  const kind = req.params.kind;
  const filename = req.params.filename;
  if (kind !== 'uploads' && kind !== 'models') {
    res.status(400).json({ error: 'Invalid file bucket.' });
    return;
  }
  const resolved = resolveConfinedFile(kind, filename);
  if (!resolved || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  const ext = path.extname(resolved).toLowerCase();
  const contentTypes: Record<string, string> = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.glb': 'model/gltf-binary',
    '.gltf': 'model/gltf+json',
    '.obj': 'text/plain; charset=utf-8',
    '.fbx': 'application/octet-stream',
  };
  res.setHeader('Content-Type', contentTypes[ext] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  fs.createReadStream(resolved).pipe(res);
});

app.get('/api/projects', (_req: Request, res: Response) => {
  res.json({ projects: readProjects() });
});

app.get('/api/projects/:id', (req: Request, res: Response) => {
  const id = safeId(req.params.id);
  const project = id ? getProjectById(id) : undefined;
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json({ project });
});

app.post('/api/projects', (req: Request, res: Response) => {
  const body = req.body as Partial<CharacterProject> & { id?: string };
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : 'Untitled Character';
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : '';
  const now = new Date().toISOString();
  const existingId = safeId(body.id);
  const existing = existingId ? getProjectById(existingId) : undefined;

  const project: CharacterProject = {
    id: existing ? existing.id : crypto.randomUUID(),
    name,
    description,
    status: existing ? existing.status : body.analysis ? 'analyzed' : 'draft',
    references: Array.isArray(body.references) ? body.references.slice(0, 6) : existing?.references || [],
    analysis: body.analysis ?? existing?.analysis ?? null,
    settings: { ...DEFAULT_GENERATION_SETTINGS, ...(existing?.settings || {}), ...(body.settings || {}) },
    refinement: { ...DEFAULT_REFINEMENT_SETTINGS, ...(existing?.refinement || {}), ...(body.refinement || {}) },
    jobs: existing?.jobs || [],
    activeJobId: existing?.activeJobId,
    modelUrl: body.modelUrl ?? existing?.modelUrl,
    modelFormat: body.modelFormat ?? existing?.modelFormat,
    modelSource: body.modelSource ?? existing?.modelSource ?? 'blockout',
    presetId: body.presetId ?? existing?.presetId,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  const saved = upsertProject(project);
  res.status(existing ? 200 : 201).json({ project: saved });
});

app.patch('/api/projects/:id', (req: Request, res: Response) => {
  const id = safeId(req.params.id);
  const existing = id ? getProjectById(id) : undefined;
  if (!existing) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const body = req.body as Partial<CharacterProject>;
  const updated: CharacterProject = {
    ...existing,
    name: typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 120) : existing.name,
    description: typeof body.description === 'string' ? body.description.trim().slice(0, 2000) : existing.description,
    settings: body.settings ? { ...existing.settings, ...body.settings } : existing.settings,
    refinement: body.refinement ? { ...existing.refinement, ...body.refinement } : existing.refinement,
    modelSource: body.modelSource ?? existing.modelSource,
  };
  const saved = upsertProject(updated);
  res.json({ project: saved });
});

app.delete('/api/projects/:id', (req: Request, res: Response) => {
  const id = safeId(req.params.id);
  if (!id || !deleteProjectById(id)) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json({ deleted: true });
});

app.post('/api/analyze', async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      projectId?: string;
      name?: string;
      description?: string;
      settings?: Partial<GenerationSettings>;
      images?: Array<{
        slot?: ReferenceSlot;
        name?: string;
        dataUrl?: string;
        presetUrl?: string;
      }>;
    };

    const incoming = Array.isArray(body.images) ? body.images.slice(0, 6) : [];
    if (incoming.length === 0) {
      res.status(400).json({ error: 'Upload at least one PNG, JPG, or WEBP reference image.' });
      return;
    }

    const savedRefs: ReferenceImageMeta[] = [];
    const visionInputs: ImageInputBlock[] = [];
    const validSlots: ReferenceSlot[] = ['front', 'side', 'back', 'detail'];

    for (let i = 0; i < incoming.length; i++) {
      const item = incoming[i];
      const slot: ReferenceSlot =
        item.slot && validSlots.includes(item.slot) ? item.slot : i === 0 ? 'front' : 'detail';

      if (item.dataUrl && item.dataUrl.startsWith('data:image/')) {
        const stored = saveReferenceImageFromDataUrl(item.dataUrl, slot, item.name || `${slot}.png`);
        savedRefs.push(stored.meta);
        visionInputs.push({
          mimeType: stored.mimeType,
          data: stored.buffer.toString('base64'),
          slot,
        });
      } else if (item.presetUrl) {
        const preset = readBundledPresetImage(item.presetUrl);
        if (!preset) {
          res.status(400).json({ error: 'Invalid preset image path.' });
          return;
        }
        const safeName = path.basename(item.presetUrl);
        savedRefs.push({
          id: crypto.randomUUID(),
          slot,
          filename: safeName,
          mimeType: preset.mimeType,
          sizeBytes: Buffer.byteLength(preset.data, 'base64'),
          url: item.presetUrl.startsWith('./') ? item.presetUrl.slice(1) : item.presetUrl,
          uploadedAt: new Date().toISOString(),
        });
        visionInputs.push({
          mimeType: preset.mimeType,
          data: preset.data,
          slot,
        });
      }
    }

    if (visionInputs.length === 0) {
      res.status(400).json({ error: 'No valid image payloads were provided.' });
      return;
    }

    const settings: GenerationSettings = {
      ...DEFAULT_GENERATION_SETTINGS,
      ...(body.settings || {}),
    };

    const description = typeof body.description === 'string' ? body.description.slice(0, 2000) : '';
    const analysis = await analyzeCharacterImages(visionInputs, description, settings.targetPolyCount);

    const existingId = safeId(body.projectId);
    const existing = existingId ? getProjectById(existingId) : undefined;
    const now = new Date().toISOString();

    const project: CharacterProject = {
      id: existing?.id || crypto.randomUUID(),
      name:
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim().slice(0, 120)
          : analysis.archetype || 'Analyzed Character',
      description,
      status: 'analyzed',
      references: savedRefs,
      analysis,
      settings,
      refinement: existing?.refinement || DEFAULT_REFINEMENT_SETTINGS,
      jobs: existing?.jobs || [],
      activeJobId: existing?.activeJobId,
      modelUrl: existing?.modelUrl,
      modelFormat: existing?.modelFormat,
      modelSource: 'blockout',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    project.refinement = applyAnalysisToRefinement(project.refinement, project);
    const saved = upsertProject(project);
    res.json({ project: saved, analysis });
  } catch (err) {
    const error = err as Error & { statusCode?: number };
    const status = error.statusCode || 500;
    res.status(status).json({
      error: error.message || 'Character vision analysis failed.',
    });
  }
});

app.post('/api/jobs', async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      projectId?: string;
      engine?: EngineId;
      prompt?: string;
      settings?: Partial<GenerationSettings>;
    };
    const projectId = safeId(body.projectId);
    const project = projectId ? getProjectById(projectId) : undefined;
    if (!project) {
      res.status(404).json({ error: 'Project not found. Run image analysis or save a project first.' });
      return;
    }

    const engineId: EngineId = body.engine || project.settings.engine || 'hunyuan3d';
    const adapter = getAdapter(engineId);
    if (!adapter) {
      res.status(400).json({ error: `Unknown 3D engine adapter: ${engineId}` });
      return;
    }

    if (!adapter.isConfigured()) {
      const missingEnvVars = adapter.getMissingEnvVars();
      const job: GenerationJob = {
        id: crypto.randomUUID(),
        projectId: project.id,
        engine: adapter.id,
        status: 'failed',
        progress: 0,
        stage: 'Configuration required',
        error: `${adapter.name} is not configured on this server. Set ${missingEnvVars.join(', ')} in the backend environment to enable real 3D mesh generation.`,
        missingEnvVars,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      project.jobs.unshift(job);
      project.activeJobId = job.id;
      upsertProject(project);
      res.status(503).json({ error: job.error, missingEnvVars, job, project });
      return;
    }

    // Load actual reference image binaries from disk
    const imagePayloads = [];
    for (const ref of project.references) {
      const stored =
        readStoredImageBase64(ref.url) || readBundledPresetImage(ref.url);
      if (stored) {
        imagePayloads.push({
          mimeType: stored.mimeType,
          base64: stored.data,
          slot: ref.slot,
        });
      }
    }
    if (imagePayloads.length === 0) {
      res.status(400).json({ error: 'Project has no readable reference images for 3D generation.' });
      return;
    }

    const settings: GenerationSettings = {
      ...project.settings,
      ...(body.settings || {}),
      engine: adapter.id,
    };
    const prompt =
      body.prompt?.trim() ||
      project.analysis?.generationPrompt ||
      project.description ||
      'AAA game-ready humanoid character, neutral A-pose, clean topology, PBR textures';

    const submitted = await adapter.submitJob({
      projectId: project.id,
      prompt,
      images: imagePayloads,
      settings,
    });

    const now = new Date().toISOString();
    const job: GenerationJob = {
      id: crypto.randomUUID(),
      projectId: project.id,
      engine: adapter.id,
      externalJobId: submitted.externalJobId,
      status: submitted.status,
      progress: 10,
      stage: submitted.stage,
      createdAt: now,
      updatedAt: now,
    };

    project.settings = settings;
    project.status = 'queued';
    project.activeJobId = job.id;
    project.jobs.unshift(job);
    const saved = upsertProject(project);
    res.status(202).json({ job, project: saved });
  } catch (err) {
    const error = err as Error;
    res.status(502).json({ error: error.message || '3D engine job submission failed.' });
  }
});

app.get('/api/jobs/:projectId/:jobId', async (req: Request, res: Response) => {
  try {
    const projectId = safeId(req.params.projectId);
    const jobId = safeId(req.params.jobId);
    const project = projectId ? getProjectById(projectId) : undefined;
    if (!project) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    const job = project.jobs.find((j) => j.id === jobId);
    if (!job) {
      res.status(404).json({ error: 'Generation job not found.' });
      return;
    }

    if (job.status === 'completed' || job.status === 'failed' || !job.externalJobId) {
      res.json({ job, project });
      return;
    }

    const adapter = getAdapter(job.engine);
    if (!adapter || !adapter.isConfigured()) {
      res.json({ job, project });
      return;
    }

    const polled = await adapter.pollJob(job.externalJobId);
    job.status = polled.status;
    job.progress = polled.progress;
    job.stage = polled.stage;
    job.error = polled.error;
    job.updatedAt = new Date().toISOString();

    if (polled.status === 'completed' && polled.assetUrl) {
      const modelBuffer = await downloadModelSafely(
        polled.assetUrl,
        adapter.getAllowedAssetOrigins()
      );
      const format = polled.assetFormat || 'glb';
      const localUrl = saveModelBinary(modelBuffer, format);
      job.modelUrl = localUrl;
      job.modelFormat = format;
      project.modelUrl = localUrl;
      project.modelFormat = format;
      project.modelSource = 'engine';
      project.status = 'completed';
    } else if (polled.status === 'failed') {
      project.status = 'failed';
    } else {
      project.status = 'generating';
    }

    const saved = upsertProject(project);
    res.json({ job, project: saved });
  } catch (err) {
    const error = err as Error;
    res.status(502).json({ error: error.message || 'Failed to poll 3D generation job.' });
  }
});

// -----------------------------------------------------------------------------
// Vite Dev Middleware / Production Static Hosting
// -----------------------------------------------------------------------------

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req: Request, res: Response, next: NextFunction) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SENGRA AI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SENGRA AI server:', err);
  process.exit(1);
});
