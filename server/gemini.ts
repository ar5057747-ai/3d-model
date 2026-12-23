import { GoogleGenAI } from '@google/genai';
import type { CharacterAnalysis } from '../src/shared/types.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function isGeminiConfigured(): boolean {
  return getGeminiClient() !== null;
}

const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    archetype: { type: 'string' },
    estimatedHeightCm: { type: 'number' },
    faceStructure: {
      type: 'object',
      properties: {
        shape: { type: 'string' },
        jawline: { type: 'string' },
        cheekbones: { type: 'string' },
        eyes: { type: 'string' },
        nose: { type: 'string' },
        brow: { type: 'string' },
        skinToneHex: { type: 'string' },
        expression: { type: 'string' },
      },
      required: ['shape', 'jawline', 'cheekbones', 'eyes', 'nose', 'brow', 'skinToneHex', 'expression'],
    },
    bodyProportions: {
      type: 'object',
      properties: {
        build: { type: 'string', enum: ['slender', 'athletic', 'balanced', 'heavy', 'heroic'] },
        shoulderRatio: { type: 'number' },
        torsoRatio: { type: 'number' },
        limbLength: { type: 'number' },
        headToBodyRatio: { type: 'number' },
        poseDetected: { type: 'string' },
      },
      required: ['build', 'shoulderRatio', 'torsoRatio', 'limbLength', 'headToBodyRatio', 'poseDetected'],
    },
    hair: {
      type: 'object',
      properties: {
        style: {
          type: 'string',
          enum: ['short', 'bob', 'long', 'ponytail', 'slick', 'armored_helm', 'bald'],
        },
        length: { type: 'string' },
        volume: { type: 'number' },
        colorHex: { type: 'string' },
        flowNotes: { type: 'string' },
      },
      required: ['style', 'length', 'volume', 'colorHex', 'flowNotes'],
    },
    clothing: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          layer: { type: 'string' },
          materialType: { type: 'string' },
          primaryColorHex: { type: 'string' },
          roughnessEstimate: { type: 'number' },
          metalnessEstimate: { type: 'number' },
          silhouetteNotes: { type: 'string' },
        },
        required: [
          'name',
          'layer',
          'materialType',
          'primaryColorHex',
          'roughnessEstimate',
          'metalnessEstimate',
          'silhouetteNotes',
        ],
      },
    },
    accessories: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          placement: { type: 'string' },
          materialType: { type: 'string' },
          colorHex: { type: 'string' },
          geometryHint: { type: 'string' },
        },
        required: ['name', 'placement', 'materialType', 'colorHex', 'geometryHint'],
      },
    },
    colorPalette: {
      type: 'object',
      properties: {
        primaryHex: { type: 'string' },
        secondaryHex: { type: 'string' },
        accentHex: { type: 'string' },
        metalHex: { type: 'string' },
      },
      required: ['primaryHex', 'secondaryHex', 'accentHex', 'metalHex'],
    },
    recommendedRig: {
      type: 'object',
      properties: {
        preset: { type: 'string' },
        boneCountTarget: { type: 'integer' },
        extraBones: { type: 'array', items: { type: 'string' } },
      },
      required: ['preset', 'boneCountTarget', 'extraBones'],
    },
    topologyPlan: {
      type: 'object',
      properties: {
        recommendedPolyCount: { type: 'integer' },
        uvAtlasSize: { type: 'string' },
        materialZones: { type: 'array', items: { type: 'string' } },
        symmetryAxis: { type: 'string' },
      },
      required: ['recommendedPolyCount', 'uvAtlasSize', 'materialZones', 'symmetryAxis'],
    },
    generationPrompt: { type: 'string' },
  },
  required: [
    'summary',
    'archetype',
    'estimatedHeightCm',
    'faceStructure',
    'bodyProportions',
    'hair',
    'clothing',
    'accessories',
    'colorPalette',
    'recommendedRig',
    'topologyPlan',
    'generationPrompt',
  ],
};

export interface ImageInputBlock {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  data: string;
  slot: string;
}

export async function analyzeCharacterImages(
  images: ImageInputBlock[],
  description: string,
  targetPolyCount: number
): Promise<CharacterAnalysis> {
  const ai = getGeminiClient();
  if (!ai) {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the backend server. Configure it in Settings > Secrets or your backend .env file.'
    ) as Error & { statusCode?: number };
    err.statusCode = 503;
    throw err;
  }

  const inputBlocks: Array<
    { type: 'image'; mime_type: string; data: string } | { type: 'text'; text: string }
  > = [];

  for (const img of images) {
    inputBlocks.push({
      type: 'image',
      mime_type: img.mimeType,
      data: img.data,
    });
  }

  const slotList = images.map((i, idx) => `Image ${idx + 1}: ${i.slot} view`).join(', ');
  inputBlocks.push({
    type: 'text',
    text: [
      `Analyze these character reference images (${slotList}) for AAA 3D character reconstruction.`,
      description.trim() ? `Artist notes: ${description.trim()}` : 'No extra artist notes provided.',
      `Target polygon budget: ${targetPolyCount} triangles.`,
      'Inspect face structure, body proportions, hair geometry, layered clothing with PBR roughness/metalness estimates (0.0-1.0), accessories, dominant hex colors, rigging bone targets, topology zones, and write a concise optimized image-to-3D generation prompt.',
      'Return valid hex colors like #1c222b. Keep shoulderRatio between 0.85 and 1.25, torsoRatio between 0.85 and 1.15, limbLength between 0.9 and 1.15, volume between 0.5 and 1.5, and headToBodyRatio between 6.5 and 8.5.',
    ].join('\n'),
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are a senior AAA 3D character technical artist and look-dev supervisor. Produce accurate, grounded anatomical, garment, hair, PBR material, and rigging analysis directly from the provided images. Never invent hidden details not supported by the images or artist notes.',
    input: inputBlocks,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: ANALYSIS_SCHEMA,
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty analysis payload.');
  }

  const parsed = JSON.parse(rawText) as Omit<CharacterAnalysis, 'analyzedAt'>;
  return {
    ...parsed,
    analyzedAt: new Date().toISOString(),
  };
}
