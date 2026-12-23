import {
  Camera,
  Check,
  Download,
  FileCode2,
  FolderUp,
  Layers,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { resolveApiAssetUrl } from '../lib/api';
import {
  exportBlenderScript,
  exportModelFBXAscii,
  exportModelGLB,
  exportModelGLTF,
  exportModelOBJ,
} from '../lib/exporters';
import { STUDIO_PRESETS } from '../lib/presets';
import type { CharacterProject, RefinementSettings } from '../shared/types';
import { Viewport3D, type MeshInspectionStats, type Viewport3DHandle } from './Viewport3D';

interface StudioViewProps {
  project: CharacterProject | null;
  refinement: RefinementSettings;
  onRefinementChange: (next: RefinementSettings) => void;
  onSelectPreset: (presetId: string) => void;
  onOpenGenerator: () => void;
  onSaveRefinement: () => Promise<void>;
  externalModelUrl?: string;
  externalModelFormat?: 'glb' | 'gltf' | 'obj' | 'fbx';
  onImportLocalModel: (file: File) => void;
  onClearExternalModel: () => void;
}

type InspectorTab = 'inspect' | 'refine' | 'export';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function StudioView({
  project,
  refinement,
  onRefinementChange,
  onSelectPreset,
  onOpenGenerator,
  onSaveRefinement,
  externalModelUrl,
  externalModelFormat,
  onImportLocalModel,
  onClearExternalModel,
}: StudioViewProps) {
  const viewportRef = useRef<Viewport3DHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<InspectorTab>('refine');
  const [stats, setStats] = useState<MeshInspectionStats>({
    meshes: 0,
    vertices: 0,
    triangles: 0,
    materials: 0,
    bones: 17,
    widthM: 0.72,
    heightM: 1.78,
    depthM: 0.42,
    sourceLabel: 'Articulated Rig Blockout',
  });
  const [exportFeedback, setExportFeedback] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const assetName = project?.name || 'Valkyrie Recon';
  const sourceLabel = externalModelUrl
    ? externalModelFormat?.toUpperCase() === 'OBJ'
      ? 'Imported OBJ Mesh'
      : project?.modelSource === 'engine'
        ? 'Generated Engine Mesh'
        : 'Imported GLB/GLTF Mesh'
    : project?.analysis
      ? 'AI Analysis Rig Blockout'
      : 'Articulated Rig Blockout';

  const setField = <K extends keyof RefinementSettings>(key: K, value: RefinementSettings[K]) => {
    onRefinementChange({ ...refinement, [key]: value });
  };

  const handleExport = async (kind: 'glb' | 'gltf' | 'obj' | 'fbx' | 'blender') => {
    setExportFeedback(null);
    const obj = viewportRef.current?.getExportObject();
    if (!obj && kind !== 'blender') {
      setExportFeedback('No active 3D mesh is loaded to export.');
      return;
    }
    try {
      let bytes = 0;
      if (kind === 'glb' && obj) bytes = await exportModelGLB(obj, assetName);
      else if (kind === 'gltf' && obj) bytes = await exportModelGLTF(obj, assetName);
      else if (kind === 'obj' && obj) bytes = exportModelOBJ(obj, assetName);
      else if (kind === 'fbx' && obj) bytes = exportModelFBXAscii(obj, assetName);
      else if (kind === 'blender') bytes = exportBlenderScript(assetName, project);
      setExportFeedback(`Exported ${kind.toUpperCase()} (${formatBytes(bytes)}).`);
    } catch (err) {
      setExportFeedback((err as Error).message || 'Export failed.');
    }
  };

  const handleScreenshot = () => {
    const dataUrl = viewportRef.current?.captureScreenshot();
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${assetName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_render.png`;
    link.click();
  };

  const handleSave = async () => {
    await onSaveRefinement();
    setSaveFeedback(true);
    window.setTimeout(() => setSaveFeedback(false), 1800);
  };

  const referencePreview = project?.references[0]?.url
    ? resolveApiAssetUrl(project.references[0].url)
    : undefined;

  return (
    <div className="max-w-[1480px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Compact Workspace Heading Bar */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <p className="text-xs text-[#8B95A5] mb-1">
            3D Character Studio
            <span aria-hidden="true" className="mx-2 text-white/20">/</span>
            {project?.modelSource === 'engine' ? 'Engine Geometry' : 'Production Workspace'}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white text-balance">
            {assetName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".glb,.gltf,.obj"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                setLoadError(null);
                onImportLocalModel(f);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#d1d9e6] bg-[#161b22] border border-white/10 rounded-lg hover:bg-[#1f2630] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <FolderUp className="w-3.5 h-3.5" />
            Import 3D File
          </button>
          <button
            type="button"
            onClick={handleScreenshot}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[#d1d9e6] bg-[#161b22] border border-white/10 rounded-lg hover:bg-[#1f2630] hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Camera className="w-3.5 h-3.5" />
            Snapshot
          </button>
          <button
            type="button"
            onClick={onOpenGenerator}
            className="flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#2b7fff] rounded-lg hover:bg-[#4790ff] transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Image to 3D
          </button>
        </div>
      </div>

      {loadError && (
        <div className="px-4 py-3 text-xs text-red-200 bg-red-950/50 border border-red-500/30 rounded-lg">
          {loadError}
        </div>
      )}

      {/* Main Split: Unobstructed 3D Viewport + Side Inspector Rail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 h-[560px] sm:h-[640px] lg:h-[680px]">
          <Viewport3D
            ref={viewportRef}
            refinement={refinement}
            externalModelUrl={externalModelUrl}
            externalModelFormat={externalModelFormat}
            sourceLabel={sourceLabel}
            onStatsUpdate={setStats}
            onModelLoadError={setLoadError}
          />
        </div>

        {/* Side Production Inspector Rail */}
        <aside className="lg:col-span-4 bg-[#111419] border border-white/[0.08] rounded-xl flex flex-col max-h-[680px] overflow-hidden">
          {/* Inspector Tabs */}
          <div className="grid grid-cols-3 border-b border-white/[0.08] p-1.5 gap-1 bg-[#0d1015]">
            {(
              [
                { id: 'refine', label: 'Refine', icon: SlidersHorizontal },
                { id: 'inspect', label: 'Inspect', icon: Layers },
                { id: 'export', label: 'Export', icon: Download },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`flex items-center justify-center gap-1.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === id
                    ? 'bg-[#1b222c] text-white'
                    : 'text-[#8B95A5] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            {tab === 'refine' && (
              <>
                {externalModelUrl && (
                  <div className="p-3 rounded-lg bg-[#161b22] border border-white/10 space-y-2">
                    <p className="text-xs text-[#c6d0de]">
                      Viewing an external 3D mesh file. Proportion and garment sliders edit the articulated blockout rig.
                    </p>
                    <button
                      type="button"
                      onClick={onClearExternalModel}
                      className="text-xs font-medium text-[#60a5fa] hover:text-white transition-colors"
                    >
                      Switch back to editable rig blockout
                    </button>
                  </div>
                )}

                {/* Preset Character Bases */}
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-white">Studio Reference Bases</h2>
                    <span className="text-[11px] text-[#8B95A5]">Click to load</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {STUDIO_PRESETS.map((preset) => {
                      const active = project?.presetId === preset.id && !externalModelUrl;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onSelectPreset(preset.id)}
                          className={`group rounded-lg overflow-hidden border text-left transition-colors ${
                            active
                              ? 'border-[#2b7fff]'
                              : 'border-white/[0.08] hover:border-white/25'
                          }`}
                        >
                          <div className="aspect-[3/4] bg-[#0a0d12] overflow-hidden">
                            <img
                              src={resolveApiAssetUrl(preset.imageUrl)}
                              alt={preset.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover object-top group-hover:scale-105 transition-transform duration-200"
                            />
                          </div>
                          <div className="px-2 py-1.5 bg-[#0d1015]">
                            <p className="text-[11px] font-medium text-white truncate">{preset.name}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Anatomy & Proportions */}
                <section className="space-y-3 pt-3 border-t border-white/[0.08]">
                  <h2 className="text-xs font-semibold text-white">Body & Head Proportions</h2>
                  {(
                    [
                      { key: 'heightScale', label: 'Height Scale', min: 0.85, max: 1.18, step: 0.01 },
                      { key: 'buildWidth', label: 'Torso Build', min: 0.86, max: 1.2, step: 0.01 },
                      { key: 'shoulderScale', label: 'Shoulder Ratio', min: 0.88, max: 1.24, step: 0.01 },
                      { key: 'headScale', label: 'Head Scale', min: 0.88, max: 1.16, step: 0.01 },
                      { key: 'hairVolume', label: 'Hair / Helm Volume', min: 0.7, max: 1.3, step: 0.01 },
                    ] as const
                  ).map((item) => (
                    <div key={item.key} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-[#98a2b3]">{item.label}</span>
                        <span className="font-mono-data text-[#e2e8f0]">
                          {refinement[item.key].toFixed(2)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        className="studio-slider"
                        min={item.min}
                        max={item.max}
                        step={item.step}
                        value={refinement[item.key]}
                        onChange={(e) => setField(item.key, Number(e.target.value))}
                      />
                    </div>
                  ))}
                </section>

                {/* Hair & Gear Modules */}
                <section className="space-y-3 pt-3 border-t border-white/[0.08]">
                  <h2 className="text-xs font-semibold text-white">Hair & Clothing Modules</h2>
                  <select
                    aria-label="Hair or Helmet Style"
                    value={refinement.hairStyle}
                    onChange={(e) =>
                      setField('hairStyle', e.target.value as RefinementSettings['hairStyle'])
                    }
                    className="w-full px-3 py-2 text-xs bg-[#0d1015] border border-white/10 rounded-lg text-white"
                  >
                    <option value="slick">Slick Tactical Hair</option>
                    <option value="short">Short Cropped</option>
                    <option value="bob">Structured Bob</option>
                    <option value="long">Long Draped</option>
                    <option value="ponytail">Tactical Ponytail</option>
                    <option value="armored_helm">Armored Combat Helmet</option>
                    <option value="bald">Clean / Bald</option>
                  </select>

                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { key: 'hasPauldrons', label: 'Pauldrons' },
                        { key: 'hasVisor', label: 'Optical Visor' },
                        { key: 'hasBeltPack', label: 'Belt Rig' },
                        { key: 'hasCape', label: 'Cloak / Cape' },
                      ] as const
                    ).map((toggle) => (
                      <button
                        key={toggle.key}
                        type="button"
                        onClick={() => setField(toggle.key, !refinement[toggle.key])}
                        className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors text-left ${
                          refinement[toggle.key]
                            ? 'bg-[#1a2536] border-[#2b7fff]/60 text-white'
                            : 'bg-[#0d1015] border-white/[0.08] text-[#8B95A5] hover:text-white'
                        }`}
                      >
                        {toggle.label}
                      </button>
                    ))}
                  </div>
                </section>

                {/* PBR Materials */}
                <section className="space-y-3 pt-3 border-t border-white/[0.08]">
                  <h2 className="text-xs font-semibold text-white">PBR Surface & Color</h2>
                  <div className="grid grid-cols-2 gap-3">
                    {(
                      [
                        { key: 'primaryColor', label: 'Armor / Coat' },
                        { key: 'secondaryColor', label: 'Undersuit' },
                        { key: 'metalColor', label: 'Hardware' },
                        { key: 'accentColor', label: 'Seam Accent' },
                        { key: 'skinColor', label: 'Skin Tone' },
                        { key: 'hairColor', label: 'Hair / Helm' },
                      ] as const
                    ).map((c) => (
                      <label key={c.key} className="flex items-center gap-2 text-xs text-[#98a2b3] cursor-pointer">
                        <input
                          type="color"
                          value={refinement[c.key]}
                          onChange={(e) => setField(c.key, e.target.value)}
                          className="w-7 h-7 rounded border border-white/15 bg-transparent cursor-pointer"
                        />
                        <span>{c.label}</span>
                      </label>
                    ))}
                  </div>

                  {(
                    [
                      { key: 'primaryRoughness', label: 'Armor Roughness' },
                      { key: 'primaryMetalness', label: 'Armor Metalness' },
                      { key: 'clearcoat', label: 'Clearcoat Finish' },
                      { key: 'metalRoughness', label: 'Hardware Roughness' },
                    ] as const
                  ).map((item) => (
                    <div key={item.key} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-[#98a2b3]">{item.label}</span>
                        <span className="font-mono-data text-[#e2e8f0]">
                          {refinement[item.key].toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        className="studio-slider"
                        min={0.04}
                        max={1}
                        step={0.02}
                        value={refinement[item.key]}
                        onChange={(e) => setField(item.key, Number(e.target.value))}
                      />
                    </div>
                  ))}
                </section>

                {project && (
                  <button
                    type="button"
                    onClick={handleSave}
                    className="w-full py-2.5 text-xs font-semibold text-white bg-[#1f2937] border border-white/10 rounded-lg hover:bg-[#2b3748] transition-colors flex items-center justify-center gap-1.5"
                  >
                    {saveFeedback ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#60a5fa]" />
                        Saved to Project
                      </>
                    ) : (
                      'Save Refinements to Project'
                    )}
                  </button>
                )}
              </>
            )}

            {tab === 'inspect' && (
              <div className="space-y-5">
                {referencePreview && (
                  <section className="space-y-2">
                    <h2 className="text-xs font-semibold text-white">Active Reference Image</h2>
                    <div className="aspect-[3/4] max-h-56 w-full rounded-lg overflow-hidden bg-[#0a0d12] border border-white/[0.08]">
                      <img
                        src={referencePreview}
                        alt={assetName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    </div>
                  </section>
                )}

                <section className="space-y-2">
                  <h2 className="text-xs font-semibold text-white">Geometry Diagnostics</h2>
                  <dl className="divide-y divide-white/[0.06] text-xs">
                    {[
                      { label: 'Triangles', value: stats.triangles.toLocaleString() },
                      { label: 'Vertices', value: stats.vertices.toLocaleString() },
                      { label: 'Sub-Meshes', value: String(stats.meshes) },
                      { label: 'Materials', value: String(stats.materials) },
                      { label: 'Skeleton Bones', value: String(stats.bones) },
                      {
                        label: 'Bounds (W × H × D)',
                        value: `${stats.widthM}m × ${stats.heightM}m × ${stats.depthM}m`,
                      },
                    ].map((row) => (
                      <div key={row.label} className="flex items-center justify-between py-2.5">
                        <dt className="text-[#98a2b3]">{row.label}</dt>
                        <dd className="font-mono-data text-white">{row.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>

                {project?.analysis && (
                  <section className="space-y-2.5 pt-3 border-t border-white/[0.08]">
                    <h2 className="text-xs font-semibold text-white">AI Topology & Rig Plan</h2>
                    <p className="text-xs text-[#98a2b3] leading-relaxed">
                      {project.analysis.summary}
                    </p>
                    <dl className="divide-y divide-white/[0.06] text-xs">
                      <div className="flex justify-between py-2">
                        <dt className="text-[#98a2b3]">Rig Preset</dt>
                        <dd className="text-white">{project.analysis.recommendedRig.preset}</dd>
                      </div>
                      <div className="flex justify-between py-2">
                        <dt className="text-[#98a2b3]">Target Polycount</dt>
                        <dd className="font-mono-data text-white">
                          {project.analysis.topologyPlan.recommendedPolyCount.toLocaleString()} tris
                        </dd>
                      </div>
                      <div className="flex justify-between py-2">
                        <dt className="text-[#98a2b3]">UV Atlas</dt>
                        <dd className="font-mono-data text-white">
                          {project.analysis.topologyPlan.uvAtlasSize}
                        </dd>
                      </div>
                    </dl>
                  </section>
                )}
              </div>
            )}

            {tab === 'export' && (
              <div className="space-y-4">
                <p className="text-xs text-[#98a2b3] leading-relaxed">
                  All downloads are serialized directly from the live Three.js scene graph currently loaded in the viewport.
                </p>

                <div className="space-y-2">
                  {(
                    [
                      {
                        id: 'glb',
                        title: 'Binary GLB (.glb)',
                        detail: 'Compact embedded PBR geometry for Unreal, Unity, Godot, and Web.',
                      },
                      {
                        id: 'gltf',
                        title: 'JSON GLTF (.gltf)',
                        detail: 'Human-readable glTF 2.0 scene graph for inspection and tooling.',
                      },
                      {
                        id: 'obj',
                        title: 'Wavefront OBJ (.obj)',
                        detail: 'Universal polygon mesh exchange for ZBrush, Maya, and sculptors.',
                      },
                      {
                        id: 'fbx',
                        title: 'ASCII FBX 7.4 (.fbx)',
                        detail: 'Centimeter-scaled vertex, normal, and face indices for DCC import.',
                      },
                    ] as const
                  ).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => handleExport(fmt.id)}
                      className="w-full p-3.5 rounded-lg bg-[#161b22] border border-white/[0.08] hover:border-[#2b7fff]/60 text-left transition-colors flex items-start justify-between gap-3"
                    >
                      <div className="space-y-0.5">
                        <p className="text-xs font-semibold text-white">{fmt.title}</p>
                        <p className="text-[11px] text-[#8B95A5] leading-relaxed">{fmt.detail}</p>
                      </div>
                      <Download className="w-4 h-4 text-[#60a5fa] shrink-0 mt-0.5" />
                    </button>
                  ))}
                </div>

                <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                  <h2 className="text-xs font-semibold text-white">Blender Production Workflow</h2>
                  <button
                    type="button"
                    onClick={() => handleExport('blender')}
                    className="w-full p-3.5 rounded-lg bg-[#0d1015] border border-white/10 hover:border-[#2b7fff]/60 text-left transition-colors flex items-start justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-white">Download Blender Script (.py)</p>
                      <p className="text-[11px] text-[#8B95A5] leading-relaxed">
                        Auto-imports the exported GLB, applies transforms, smooth shading, and studio area lighting.
                      </p>
                    </div>
                    <FileCode2 className="w-4 h-4 text-[#60a5fa] shrink-0 mt-0.5" />
                  </button>
                </div>

                {exportFeedback && (
                  <p className="text-xs text-[#93c5fd] font-mono-data pt-1">{exportFeedback}</p>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
