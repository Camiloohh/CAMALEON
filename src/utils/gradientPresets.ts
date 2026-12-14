import type { GradientLayerData, GradientPreset } from '../types/gradient';
import { cloneGradientData, createDefaultGradientData } from './gradientEngine';

const CUSTOM_GRADIENTS_KEY = 'camaleon_custom_gradient_presets_v1';

function makePresetData(
  partial: Partial<GradientLayerData> & {
    colorStops: GradientLayerData['colorStops'];
    opacityStops?: GradientLayerData['opacityStops'];
  }
): GradientLayerData {
  const base = createDefaultGradientData(1920, 1080);
  return {
    ...base,
    ...partial,
    colorStops: partial.colorStops.map(s => ({ ...s })),
    opacityStops: (partial.opacityStops ?? base.opacityStops).map(s => ({ ...s })),
  };
}

export const BUILTIN_GRADIENT_PRESETS: GradientPreset[] = [
  {
    id: 'preset_camaleon_emerald',
    name: 'Camaleón Lima',
    isBuiltin: true,
    category: 'Marca',
    data: makePresetData({
      shape: 'linear',
      interpolation: 'oklab',
      colorStops: [
        { id: 'c1', color: '#90de4d', position: 0, midpoint: 50 },
        { id: 'c2', color: '#0f172a', position: 100, midpoint: 50 },
      ],
    }),
  },
  {
    id: 'preset_bw_classic',
    name: 'Blanco y Negro',
    isBuiltin: true,
    category: 'Básicos',
    data: makePresetData({
      shape: 'linear',
      interpolation: 'rgb',
      colorStops: [
        { id: 'c1', color: '#ffffff', position: 0, midpoint: 50 },
        { id: 'c2', color: '#000000', position: 100, midpoint: 50 },
      ],
    }),
  },
  {
    id: 'preset_fg_transparent',
    name: 'Color a Transparente',
    isBuiltin: true,
    category: 'Básicos',
    data: makePresetData({
      shape: 'linear',
      interpolation: 'oklab',
      colorStops: [
        { id: 'c1', color: '#90de4d', position: 0, midpoint: 50 },
        { id: 'c2', color: '#90de4d', position: 100, midpoint: 50 },
      ],
      opacityStops: [
        { id: 'o1', opacity: 100, position: 0 },
        { id: 'o2', opacity: 0, position: 100 },
      ],
    }),
  },
  {
    id: 'preset_sunset_warm',
    name: 'Atardecer Cálido',
    isBuiltin: true,
    category: 'Atmósfera',
    data: makePresetData({
      shape: 'radial',
      interpolation: 'oklab',
      colorStops: [
        { id: 'c1', color: '#fde047', position: 0, midpoint: 45 },
        { id: 'c2', color: '#f97316', position: 50, midpoint: 55 },
        { id: 'c3', color: '#7e22ce', position: 100, midpoint: 50 },
      ],
    }),
  },
  {
    id: 'preset_ocean_abyss',
    name: 'Océano Profundo',
    isBuiltin: true,
    category: 'Atmósfera',
    data: makePresetData({
      shape: 'linear',
      interpolation: 'oklab',
      colorStops: [
        { id: 'c1', color: '#67e8f9', position: 0, midpoint: 50 },
        { id: 'c2', color: '#0284c7', position: 52, midpoint: 50 },
        { id: 'c3', color: '#082f49', position: 100, midpoint: 50 },
      ],
    }),
  },
  {
    id: 'preset_spectrum_angular',
    name: 'Espectro Completo',
    isBuiltin: true,
    category: 'Espectro',
    data: makePresetData({
      shape: 'angular',
      interpolation: 'oklab',
      colorStops: [
        { id: 'c1', color: '#ef4444', position: 0, midpoint: 50 },
        { id: 'c2', color: '#eab308', position: 20, midpoint: 50 },
        { id: 'c3', color: '#22c55e', position: 40, midpoint: 50 },
        { id: 'c4', color: '#06b6d4', position: 60, midpoint: 50 },
        { id: 'c5', color: '#6366f1', position: 80, midpoint: 50 },
        { id: 'c6', color: '#ef4444', position: 100, midpoint: 50 },
      ],
    }),
  },
  {
    id: 'preset_neon_banded',
    name: 'Retro Pop (Bandas)',
    isBuiltin: true,
    category: 'Bandas',
    data: makePresetData({
      shape: 'star',
      mode: 'bands',
      bandCount: 7,
      bandHardness: 100,
      clipToShape: true,
      starPoints: 5,
      starInnerRatio: 0.44,
      interpolation: 'oklab',
      colorStops: [
        { id: 'c1', color: '#fef08a', position: 0, midpoint: 50 },
        { id: 'c2', color: '#ec4899', position: 50, midpoint: 50 },
        { id: 'c3', color: '#3b82f6', position: 100, midpoint: 50 },
      ],
    }),
  },
  {
    id: 'preset_rose_heart',
    name: 'Rubí Escarlata',
    isBuiltin: true,
    category: 'Formas',
    data: makePresetData({
      shape: 'heart',
      clipToShape: true,
      interpolation: 'oklab',
      colorStops: [
        { id: 'c1', color: '#fbcfe8', position: 0, midpoint: 45 },
        { id: 'c2', color: '#f43f5e', position: 55, midpoint: 50 },
        { id: 'c3', color: '#881337', position: 100, midpoint: 50 },
      ],
    }),
  },
];

export function loadCustomGradientPresets(storage?: Pick<Storage, 'getItem'>): GradientPreset[] {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return [];
    const raw = store.getItem(CUSTOM_GRADIENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(p => p && typeof p.id === 'string' && typeof p.name === 'string' && p.data)
      .map(p => ({
        ...p,
        isBuiltin: false,
        data: cloneGradientData(p.data),
      }));
  } catch {
    return [];
  }
}

export function saveCustomGradientPresets(
  presets: GradientPreset[],
  storage?: Pick<Storage, 'setItem'>
): void {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!store) return;
    const onlyCustom = presets.filter(p => !p.isBuiltin).map(p => ({
      id: p.id,
      name: p.name,
      isBuiltin: false,
      category: p.category || 'Personalizados',
      data: cloneGradientData(p.data),
    }));
    store.setItem(CUSTOM_GRADIENTS_KEY, JSON.stringify(onlyCustom));
  } catch (err) {
    console.warn('Error saving custom gradient presets:', err);
  }
}

export function addCustomGradientPreset(
  existing: GradientPreset[],
  name: string,
  data: GradientLayerData
): { presets: GradientPreset[]; created: GradientPreset } {
  const cleanName = name.trim() || `Degradado ${existing.length + 1}`;
  const created: GradientPreset = {
    id: `grad_preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    isBuiltin: false,
    category: 'Personalizados',
    data: cloneGradientData(data),
  };
  return {
    created,
    presets: [...existing, created],
  };
}

export function renameCustomGradientPreset(
  existing: GradientPreset[],
  id: string,
  newName: string
): GradientPreset[] {
  const clean = newName.trim();
  if (!clean) return existing;
  return existing.map(p => (p.id === id && !p.isBuiltin ? { ...p, name: clean } : p));
}

export function duplicateGradientPreset(
  existing: GradientPreset[],
  sourcePreset: GradientPreset
): { presets: GradientPreset[]; created: GradientPreset } {
  const created: GradientPreset = {
    id: `grad_preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${sourcePreset.name} (Copia)`,
    isBuiltin: false,
    category: 'Personalizados',
    data: cloneGradientData(sourcePreset.data),
  };
  return {
    created,
    presets: [...existing, created],
  };
}

export function deleteCustomGradientPreset(existing: GradientPreset[], id: string): GradientPreset[] {
  return existing.filter(p => !(p.id === id && !p.isBuiltin));
}
