import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  CharacterProject,
  DeploymentLogEntry,
  ReferenceImageMeta,
  ReferenceSlot,
} from '../src/shared/types.ts';

const DATA_ROOT = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
export const UPLOADS_DIR = path.resolve(DATA_ROOT, 'uploads');
export const MODELS_DIR = path.resolve(DATA_ROOT, 'models');
const PROJECTS_FILE = path.resolve(DATA_ROOT, 'projects.json');
const EVENTS_FILE = path.resolve(DATA_ROOT, 'events.json');
const MAX_EVENTS = 60;

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB per image

export function ensureStorageDirs(): void {
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  if (!fs.existsSync(PROJECTS_FILE)) {
    fs.writeFileSync(PROJECTS_FILE, '[]', 'utf8');
  }
}

export function getStorageMode(): 'local' | 's3-configured' {
  if (
    process.env.S3_ENDPOINT &&
    process.env.S3_BUCKET &&
    process.env.S3_ACCESS_KEY_ID &&
    process.env.S3_SECRET_ACCESS_KEY
  ) {
    return 's3-configured';
  }
  return 'local';
}

export function resolveConfinedFile(kind: 'uploads' | 'models', filename: string): string | null {
  if (!filename || filename.includes('\0')) return null;
  const safeName = path.basename(filename);
  if (safeName !== filename || !/^[a-zA-Z0-9._-]+$/.test(safeName)) {
    return null;
  }
  const baseDir = kind === 'uploads' ? UPLOADS_DIR : MODELS_DIR;
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  return resolved;
}

export function detectImageMime(buffer: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function saveReferenceImageFromDataUrl(
  dataUrl: string,
  slot: ReferenceSlot,
  originalName = 'reference'
): { meta: ReferenceImageMeta; buffer: Buffer; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' } {
  ensureStorageDirs();
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Unsupported image payload. Upload PNG, JPG, or WEBP images.');
  }
  const declaredMime = match[1];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw new Error('Image size must be between 1 byte and 8 MB.');
  }
  const sniffedMime = detectImageMime(buffer);
  if (!sniffedMime || sniffedMime !== declaredMime) {
    throw new Error('Image header validation failed. Provide a valid PNG, JPG, or WEBP file.');
  }

  const ext = ALLOWED_MIME_EXT[sniffedMime];
  const id = crypto.randomUUID();
  const filename = `${id}${ext}`;
  const targetPath = resolveConfinedFile('uploads', filename);
  if (!targetPath) {
    throw new Error('Invalid upload target path.');
  }

  fs.writeFileSync(targetPath, buffer);
  const safeOriginal = path
    .basename(originalName)
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);

  return {
    meta: {
      id,
      slot,
      filename: safeOriginal || filename,
      mimeType: sniffedMime,
      sizeBytes: buffer.length,
      url: `/api/files/uploads/${filename}`,
      uploadedAt: new Date().toISOString(),
    },
    buffer,
    mimeType: sniffedMime,
  };
}

export function saveModelBinary(buffer: Buffer, format: 'glb' | 'gltf' | 'obj' | 'fbx'): string {
  ensureStorageDirs();
  const filename = `${crypto.randomUUID()}.${format}`;
  const targetPath = resolveConfinedFile('models', filename);
  if (!targetPath) {
    throw new Error('Invalid model target path.');
  }
  fs.writeFileSync(targetPath, buffer);
  return `/api/files/models/${filename}`;
}

export function readProjects(): CharacterProject[] {
  ensureStorageDirs();
  try {
    const raw = fs.readFileSync(PROJECTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CharacterProject[]) : [];
  } catch {
    return [];
  }
}

export function writeProjects(projects: CharacterProject[]): void {
  ensureStorageDirs();
  const tmpPath = `${PROJECTS_FILE}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(projects, null, 2), 'utf8');
  fs.renameSync(tmpPath, PROJECTS_FILE);
}

export function getProjectById(id: string): CharacterProject | undefined {
  return readProjects().find((p) => p.id === id);
}

export function upsertProject(project: CharacterProject): CharacterProject {
  const projects = readProjects();
  const idx = projects.findIndex((p) => p.id === project.id);
  const next = { ...project, updatedAt: new Date().toISOString() };
  if (idx >= 0) {
    projects[idx] = next;
  } else {
    projects.unshift(next);
  }
  writeProjects(projects.slice(0, 100));
  return next;
}

export function deleteProjectById(id: string): boolean {
  const projects = readProjects();
  const target = projects.find((p) => p.id === id);
  if (!target) return false;

  // Clean up associated disk artifacts safely
  for (const ref of target.references) {
    if (ref.url.startsWith('/api/files/uploads/')) {
      const name = ref.url.replace('/api/files/uploads/', '');
      const filePath = resolveConfinedFile('uploads', name);
      if (filePath && fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // ignore unlink errors
        }
      }
    }
  }
  if (target.modelUrl && target.modelUrl.startsWith('/api/files/models/')) {
    const name = target.modelUrl.replace('/api/files/models/', '');
    const filePath = resolveConfinedFile('models', name);
    if (filePath && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore unlink errors
      }
    }
  }

  writeProjects(projects.filter((p) => p.id !== id));
  return true;
}

export function readStoredImageBase64(urlPath: string): { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string } | null {
  if (!urlPath.startsWith('/api/files/uploads/')) return null;
  const name = urlPath.replace('/api/files/uploads/', '');
  const resolved = resolveConfinedFile('uploads', name);
  if (!resolved || !fs.existsSync(resolved)) return null;
  const buffer = fs.readFileSync(resolved);
  const mimeType = detectImageMime(buffer);
  if (!mimeType) return null;
  return { mimeType, data: buffer.toString('base64') };
}

export function readDeploymentLogs(): DeploymentLogEntry[] {
  ensureStorageDirs();
  if (!fs.existsSync(EVENTS_FILE)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(EVENTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DeploymentLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendDeploymentLog(
  entry: Omit<DeploymentLogEntry, 'id' | 'timestamp'>
): DeploymentLogEntry {
  ensureStorageDirs();
  const nextEntry: DeploymentLogEntry = {
    id: crypto.randomUUID(),
    level: entry.level,
    source: entry.source,
    message: entry.message.slice(0, 300),
    detail: entry.detail ? entry.detail.slice(0, 600) : undefined,
    timestamp: new Date().toISOString(),
  };
  const current = readDeploymentLogs();
  const updated = [nextEntry, ...current].slice(0, MAX_EVENTS);
  const tmpPath = `${EVENTS_FILE}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(updated, null, 2), 'utf8');
  fs.renameSync(tmpPath, EVENTS_FILE);
  return nextEntry;
}

export function findProjectByExternalJobId(externalJobId: string): {
  project: CharacterProject;
  jobIndex: number;
} | null {
  const projects = readProjects();
  for (const project of projects) {
    const idx = project.jobs.findIndex((j) => j.externalJobId === externalJobId);
    if (idx >= 0) {
      return { project, jobIndex: idx };
    }
  }
  return null;
}

