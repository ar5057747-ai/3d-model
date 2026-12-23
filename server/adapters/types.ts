import type { EngineId, GenerationSettings } from '../../src/shared/types.ts';

export interface EngineImagePayload {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  base64: string;
  slot: string;
}

export interface EngineSubmitInput {
  projectId: string;
  prompt: string;
  images: EngineImagePayload[];
  settings: GenerationSettings;
}

export interface EngineSubmitResult {
  externalJobId: string;
  status: 'queued' | 'running';
  stage: string;
}

export interface EnginePollResult {
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  stage: string;
  assetUrl?: string;
  assetFormat?: 'glb' | 'gltf' | 'obj' | 'fbx';
  error?: string;
}

export interface ThreeDEngineAdapter {
  id: EngineId;
  name: string;
  description: string;
  supportsMultiView: boolean;
  supportedFormats: string[];
  requiredEnvVars: string[];
  docsUrl: string;
  isConfigured(): boolean;
  getMissingEnvVars(): string[];
  getAllowedAssetOrigins(): string[];
  submitJob(input: EngineSubmitInput): Promise<EngineSubmitResult>;
  pollJob(externalJobId: string): Promise<EnginePollResult>;
}
