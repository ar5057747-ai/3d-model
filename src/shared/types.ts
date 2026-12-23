export type EngineId = 'tripo' | 'hunyuan3d' | 'custom';

export type QualityPreset = 'draft' | 'standard' | 'production' | 'cinematic';

export type ProjectStatus =
  | 'draft'
  | 'analyzed'
  | 'queued'
  | 'generating'
  | 'completed'
  | 'failed';

export type ReferenceSlot = 'front' | 'side' | 'back' | 'detail';

export interface ReferenceImageMeta {
  id: string;
  slot: ReferenceSlot;
  filename: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  url: string;
  uploadedAt: string;
}

export interface ClothingItemAnalysis {
  name: string;
  layer: string;
  materialType: string;
  primaryColorHex: string;
  roughnessEstimate: number;
  metalnessEstimate: number;
  silhouetteNotes: string;
}

export interface AccessoryAnalysis {
  name: string;
  placement: string;
  materialType: string;
  colorHex: string;
  geometryHint: string;
}

export interface CharacterAnalysis {
  summary: string;
  archetype: string;
  estimatedHeightCm: number;
  faceStructure: {
    shape: string;
    jawline: string;
    cheekbones: string;
    eyes: string;
    nose: string;
    brow: string;
    skinToneHex: string;
    expression: string;
  };
  bodyProportions: {
    build: 'slender' | 'athletic' | 'balanced' | 'heavy' | 'heroic';
    shoulderRatio: number;
    torsoRatio: number;
    limbLength: number;
    headToBodyRatio: number;
    poseDetected: string;
  };
  hair: {
    style: 'short' | 'bob' | 'long' | 'ponytail' | 'slick' | 'armored_helm' | 'bald';
    length: string;
    volume: number;
    colorHex: string;
    flowNotes: string;
  };
  clothing: ClothingItemAnalysis[];
  accessories: AccessoryAnalysis[];
  colorPalette: {
    primaryHex: string;
    secondaryHex: string;
    accentHex: string;
    metalHex: string;
  };
  recommendedRig: {
    preset: string;
    boneCountTarget: number;
    extraBones: string[];
  };
  topologyPlan: {
    recommendedPolyCount: number;
    uvAtlasSize: string;
    materialZones: string[];
    symmetryAxis: string;
  };
  generationPrompt: string;
  analyzedAt: string;
}

export interface GenerationSettings {
  engine: EngineId;
  quality: QualityPreset;
  targetPolyCount: number;
  textureResolution: '1024' | '2048' | '4096';
  enablePbr: boolean;
  symmetry: boolean;
  autoRigHint: boolean;
  pose: 't-pose' | 'a-pose';
}

export interface RefinementSettings {
  heightScale: number;
  buildWidth: number;
  shoulderScale: number;
  headScale: number;
  hairVolume: number;
  skinColor: string;
  skinRoughness: number;
  hairColor: string;
  hairRoughness: number;
  primaryColor: string;
  primaryRoughness: number;
  primaryMetalness: number;
  secondaryColor: string;
  secondaryRoughness: number;
  secondaryMetalness: number;
  accentColor: string;
  metalColor: string;
  metalRoughness: number;
  metalMetalness: number;
  clearcoat: number;
  hairStyle: 'short' | 'bob' | 'long' | 'ponytail' | 'slick' | 'armored_helm' | 'bald';
  hasCape: boolean;
  hasPauldrons: boolean;
  hasVisor: boolean;
  hasBeltPack: boolean;
}

export interface GenerationJob {
  id: string;
  projectId: string;
  engine: EngineId;
  mode?: 'image-to-3d' | 'text-to-3d';
  externalJobId?: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  stage: string;
  error?: string;
  missingEnvVars?: string[];
  modelUrl?: string;
  modelFormat?: 'glb' | 'gltf' | 'obj' | 'fbx';
  webhookReceivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CharacterProject {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  references: ReferenceImageMeta[];
  analysis: CharacterAnalysis | null;
  settings: GenerationSettings;
  refinement: RefinementSettings;
  activeJobId?: string;
  jobs: GenerationJob[];
  modelUrl?: string;
  modelFormat?: 'glb' | 'gltf' | 'obj' | 'fbx';
  modelSource?: 'engine' | 'blockout' | 'uploaded';
  presetId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EngineStatusInfo {
  id: EngineId;
  name: string;
  description: string;
  configured: boolean;
  supportsMultiView: boolean;
  supportedFormats: string[];
  requiredEnvVars: string[];
  missingEnvVars: string[];
  docsUrl: string;
}

export interface ApiHealthResponse {
  status: 'ok';
  service: string;
  geminiConfigured: boolean;
  tripoConfigured: boolean;
  webhookConfigured: boolean;
  storageMode: 'local' | 's3-configured';
  enginesConfiguredCount: number;
  uptimeSeconds: number;
  timestamp: string;
}

export interface DeploymentLogEntry {
  id: string;
  level: 'info' | 'warning' | 'error';
  source: 'api' | 'webhook' | 'engine' | 'storage' | 'config';
  message: string;
  detail?: string;
  timestamp: string;
}

export interface DeploymentStatusResponse {
  backend: {
    status: 'online';
    environment: string;
    nodeVersion: string;
    storageMode: 'local' | 's3-configured';
    publicUrl: string | null;
    publicUrlSource: 'env' | 'proxy' | 'unconfigured';
    corsOriginsConfigured: boolean;
    uptimeSeconds: number;
  };
  frontend: {
    productionUrl: string | null;
    productionUrlSource: 'env' | 'origin' | 'unconfigured';
  };
  apis: {
    geminiConfigured: boolean;
    tripoConfigured: boolean;
    hunyuanConfigured: boolean;
    customEngineConfigured: boolean;
    engines: EngineStatusInfo[];
  };
  webhook: {
    path: string;
    endpointUrl: string | null;
    isPublicHttps: boolean;
    signatureVerificationEnabled: boolean;
    status: 'ready' | 'missing_secret' | 'missing_public_url';
    eventsReceived: number;
    lastEventAt: string | null;
    lastEventStatus: string | null;
  };
  logs: DeploymentLogEntry[];
  checkedAt: string;
}

export const DEFAULT_GENERATION_SETTINGS: GenerationSettings = {
  engine: 'hunyuan3d',
  quality: 'production',
  targetPolyCount: 65000,
  textureResolution: '2048',
  enablePbr: true,
  symmetry: true,
  autoRigHint: true,
  pose: 'a-pose',
};

export const DEFAULT_REFINEMENT_SETTINGS: RefinementSettings = {
  heightScale: 1.0,
  buildWidth: 1.0,
  shoulderScale: 1.04,
  headScale: 1.0,
  hairVolume: 1.0,
  skinColor: '#c99c80',
  skinRoughness: 0.62,
  hairColor: '#1f2329',
  hairRoughness: 0.56,
  primaryColor: '#1c222b',
  primaryRoughness: 0.52,
  primaryMetalness: 0.25,
  secondaryColor: '#2d3644',
  secondaryRoughness: 0.72,
  secondaryMetalness: 0.08,
  accentColor: '#2b7fff',
  metalColor: '#8d99a8',
  metalRoughness: 0.26,
  metalMetalness: 0.88,
  clearcoat: 0.2,
  hairStyle: 'slick',
  hasCape: false,
  hasPauldrons: true,
  hasVisor: false,
  hasBeltPack: true,
};
