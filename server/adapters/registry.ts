import type { EngineId, EngineStatusInfo } from '../../src/shared/types.ts';
import { custom3dAdapter } from './custom.ts';
import { hunyuan3dAdapter } from './hunyuan3d.ts';
import { tripoAdapter } from './tripo.ts';
import type { ThreeDEngineAdapter } from './types.ts';

const ADAPTERS: Record<EngineId, ThreeDEngineAdapter> = {
  hunyuan3d: hunyuan3dAdapter,
  tripo: tripoAdapter,
  custom: custom3dAdapter,
};

export function getAdapter(id: EngineId): ThreeDEngineAdapter | null {
  return ADAPTERS[id] || null;
}

export function listEngineStatuses(): EngineStatusInfo[] {
  return Object.values(ADAPTERS).map((adapter) => ({
    id: adapter.id,
    name: adapter.name,
    description: adapter.description,
    configured: adapter.isConfigured(),
    supportsMultiView: adapter.supportsMultiView,
    supportedFormats: adapter.supportedFormats,
    requiredEnvVars: adapter.requiredEnvVars,
    missingEnvVars: adapter.getMissingEnvVars(),
    docsUrl: adapter.docsUrl,
  }));
}

function isBlockedHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower === '0.0.0.0') {
    return true;
  }
  if (lower === '169.254.169.254' || lower.endsWith('.internal')) {
    return true;
  }
  if (/^10\./.test(lower) || /^192\.168\./.test(lower) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower)) {
    return true;
  }
  return false;
}

export async function downloadModelSafely(
  assetUrl: string,
  allowedOrigins: string[]
): Promise<Buffer> {
  const parsed = new URL(assetUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Blocked unsupported model asset protocol.');
  }

  const originAllowed = allowedOrigins.includes(parsed.origin);
  if (!originAllowed) {
    // Allow HTTPS downloads from known Tripo CDN hosts when tripo is used
    const isKnownCdn =
      parsed.protocol === 'https:' &&
      /(?:^|\.)tripo3d\.ai$|(?:^|\.)tripo-data\.rg1\.data\.tripo3d\.com$|(?:^|\.)amazonaws\.com$|(?:^|\.)cloudfront\.net$/i.test(
        parsed.hostname
      );
    if (!isKnownCdn || isBlockedHostname(parsed.hostname)) {
      throw new Error(`Model download host "${parsed.hostname}" is not permitted by allowlist.`);
    }
  } else if (parsed.hostname === '169.254.169.254') {
    throw new Error('Blocked metadata host.');
  }

  const res = await fetch(parsed.toString(), { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`Failed to fetch generated 3D model (${res.status}).`);
  }
  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.length > 100 * 1024 * 1024) {
    throw new Error('Generated 3D model exceeds 100 MB safety limit.');
  }
  return buffer;
}
