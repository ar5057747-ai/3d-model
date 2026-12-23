import { CheckCircle2, RefreshCw, Server, XCircle } from 'lucide-react';
import { getApiBaseUrl } from '../lib/api';
import type { ApiHealthResponse, EngineStatusInfo } from '../shared/types';

interface DeployViewProps {
  health: ApiHealthResponse | null;
  engines: EngineStatusInfo[];
  backendError: string | null;
  onRecheck: () => Promise<void>;
}

const ENV_SPEC = [
  {
    name: 'GEMINI_API_KEY',
    scope: 'Backend only',
    purpose: 'Live vision analysis of face structure, proportions, hair, clothing, and PBR values.',
  },
  {
    name: 'HUNYUAN3D_API_URL',
    scope: 'Backend only',
    purpose: 'Self-hosted or cloud Tencent Hunyuan3D HTTP API base URL (POST /generate, GET /status/:id).',
  },
  {
    name: 'HUNYUAN3D_API_KEY',
    scope: 'Backend only (optional)',
    purpose: 'Bearer token forwarded to your Hunyuan3D worker endpoint.',
  },
  {
    name: 'TRIPO_API_KEY',
    scope: 'Backend only',
    purpose: 'Official Tripo3D OpenAPI v2 key for single-image and multiview PBR GLB generation.',
  },
  {
    name: 'CUSTOM_3D_API_URL',
    scope: 'Backend only',
    purpose: 'Custom REST endpoint for compatible engines (Meshy, Rodin, Trellis, InstantMesh).',
  },
  {
    name: 'ALLOWED_ORIGINS',
    scope: 'Backend only',
    purpose: 'Comma-separated CORS origins (e.g. https://username.github.io) for GitHub Pages.',
  },
  {
    name: 'VITE_API_BASE_URL',
    scope: 'Frontend build',
    purpose: 'Public HTTPS URL of your deployed Node.js backend when building for GitHub Pages.',
  },
];

export function DeployView({ health, engines, backendError, onRecheck }: DeployViewProps) {
  const apiBase = getApiBaseUrl();

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <p className="text-xs text-[#8B95A5] mb-1">Deployment & Integrations</p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            GitHub Pages & Backend Architecture
          </h1>
        </div>
        <button
          type="button"
          onClick={onRecheck}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-white bg-[#161b22] border border-white/10 rounded-lg hover:bg-[#1f2630] transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Recheck Backend
        </button>
      </div>

      {/* Live Backend Status */}
      <section className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-[#60a5fa]" />
            <h2 className="text-sm font-semibold text-white">Live Service Connectivity</h2>
          </div>
          <span className="font-mono-data text-xs text-[#8B95A5]">
            Target: {apiBase || 'Same-origin (/api)'}
          </span>
        </div>

        {backendError ? (
          <div className="p-3.5 rounded-lg bg-amber-950/35 border border-amber-500/30 text-xs text-amber-100 leading-relaxed">
            {backendError} GitHub Pages serves only static frontend assets; deploy the Node.js backend separately and pass its public URL as <span className="font-mono-data">VITE_API_BASE_URL</span> in GitHub repository variables.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            <div className="p-3.5 rounded-lg bg-[#0c1016] border border-white/[0.06]">
              <p className="text-xs text-[#8B95A5]">API Backend</p>
              <p className="mt-1 text-sm font-semibold text-white flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                Reachable
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0c1016] border border-white/[0.06]">
              <p className="text-xs text-[#8B95A5]">Gemini Vision Analysis</p>
              <p className="mt-1 text-sm font-semibold text-white flex items-center gap-1.5">
                {health?.geminiConfigured ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <XCircle className="w-4 h-4 text-amber-400" />
                )}
                {health?.geminiConfigured ? 'Configured' : 'Needs GEMINI_API_KEY'}
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#0c1016] border border-white/[0.06]">
              <p className="text-xs text-[#8B95A5]">Storage Backend</p>
              <p className="mt-1 text-sm font-semibold text-white font-mono-data">
                {health?.storageMode === 's3-configured' ? 'S3 Configured' : 'Local Volume'}
              </p>
            </div>
          </div>
        )}

        <div className="divide-y divide-white/[0.06] pt-2 text-xs">
          {engines.map((eng) => (
            <div key={eng.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-white">{eng.name}</span>
                <span className="text-[#8B95A5]"> · {eng.supportedFormats.join(', ').toUpperCase()}</span>
              </div>
              <span className={eng.configured ? 'text-emerald-400' : 'text-amber-300 font-mono-data text-[11px]'}>
                {eng.configured ? 'Ready for jobs' : `Missing: ${eng.missingEnvVars.join(', ')}`}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Hosting Architecture Split */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 space-y-2.5">
          <h2 className="text-sm font-semibold text-white">01. Static Frontend (GitHub Pages)</h2>
          <p className="text-xs text-[#98a2b3] leading-relaxed">
            GitHub Pages serves only static HTML, CSS, JavaScript, and bundled sample assets. The included workflow at <span className="font-mono-data text-white">.github/workflows/deploy.yml</span> runs type checks, builds <span className="font-mono-data text-white">dist/</span> with the repository base path automatically detected, and publishes to Pages on every push to <span className="font-mono-data text-white">main</span>.
          </p>
          <p className="text-xs text-[#98a2b3] leading-relaxed">
            The interactive Three.js viewer, camera/lighting controls, rig preview, local 3D file import, and GLB/GLTF/OBJ/FBX/Blender exporters run completely client-side with zero secrets in the bundle.
          </p>
        </div>

        <div className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 space-y-2.5">
          <h2 className="text-sm font-semibold text-white">02. Deployable Backend (Docker / Render / Railway / Cloud Run)</h2>
          <p className="text-xs text-[#98a2b3] leading-relaxed">
            AI vision analysis, Tripo3D/Hunyuan3D API requests, job polling, and persistent project storage run inside <span className="font-mono-data text-white">server.ts</span>. All API keys stay strictly inside server environment variables.
          </p>
          <p className="text-xs text-[#98a2b3] leading-relaxed">
            Deploy using the included <span className="font-mono-data text-white">Dockerfile</span>, set <span className="font-mono-data text-white">ALLOWED_ORIGINS</span> to your GitHub Pages origin, then set repository variable <span className="font-mono-data text-white">VITE_API_BASE_URL</span> so Actions connects the static frontend to your live backend.
          </p>
        </div>
      </section>

      {/* Required Environment Variables */}
      <section className="bg-[#111419] border border-white/[0.08] rounded-xl overflow-x-auto">
        <div className="px-5 py-4 border-b border-white/[0.08]">
          <h2 className="text-sm font-semibold text-white">Environment Variables Reference</h2>
        </div>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-white/[0.08] text-[11px] text-[#8B95A5]">
              <th className="px-5 py-2.5">Variable</th>
              <th className="px-5 py-2.5">Scope</th>
              <th className="px-5 py-2.5">Purpose</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {ENV_SPEC.map((row) => (
              <tr key={row.name}>
                <td className="px-5 py-3 font-mono-data text-white whitespace-nowrap">{row.name}</td>
                <td className="px-5 py-3 text-[#98a2b3] whitespace-nowrap">{row.scope}</td>
                <td className="px-5 py-3 text-[#c6d0de]">{row.purpose}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
