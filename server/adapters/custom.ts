import type {
  EnginePollResult,
  EngineSubmitInput,
  EngineSubmitResult,
  ThreeDEngineAdapter,
} from './types.ts';

function getCustomBaseUrl(): string {
  return (process.env.CUSTOM_3D_API_URL || '').trim().replace(/\/$/, '');
}

function getCustomHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = process.env.CUSTOM_3D_API_KEY?.trim();
  const headerName = process.env.CUSTOM_3D_AUTH_HEADER?.trim() || 'Authorization';
  if (key) {
    headers[headerName] =
      headerName.toLowerCase() === 'authorization' && !key.startsWith('Bearer ')
        ? `Bearer ${key}`
        : key;
  }
  return headers;
}

export const custom3dAdapter: ThreeDEngineAdapter = {
  id: 'custom',
  name: process.env.CUSTOM_3D_ENGINE_NAME?.trim() || 'Custom 3D Engine',
  description: 'Connect any compatible REST image-to-3D backend (Meshy, Rodin, Trellis, InstantMesh).',
  supportsMultiView: true,
  supportedFormats: ['glb', 'gltf', 'obj'],
  requiredEnvVars: ['CUSTOM_3D_API_URL'],
  docsUrl: 'https://github.com/',

  isConfigured() {
    return Boolean(getCustomBaseUrl());
  },

  getMissingEnvVars() {
    return getCustomBaseUrl() ? [] : ['CUSTOM_3D_API_URL'];
  },

  getAllowedAssetOrigins() {
    const url = getCustomBaseUrl();
    if (!url) return [];
    try {
      return [new URL(url).origin];
    } catch {
      return [];
    }
  },

  async submitJob(input: EngineSubmitInput): Promise<EngineSubmitResult> {
    const baseUrl = getCustomBaseUrl();
    if (!baseUrl) {
      throw new Error('Custom 3D adapter requires CUSTOM_3D_API_URL on the backend server.');
    }

    const res = await fetch(`${baseUrl}/jobs`, {
      method: 'POST',
      headers: getCustomHeaders(),
      body: JSON.stringify({
        projectId: input.projectId,
        prompt: input.prompt,
        images: input.images.map((i) => ({
          slot: i.slot,
          mimeType: i.mimeType,
          dataUrl: `data:${i.mimeType};base64,${i.base64}`,
        })),
        settings: input.settings,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Custom 3D engine request failed (${res.status}): ${text.slice(0, 240)}`);
    }

    const json = (await res.json()) as { id?: string; jobId?: string; job_id?: string };
    const id = json.id || json.jobId || json.job_id;
    if (!id) {
      throw new Error('Custom 3D engine did not return a job identifier.');
    }

    return {
      externalJobId: id,
      status: 'queued',
      stage: 'Submitted to custom 3D backend',
    };
  },

  async pollJob(externalJobId: string): Promise<EnginePollResult> {
    const baseUrl = getCustomBaseUrl();
    if (!baseUrl) {
      return {
        status: 'failed',
        progress: 0,
        stage: 'Configuration missing',
        error: 'CUSTOM_3D_API_URL is not configured.',
      };
    }

    const res = await fetch(`${baseUrl}/jobs/${encodeURIComponent(externalJobId)}`, {
      headers: getCustomHeaders(),
    });

    if (!res.ok) {
      const text = await res.text();
      return {
        status: 'failed',
        progress: 0,
        stage: 'Polling error',
        error: `Custom 3D engine check failed (${res.status}): ${text.slice(0, 200)}`,
      };
    }

    const json = (await res.json()) as {
      status?: string;
      progress?: number;
      stage?: string;
      modelUrl?: string;
      model_url?: string;
      format?: 'glb' | 'gltf' | 'obj' | 'fbx';
      error?: string;
    };

    const status = (json.status || 'running').toLowerCase();
    const assetUrl = json.modelUrl || json.model_url;
    if (status === 'completed' || status === 'succeeded' || status === 'success') {
      return {
        status: 'completed',
        progress: 100,
        stage: 'Model asset ready',
        assetUrl,
        assetFormat: json.format || 'glb',
      };
    }
    if (status === 'failed' || status === 'error') {
      return {
        status: 'failed',
        progress: json.progress || 0,
        stage: 'Generation failed',
        error: json.error || 'Custom 3D engine reported an error.',
      };
    }
    return {
      status: status === 'queued' ? 'queued' : 'running',
      progress: typeof json.progress === 'number' ? json.progress : 35,
      stage: json.stage || 'Processing 3D geometry',
    };
  },
};
