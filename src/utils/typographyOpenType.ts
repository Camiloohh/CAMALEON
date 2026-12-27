/**
 * Pure OpenType / Variable Font / Text-on-Path CSS & SVG attribute builders.
 */
import type { VectorObject } from '../types/editor';

export const TEXT_ON_PATH_PRESETS: Array<{ id: string; label: string; pathData: string }> = [
  { id: 'none', label: 'Ninguno (recto)', pathData: '' },
  { id: 'ring', label: 'Círculo / Elipse', pathData: 'M450 900 A450 450 0 1 0 450 0 A450 450 0 1 0 450 900 Z' },
  { id: 'arc-up', label: 'Arco superior', pathData: 'M 0 60 Q 150 -40 300 60' },
  { id: 'arc-down', label: 'Arco inferior', pathData: 'M 0 20 Q 150 120 300 20' },
  { id: 'wave', label: 'Onda suave', pathData: 'M 0 40 C 75 -10 150 90 225 40 C 262 15 288 40 300 40' },
];

/**
 * Formats CSS `font-feature-settings` string from VectorObject OpenType flags.
 */
export function buildOpenTypeFeatureSettings(obj: Pick<VectorObject, 'openTypeLigatures' | 'openTypeStylisticAlternates'>): string {
  const features: string[] = [];
  if (obj.openTypeLigatures === false) {
    features.push('"liga" 0', '"clig" 0');
  } else if (obj.openTypeLigatures === true) {
    features.push('"liga" 1', '"clig" 1');
  }
  if (obj.openTypeStylisticAlternates === true) {
    features.push('"salt" 1', '"ss01" 1');
  }
  return features.join(', ');
}

/**
 * Formats CSS `font-variation-settings` string from a variableAxes map (e.g. { wght: 650, wdth: 90 }).
 */
export function buildFontVariationSettings(axes?: Record<string, number>): string {
  if (!axes) return '';
  const entries = Object.entries(axes)
    .filter(([tag, val]) => /^[a-zA-Z0-9]{4}$/.test(tag) && Number.isFinite(val))
    .map(([tag, val]) => `"${tag}" ${Math.round(val * 100) / 100}`);
  return entries.join(', ');
}

/**
 * Returns inline SVG / CSS typography attributes for OpenType, kerning, and variable axes.
 */
export function buildSvgOpenTypeAttrs(obj: VectorObject): string {
  const parts: string[] = [];
  const ffs = buildOpenTypeFeatureSettings(obj);
  const fvs = buildFontVariationSettings(obj.variableAxes);
  const styles: string[] = [];
  if (ffs) styles.push(`font-feature-settings:${ffs}`);
  if (fvs) styles.push(`font-variation-settings:${fvs}`);
  if (obj.kerningMode && obj.kerningMode !== 'auto') {
    styles.push(`font-kerning:${obj.kerningMode}`);
  }
  if (styles.length > 0) {
    parts.push(` style="${styles.join(';')}"`);
  }
  return parts.join('');
}
