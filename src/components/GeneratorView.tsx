import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  ImagePlus,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  analyzeCharacter,
  pollGenerationJob,
  resolveApiAssetUrl,
  submitGenerationJob,
  submitTextTo3DJob,
  type AnalyzeRequestImage,
} from '../lib/api';
import { STUDIO_PRESETS } from '../lib/presets';
import {
  DEFAULT_GENERATION_SETTINGS,
  type CharacterProject,
  type EngineId,
  type EngineStatusInfo,
  type GenerationJob,
  type GenerationSettings,
  type QualityPreset,
  type ReferenceSlot,
} from '../shared/types';

interface StagedImage {
  localId: string;
  slot: ReferenceSlot;
  name: string;
  previewUrl: string;
  dataUrl?: string;
  presetUrl?: string;
}

interface GeneratorViewProps {
  engines: EngineStatusInfo[];
  geminiConfigured: boolean;
  activeProject: CharacterProject | null;
  onProjectUpdated: (project: CharacterProject) => void;
  onOpenInStudio: (project: CharacterProject) => void;
}

const MAX_IMAGES = 6;
const ACCEPTED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function GeneratorView({
  engines,
  geminiConfigured,
  activeProject,
  onProjectUpdated,
  onOpenInStudio,
}: GeneratorViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState(activeProject?.name || 'Custom Character');
  const [description, setDescription] = useState(activeProject?.description || '');
  const [staged, setStaged] = useState<StagedImage[]>([]);
  const [settings, setSettings] = useState<GenerationSettings>(
    activeProject?.settings || DEFAULT_GENERATION_SETTINGS
  );
  const [analyzing, setAnalyzing] = useState(false);
  const [submittingJob, setSubmittingJob] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [missingEnvVars, setMissingEnvVars] = useState<string[]>([]);
  const [activeJob, setActiveJob] = useState<GenerationJob | null>(
    activeProject?.jobs[0] || null
  );
  const [mode, setMode] = useState<'image-to-3d' | 'text-to-3d'>('image-to-3d');
  const [textPrompt, setTextPrompt] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const selectedEngine = engines.find((e) => e.id === settings.engine) || engines[0];

  // Poll live backend generation job when active
  useEffect(() => {
    if (!activeProject || !activeJob) return;
    if (activeJob.status !== 'queued' && activeJob.status !== 'running') return;

    const timer = window.setInterval(async () => {
      try {
        const res = await pollGenerationJob(activeProject.id, activeJob.id);
        setActiveJob(res.job);
        onProjectUpdated(res.project);
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    }, 3500);

    return () => window.clearInterval(timer);
  }, [activeProject, activeJob, onProjectUpdated]);

  const handleFiles = async (fileList: FileList | File[]) => {
    setErrorMsg(null);
    const files = Array.from(fileList);
    const next: StagedImage[] = [];

    for (const file of files) {
      if (staged.length + next.length >= MAX_IMAGES) {
        setErrorMsg(`Maximum of ${MAX_IMAGES} reference images allowed per character.`);
        break;
      }
      if (!ACCEPTED_TYPES.has(file.type)) {
        setErrorMsg(`Unsupported file format (${file.name}). Upload PNG, JPG, or WEBP.`);
        continue;
      }
      if (file.size > 8 * 1024 * 1024) {
        setErrorMsg(`${file.name} exceeds the 8 MB limit.`);
        continue;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const index = staged.length + next.length;
        const slot: ReferenceSlot =
          index === 0 ? 'front' : index === 1 ? 'side' : index === 2 ? 'back' : 'detail';
        next.push({
          localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          slot,
          name: file.name,
          previewUrl: dataUrl,
          dataUrl,
        });
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    }

    if (next.length > 0) {
      setStaged((prev) => [...prev, ...next]);
    }
  };

  const loadPresetReference = (presetId: string) => {
    const preset = STUDIO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setErrorMsg(null);
    setMissingEnvVars([]);
    setName(preset.name);
    setDescription(preset.description);
    setStaged([
      {
        localId: `preset-${preset.id}-${Date.now()}`,
        slot: 'front',
        name: `${preset.id}_front.jpg`,
        previewUrl: resolveApiAssetUrl(preset.imageUrl) || preset.imageUrl,
        presetUrl: preset.imageUrl,
      },
    ]);
  };

  const handleAnalyze = async () => {
    setErrorMsg(null);
    setMissingEnvVars([]);
    if (staged.length === 0) {
      setErrorMsg('Upload at least one reference image or select a studio sample first.');
      return;
    }

    setAnalyzing(true);
    try {
      const payloadImages: AnalyzeRequestImage[] = staged.map((s) => ({
        slot: s.slot,
        name: s.name,
        dataUrl: s.dataUrl,
        presetUrl: s.presetUrl,
      }));
      const result = await analyzeCharacter({
        projectId: activeProject?.id,
        name: name.trim() || 'Analyzed Character',
        description: description.trim(),
        settings,
        images: payloadImages,
      });
      onProjectUpdated(result.project);
      setActiveJob(result.project.jobs[0] || null);
    } catch (err) {
      setErrorMsg((err as Error).message || 'Vision analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmit3DJob = async () => {
    setErrorMsg(null);
    setMissingEnvVars([]);

    let targetProject = activeProject;
    if (!targetProject || staged.length === 0 && targetProject.references.length === 0) {
      setErrorMsg('Run AI Character Analysis first so reference images are saved to the project.');
      return;
    }

    setSubmittingJob(true);
    try {
      const res = await submitGenerationJob({
        projectId: targetProject.id,
        engine: settings.engine,
        prompt: targetProject.analysis?.generationPrompt || description,
        settings,
      });
      setActiveJob(res.job);
      onProjectUpdated(res.project);
    } catch (err) {
      const typedErr = err as Error & {
        missingEnvVars?: string[];
        project?: CharacterProject;
        job?: GenerationJob;
      };
      setErrorMsg(typedErr.message);
      if (typedErr.missingEnvVars) setMissingEnvVars(typedErr.missingEnvVars);
      if (typedErr.job) setActiveJob(typedErr.job);
      if (typedErr.project) onProjectUpdated(typedErr.project);
    } finally {
      setSubmittingJob(false);
    }
  };

  const handleSubmitTextTo3D = async () => {
    setErrorMsg(null);
    setMissingEnvVars([]);
    if (textPrompt.trim().length < 4) {
      setErrorMsg('Enter a character prompt (at least 4 characters).');
      return;
    }
    setSubmittingJob(true);
    try {
      const res = await submitTextTo3DJob({
        name: name.trim() || textPrompt.trim().slice(0, 48),
        prompt: textPrompt.trim(),
        settings: { ...settings, engine: 'tripo' },
      });
      setActiveJob(res.job);
      onProjectUpdated(res.project);
    } catch (err) {
      const typedErr = err as Error & { missingEnvVars?: string[] };
      setErrorMsg(typedErr.message);
      if (typedErr.missingEnvVars) setMissingEnvVars(typedErr.missingEnvVars);
    } finally {
      setSubmittingJob(false);
    }
  };

  const analysis = activeProject?.analysis;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="pb-4 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[#8B95A5] mb-1">
            {mode === 'image-to-3d' ? 'Image to 3D Pipeline' : 'Text to 3D Pipeline (Tripo AI)'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Character Reconstruction
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#111419] border border-white/[0.08] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('image-to-3d');
                setErrorMsg(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'image-to-3d'
                  ? 'bg-[#2b7fff] text-white'
                  : 'text-[#8B95A5] hover:text-white'
              }`}
            >
              Image to 3D
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('text-to-3d');
                setErrorMsg(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'text-to-3d'
                  ? 'bg-[#2b7fff] text-white'
                  : 'text-[#8B95A5] hover:text-white'
              }`}
            >
              Text to 3D
            </button>
          </div>
          <div className="text-xs text-[#98a2b3] flex items-center gap-2">
            <span>Vision: {geminiConfigured ? 'Ready' : 'Needs GEMINI_API_KEY'}</span>
            <span aria-hidden="true" className="text-white/25">·</span>
            <span>
              Engines: {engines.filter((e) => e.configured).length}/{engines.length}
            </span>
          </div>
        </div>
      </div>

      {mode === 'text-to-3d' && (
        <section className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 sm:p-6 max-w-3xl space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-white">Generate 3D Character from Prompt (Tripo3D)</h2>
            <p className="text-xs text-[#8B95A5] leading-relaxed">
              Dispatches a real <span className="font-mono-data text-white">text_to_model</span> request to Tripo OpenAPI v2 through your backend server. API keys stay strictly server-side, and completed tasks update automatically via polling or the signed Tripo webhook.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="t3d-name" className="text-xs text-[#98a2b3]">
              Character Name
            </label>
            <input
              id="t3d-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Armored Valkyrie"
              className="w-full px-3 py-2 text-sm bg-[#0c1016] border border-white/10 rounded-lg text-white placeholder:text-[#667085]"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="t3d-prompt" className="text-xs text-[#98a2b3]">
              Character Prompt
            </label>
            <textarea
              id="t3d-prompt"
              rows={4}
              value={textPrompt}
              onChange={(e) => setTextPrompt(e.target.value)}
              placeholder="Full-body AAA game character in neutral A-pose wearing matte carbon tactical armor with brushed titanium pauldrons, clean topology, PBR textures."
              className="w-full px-3 py-2 text-sm bg-[#0c1016] border border-white/10 rounded-lg text-white placeholder:text-[#667085] resize-y"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <span className="text-xs text-[#98a2b3]">
              Tripo3D status:{' '}
              <span className={engines.find((e) => e.id === 'tripo')?.configured ? 'text-emerald-400' : 'text-amber-300'}>
                {engines.find((e) => e.id === 'tripo')?.configured ? 'Configured' : 'Requires TRIPO_API_KEY on backend'}
              </span>
            </span>
            <button
              type="button"
              onClick={handleSubmitTextTo3D}
              disabled={submittingJob || textPrompt.trim().length < 4}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#2b7fff] rounded-lg hover:bg-[#4790ff] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {submittingJob ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Submitting to Tripo3D…
                </>
              ) : (
                'Generate Text-to-3D Mesh'
              )}
            </button>
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-500/30 space-y-1.5 text-xs text-red-100">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">{errorMsg}</p>
              </div>
              {missingEnvVars.length > 0 && (
                <p className="font-mono-data text-[11px] text-amber-200 pl-6">
                  Required backend variables: {missingEnvVars.join(', ')}
                </p>
              )}
            </div>
          )}

          {activeJob && activeJob.mode === 'text-to-3d' && (
            <div className="p-3.5 rounded-lg bg-[#0c1016] border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-white">Tripo3D Text-to-3D Task</span>
                <span className="font-mono-data text-[#98a2b3] uppercase">
                  {activeJob.status} · {activeJob.progress}%
                </span>
              </div>
              <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    activeJob.status === 'failed'
                      ? 'bg-red-500'
                      : activeJob.status === 'completed'
                        ? 'bg-emerald-500'
                        : 'bg-[#2b7fff]'
                  }`}
                  style={{ width: `${Math.max(4, activeJob.progress)}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-[#98a2b3]">
                <span>{activeJob.stage}</span>
                {activeJob.status === 'completed' && activeProject && (
                  <button
                    type="button"
                    onClick={() => onOpenInStudio(activeProject)}
                    className="text-[#60a5fa] hover:text-white font-medium whitespace-nowrap"
                  >
                    Open in Studio
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {mode === 'image-to-3d' && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Reference Uploads & Engine Settings */}
        <div className="lg:col-span-6 space-y-5">
          {/* Upload Dropzone */}
          <section className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-white">1. Reference Images</h2>
                <p className="text-xs text-[#8B95A5] mt-0.5">
                  PNG, JPG, or WEBP up to 8 MB each. Add front, side, back, or detail shots.
                </p>
              </div>
              <span className="font-mono-data text-xs text-[#8B95A5]">
                {staged.length} / {MAX_IMAGES}
              </span>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files) handleFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              className={`border border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
                dragOver
                  ? 'border-[#2b7fff] bg-[#2b7fff]/10'
                  : 'border-white/15 bg-[#0c1016] hover:border-white/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) handleFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <Upload className="w-6 h-6 text-[#60a5fa] mx-auto mb-2" />
              <p className="text-sm font-medium text-white">Drop character images or click to browse</p>
              <p className="text-xs text-[#8B95A5] mt-1">
                Neutral A-pose or T-pose on a plain studio backdrop produces the cleanest geometry.
              </p>
            </div>

            {/* Quick-load sample turnaround portraits */}
            <div className="space-y-2">
              <p className="text-xs text-[#8B95A5]">Or load a studio reference portrait:</p>
              <div className="grid grid-cols-3 gap-2.5">
                {STUDIO_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => loadPresetReference(preset.id)}
                    className="group flex items-center gap-2.5 p-2 rounded-lg bg-[#0d1015] border border-white/[0.08] hover:border-[#2b7fff]/60 text-left transition-colors"
                  >
                    <img
                      src={resolveApiAssetUrl(preset.imageUrl)}
                      alt={preset.name}
                      referrerPolicy="no-referrer"
                      className="w-10 h-12 rounded object-cover object-top shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white truncate">{preset.name}</p>
                      <p className="text-[11px] text-[#8B95A5] truncate">{preset.role}</p>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Staged previews */}
            {staged.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
                {staged.map((item) => (
                  <div
                    key={item.localId}
                    className="rounded-lg overflow-hidden bg-[#0c1016] border border-white/[0.08]"
                  >
                    <div className="aspect-[3/4] overflow-hidden">
                      <img
                        src={item.previewUrl}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover object-top"
                      />
                    </div>
                    <div className="p-2 flex items-center justify-between gap-2 bg-[#111419]">
                      <select
                        aria-label={`View angle for ${item.name}`}
                        value={item.slot}
                        onChange={(e) =>
                          setStaged((prev) =>
                            prev.map((s) =>
                              s.localId === item.localId
                                ? { ...s, slot: e.target.value as ReferenceSlot }
                                : s
                            )
                          )
                        }
                        className="text-[11px] bg-[#0d1015] border border-white/10 rounded px-1.5 py-1 text-white"
                      >
                        <option value="front">Front</option>
                        <option value="side">Side</option>
                        <option value="back">Back</option>
                        <option value="detail">Detail</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setStaged((prev) => prev.filter((s) => s.localId !== item.localId))
                        }
                        aria-label={`Remove ${item.name}`}
                        className="p-1 text-[#8B95A5] hover:text-red-400 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Character Brief & Quality Settings */}
          <section className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-semibold text-white">2. Character Brief & Generation Settings</h2>

            <div className="space-y-1.5">
              <label htmlFor="char-name" className="text-xs text-[#98a2b3]">
                Project Name
              </label>
              <input
                id="char-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Valkyrie Recon"
                className="w-full px-3 py-2 text-sm bg-[#0c1016] border border-white/10 rounded-lg text-white placeholder:text-[#667085]"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="char-desc" className="text-xs text-[#98a2b3]">
                Character Description & Material Notes
              </label>
              <textarea
                id="char-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe hidden back details, fabric weight, armor finish, hair physics, or target game style."
                className="w-full px-3 py-2 text-sm bg-[#0c1016] border border-white/10 rounded-lg text-white placeholder:text-[#667085] resize-y"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="gen-quality" className="text-xs text-[#98a2b3]">
                  Quality Preset
                </label>
                <select
                  id="gen-quality"
                  value={settings.quality}
                  onChange={(e) => {
                    const q = e.target.value as QualityPreset;
                    const poly =
                      q === 'draft' ? 25000 : q === 'standard' ? 45000 : q === 'production' ? 65000 : 120000;
                    setSettings((s) => ({ ...s, quality: q, targetPolyCount: poly }));
                  }}
                  className="w-full px-3 py-2 text-xs bg-[#0c1016] border border-white/10 rounded-lg text-white"
                >
                  <option value="draft">Draft (25k tris)</option>
                  <option value="standard">Standard (45k tris)</option>
                  <option value="production">Production (65k tris)</option>
                  <option value="cinematic">Cinematic (120k tris)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="tex-res" className="text-xs text-[#98a2b3]">
                  Texture Resolution
                </label>
                <select
                  id="tex-res"
                  value={settings.textureResolution}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      textureResolution: e.target.value as GenerationSettings['textureResolution'],
                    }))
                  }
                  className="w-full px-3 py-2 text-xs bg-[#0c1016] border border-white/10 rounded-lg text-white"
                >
                  <option value="1024">1K (1024 × 1024)</option>
                  <option value="2048">2K (2048 × 2048)</option>
                  <option value="4096">4K (4096 × 4096)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1">
              {(
                [
                  { key: 'enablePbr', label: 'PBR Maps' },
                  { key: 'symmetry', label: 'Symmetry' },
                  { key: 'autoRigHint', label: 'Humanoid Rig Prep' },
                ] as const
              ).map((opt) => (
                <label key={opt.key} className="flex items-center gap-2 text-xs text-[#d1d9e6] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings[opt.key]}
                    onChange={(e) => setSettings((s) => ({ ...s, [opt.key]: e.target.checked }))}
                    className="accent-[#2b7fff] w-4 h-4 rounded"
                  />
                  {opt.label}
                </label>
              ))}
            </div>

            {/* Primary Step A: Live AI Vision Analysis */}
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={analyzing || staged.length === 0}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#2b7fff] rounded-lg hover:bg-[#4790ff] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
            >
              {analyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Analyzing Character Structure…
                </>
              ) : (
                <>
                  <ImagePlus className="w-4 h-4" />
                  Analyze References with AI
                </>
              )}
            </button>
          </section>

          {/* 3D Engine Adapter Selection */}
          <section className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">3. 3D Mesh Generation Engine</h2>
              <Cpu className="w-4 h-4 text-[#8B95A5]" />
            </div>

            <div className="space-y-2">
              {engines.map((eng) => {
                const active = settings.engine === eng.id;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    onClick={() => {
                      setSettings((s) => ({ ...s, engine: eng.id as EngineId }));
                      setErrorMsg(null);
                      setMissingEnvVars([]);
                    }}
                    className={`w-full p-3.5 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-[#161f2c] border-[#2b7fff]'
                        : 'bg-[#0c1016] border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-white">{eng.name}</span>
                      <span
                        className={`text-xs ${
                          eng.configured ? 'text-emerald-400' : 'text-amber-300'
                        }`}
                      >
                        {eng.configured ? 'Configured' : 'Setup required'}
                      </span>
                    </div>
                    <p className="text-xs text-[#98a2b3] mt-1 leading-relaxed">{eng.description}</p>
                    <p className="text-[11px] font-mono-data text-[#667085] mt-1.5">
                      Formats: {eng.supportedFormats.join(', ').toUpperCase()}
                      {!eng.configured && ` · Env: ${eng.missingEnvVars.join(', ')}`}
                    </p>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleSubmit3DJob}
              disabled={submittingJob || !activeProject}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#1f2937] border border-white/15 rounded-lg hover:bg-[#2a3647] disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
            >
              {submittingJob ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Submitting Job to {selectedEngine?.name || 'Engine'}…
                </>
              ) : (
                `Generate 3D Mesh via ${selectedEngine?.name || 'Engine'}`
              )}
            </button>

            {errorMsg && (
              <div className="p-3.5 rounded-lg bg-red-950/40 border border-red-500/30 space-y-1.5 text-xs text-red-100">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <p className="leading-relaxed">{errorMsg}</p>
                </div>
                {missingEnvVars.length > 0 && (
                  <p className="font-mono-data text-[11px] text-amber-200 pl-6">
                    Required backend variables: {missingEnvVars.join(', ')}
                  </p>
                )}
              </div>
            )}

            {activeJob && (
              <div className="p-3.5 rounded-lg bg-[#0c1016] border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-white">
                    Job · {activeJob.engine.toUpperCase()}
                  </span>
                  <span className="font-mono-data text-[#98a2b3] uppercase">
                    {activeJob.status} · {activeJob.progress}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      activeJob.status === 'failed'
                        ? 'bg-red-500'
                        : activeJob.status === 'completed'
                          ? 'bg-emerald-500'
                          : 'bg-[#2b7fff]'
                    }`}
                    style={{ width: `${Math.max(4, activeJob.progress)}%` }}
                  />
                </div>
                <p className="text-xs text-[#98a2b3]">{activeJob.stage}</p>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Live AI Analysis Breakdown */}
        <div className="lg:col-span-6 space-y-5">
          {!analysis ? (
            <div className="bg-[#111419] border border-white/[0.08] rounded-xl p-10 text-center space-y-3">
              <p className="font-display text-lg font-medium text-white">
                AI Analysis Output Will Appear Here
              </p>
              <p className="text-xs text-[#98a2b3] max-w-md mx-auto leading-relaxed">
                Upload one or more character images on the left and run analysis to inspect facial structure, body proportions, hair geometry, layered garments with PBR roughness/metalness estimates, rigging bone targets, and an optimized 3D generation prompt.
              </p>
            </div>
          ) : (
            <div className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
                <div>
                  <div className="flex items-center gap-2 text-xs text-emerald-400 mb-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Analysis complete
                  </div>
                  <h2 className="font-display text-xl font-semibold text-white">
                    {analysis.archetype}
                  </h2>
                  <p className="text-xs text-[#98a2b3] mt-0.5">
                    Estimated height: {analysis.estimatedHeightCm} cm
                    <span aria-hidden="true" className="mx-2 text-white/20">·</span>
                    Build: {analysis.bodyProportions.build}
                    <span aria-hidden="true" className="mx-2 text-white/20">·</span>
                    Pose: {analysis.bodyProportions.poseDetected}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => activeProject && onOpenInStudio(activeProject)}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#2b7fff] rounded-lg hover:bg-[#4790ff] transition-colors whitespace-nowrap shrink-0"
                >
                  Open in Studio
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="text-sm text-[#d1d9e6] leading-relaxed">{analysis.summary}</p>

              {/* Color Swatches */}
              <div className="grid grid-cols-4 gap-2">
                {[
                  { label: 'Primary', hex: analysis.colorPalette.primaryHex },
                  { label: 'Secondary', hex: analysis.colorPalette.secondaryHex },
                  { label: 'Accent', hex: analysis.colorPalette.accentHex },
                  { label: 'Metal', hex: analysis.colorPalette.metalHex },
                ].map((sw) => (
                  <div key={sw.label} className="p-2 rounded-lg bg-[#0c1016] border border-white/[0.06]">
                    <div
                      className="w-full h-7 rounded mb-1.5 border border-white/10"
                      style={{ backgroundColor: sw.hex }}
                    />
                    <p className="text-[11px] text-[#98a2b3]">{sw.label}</p>
                    <p className="text-[11px] font-mono-data text-white">{sw.hex}</p>
                  </div>
                ))}
              </div>

              {/* Face & Hair */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-white/[0.08] text-xs">
                <div className="space-y-2">
                  <h3 className="font-semibold text-white">Face Structure</h3>
                  <dl className="space-y-1 text-[#98a2b3]">
                    <div>Shape: <span className="text-[#e2e8f0]">{analysis.faceStructure.shape}</span></div>
                    <div>Jawline: <span className="text-[#e2e8f0]">{analysis.faceStructure.jawline}</span></div>
                    <div>Eyes: <span className="text-[#e2e8f0]">{analysis.faceStructure.eyes}</span></div>
                    <div>Expression: <span className="text-[#e2e8f0]">{analysis.faceStructure.expression}</span></div>
                  </dl>
                </div>
                <div className="space-y-2">
                  <h3 className="font-semibold text-white">Hair & Headgear</h3>
                  <dl className="space-y-1 text-[#98a2b3]">
                    <div>Style: <span className="text-[#e2e8f0]">{analysis.hair.style}</span></div>
                    <div>Length: <span className="text-[#e2e8f0]">{analysis.hair.length}</span></div>
                    <div>Volume: <span className="font-mono-data text-[#e2e8f0]">{analysis.hair.volume.toFixed(2)}</span></div>
                    <div>Notes: <span className="text-[#e2e8f0]">{analysis.hair.flowNotes}</span></div>
                  </dl>
                </div>
              </div>

              {/* Clothing & PBR Table */}
              <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                <h3 className="text-xs font-semibold text-white">Clothing & Material Estimates</h3>
                <div className="divide-y divide-white/[0.06] text-xs">
                  {analysis.clothing.map((item, idx) => (
                    <div key={`${item.name}-${idx}`} className="py-2.5 flex items-start justify-between gap-4">
                      <div>
                        <p className="text-white font-medium">
                          {item.name}
                          <span className="text-[#8B95A5] font-normal"> · {item.materialType}</span>
                        </p>
                        <p className="text-[#8B95A5] mt-0.5">{item.silhouetteNotes}</p>
                      </div>
                      <div className="text-right font-mono-data text-[11px] text-[#c6d0de] shrink-0">
                        <div>R {item.roughnessEstimate.toFixed(2)} / M {item.metalnessEstimate.toFixed(2)}</div>
                        <div className="text-[#8B95A5]">{item.primaryColorHex}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Accessories */}
              {analysis.accessories.length > 0 && (
                <div className="pt-3 border-t border-white/[0.08] space-y-2">
                  <h3 className="text-xs font-semibold text-white">Accessories</h3>
                  <div className="divide-y divide-white/[0.06] text-xs">
                    {analysis.accessories.map((acc, idx) => (
                      <div key={`${acc.name}-${idx}`} className="py-2 flex justify-between gap-3">
                        <span className="text-white">{acc.name} · <span className="text-[#8B95A5]">{acc.placement}</span></span>
                        <span className="text-[#98a2b3] shrink-0">{acc.materialType}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Optimized Generation Prompt */}
              <div className="pt-3 border-t border-white/[0.08] space-y-2">
                <h3 className="text-xs font-semibold text-white">Optimized 3D Generation Prompt</h3>
                <p className="p-3 rounded-lg bg-[#0c1016] border border-white/[0.06] font-mono-data text-[11px] text-[#c6d0de] leading-relaxed">
                  {analysis.generationPrompt}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
