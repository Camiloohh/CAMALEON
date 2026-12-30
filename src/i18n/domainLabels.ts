/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AdjustmentType } from '../types/adjustments';
import type { BlendMode } from '../types/editor';
import type { FilterCategoryId, ProfessionalFilterType } from '../filters/types';
import type { CompositionGuideType } from '../utils/compositionGuides';
import type { AppLocale } from './translations';

const ADJUSTMENT_LABELS_EN: Record<AdjustmentType, string> = {
  'brightness-contrast': 'Brightness / Contrast',
  levels: 'Levels',
  curves: 'Curves',
  'hue-saturation': 'Hue / Saturation',
  'color-balance': 'Color Balance',
  'black-white': 'Black & White',
  'photo-filter': 'Photo Filter',
  invert: 'Invert',
  'gradient-map': 'Gradient Map',
  posterize: 'Posterize',
  threshold: 'Threshold',
  'color-fill': 'Solid Color',
  'gradient-fill': 'Gradient Fill',
};

const ADJUSTMENT_LABELS_ES: Record<AdjustmentType, string> = {
  'brightness-contrast': 'Brillo / Contraste',
  levels: 'Niveles',
  curves: 'Curvas',
  'hue-saturation': 'Tono / Saturación',
  'color-balance': 'Equilibrio de color',
  'black-white': 'Blanco y negro',
  'photo-filter': 'Filtro de fotografía',
  invert: 'Invertir',
  'gradient-map': 'Mapa de degradado',
  posterize: 'Posterizar',
  threshold: 'Umbral',
  'color-fill': 'Color uniforme',
  'gradient-fill': 'Degradado',
};

export function getLocalizedAdjustmentName(type: AdjustmentType, locale: AppLocale): string {
  return locale === 'en' ? ADJUSTMENT_LABELS_EN[type] : ADJUSTMENT_LABELS_ES[type];
}

const FILTER_CATEGORY_EN: Record<FilterCategoryId, string> = {
  blur: 'Blur',
  'sharpen-noise': 'Sharpen & Noise',
  effects: 'Effects',
  distort: 'Distort',
  'technical-pbr': 'Technical PBR Maps',
  photo: 'Photography',
  ai: 'AI',
};

export function getLocalizedFilterCategoryLabel(
  category: FilterCategoryId,
  fallbackEs: string,
  locale: AppLocale
): string {
  return locale === 'en' ? (FILTER_CATEGORY_EN[category] ?? fallbackEs) : fallbackEs;
}

const FILTER_NAMES_EN: Partial<Record<ProfessionalFilterType, string>> = {
  'camera-raw': 'Camera Raw',
  'field-blur': 'Field Blur',
  'gaussian-blur': 'Gaussian Blur',
  'motion-blur': 'Motion Blur',
  'bokeh-blur': 'Bokeh Blur',
  'tilt-shift': 'Tilt-Shift Blur',
  'smart-sharpen': 'Smart Sharpen',
  median: 'Median',
  'reduce-noise': 'Reduce Noise',
  'add-noise': 'Add Noise / Film Grain',
  bloom: 'Bloom Glow',
  halftone: 'Halftone',
  mosaic: 'Mosaic / Pixelate',
  'chromatic-aberration': 'Chromatic Aberration',
  'lens-flare': 'Lens Flare',
  glassmorphism: 'Glassmorphism',
  'neon-glow': 'Glow / Neon',
  vignette: 'Vignette',
  'duotone-tritone': 'Duotone / Tritone',
  liquify: 'Liquify',
  glass: 'Glass',
  'rgb-glitch': 'RGB Glitch',
  'prism-dispersion': 'Prism Dispersion',
  'normal-map': 'Normal Map',
  'height-map': 'Height Map',
  'roughness-map': 'Roughness Map',
  'ambient-occlusion': 'Ambient Occlusion',
  'curvature-map': 'Curvature Map',
  'seamless-texture': 'Seamless Texture',
  'channel-packing': 'Channel Packing',
};

export function getLocalizedFilterName(
  type: ProfessionalFilterType,
  fallbackEs: string,
  locale: AppLocale
): string {
  return locale === 'en' ? (FILTER_NAMES_EN[type] ?? fallbackEs) : fallbackEs;
}

const BLEND_MODE_EN: Record<BlendMode, string> = {
  normal: 'Normal',
  darken: 'Darken',
  multiply: 'Multiply',
  'color-burn': 'Color Burn',
  'linear-burn': 'Linear Burn',
  lighten: 'Lighten',
  screen: 'Screen',
  'color-dodge': 'Color Dodge',
  'linear-dodge': 'Linear Dodge (Add)',
  overlay: 'Overlay',
  'soft-light': 'Soft Light',
  'hard-light': 'Hard Light',
  'vivid-light': 'Vivid Light',
  'linear-light': 'Linear Light',
  'pin-light': 'Pin Light',
  difference: 'Difference',
  exclusion: 'Exclusion',
  hue: 'Hue',
  saturation: 'Saturation',
  color: 'Color',
  luminosity: 'Luminosity',
  dissolve: 'Dissolve',
};

export function getLocalizedBlendModeLabel(
  mode: BlendMode,
  fallbackEs: string,
  locale: AppLocale
): string {
  return locale === 'en' ? (BLEND_MODE_EN[mode] ?? fallbackEs) : fallbackEs;
}

const BLEND_GROUP_EN: Record<'normal' | 'darken' | 'lighten' | 'contrast' | 'compare' | 'hsl', string> = {
  normal: '',
  darken: 'Darken',
  lighten: 'Lighten',
  contrast: 'Contrast',
  compare: 'Comparative',
  hsl: 'Component (HSL)',
};

export function getLocalizedBlendGroupTitle(
  key: 'normal' | 'darken' | 'lighten' | 'contrast' | 'compare' | 'hsl',
  fallbackEs: string | undefined,
  locale: AppLocale
): string | undefined {
  if (!fallbackEs) return undefined;
  return locale === 'en' ? BLEND_GROUP_EN[key] : fallbackEs;
}

const GUIDE_LABELS_EN: Record<CompositionGuideType, { label: string; shortLabel: string; description: string }> = {
  none: {
    label: 'No composition guide',
    shortLabel: 'None',
    description: 'Hide composition guide overlay',
  },
  thirds: {
    label: 'Rule of Thirds',
    shortLabel: 'Thirds',
    description: 'Classic 3×3 grid and focal points',
  },
  fibonacci: {
    label: 'Fibonacci Sequence',
    shortLabel: 'Fibonacci',
    description: 'Golden subdivisions and adaptive Fibonacci spiral',
  },
  'center-lines': {
    label: 'Center Lines',
    shortLabel: 'Center',
    description: 'Vertical and horizontal center symmetry axes',
  },
  diagonals: {
    label: 'Diagonal Lines',
    shortLabel: 'Diagonals',
    description: 'Corner-to-corner primary diagonals',
  },
  'golden-harmony-triangles': {
    label: 'Golden & Harmony Triangles',
    shortLabel: 'Triangles',
    description: 'Golden diagonal with 90° perpendiculars and crossed harmony',
  },
};

export function getLocalizedGuideOption(
  id: CompositionGuideType,
  fallback: { label: string; shortLabel: string; description: string },
  locale: AppLocale
): { label: string; shortLabel: string; description: string } {
  return locale === 'en' ? (GUIDE_LABELS_EN[id] ?? fallback) : fallback;
}

const STARTER_TEMPLATES_EN: Record<string, { name: string; subtitle: string }> = {
  'social-square': {
    name: 'Social Media Post',
    subtitle: '1:1 square with headline and accent',
  },
  'youtube-thumbnail': {
    name: 'YouTube Thumbnail',
    subtitle: 'High-contrast 16:9 ready for title',
  },
  'poster-cmyk-a3': {
    name: 'Editorial Poster A3',
    subtitle: '300 DPI print layout grid',
  },
  'pbr-material-1k': {
    name: 'PBR Material 1K',
    subtitle: 'Albedo, Normal, and Roughness ready for 3D',
  },
  'ui-kit-desktop': {
    name: 'Desktop UI Kit',
    subtitle: '1440×900 canvas with base cards',
  },
};

export function getLocalizedStarterTemplate(
  tpl: { id: string; name: string; subtitle: string },
  locale: AppLocale
): { name: string; subtitle: string } {
  if (locale !== 'en') return { name: tpl.name, subtitle: tpl.subtitle };
  return STARTER_TEMPLATES_EN[tpl.id] ?? { name: tpl.name, subtitle: tpl.subtitle };
}

const PRESET_CATEGORIES_EN: Record<string, string> = {
  featured: 'Featured',
  social: 'Social media',
  web: 'Screens',
  print: 'Print',
  photo: 'Photography',
};

export function getLocalizedPresetCategory(
  value: string,
  fallbackEs: string,
  locale: AppLocale
): string {
  return locale === 'en' ? (PRESET_CATEGORIES_EN[value] ?? fallbackEs) : fallbackEs;
}

const DOCUMENT_PRESETS_EN: Record<string, { name: string; shortName: string; description: string }> = {
  'Instagram Post Cuadrado': {
    name: 'Instagram Square Post',
    shortName: 'Instagram Post',
    description: '1080 × 1080 px (1:1) — Standard format for feed posts.',
  },
  'Instagram / TikTok Story': {
    name: 'Instagram / TikTok Story',
    shortName: 'Story',
    description: '1080 × 1920 px (9:16) — Vertical stories and Reels.',
  },
  'YouTube Thumbnail': {
    name: 'YouTube Thumbnail',
    shortName: 'YouTube Thumbnail',
    description: '1280 × 720 px (16:9) — High-definition thumbnail.',
  },
  'Twitter / X Banner': {
    name: 'Twitter / X Banner',
    shortName: 'X Banner',
    description: '1500 × 500 px (3:1) — Profile header banner.',
  },
  'Full HD Web / UI': {
    name: 'Full HD Web / UI',
    shortName: 'Full HD',
    description: '1920 × 1080 px — Standard desktop screens.',
  },
  '4K Ultra HD (16:9)': {
    name: '4K Ultra HD (16:9)',
    shortName: '4K Ultra HD',
    description: '3840 × 2160 px — High-resolution 4K canvas.',
  },
  'MacBook / Laptop Web': {
    name: 'MacBook / Laptop Web',
    shortName: 'Laptop',
    description: '1440 × 900 px — Responsive layout for laptops.',
  },
  'Móvil Moderno (iPhone)': {
    name: 'Modern Mobile (iPhone)',
    shortName: 'Mobile',
    description: '1170 × 2532 px — Retina mobile screen.',
  },
  'A4 Impresión (300 DPI)': {
    name: 'A4 Print (300 DPI)',
    shortName: 'A4 Print',
    description: '210 × 297 mm @ 300 DPI — Documents, flyers, and posters.',
  },
  'A5 Impresión (300 DPI)': {
    name: 'A5 Print (300 DPI)',
    shortName: 'A5 Print',
    description: '148 × 210 mm @ 300 DPI — Medium flyers and cards.',
  },
  'US Letter (300 DPI)': {
    name: 'US Letter (300 DPI)',
    shortName: 'Letter',
    description: '8.5 × 11 in @ 300 DPI — Standard letter print size.',
  },
  'Fotografía 4x6" (10x15 cm)': {
    name: 'Photo 4×6" (10×15 cm)',
    shortName: 'Photo 4 × 6',
    description: '4 × 6 in @ 300 DPI — Classic photo print.',
  },
  'Fotografía 5x7" (13x18 cm)': {
    name: 'Photo 5×7" (13×18 cm)',
    shortName: 'Photo 5 × 7',
    description: '5 × 7 in @ 300 DPI — Portrait and medium frames.',
  },
};

export function getLocalizedDocumentPreset(
  preset: { name: string; shortName?: string; description: string },
  locale: AppLocale
): { name: string; shortName: string; description: string } {
  const fallback = {
    name: preset.name,
    shortName: preset.shortName ?? preset.name,
    description: preset.description,
  };
  if (locale !== 'en') return fallback;
  return DOCUMENT_PRESETS_EN[preset.name] ?? fallback;
}

const AI_MODELS_EN: Record<string, { title: string; featureLabel: string; description: string }> = {
  'object-selection': {
    title: 'Smart Object Selection (SlimSAM)',
    featureLabel: 'AI Smart Selection',
    description: 'Segments objects with pixel precision when you click or drag a box on the canvas.',
  },
  'object-detection': {
    title: 'Automatic Object Detection (YOLOS)',
    featureLabel: 'Detect Objects',
    description: 'Automatically detects and labels objects in your composition for one-click selection or removal.',
  },
  subpixel: {
    title: 'Sub-Pixel CNN ×3',
    featureLabel: 'Fast Super-Resolution',
    description: 'Upscales image luminance while preserving color fidelity.',
  },
  swin2sr: {
    title: 'Swin2SR Lightweight ×2',
    featureLabel: 'Super-Resolution',
    description: 'Doubles the width and height of an image layer.',
  },
  'lama-inpaint': {
    title: 'Smart Fill / Object Removal (LaMa ONNX)',
    featureLabel: 'AI Object Removal (LaMa)',
    description: 'Quantized LaMa model (INT4/INT8) that removes selected objects and reconstructs the background locally.',
  },
};

export function getLocalizedAiModel(
  model: { id: string; title: string; featureLabel: string; description: string },
  locale: AppLocale
): { title: string; featureLabel: string; description: string } {
  if (locale !== 'en') return model;
  return AI_MODELS_EN[model.id] ?? model;
}
