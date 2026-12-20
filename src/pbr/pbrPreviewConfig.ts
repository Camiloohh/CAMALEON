/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { Layer } from '../types/editor';

export type PbrPreviewMeshType = 'sphere' | 'cube' | 'cylinder' | 'plane' | 'torus';
export type PbrPreviewLightingPreset = 'studio' | 'warm-sunset' | 'cool-overcast' | 'dramatic-rim';

export type PbrPreviewSlotKey =
  | 'albedo'
  | 'normal'
  | 'roughness'
  | 'ao'
  | 'height'
  | 'metallic';

export interface PbrPreviewParams {
  mesh: PbrPreviewMeshType;
  lighting: PbrPreviewLightingPreset;
  uvScale: number;
  roughnessScale: number;
  metalness: number;
  displacementScale: number;
  normalScale: number;
  normalConvention: 'opengl' | 'directx';
  autoSync: boolean;
}

export interface PbrPreviewLightingRig {
  id: PbrPreviewLightingPreset;
  label: string;
  backgroundHex: string;
  fogHex: string;
  envIntensity: number;
  exposure: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  keyColorHex: string;
  keyIntensity: number;
  keyPosition: [number, number, number];
  rimColorHex: string;
  rimIntensity: number;
  rimPosition: [number, number, number];
}

export const DEFAULT_PBR_PREVIEW_PARAMS: PbrPreviewParams = {
  mesh: 'sphere',
  lighting: 'studio',
  uvScale: 1,
  roughnessScale: 0.72,
  metalness: 0.12,
  displacementScale: 0.08,
  normalScale: 1.0,
  normalConvention: 'opengl',
  autoSync: true,
};

export const PBR_MESH_OPTIONS: ReadonlyArray<{ id: PbrPreviewMeshType; label: string }> = [
  { id: 'sphere', label: 'Esfera' },
  { id: 'cube', label: 'Cubo' },
  { id: 'cylinder', label: 'Cilindro' },
  { id: 'plane', label: 'Plano' },
  { id: 'torus', label: 'Toroide' },
];

export const PBR_LIGHTING_RIGS: Record<PbrPreviewLightingPreset, PbrPreviewLightingRig> = {
  studio: {
    id: 'studio',
    label: 'Estudio',
    backgroundHex: '#191d23',
    fogHex: '#191d23',
    envIntensity: 1.0,
    exposure: 1.05,
    hemiSkyHex: '#d9e6f6',
    hemiGroundHex: '#353942',
    hemiIntensity: 0.65,
    keyColorHex: '#fff3de',
    keyIntensity: 2.35,
    keyPosition: [4.2, 5.4, 4.0],
    rimColorHex: '#9ac6ff',
    rimIntensity: 0.85,
    rimPosition: [-4.0, 2.8, -3.5],
  },
  'warm-sunset': {
    id: 'warm-sunset',
    label: 'Cálido',
    backgroundHex: '#211916',
    fogHex: '#211916',
    envIntensity: 0.85,
    exposure: 1.08,
    hemiSkyHex: '#ffd1a8',
    hemiGroundHex: '#3a2926',
    hemiIntensity: 0.58,
    keyColorHex: '#ffb578',
    keyIntensity: 2.85,
    keyPosition: [5.5, 2.8, 3.2],
    rimColorHex: '#7fa8e8',
    rimIntensity: 0.72,
    rimPosition: [-4.2, 3.2, -3.0],
  },
  'cool-overcast': {
    id: 'cool-overcast',
    label: 'Nublado',
    backgroundHex: '#1a2028',
    fogHex: '#1a2028',
    envIntensity: 1.18,
    exposure: 1.02,
    hemiSkyHex: '#cce0f5',
    hemiGroundHex: '#2f3842',
    hemiIntensity: 0.95,
    keyColorHex: '#e6f0ff',
    keyIntensity: 1.65,
    keyPosition: [2.8, 6.2, 3.0],
    rimColorHex: '#9cd6d0',
    rimIntensity: 0.62,
    rimPosition: [-3.8, 2.5, -3.2],
  },
  'dramatic-rim': {
    id: 'dramatic-rim',
    label: 'Dramático',
    backgroundHex: '#101318',
    fogHex: '#101318',
    envIntensity: 0.52,
    exposure: 1.15,
    hemiSkyHex: '#6c85ad',
    hemiGroundHex: '#1a1b20',
    hemiIntensity: 0.36,
    keyColorHex: '#ffe2be',
    keyIntensity: 2.95,
    keyPosition: [4.6, 4.0, 2.4],
    rimColorHex: '#84d85b',
    rimIntensity: 1.45,
    rimPosition: [-4.5, 2.2, -3.6],
  },
};

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function clampPbrPreviewParams(
  input: Partial<PbrPreviewParams>,
  base: PbrPreviewParams = DEFAULT_PBR_PREVIEW_PARAMS
): PbrPreviewParams {
  const validMesh: PbrPreviewMeshType = PBR_MESH_OPTIONS.some(m => m.id === input.mesh)
    ? (input.mesh as PbrPreviewMeshType)
    : base.mesh;
  const validLighting: PbrPreviewLightingPreset =
    input.lighting && input.lighting in PBR_LIGHTING_RIGS
      ? input.lighting
      : base.lighting;

  return {
    mesh: validMesh,
    lighting: validLighting,
    uvScale: clampFinite(input.uvScale ?? base.uvScale, 0.5, 8, base.uvScale),
    roughnessScale: clampFinite(input.roughnessScale ?? base.roughnessScale, 0.04, 1, base.roughnessScale),
    metalness: clampFinite(input.metalness ?? base.metalness, 0, 1, base.metalness),
    displacementScale: clampFinite(input.displacementScale ?? base.displacementScale, 0, 0.35, base.displacementScale),
    normalScale: clampFinite(input.normalScale ?? base.normalScale, 0, 3, base.normalScale),
    normalConvention:
      input.normalConvention === 'directx'
        ? 'directx'
        : input.normalConvention === 'opengl'
          ? 'opengl'
          : base.normalConvention,
    autoSync: typeof input.autoSync === 'boolean' ? input.autoSync : base.autoSync,
  };
}

export type PbrLayerSlotMap = Record<PbrPreviewSlotKey, string | null>;

/**
 * Automatically maps document layers to 3D PBR material slots using
 * technicalMapMeta roles first, then layer naming conventions, and finally
 * the active visible non-technical layer as albedo fallback.
 */
export function resolvePbrLayerSlots(
  layers: ReadonlyArray<Pick<Layer, 'id' | 'name' | 'type' | 'visible' | 'technicalMapMeta'>>,
  activeLayerId?: string | null
): PbrLayerSlotMap {
  const slots: PbrLayerSlotMap = {
    albedo: null,
    normal: null,
    roughness: null,
    ao: null,
    height: null,
    metallic: null,
  };

  const usable = layers.filter(l => l.type !== 'group' && l.type !== 'empty');

  // 1. Explicit technical metadata roles
  for (const layer of usable) {
    const role = layer.technicalMapMeta?.role;
    if (role === 'normal' && !slots.normal) slots.normal = layer.id;
    else if (role === 'roughness' && !slots.roughness) slots.roughness = layer.id;
    else if (role === 'ao' && !slots.ao) slots.ao = layer.id;
    else if (role === 'height' && !slots.height) slots.height = layer.id;
  }

  // 2. Naming heuristics for technical maps and explicit albedo layers
  for (const layer of usable) {
    const lower = layer.name.toLowerCase();
    if (!slots.normal && (lower.includes('normal') || lower.includes('_nrm'))) {
      slots.normal = layer.id;
    }
    if (!slots.height && (lower.includes('height') || lower.includes('altura') || lower.includes('disp'))) {
      slots.height = layer.id;
    }
    if (!slots.roughness && (lower.includes('rough') || lower.includes('rugos') || lower.includes('gloss'))) {
      slots.roughness = layer.id;
    }
    if (!slots.ao && (lower.includes('ambient occlusion') || lower.includes('oclusi') || /\bao\b/.test(lower))) {
      slots.ao = layer.id;
    }
    if (!slots.metallic && (lower.includes('metal'))) {
      slots.metallic = layer.id;
    }
    if (!slots.albedo && (lower.includes('albedo') || lower.includes('base color') || lower.includes('basecolor') || lower.includes('diffuse'))) {
      slots.albedo = layer.id;
    }
  }

  // 3. Fallback albedo: active layer if visible & non-technical, else first visible non-technical layer
  const isTechLayer = (layer: Pick<Layer, 'id' | 'technicalMapMeta'>) =>
    Boolean(layer.technicalMapMeta?.isNonColorData) ||
    layer.id === slots.normal ||
    layer.id === slots.roughness ||
    layer.id === slots.ao ||
    layer.id === slots.height ||
    layer.id === slots.metallic;

  if (!slots.albedo && activeLayerId) {
    const active = usable.find(l => l.id === activeLayerId && l.visible && !isTechLayer(l));
    if (active) slots.albedo = active.id;
  }
  if (!slots.albedo) {
    const firstColor = usable.find(l => l.visible && !isTechLayer(l));
    if (firstColor) slots.albedo = firstColor.id;
  }

  return slots;
}
