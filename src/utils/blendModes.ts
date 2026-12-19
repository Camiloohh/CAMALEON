import type { BlendMode } from '../types/editor';

export const ALL_BLEND_MODES: readonly BlendMode[] = [
  'normal',
  'dissolve',
  'darken',
  'multiply',
  'color-burn',
  'linear-burn',
  'lighten',
  'screen',
  'color-dodge',
  'linear-dodge',
  'overlay',
  'soft-light',
  'hard-light',
  'vivid-light',
  'linear-light',
  'pin-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;

export const ALLOWED_BLEND_MODES: ReadonlySet<BlendMode> = new Set<BlendMode>(ALL_BLEND_MODES);

export const BLEND_MODE_INDEX: Record<BlendMode, number> = {
  normal: 0,
  multiply: 1,
  screen: 2,
  overlay: 3,
  darken: 4,
  lighten: 5,
  'color-dodge': 6,
  'color-burn': 7,
  'hard-light': 8,
  'soft-light': 9,
  difference: 10,
  exclusion: 11,
  'linear-dodge': 12,
  'linear-burn': 13,
  'vivid-light': 14,
  'linear-light': 15,
  'pin-light': 16,
  dissolve: 17,
  hue: 18,
  saturation: 19,
  color: 20,
  luminosity: 21,
};

export const BLEND_MODE_OPTIONS_ES: ReadonlyArray<{
  id: BlendMode;
  label: string;
  group: 'normal' | 'darken' | 'lighten' | 'contrast' | 'compare' | 'hsl';
}> = [
  { id: 'normal', label: 'Normal', group: 'normal' },
  { id: 'dissolve', label: 'Disolver', group: 'normal' },
  { id: 'darken', label: 'Oscurecer', group: 'darken' },
  { id: 'multiply', label: 'Multiplicar', group: 'darken' },
  { id: 'color-burn', label: 'Subexponer Color', group: 'darken' },
  { id: 'linear-burn', label: 'Subexposición Lineal', group: 'darken' },
  { id: 'lighten', label: 'Aclarar', group: 'lighten' },
  { id: 'screen', label: 'Trama (Screen)', group: 'lighten' },
  { id: 'color-dodge', label: 'Sobreexponer Color', group: 'lighten' },
  { id: 'linear-dodge', label: 'Sobreexp. Lineal (Añadir)', group: 'lighten' },
  { id: 'overlay', label: 'Superponer (Overlay)', group: 'contrast' },
  { id: 'soft-light', label: 'Luz Suave', group: 'contrast' },
  { id: 'hard-light', label: 'Luz Fuerte', group: 'contrast' },
  { id: 'vivid-light', label: 'Luz Intensa', group: 'contrast' },
  { id: 'linear-light', label: 'Luz Lineal', group: 'contrast' },
  { id: 'pin-light', label: 'Luz Focal', group: 'contrast' },
  { id: 'difference', label: 'Diferencia', group: 'compare' },
  { id: 'exclusion', label: 'Exclusión', group: 'compare' },
  { id: 'hue', label: 'Tono', group: 'hsl' },
  { id: 'saturation', label: 'Saturación', group: 'hsl' },
  { id: 'color', label: 'Color', group: 'hsl' },
  { id: 'luminosity', label: 'Luminosidad', group: 'hsl' },
];

export type Rgb01 = [number, number, number];

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function colorDodgeChannel(cb: number, cs: number): number {
  if (cb <= 0.0001) return 0;
  if (cs >= 0.9999) return 1;
  return Math.min(1, cb / Math.max(0.0001, 1 - cs));
}

function colorBurnChannel(cb: number, cs: number): number {
  if (cb >= 0.9999) return 1;
  if (cs <= 0.0001) return 0;
  return 1 - Math.min(1, (1 - cb) / Math.max(0.0001, cs));
}

function softLightChannel(cb: number, cs: number): number {
  if (cs <= 0.5) {
    return cb - (1 - 2 * cs) * cb * (1 - cb);
  }
  const d = cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(Math.max(0, cb));
  return cb + (2 * cs - 1) * (d - cb);
}

/**
 * Separable per-channel W3C / Photoshop blend formulas on normalized [0..1] inputs.
 */
export function blendChannelSeparable01(cb: number, cs: number, mode: BlendMode): number {
  switch (mode) {
    case 'multiply':
      return cb * cs;
    case 'screen':
      return cb + cs - cb * cs;
    case 'overlay':
      return cb < 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'darken':
      return Math.min(cb, cs);
    case 'lighten':
      return Math.max(cb, cs);
    case 'color-dodge':
      return colorDodgeChannel(cb, cs);
    case 'color-burn':
      return colorBurnChannel(cb, cs);
    case 'linear-dodge':
      return Math.min(1, cb + cs);
    case 'linear-burn':
      return Math.max(0, cb + cs - 1);
    case 'hard-light':
      return cs < 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'soft-light':
      return softLightChannel(cb, cs);
    case 'vivid-light':
      return cs <= 0.5
        ? colorBurnChannel(cb, 2 * cs)
        : colorDodgeChannel(cb, 2 * cs - 1);
    case 'linear-light':
      return clamp01(cb + 2 * cs - 1);
    case 'pin-light':
      return cs <= 0.5
        ? Math.min(cb, 2 * cs)
        : Math.max(cb, 2 * cs - 1);
    case 'difference':
      return Math.abs(cb - cs);
    case 'exclusion':
      return cb + cs - 2 * cb * cs;
    case 'normal':
    case 'dissolve':
    default:
      return cs;
  }
}

// ---------- Non-separable W3C HSL helpers ----------

export function w3cLum(c: Rgb01): number {
  return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
}

export function w3cSat(c: Rgb01): number {
  return Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]);
}

function w3cClipColor(c: Rgb01): Rgb01 {
  const l = w3cLum(c);
  const n = Math.min(c[0], c[1], c[2]);
  const x = Math.max(c[0], c[1], c[2]);
  let [r, g, b] = c;
  if (n < 0) {
    const denom = Math.max(1e-6, l - n);
    r = l + ((r - l) * l) / denom;
    g = l + ((g - l) * l) / denom;
    b = l + ((b - l) * l) / denom;
  }
  if (x > 1) {
    const denom = Math.max(1e-6, x - l);
    r = l + ((r - l) * (1 - l)) / denom;
    g = l + ((g - l) * (1 - l)) / denom;
    b = l + ((b - l) * (1 - l)) / denom;
  }
  return [clamp01(r), clamp01(g), clamp01(b)];
}

export function w3cSetLum(c: Rgb01, targetLum: number): Rgb01 {
  const d = targetLum - w3cLum(c);
  return w3cClipColor([c[0] + d, c[1] + d, c[2] + d]);
}

export function w3cSetSat(c: Rgb01, targetSat: number): Rgb01 {
  const out: Rgb01 = [c[0], c[1], c[2]];
  const idx: [number, number, number] = [0, 1, 2];
  idx.sort((a, b) => out[a] - out[b]);
  const cMin = idx[0];
  const cMid = idx[1];
  const cMax = idx[2];
  if (out[cMax] > out[cMin]) {
    out[cMid] = ((out[cMid] - out[cMin]) * targetSat) / (out[cMax] - out[cMin]);
    out[cMax] = targetSat;
  } else {
    out[cMid] = 0;
    out[cMax] = 0;
  }
  out[cMin] = 0;
  return out;
}

/**
 * Full W3C Compositing & Blending Level 2 RGB blend (handles separable + HSL modes).
 */
export function blendRgb01(cb: Rgb01, cs: Rgb01, mode: BlendMode): Rgb01 {
  switch (mode) {
    case 'hue':
      return w3cSetLum(w3cSetSat(cs, w3cSat(cb)), w3cLum(cb));
    case 'saturation':
      return w3cSetLum(w3cSetSat(cb, w3cSat(cs)), w3cLum(cb));
    case 'color':
      return w3cSetLum(cs, w3cLum(cb));
    case 'luminosity':
      return w3cSetLum(cb, w3cLum(cs));
    default:
      return [
        blendChannelSeparable01(cb[0], cs[0], mode),
        blendChannelSeparable01(cb[1], cs[1], mode),
        blendChannelSeparable01(cb[2], cs[2], mode),
      ];
  }
}

/**
 * Deterministic spatial hash for `dissolve` blend mode (matches GLSL dissolveHash).
 */
export function dissolveHash(px: number, py: number): number {
  const dot = Math.floor(px) * 12.9898 + Math.floor(py) * 78.233;
  const s = Math.sin(dot) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Maps Camaleon BlendMode to nearest native Canvas 2D `GlobalCompositeOperation`.
 */
export function mapBlendModeToCanvas2D(mode: BlendMode): GlobalCompositeOperation {
  switch (mode) {
    case 'multiply':
    case 'screen':
    case 'overlay':
    case 'darken':
    case 'lighten':
    case 'color-dodge':
    case 'color-burn':
    case 'hard-light':
    case 'soft-light':
    case 'difference':
    case 'exclusion':
    case 'hue':
    case 'saturation':
    case 'color':
    case 'luminosity':
      return mode;
    case 'linear-dodge':
      return 'lighter';
    case 'linear-burn':
      return 'color-burn';
    case 'vivid-light':
    case 'linear-light':
    case 'pin-light':
      return 'hard-light';
    case 'dissolve':
    case 'normal':
    default:
      return 'source-over';
  }
}
