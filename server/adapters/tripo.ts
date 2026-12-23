import type {
  EnginePollResult,
  EngineSubmitInput,
  EngineSubmitResult,
  ThreeDEngineAdapter,
} from './types.ts';

function getTripoBaseUrl(): string {
  return (process.env.TRIPO_API_BASE_URL || 'https://api.tripo3d.ai/v2/openapi').replace(/\/$/, '');
}

export const tripoAdapter: ThreeDEngineAdapter = {
  id: 'tripo',
  name: 'Tripo3D',
  description: 'Commercial image-to-3D and multiview PBR character generation via Tripo OpenAPI v2.',
  supportsMultiView: true,
  supportedFormats: ['glb', 'fbx'],
  requiredEnvVars: ['TRIPO_API_KEY'],
  docsUrl: 'https://platform.tripo3d.ai/docs',

  isConfigured() {
    return Boolean(process.env.TRIPO_API_KEY?.trim());
  },

  getMissingEnvVars() {
    return process.env.TRIPO_API_KEY?.trim() ? [] : ['TRIPO_API_KEY'];
  },

  getAllowedAssetOrigins() {
    try {
      return [new URL(getTripoBaseUrl()).origin];
    } catch {
      return [];
    }
  },

  async submitJob(input: EngineSubmitInput): Promise<EngineSubmitResult> {
    const apiKey = process.env.TRIPO_API_KEY?.trim();
    if (!apiKey) {
      throw new Error('Tripo3D integration requires TRIPO_API_KEY on the backend server.');
    }
    const baseUrl = getTripoBaseUrl();
    const uploadedTokens: string[] = [];

    for (const img of input.images.slice(0, 4)) {
      const form = new FormData();
      const buffer = Buffer.from(img.base64, 'base64');
      const ext = img.mimeType === 'image/png' ? 'png' : img.mimeType === 'image/webp' ? 'webp' : 'jpg';
      form.append('file', new Blob([buffer], { type: img.mimeType }), `${img.slot}.${ext}`);

      const uploadRes = await fetch(`${baseUrl}/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
      });

      if (!uploadRes.ok) {
        const text = await uploadRes.text();
        throw new Error(`Tripo3D upload failed (${uploadRes.status}): ${text.slice(0, 240)}`);
      }
      const uploadJson = (await uploadRes.json()) as { data?: { image_token?: string } };
      const token = uploadJson.data?.image_token;
      if (!token) {
        throw new Error('Tripo3D upload succeeded without returning an image_token.');
      }
      uploadedTokens.push(token);
    }

    const isMulti = uploadedTokens.length > 1;
    const body = isMulti
      ? {
          type: 'multiview_to_model',
          model_version: 'v2.5-20250123',
          files: uploadedTokens.map((t) => ({ type: 'jpg', file_token: t })),
          pbr: input.settings.enablePbr,
          texture_quality: input.settings.textureResolution === '4096' ? 'detailed' : 'standard',
          face_limit: input.settings.targetPolyCount,
        }
      : {
          type: 'image_to_model',
          model_version: 'v2.5-20250123',
          file: {
            type:
              input.images[0].mimeType === 'image/png'
                ? 'png'
                : input.images[0].mimeType === 'image/webp'
                  ? 'webp'
                  : 'jpg',
            file_token: uploadedTokens[0],
          },
          pbr: input.settings.enablePbr,
          texture_quality: input.settings.textureResolution === '4096' ? 'detailed' : 'standard',
          face_limit: input.settings.targetPolyCount,
        };

    const res = await fetch(`${baseUrl}/task`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Tripo3D task submission failed (${res.status}): ${text.slice(0, 240)}`);
    }

    const json = (await res.json()) as { data?: { task_id?: string } };
    const taskId = json.data?.task_id;
    if (!taskId) {
      throw new Error('Tripo3D did not return a task_id.');
    }

    return {
      externalJobId: taskId,
      status: 'queued',
      stage: 'Queued on Tripo3D',
    };
  },

  async pollJob(externalJobId: string): Promise<EnginePollResult> {
    const apiKey = process.env.TRIPO_API_KEY?.trim();
    if (!apiKey) {
      return {
        status: 'failed',
        progress: 0,
        stage: 'Configuration missing',
        error: 'TRIPO_API_KEY is not configured.',
      };
    }

    const res = await fetch(`${getTripoBaseUrl()}/task/${encodeURIComponent(externalJobId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });

    if (!res.ok) {
      const text = await res.text();
      return {
        status: 'failed',
        progress: 0,
        stage: 'Polling error',
        error: `Tripo3D status check failed (${res.status}): ${text.slice(0, 200)}`,
      };
    }

    const json = (await res.json()) as {
      data?: {
        status?: string;
        progress?: number;
        output?: { pbr_model?: string; model?: string; base_model?: string };
      };
    };

    const status = json.data?.status || 'running';
    const progress = typeof json.data?.progress === 'number' ? json.data.progress : 25;

    if (status === 'success') {
      const assetUrl =
        json.data?.output?.pbr_model || json.data?.output?.model || json.data?.output?.base_model;
      return {
        status: 'completed',
        progress: 100,
        stage: 'Mesh & PBR textures ready',
        assetUrl,
        assetFormat: 'glb',
      };
    }
    if (status === 'failed' || status === 'cancelled' || status === 'unknown') {
      return {
        status: 'failed',
        progress,
        stage: `Tripo3D task ${status}`,
        error: `Tripo3D reported status: ${status}`,
      };
    }
    return {
      status: status === 'queued' ? 'queued' : 'running',
      progress,
      stage: status === 'queued' ? 'Waiting in Tripo3D queue' : 'Reconstructing textured 3D mesh',
    };
  },
};

export async function submitTripoTextTo3D(input: {
  prompt: string;
  pbr: boolean;
  textureResolution: '1024' | '2048' | '4096';
  targetPolyCount: number;
}): Promise<EngineSubmitResult> {
  const apiKey = process.env.TRIPO_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Tripo3D text-to-3D requires TRIPO_API_KEY on the backend server.');
  }
  const baseUrl = getTripoBaseUrl();
  const res = await fetch(`${baseUrl}/task`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      type: 'text_to_model',
      model_version: 'v2.5-20250123',
      prompt: input.prompt.slice(0, 1024),
      pbr: input.pbr,
      texture_quality: input.textureResolution === '4096' ? 'detailed' : 'standard',
      face_limit: input.targetPolyCount,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Tripo3D text-to-3D failed (${res.status}): ${text.slice(0, 240)}`);
  }

  const json = (await res.json()) as { data?: { task_id?: string } };
  const taskId = json.data?.task_id;
  if (!taskId) {
    throw new Error('Tripo3D text-to-3D did not return a task_id.');
  }

  return {
    externalJobId: taskId,
    status: 'queued',
    stage: 'Queued text-to-3D task on Tripo3D',
  };
}

