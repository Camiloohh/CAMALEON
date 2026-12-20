import { readCameraProfile, readSubject, type CameraProfile, type SubjectMap } from './rawAssets';
import { readLensProfile, type LensProfile } from './rawLens';
import type { CurvesData } from '../types/adjustments';
import type { ProfessionalFilterData } from './types';
import { DEFAULT_ADD_NOISE, DEFAULT_CHROMATIC_ABERRATION, DEFAULT_TILT_SHIFT, DEFAULT_VIGNETTE } from './creativeRegistry';

// Single source for the editor, preset validation and .cami import.
// [minimum, maximum, default, step]
const signed = [-100, 100, 0, 1] as const;
const percent = [0, 100, 0, 1] as const;
const hue = [0, 360, 0, 1] as const;
const center = [0, 100, 50, 1] as const;
export const limits = {
  exposure: [-5, 5, 0, .05], contrast: signed, highlights: signed, shadows: signed, whites: signed, blacks: signed,
  temperature: signed, tint: signed, vibrance: signed, saturation: signed,
  texture: signed, clarity: signed, dehaze: signed, glow: percent,
  sharpen: [0, 150, 0, 1], radius: [.5, 3, 1, .1], masking: percent,
  luminanceNoise: percent, colorNoise: percent, detail: center,
  vignette: signed, midpoint: [10, 100, 65, 1], roundness: signed, feather: [5, 100, 65, 1],
  grain: percent, grainSize: [.5, 6, 1.4, .1], roughness: center,
  shadowHue: hue, shadowSat: percent, shadowLight: signed,
  midHue: hue, midSat: percent, midLight: signed,
  highHue: hue, highSat: percent, highLight: signed, balance: signed, blending: center,
  redHue: signed, redSat: signed, greenHue: signed, greenSat: signed, blueHue: signed, blueSat: signed,
  redFringe: [-10, 10, 0, .1], blueFringe: [-10, 10, 0, .1],
  blur: [0, 60, 0, 1], focusX: center, focusY: center, focusWidth: [2, 80, 30, 1], transition: [2, 80, 32, 1],
} as const;
export type RawKey = keyof typeof limits;
export const maskLimits = {
  x: center, y: center, size: [1, 100, 35, 1], feather: [1, 100, 55, 1], angle: [-180, 180, 0, 1],
  exposure: limits.exposure, temperature: signed, saturation: signed, contrast: signed,
} as const;
export type RawMask = Record<keyof typeof maskLimits, number> & {
  kind: 'radial' | 'linear' | 'luminance' | 'ai'; subject?: SubjectMap; invert: boolean; enabled: boolean;
};
export const bands = [
  ['Rojo', 0], ['Naranja', 30], ['Amarillo', 60], ['Verde', 120], ['Aguamarina', 180],
  ['Azul', 240], ['Púrpura', 275], ['Magenta', 315],
] as const;
export type CameraRawData = Record<RawKey, number> & {
  type: 'camera-raw'; version: 1; mono: boolean; curves: CurvesData;
  mixer: { hue: number; saturation: number; lightness: number }[];
  masks: RawMask[];
  cameraProfile?: CameraProfile;
  lensProfile?: LensProfile;
};
const obj = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
function bounded(v: unknown, min: number, max: number, fallback = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}
function fields<K extends string>(spec: Record<K, readonly number[]>, input: Record<string, unknown>) {
  const values = {} as Record<K, number>;
  for (const k of Object.keys(spec) as K[]) {
    const [min, max, fallback] = spec[k];
    values[k] = bounded(input[k], min, max, fallback);
  }
  return values;
}
export function rawMask(value: unknown): RawMask {
  const m = obj(value);
  const subject = m.kind === 'ai' ? readSubject(m.subject) : undefined;
  return {
    ...fields(maskLimits, m), subject, kind: subject ? 'ai' : m.kind === 'linear' || m.kind === 'luminance' ? m.kind : 'radial',
    invert: m.invert === true, enabled: m.enabled !== false
  };
}
export function rawSettings(value: unknown = {}): CameraRawData {
  const d = obj(value), curves = obj(d.curves), ch = curves.activeChannel;
  const points = (v: unknown) => {
    const pts = Array.isArray(v) ? v.slice(0, 64).map(p => ({
      x: Math.round(bounded(obj(p).x, 0, 255)), y: Math.round(bounded(obj(p).y, 0, 255)),
    })).sort((a, b) => a.x - b.x).filter((p, i, a) => !i || p.x !== a[i - 1].x) : [];
    return pts.length > 1 ? pts : [{ x: 0, y: 0 }, { x: 255, y: 255 }];
  };
  return {
    ...fields(limits, d), type: 'camera-raw', version: 1, mono: d.mono === true,
    curves: {
      type: 'curves', activeChannel: ch === 'red' || ch === 'green' || ch === 'blue' ? ch : 'rgb',
      rgb: points(curves.rgb), red: points(curves.red), green: points(curves.green), blue: points(curves.blue)
    },
    mixer: bands.map((_, i) => {
      const b = obj(Array.isArray(d.mixer) ? d.mixer[i] : null);
      return { hue: bounded(b.hue, -100, 100), saturation: bounded(b.saturation, -100, 100), lightness: bounded(b.lightness, -100, 100) };
    }),
    masks: Array.isArray(d.masks) ? d.masks.slice(0, 4).map(rawMask)
      .filter((m, i) => obj((d.masks as unknown[])[i]).kind !== 'ai' || m.subject) : [],
    cameraProfile: readCameraProfile(d.cameraProfile),
    lensProfile: readLensProfile(d.lensProfile),
  };
}

export const rawPresets = [
  ['Retrato suave', { shadows: 20, highlights: -22, texture: -18, temperature: 6, vibrance: 10 }],
  ['Paisaje', { clarity: 24, vibrance: 28, dehaze: 14, highlights: -30, shadows: 25, sharpen: 25 }],
  ['Cine', { contrast: 22, shadowHue: 196, shadowSat: 24, highHue: 38, highSat: 26, saturation: -12, blacks: 10, vignette: -20 }],
  ['Hora dorada', { temperature: 27, tint: 6, glow: 12, highHue: 42, highSat: 18, shadows: 14 }],
  ['Analógico', { grain: 32, blacks: 22, contrast: 12, temperature: 10, saturation: -17, vignette: -26 }],
  ['Monocromo', { mono: true, contrast: 38, clarity: 16, highlights: -15, blacks: -10 }],
] as const;

// Share the existing spatial filters on both render paths. Run only active stages.
export function rawSteps(d: CameraRawData) {
  const before: ProfessionalFilterData[] = [], after: ProfessionalFilterData[] = [];
  if (d.redFringe || d.blueFringe) before.push({    
...DEFAULT_CHROMATIC_ABERRATION, intensity: 100,
    shiftR: d.redFringe, shiftB: d.blueFringe, radius: 0  
});
  if (d.luminanceNoise || d.colorNoise) before.push({
    type: 'reduce-noise', quality: 'balanced',
    luminanceStrength: d.luminanceNoise, chromaStrength: d.colorNoise, detailPreservation: d.detail, edgePreservation: 65
  });
  if (d.sharpen) after.push({    
type: 'smart-sharpen', amount: d.sharpen, radius: d.radius,
    threshold: Math.round(d.masking * .5), edgeProtection: 45, haloReduction: 40, noiseGuard: 25  
});
  if (d.blur) after.push({    
...DEFAULT_TILT_SHIFT, mode: 'radial', blurRadius: d.blur, centerX: d.focusX / 100,
    centerY: d.focusY / 100, focusWidth: d.focusWidth, transitionSoftness: d.transition, saturationBoost: 0, contrastBoost: 0  
});
  if (d.glow) after.push({    
type: 'bloom', intensity: d.glow, radius: 18, threshold: 68, softness: 35,
    tintEnabled: false, tintColor: '#ffffff', saturation: 100, mix: 100  
});
  if (d.vignette) after.push({    
...DEFAULT_VIGNETTE, mode: d.vignette < 0 ? 'darken' : 'lighten',
    color: d.vignette < 0 ? '#000000' : '#ffffff', intensity: Math.abs(d.vignette), respectAspectRatio: false,
    radius: d.midpoint, softness: d.feather, roundness: d.roundness  
});
  if (d.grain) after.push({ ...DEFAULT_ADD_NOISE, amount: d.grain, chromaStrength: 0, grainSize: d.grainSize, roughness: d.roughness });
  return { before, after };
}
