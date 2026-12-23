import type {
  EnginePollResult,
  EngineSubmitInput,
  EngineSubmitResult,
  ThreeDEngineAdapter,
} from './types.ts';

function getHunyuanUrl(): string {
  return (process.env.HUNYUAN3D_API_URL || '').trim().replace(/\/$/, '');
}

function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const key = process.env.HUNYUAN3D_API_KEY?.trim();
  if (key) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

export const hunyuan3dAdapter: ThreeDEngineAdapter = {
  id: 'hunyuan3d',
  name: 'Hunyuan3D',
  description: 'Self-hosted or cloud Tencent Hunyuan3D-2 API endpoint for high-detail character meshes.',
  supportsMultiView: true,
  supportedFormats: ['glb', 'obj'],
  requiredEnvVars: ['HUNYUAN3D_API_URL'],
  docsUrl: 'https://github.com/Tencent/Hunyuan3D-2',

  isConfigured() {
    return Boolean(getHunyuanUrl());
  },

  getMissingEnvVars() {
    return getHunyuanUrl() ? [] : ['HUNYUAN3D_API_URL'];
  },

  getAllowedAssetOrigins() {
    const url = getHunyuanUrl();
    if (!url) return [];
    try {
      return [new URL(url).origin];
    } catch {
      return [];
    }
  },

  async submitJob(input: EngineSubmitInput): Promise<EngineSubmitResult> {
    const baseUrl = getHunyuanUrl();
    if (!baseUrl) {
      throw new Error('Hunyuan3D integration requires HUNYUAN3D_API_URL on the backend server.');
    }

    const res = await fetch(`${baseUrl}/generate`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        image: input.images[0]?.base64,
        images: input.images.map((i) => ({ slot: i.slot, mime_type: i.mimeType, data: i.base64 })),
        prompt: input.prompt,
        texture: input.settings.enablePbr,
        face_count: input.settings.targetPolyCount,
        octree_resolution:
          input.settings.quality === 'cinematic'
            ? 512
            : input.settings.quality === 'production'
              ? 384
              : 256,
        seed: 42,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Hunyuan3D request failed (${res.status}): ${text.slice(0, 240)}`);
    }

    const json = (await res.json()) as {
      job_id?: string;
      task_id?: string;
      uid?: string;
      id?: string;
    };
    const jobId = json.job_id || json.task_id || json.uid || json.id;
    if (!jobId) {
      throw new Error(
        'Hunyuan3D endpoint responded without a job_id/task_id. Ensure your API implements POST /generate and GET /status/:id.'
      );
    }

    return {
      externalJobId: jobId,
      status: 'queued',
      stage: 'Submitted to Hunyuan3D worker',
    };
  },

  async pollJob(externalJobId: string): Promise<EnginePollResult> {
    const baseUrl = getHunyuanUrl();
    if (!baseUrl) {
      return {
        status: 'failed',
        progress: 0,
        stage: 'Configuration missing',
        error: 'HUNYUAN3D_API_URL is not configured.',
      };
    }

    const res = await fetch(`${baseUrl}/status/${encodeURIComponent(externalJobId)}`, {
      headers: getAuthHeaders(),
    });

    if (!res.ok) {
      const text = await res.text();
      return {
        status: 'failed',
        progress: 0,
        stage: 'Polling error',
        error: `Hunyuan3D status check failed (${res.status}): ${text.slice(0, 200)}`,
      };
    }

    const json = (await res.json()) as {
      status?: string;
      progress?: number;
      stage?: string;
      model_url?: string;
      glb_url?: string;
      error?: string;
    };

    const rawStatus = (json.status || 'running').toLowerCase();
    const assetUrl = json.model_url || json.glb_url;
    const resolvedAssetUrl =
      assetUrl && assetUrl.startsWith('/') ? `${baseUrl}${assetUrl}` : assetUrl;

    if (rawStatus === 'completed' || rawStatus === 'succeeded' || rawStatus === 'success') {
      return {
        status: 'completed',
        progress: 100,
        stage: 'Hunyuan3D mesh complete',
        assetUrl: resolvedAssetUrl,
        assetFormat: 'glb',
      };
    }
    if (rawStatus === 'failed' || rawStatus === 'error') {
      return {
        status: 'failed',
        progress: json.progress || 0,
        stage: 'Generation failed',
        error: json.error || 'Hunyuan3D reported a generation failure.',
      };
    }
    return {
      status: rawStatus === 'queued' ? 'queued' : 'running',
      progress: typeof json.progress === 'number' ? json.progress : 40,
      stage: json.stage || 'Running shape & texture synthesis',
    };
  },
};
