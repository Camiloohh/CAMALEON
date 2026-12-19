/**
 * Pure color blindness (CVD) simulation and gamut warning helpers.
 * Uses Viénot, Brettel & Mollon (1999) linear-RGB projection matrices so results
 * are physically grounded and can drive both CPU checks and GPU SVG <feColorMatrix>.
 */

export type ColorVisionSimulation =
  | 'none'
  | 'deuteranopia'
  | 'protanopia'
  | 'tritanopia';

export interface SimulationOption {
  value: ColorVisionSimulation;
  label: string;
  description: string;
}

export const COLOR_SIMULATION_OPTIONS_ES: SimulationOption[] = [
  { value: 'none', label: 'Ninguna (Normal)', description: 'Visión tricromática estándar' },
  { value: 'deuteranopia', label: 'Deuteranopia (Verde)', description: 'Déficit de conos M (rojo-verde)' },
  { value: 'protanopia', label: 'Protanopia (Rojo)', description: 'Déficit de conos L (rojo-verde)' },
  { value: 'tritanopia', label: 'Tritanopia (Azul)', description: 'Déficit de conos S (azul-amarillo)' },
];

export type Matrix3x3 = readonly [
  number, number, number,
  number, number, number,
  number, number, number,
];

const IDENTITY_3X3: Matrix3x3 = [
  1, 0, 0,
  0, 1, 0,
  0, 0, 1,
];

// Viénot, Brettel & Mollon (1999) RGB simulation matrices (row-major)
const CVD_MATRICES: Record<Exclude<ColorVisionSimulation, 'none'>, Matrix3x3> = {
  deuteranopia: [
    0.367322, 0.860646, -0.227968,
    0.280085, 0.672501, 0.047413,
    -0.011820, 0.042940, 0.968881,
  ],
  protanopia: [
    0.152286, 1.052583, -0.204868,
    0.114503, 0.786281, 0.099216,
    -0.003882, -0.048116, 1.051998,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779,
    -0.078411, 0.930809, 0.147602,
    0.004733, 0.691367, 0.303900,
  ],
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function getColorBlindnessMatrix(mode: ColorVisionSimulation): Matrix3x3 {
  if (mode === 'none') return IDENTITY_3X3;
  return CVD_MATRICES[mode] ?? IDENTITY_3X3;
}

/**
 * Formats a 3x3 linear CVD simulation matrix as a 20-value SVG <feColorMatrix> attribute string.
 */
export function buildSvgColorMatrixValues(mode: ColorVisionSimulation): string {
  const m = getColorBlindnessMatrix(mode);
  return [
    m[0], m[1], m[2], 0, 0,
    m[3], m[4], m[5], 0, 0,
    m[6], m[7], m[8], 0, 0,
    0, 0, 0, 1, 0,
  ]
    .map(v => Number(v.toFixed(6)))
    .join(' ');
}

function srgbToLinear(c: number): number {
  const x = clamp01(c);
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c: number): number {
  const x = clamp01(c);
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

/**
 * Simulates color vision deficiency on a single sRGB pixel [0..255].
 */
export function simulateCvdSrgb(
  r: number,
  g: number,
  b: number,
  mode: ColorVisionSimulation
): [number, number, number] {
  if (mode === 'none') return [r, g, b];
  const m = getColorBlindnessMatrix(mode);
  const lr = srgbToLinear(r / 255);
  const lg = srgbToLinear(g / 255);
  const lb = srgbToLinear(b / 255);
  const sr = linearToSrgb(m[0] * lr + m[1] * lg + m[2] * lb);
  const sg = linearToSrgb(m[3] * lr + m[4] * lg + m[5] * lb);
  const sb = linearToSrgb(m[6] * lr + m[7] * lg + m[8] * lb);
  return [
    Math.round(clamp01(sr) * 255),
    Math.round(clamp01(sg) * 255),
    Math.round(clamp01(sb) * 255),
  ];
}

/**
 * Returns true when an extended linear RGB triplet falls outside the target [0..1] sRGB gamut.
 */
export function isOutOfSrgbGamutLinear(
  r: number,
  g: number,
  b: number,
  epsilon = 0.002
): boolean {
  return (
    r < -epsilon || r > 1 + epsilon ||
    g < -epsilon || g > 1 + epsilon ||
    b < -epsilon || b > 1 + epsilon
  );
}

/**
 * Checks whether an RGB pixel exceeds standard CMYK-printable gamut approximation thresholds
 * (high-saturation neon/electric colors) for quick client-side gamut warning visualization.
 */
export function isHighSaturationGamutRiskSrgb(r: number, g: number, b: number): boolean {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const chroma = max - min;
  // Pure electric primaries (RGB/CMY at near-full chroma) commonly clip under coated CMYK
  return chroma > 0.88 && max > 0.92;
}
