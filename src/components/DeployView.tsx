import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  RefreshCw,
  Server,
  ShieldCheck,
  Webhook,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { getApiBaseUrl } from '../lib/api';
import type {
  ApiHealthResponse,
  DeploymentStatusResponse,
  EngineStatusInfo,
} from '../shared/types';

interface DeployViewProps {
  health: ApiHealthResponse | null;
  engines: EngineStatusInfo[];
  deploymentStatus: DeploymentStatusResponse | null;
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
    name: 'TRIPO_API_KEY',
    scope: 'Backend only',
    purpose: 'Tripo3D OpenAPI v2 key for image-to-3D and text-to-3D PBR GLB generation.',
  },
  {
    name: 'TRIPO_WEBHOOK_SECRET',
    scope: 'Backend only',
    purpose: 'HMAC-SHA256 shared secret to verify POST /api/webhooks/tripo task completion callbacks.',
  },
  {
    name: 'PUBLIC_BACKEND_URL',
    scope: 'Backend only',
    purpose: 'Public HTTPS URL of your backend (used for webhook registration; auto-set by RENDER_EXTERNAL_URL on Render).',
  },
  {
    name: 'PUBLIC_FRONTEND_URL',
    scope: 'Backend only',
    purpose: 'Public HTTPS URL of your deployed frontend (Vercel, Netlify, Render, or GitHub Pages).',
  },
  {
    name: 'ALLOWED_ORIGINS',
    scope: 'Backend only',
    purpose: 'Comma-separated CORS origins allowed to call the backend API cross-origin.',
  },
  {
    name: 'HUNYUAN3D_API_URL',
    scope: 'Backend only',
    purpose: 'Optional self-hosted or cloud Tencent Hunyuan3D HTTP API base URL.',
  },
  {
    name: 'CUSTOM_3D_API_URL',
    scope: 'Backend only',
    purpose: 'Optional REST endpoint for compatible engines (Meshy, Rodin, Trellis, InstantMesh).',
  },
  {
    name: 'DATA_DIR',
    scope: 'Backend only',
    purpose: 'Persistent disk path for uploads, generated models, projects, and logs (default: ./data).',
  },
  {
    name: 'VITE_API_BASE_URL',
    scope: 'Frontend build',
    purpose: 'Public HTTPS backend URL for split hosting (Vercel / Netlify / GitHub Pages). Leave empty on Render full-stack.',
  },
];

function formatUptime(seconds?: number): string {
  if (!seconds && seconds !== 0) return '—';
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
}

export function DeployView({
  health,
  engines,
  deploymentStatus,
  backendError,
  onRecheck,
}: DeployViewProps) {
  const [refreshing, setRefreshing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const apiBase = getApiBaseUrl();
  const browserOrigin =
    typeof window !== 'undefined' && window.location.protocol === 'https:'
      ? window.location.origin
      : null;

  const productionFrontendUrl =
    deploymentStatus?.frontend.productionUrl || browserOrigin || null;
  const backendUrl = deploymentStatus?.backend.publicUrl || (apiBase || null);
  const webhookEndpointUrl = deploymentStatus?.webhook.endpointUrl || null;

  const handleRecheck = async () => {
    setRefreshing(true);
    try {
      await onRecheck();
    } finally {
      setRefreshing(false);
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard unavailable in restricted contexts
    }
  };

  const logs = deploymentStatus?.logs || [];

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div>
          <p className="text-xs text-[#8B95A5] mb-1">Deployment Dashboard</p>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            Hosting, API &amp; Webhook Status
          </h1>
        </div>
        <button
          type="button"
          onClick={handleRecheck}
          disabled={refreshing}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#161b22] border border-white/10 rounded-lg hover:bg-[#1f2630] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* 4-Card Status Overview */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111419] border border-white/[0.08] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#8B95A5]">
            <Globe className="w-3.5 h-3.5" />
            <span>Frontend Status</span>
          </div>
          <p className="text-sm font-semibold text-white flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            Loaded in browser
          </p>
          <p className="text-[11px] font-mono-data text-[#8B95A5] truncate">
            {productionFrontendUrl || 'Local preview session'}
          </p>
        </div>

        <div className="bg-[#111419] border border-white/[0.08] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#8B95A5]">
            <Server className="w-3.5 h-3.5" />
            <span>Backend Status</span>
          </div>
          <p className="text-sm font-semibold text-white flex items-center gap-1.5">
            {backendError || !health ? (
              <XCircle className="w-4 h-4 text-red-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            {backendError || !health ? 'Unreachable' : 'Online'}
          </p>
          <p className="text-[11px] font-mono-data text-[#8B95A5]">
            {health ? `Uptime ${formatUptime(health.uptimeSeconds)}` : 'Check VITE_API_BASE_URL'}
          </p>
        </div>

        <div className="bg-[#111419] border border-white/[0.08] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#8B95A5]">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>API Connections</span>
          </div>
          <p className="text-sm font-semibold text-white flex items-center gap-1.5">
            {health?.geminiConfigured || health?.tripoConfigured ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            {health?.tripoConfigured
              ? 'Tripo Connected'
              : health?.geminiConfigured
                ? 'Gemini Connected'
                : 'Keys Required'}
          </p>
          <p className="text-[11px] font-mono-data text-[#8B95A5]">
            Vision: {health?.geminiConfigured ? 'On' : 'Off'} · Tripo: {health?.tripoConfigured ? 'On' : 'Off'}
          </p>
        </div>

        <div className="bg-[#111419] border border-white/[0.08] rounded-xl p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-[#8B95A5]">
            <Webhook className="w-3.5 h-3.5" />
            <span>Webhook Status</span>
          </div>
          <p className="text-sm font-semibold text-white flex items-center gap-1.5">
            {deploymentStatus?.webhook.status === 'ready' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            {deploymentStatus?.webhook.status === 'ready'
              ? 'Verified & Ready'
              : deploymentStatus?.webhook.status === 'missing_secret'
                ? 'Needs Secret'
                : 'Needs Public HTTPS'}
          </p>
          <p className="text-[11px] font-mono-data text-[#8B95A5]">
            Events: {deploymentStatus?.webhook.eventsReceived ?? 0}
          </p>
        </div>
      </section>

      {backendError && (
        <div className="p-4 rounded-xl bg-red-950/40 border border-red-500/30 text-xs text-red-100 leading-relaxed">
          {backendError} When deploying the frontend separately on Vercel, Netlify, or GitHub Pages, set <span className="font-mono-data">VITE_API_BASE_URL</span> to your live HTTPS backend URL (for example on Render) and add the frontend origin to <span className="font-mono-data">ALLOWED_ORIGINS</span> on the backend.
        </div>
      )}

      {/* Production URLs & Webhook Endpoint */}
      <section className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold text-white">Endpoints &amp; Webhook Configuration</h2>
        <div className="divide-y divide-white/[0.06] text-xs">
          {[
            {
              key: 'frontend',
              label: 'Production Website URL',
              value: productionFrontendUrl,
              hint: 'Set PUBLIC_FRONTEND_URL on the backend if hosting on Vercel, Netlify, or GitHub Pages.',
            },
            {
              key: 'backend',
              label: 'Backend API URL',
              value: backendUrl,
              hint: 'Set PUBLIC_BACKEND_URL (auto-detected from RENDER_EXTERNAL_URL on Render).',
            },
            {
              key: 'webhook',
              label: 'Tripo Webhook Callback URL (HTTPS)',
              value: webhookEndpointUrl,
              hint: 'Requires a public HTTPS backend URL and TRIPO_WEBHOOK_SECRET for HMAC-SHA256 verification. Never use localhost in production.',
            },
          ].map((row) => (
            <div key={row.key} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <p className="font-medium text-white">{row.label}</p>
                <p className="text-[11px] text-[#8B95A5]">{row.hint}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-data text-[11px] px-2.5 py-1.5 rounded bg-[#0c1016] border border-white/[0.08] text-[#d1d9e6] max-w-[320px] truncate">
                  {row.value || 'Not configured'}
                </span>
                {row.value && (
                  <button
                    type="button"
                    onClick={() => handleCopy(row.key, row.value!)}
                    className="p-1.5 text-[#98a2b3] hover:text-white bg-[#161b22] border border-white/10 rounded transition-colors"
                    title={`Copy ${row.label}`}
                  >
                    {copiedKey === row.key ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Supported Hosting Platforms */}
      <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            title: 'Render (Full-Stack)',
            file: 'render.yaml',
            desc: 'Hosts frontend + Express API + webhook together on one HTTPS URL with /api/health checks.',
          },
          {
            title: 'Vercel (Frontend)',
            file: 'vercel.json',
            desc: 'SPA rewrites, security headers, and immutable asset caching. Point VITE_API_BASE_URL to your backend.',
          },
          {
            title: 'Netlify (Frontend)',
            file: 'netlify.toml',
            desc: 'Node 22 Vite build, /* -> /index.html 200 redirect, and security headers. Connect VITE_API_BASE_URL.',
          },
          {
            title: 'GitHub Pages',
            file: '.github/workflows/deploy.yml',
            desc: 'Automated static deploy on every push to main with dynamic repo subpath handling.',
          },
        ].map((item) => (
          <div
            key={item.title}
            className="bg-[#111419] border border-white/[0.08] rounded-xl p-4 space-y-2"
          >
            <h3 className="text-sm font-semibold text-white">{item.title}</h3>
            <p className="font-mono-data text-[11px] text-[#60a5fa]">{item.file}</p>
            <p className="text-xs text-[#98a2b3] leading-relaxed">{item.desc}</p>
          </div>
        ))}
      </section>

      {/* Engine Connection Matrix */}
      <section className="bg-[#111419] border border-white/[0.08] rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold text-white">3D Engine &amp; AI Adapter Status</h2>
        <div className="divide-y divide-white/[0.06] text-xs">
          {engines.map((eng) => (
            <div key={eng.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="font-semibold text-white">{eng.name}</span>
                <span className="text-[#8B95A5]"> · {eng.supportedFormats.join(', ').toUpperCase()}</span>
              </div>
              <span className={eng.configured ? 'text-emerald-400' : 'text-amber-300 font-mono-data text-[11px]'}>
                {eng.configured ? 'Connected' : `Missing: ${eng.missingEnvVars.join(', ')}`}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Recent Webhook & Deployment Logs */}
      <section className="bg-[#111419] border border-white/[0.08] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Webhook &amp; API Error Logs</h2>
          <span className="font-mono-data text-[11px] text-[#8B95A5]">
            {logs.length} recent {logs.length === 1 ? 'event' : 'events'}
          </span>
        </div>
        {logs.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-[#8B95A5]">
            No API errors or webhook events recorded yet. Events appear here automatically when Tripo tasks or webhooks run.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] text-xs max-h-72 overflow-y-auto">
            {logs.map((entry) => (
              <div key={entry.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono-data uppercase text-[10px] ${
                        entry.level === 'error'
                          ? 'text-red-400'
                          : entry.level === 'warning'
                            ? 'text-amber-300'
                            : 'text-[#60a5fa]'
                      }`}
                    >
                      {entry.level}
                    </span>
                    <span className="text-[#667085]">·</span>
                    <span className="font-mono-data text-[11px] text-[#8B95A5]">{entry.source}</span>
                  </div>
                  <p className="text-white">{entry.message}</p>
                  {entry.detail && (
                    <p className="text-[11px] text-[#8B95A5] truncate">{entry.detail}</p>
                  )}
                </div>
                <span className="font-mono-data text-[11px] text-[#667085] whitespace-nowrap shrink-0">
                  {new Date(entry.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Environment Variables Table */}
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
