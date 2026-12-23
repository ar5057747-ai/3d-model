import { Menu, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DeployView } from './components/DeployView';
import { GeneratorView } from './components/GeneratorView';
import { ProjectsView } from './components/ProjectsView';
import { StudioView } from './components/StudioView';
import {
  deleteProject,
  fetchDeploymentStatus,
  fetchEngines,
  fetchHealth,
  fetchProjects,
  resolveApiAssetUrl,
  updateProject,
} from './lib/api';
import { STUDIO_PRESETS } from './lib/presets';
import {
  DEFAULT_REFINEMENT_SETTINGS,
  type ApiHealthResponse,
  type CharacterProject,
  type DeploymentStatusResponse,
  type EngineStatusInfo,
  type RefinementSettings,
} from './shared/types';

type RouteId = 'studio' | 'generator' | 'projects' | 'deploy';

const NAV_ITEMS: Array<{ id: RouteId; label: string }> = [
  { id: 'studio', label: 'Studio' },
  { id: 'generator', label: 'Generator' },
  { id: 'projects', label: 'Projects' },
  { id: 'deploy', label: 'Deploy' },
];

const FALLBACK_ENGINES: EngineStatusInfo[] = [
  {
    id: 'hunyuan3d',
    name: 'Hunyuan3D',
    description: 'Self-hosted or cloud Tencent Hunyuan3D-2 API endpoint for high-detail character meshes.',
    configured: false,
    supportsMultiView: true,
    supportedFormats: ['glb', 'obj'],
    requiredEnvVars: ['HUNYUAN3D_API_URL'],
    missingEnvVars: ['HUNYUAN3D_API_URL'],
    docsUrl: 'https://github.com/Tencent/Hunyuan3D-2',
  },
  {
    id: 'tripo',
    name: 'Tripo3D',
    description: 'Commercial image-to-3D and multiview PBR character generation via Tripo OpenAPI v2.',
    configured: false,
    supportsMultiView: true,
    supportedFormats: ['glb', 'fbx'],
    requiredEnvVars: ['TRIPO_API_KEY'],
    missingEnvVars: ['TRIPO_API_KEY'],
    docsUrl: 'https://platform.tripo3d.ai/docs',
  },
  {
    id: 'custom',
    name: 'Custom 3D Engine',
    description: 'Connect any compatible REST image-to-3D backend (Meshy, Rodin, Trellis, InstantMesh).',
    configured: false,
    supportsMultiView: true,
    supportedFormats: ['glb', 'gltf', 'obj'],
    requiredEnvVars: ['CUSTOM_3D_API_URL'],
    missingEnvVars: ['CUSTOM_3D_API_URL'],
    docsUrl: 'https://github.com/',
  },
];

function getInitialRoute(): RouteId {
  const hash = window.location.hash.replace('#', '').toLowerCase();
  if (hash === 'generator' || hash === 'projects' || hash === 'deploy' || hash === 'studio') {
    return hash;
  }
  return 'studio';
}

export default function App() {
  const [route, setRoute] = useState<RouteId>(getInitialRoute);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [health, setHealth] = useState<ApiHealthResponse | null>(null);
  const [engines, setEngines] = useState<EngineStatusInfo[]>(FALLBACK_ENGINES);
  const [deploymentStatus, setDeploymentStatus] = useState<DeploymentStatusResponse | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);

  const [projects, setProjects] = useState<CharacterProject[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [activeProject, setActiveProject] = useState<CharacterProject | null>(null);

  const [refinement, setRefinement] = useState<RefinementSettings>(
    STUDIO_PRESETS[0]?.refinement || DEFAULT_REFINEMENT_SETTINGS
  );
  const [activePresetId, setActivePresetId] = useState<string>(STUDIO_PRESETS[0].id);

  // External model preview (from backend 3D engine OR local user file import)
  const [externalModelUrl, setExternalModelUrl] = useState<string | undefined>(undefined);
  const [externalModelFormat, setExternalModelFormat] = useState<
    'glb' | 'gltf' | 'obj' | 'fbx' | undefined
  >(undefined);
  const blobUrlRef = useRef<string | null>(null);

  const navigate = (next: RouteId) => {
    setRoute(next);
    setMobileMenuOpen(false);
    window.history.replaceState(null, '', `#${next}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const refreshBackendStatus = useCallback(async () => {
    setBackendError(null);
    try {
      const [h, e, d] = await Promise.all([
        fetchHealth(),
        fetchEngines(),
        fetchDeploymentStatus().catch(() => null),
      ]);
      setHealth(h);
      setEngines(e.engines);
      setGeminiConfigured(e.geminiConfigured);
      setDeploymentStatus(d);
    } catch (err) {
      setHealth(null);
      setGeminiConfigured(false);
      setDeploymentStatus(null);
      setEngines(FALLBACK_ENGINES);
      setBackendError(
        (err as Error).message || 'Unable to reach the SENGRA AI backend API.'
      );
    }
  }, []);

  const refreshProjects = useCallback(async () => {
    setLoadingProjects(true);
    try {
      const list = await fetchProjects();
      setProjects(list);
    } catch {
      // Static GitHub Pages mode without configured backend
      setProjects([]);
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  useEffect(() => {
    refreshBackendStatus();
    refreshProjects();
    return () => {
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    };
  }, [refreshBackendStatus, refreshProjects]);

  const handleSelectPreset = (presetId: string) => {
    const preset = STUDIO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setExternalModelUrl(undefined);
    setExternalModelFormat(undefined);
    setActiveProject(null);
    setActivePresetId(preset.id);
    setRefinement({ ...preset.refinement });
  };

  const handleProjectUpdated = useCallback((project: CharacterProject) => {
    setActiveProject(project);
    setRefinement({ ...project.refinement });
    if (project.modelUrl) {
      setExternalModelUrl(resolveApiAssetUrl(project.modelUrl));
      setExternalModelFormat(project.modelFormat || 'glb');
    }
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === project.id);
      if (exists) return prev.map((p) => (p.id === project.id ? project : p));
      return [project, ...prev];
    });
  }, []);

  const handleOpenProjectInStudio = (project: CharacterProject) => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setActiveProject(project);
    setRefinement({ ...project.refinement });
    if (project.modelUrl) {
      setExternalModelUrl(resolveApiAssetUrl(project.modelUrl));
      setExternalModelFormat(project.modelFormat || 'glb');
    } else {
      setExternalModelUrl(undefined);
      setExternalModelFormat(undefined);
    }
    navigate('studio');
  };

  const handleSaveRefinement = async () => {
    if (!activeProject) return;
    try {
      const saved = await updateProject(activeProject.id, { refinement });
      handleProjectUpdated(saved);
    } catch {
      // Ignore quietly if offline
    }
  };

  const handleDeleteProject = async (id: string) => {
    await deleteProject(id);
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProject?.id === id) {
      handleSelectPreset(STUDIO_PRESETS[0].id);
    }
  };

  const handleImportLocalModel = (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase();
    const format: 'glb' | 'gltf' | 'obj' =
      ext === 'obj' ? 'obj' : ext === 'gltf' ? 'gltf' : 'glb';
    if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    const url = URL.createObjectURL(file);
    blobUrlRef.current = url;
    setExternalModelUrl(url);
    setExternalModelFormat(format);
  };

  const handleClearExternalModel = () => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    setExternalModelUrl(undefined);
    setExternalModelFormat(undefined);
  };

  const handleNewCharacter = () => {
    setActiveProject(null);
    navigate('generator');
  };

  const effectiveProject: CharacterProject | null = activeProject
    ? activeProject
    : {
        id: '',
        name: STUDIO_PRESETS.find((p) => p.id === activePresetId)?.name || 'Valkyrie Recon',
        description: STUDIO_PRESETS.find((p) => p.id === activePresetId)?.description || '',
        status: 'draft',
        references: [
          {
            id: activePresetId,
            slot: 'front',
            filename: `${activePresetId}.jpg`,
            mimeType: 'image/jpeg',
            sizeBytes: 0,
            url: STUDIO_PRESETS.find((p) => p.id === activePresetId)?.imageUrl || '',
            uploadedAt: new Date().toISOString(),
          },
        ],
        analysis: null,
        settings: {
          engine: 'hunyuan3d',
          quality: 'production',
          targetPolyCount: 65000,
          textureResolution: '2048',
          enablePbr: true,
          symmetry: true,
          autoRigHint: true,
          pose: 'a-pose',
        },
        refinement,
        jobs: [],
        presetId: activePresetId,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

  return (
    <div className="min-h-screen flex flex-col bg-[#090B0E] text-[#F3F6FA]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 h-16 bg-[#090B0E]/95 border-b border-white/[0.08] px-4 sm:px-6 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => navigate('studio')}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          SENGRA AI
        </button>

        {/* Zone 2: 4 concise single-line text links */}
        <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
          {NAV_ITEMS.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-white border-[#2b7fff]'
                    : 'text-[#8B95A5] border-transparent hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleNewCharacter}
            className="hidden sm:inline-flex items-center justify-center px-4 py-2 text-xs font-semibold text-white bg-[#2b7fff] rounded-lg hover:bg-[#4790ff] transition-colors whitespace-nowrap shrink-0"
          >
            New Character
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="md:hidden p-2 text-[#c6d0de] hover:text-white"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-[#111419] border-b border-white/[0.08] px-4 py-3 flex flex-col gap-1">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => navigate(item.id)}
              className={`px-3 py-2.5 text-left text-sm font-medium rounded-lg transition-colors ${
                route === item.id
                  ? 'bg-[#1d2736] text-white'
                  : 'text-[#98a2b3] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={handleNewCharacter}
            className="mt-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#2b7fff] rounded-lg"
          >
            New Character
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {route === 'studio' && (
          <StudioView
            project={activeProject || effectiveProject}
            refinement={refinement}
            onRefinementChange={setRefinement}
            onSelectPreset={handleSelectPreset}
            onOpenGenerator={handleNewCharacter}
            onSaveRefinement={handleSaveRefinement}
            externalModelUrl={externalModelUrl}
            externalModelFormat={externalModelFormat}
            onImportLocalModel={handleImportLocalModel}
            onClearExternalModel={handleClearExternalModel}
          />
        )}

        {route === 'generator' && (
          <GeneratorView
            engines={engines}
            geminiConfigured={geminiConfigured}
            activeProject={activeProject}
            onProjectUpdated={handleProjectUpdated}
            onOpenInStudio={handleOpenProjectInStudio}
          />
        )}

        {route === 'projects' && (
          <ProjectsView
            projects={projects}
            loading={loadingProjects}
            onOpenProject={handleOpenProjectInStudio}
            onDeleteProject={handleDeleteProject}
            onNewProject={handleNewCharacter}
          />
        )}

        {route === 'deploy' && (
          <DeployView
            health={health}
            engines={engines}
            deploymentStatus={deploymentStatus}
            backendError={backendError}
            onRecheck={refreshBackendStatus}
          />
        )}
      </main>

      {/* Clean Minimal Footer */}
      <footer className="border-t border-white/[0.06] px-4 sm:px-6 py-5 mt-8">
        <div className="max-w-[1480px] mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#667085]">
          <span>SENGRA AI — From Image to Reality.</span>
          <span>
            Interactive WebGL PBR Studio · Tripo3D &amp; Hunyuan3D Adapter Architecture
          </span>
        </div>
      </footer>
    </div>
  );
}
