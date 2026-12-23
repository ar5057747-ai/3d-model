import type {
  ApiHealthResponse,
  CharacterAnalysis,
  CharacterProject,
  EngineId,
  EngineStatusInfo,
  GenerationJob,
  GenerationSettings,
  ReferenceSlot,
} from '../shared/types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

export function getApiBaseUrl(): string {
  return API_BASE;
}

export function resolveApiAssetUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('blob:') || url.startsWith('data:image/')) return url;
  if (url.startsWith('/api/')) return `${API_BASE}${url}`;
  if (url.startsWith('/src/assets/')) {
    return import.meta.env.BASE_URL && import.meta.env.BASE_URL !== './' && import.meta.env.BASE_URL !== '/'
      ? `${import.meta.env.BASE_URL.replace(/\/$/, '')}${url}`
      : url;
  }
  return url;
}

async function apiRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON response (for example when hosted statically on GitHub Pages without backend URL)
  }
  if (!res.ok) {
    const errPayload = data as { error?: string; missingEnvVars?: string[]; project?: CharacterProject; job?: GenerationJob } | null;
    const error = new Error(
      errPayload?.error ||
        `Backend API unavailable (${res.status}). Configure VITE_API_BASE_URL when serving from static hosting.`
    ) as Error & {
      status?: number;
      missingEnvVars?: string[];
      project?: CharacterProject;
      job?: GenerationJob;
    };
    error.status = res.status;
    error.missingEnvVars = errPayload?.missingEnvVars;
    error.project = errPayload?.project;
    error.job = errPayload?.job;
    throw error;
  }
  return data as T;
}

export async function fetchHealth(): Promise<ApiHealthResponse> {
  return apiRequest<ApiHealthResponse>('/api/health');
}

export async function fetchEngines(): Promise<{
  geminiConfigured: boolean;
  engines: EngineStatusInfo[];
}> {
  return apiRequest<{ geminiConfigured: boolean; engines: EngineStatusInfo[] }>('/api/engines');
}

export async function fetchProjects(): Promise<CharacterProject[]> {
  const res = await apiRequest<{ projects: CharacterProject[] }>('/api/projects');
  return res.projects;
}

export async function saveProject(project: Partial<CharacterProject>): Promise<CharacterProject> {
  const res = await apiRequest<{ project: CharacterProject }>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(project),
  });
  return res.project;
}

export async function updateProject(
  id: string,
  patch: Partial<CharacterProject>
): Promise<CharacterProject> {
  const res = await apiRequest<{ project: CharacterProject }>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return res.project;
}

export async function deleteProject(id: string): Promise<void> {
  await apiRequest<{ deleted: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export interface AnalyzeRequestImage {
  slot: ReferenceSlot;
  name: string;
  dataUrl?: string;
  presetUrl?: string;
}

export async function analyzeCharacter(payload: {
  projectId?: string;
  name: string;
  description: string;
  settings: GenerationSettings;
  images: AnalyzeRequestImage[];
}): Promise<{ project: CharacterProject; analysis: CharacterAnalysis }> {
  return apiRequest<{ project: CharacterProject; analysis: CharacterAnalysis }>('/api/analyze', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function submitGenerationJob(payload: {
  projectId: string;
  engine: EngineId;
  prompt?: string;
  settings: GenerationSettings;
}): Promise<{ job: GenerationJob; project: CharacterProject }> {
  return apiRequest<{ job: GenerationJob; project: CharacterProject }>('/api/jobs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function pollGenerationJob(
  projectId: string,
  jobId: string
): Promise<{ job: GenerationJob; project: CharacterProject }> {
  return apiRequest<{ job: GenerationJob; project: CharacterProject }>(
    `/api/jobs/${encodeURIComponent(projectId)}/${encodeURIComponent(jobId)}`
  );
}

export async function submitTextTo3DJob(payload: {
  name: string;
  prompt: string;
  settings: GenerationSettings;
}): Promise<{ job: GenerationJob; project: CharacterProject }> {
  return apiRequest<{ job: GenerationJob; project: CharacterProject }>('/api/jobs/text-to-3d', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function fetchDeploymentStatus(): Promise<import('../shared/types').DeploymentStatusResponse> {
  return apiRequest<import('../shared/types').DeploymentStatusResponse>('/api/deployment/status');
}

export function getModelDownloadUrl(projectId: string): string {
  return `${API_BASE}/api/projects/${encodeURIComponent(projectId)}/download`;
}

