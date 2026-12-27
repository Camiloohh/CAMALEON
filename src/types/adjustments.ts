import type { ProfessionalFilterData, ProfessionalFilterType } from '../filters/types';
import {
  PROFESSIONAL_FILTER_TYPES,
  createDefaultFilterData,
  getFilterTypeName,
  isProfessionalFilterType,
} from '../filters/registry';

export type { ProfessionalFilterData, ProfessionalFilterType };
export {
  PROFESSIONAL_FILTER_TYPES,
  createDefaultFilterData,
  getFilterTypeName,
  isProfessionalFilterType,
};

export type PixelAdjustmentType =
  | 'brightness-contrast'
  | 'levels'
  | 'curves'
  | 'hue-saturation'
  | 'color-balance'
  | 'black-white'
  | 'photo-filter'
  | 'invert'
  | 'gradient-map'
  | 'posterize'
  | 'threshold';

export type AdjustmentType =
  | PixelAdjustmentType
  | 'color-fill'
  | 'gradient-fill';

export type SmartFilterEffectType = PixelAdjustmentType | ProfessionalFilterType;
export type SmartFilterData = AdjustmentLayerData | ProfessionalFilterData;

export const PIXEL_ADJUSTMENT_TYPES: ReadonlyArray<PixelAdjustmentType> = [
  'brightness-contrast',
  'levels',
  'curves',
  'hue-saturation',
  'color-balance',
  'black-white',
  'photo-filter',
  'invert',
  'gradient-map',
  'posterize',
  'threshold',
];

export function isPixelAdjustmentType(type: AdjustmentType | string): type is PixelAdjustmentType {
  return (PIXEL_ADJUSTMENT_TYPES as readonly string[]).includes(type);
}

export function isSmartFilterEffectType(type: unknown): type is SmartFilterEffectType {
  return (
    typeof type === 'string' &&
    (isPixelAdjustmentType(type) || isProfessionalFilterType(type))
  );
}

export interface SmartFilterItem {
  id: string;
  type: SmartFilterEffectType;
  version?: number;
  name?: string;
  data: SmartFilterData;
  enabled: boolean;
  opacity: number; // 0 to 1
  blendMode: import('./editor').BlendMode;
}

export interface BrightnessContrastData {
  type: 'brightness-contrast';
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
}

export interface LevelsData {
  type: 'levels';
  inBlack: number; // 0 to 253
  inWhite: number; // 2 to 255
  gamma: number; // 0.1 to 9.99 (default 1.0)
  outBlack: number; // 0 to 255 (default 0)
  outWhite: number; // 0 to 255 (default 255)
  channel?: 'rgb' | 'red' | 'green' | 'blue';
}

export interface CurveControlPoint {
  x: number; // 0 to 255
  y: number; // 0 to 255
}

export interface CurvesData {
  lookupRGB?: string; // Embedded PSD device link, applied before the editable curves.
  type: 'curves';
  activeChannel: 'rgb' | 'red' | 'green' | 'blue';
  rgb: CurveControlPoint[];
  red: CurveControlPoint[];
  green: CurveControlPoint[];
  blue: CurveControlPoint[];
}

export type ChromaticRange = 'master' | 'reds' | 'yellows' | 'greens' | 'cyans' | 'blues' | 'magentas';

export interface HueSaturationChannelData {
  hue: number; // -180 to 180
  saturation: number; // -100 to 100
  lightness: number; // -100 to 100
}

export interface HueSaturationData {
  type: 'hue-saturation';
  activeRange: ChromaticRange;
  colorize: boolean;
  colorizeHue: number; // 0 to 360
  colorizeSaturation: number; // 0 to 100
  colorizeLightness: number; // -100 to 100
  ranges: Record<ChromaticRange, HueSaturationChannelData>;
}

export type ColorBalanceTone = 'shadows' | 'midtones' | 'highlights';

export interface ColorBalanceData {
  type: 'color-balance';
  activeTone: ColorBalanceTone;
  preserveLuminosity: boolean;
  shadows: { cyanRed: number; magentaGreen: number; yellowBlue: number }; // -100 to 100
  midtones: { cyanRed: number; magentaGreen: number; yellowBlue: number }; // -100 to 100
  highlights: { cyanRed: number; magentaGreen: number; yellowBlue: number }; // -100 to 100
}

export interface BlackWhiteData {
  type: 'black-white';
  preset?: string;
  reds: number; // -200 to 300, default 40
  yellows: number; // -200 to 300, default 60
  greens: number; // -200 to 300, default 40
  cyans: number; // -200 to 300, default 60
  blues: number; // -200 to 300, default 20
  magentas: number; // -200 to 300, default 80
  tintEnabled: boolean;
  tintColor: string; // hex
  tintSaturation: number; // 0 to 100
}

export interface PhotoFilterData {
  type: 'photo-filter';
  color: string; // hex
  density: number; // 1 to 100%
  preserveLuminosity: boolean;
  presetName?: string;
}

export interface InvertData {
  type: 'invert';
}

export interface PosterizeData {
  type: 'posterize';
  levels: number; // 2 to 255
}

export interface ThresholdData {
  type: 'threshold';
  threshold: number; // 1 to 255, default 128
}

export interface ColorFillData {
  type: 'color-fill';
  color: string;
}

export interface GradientStop {
  id: string;
  color: string;
  position: number; // 0 to 100
  opacity?: number; // 0 to 1
}

export interface GradientFillData {
  type: 'gradient-fill';
  gradientType: 'linear' | 'radial';
  angle: number; // -180 to 180 (for linear)
  scale: number; // 10 to 150%
  reverse: boolean;
  stops: GradientStop[];
}

export type AdjustmentLayerData =
  | BrightnessContrastData
  | LevelsData
  | CurvesData
  | HueSaturationData
  | ColorBalanceData
  | BlackWhiteData
  | PhotoFilterData
  | InvertData
  | { type: 'gradient-map'; reverse: boolean; stops: GradientStop[] }
  | PosterizeData
  | ThresholdData
  | ColorFillData
  | GradientFillData;

export const DEFAULT_BRIGHTNESS_CONTRAST: BrightnessContrastData = {
  type: 'brightness-contrast',
  brightness: 0,
  contrast: 0,
};

export const DEFAULT_LEVELS: LevelsData = {
  type: 'levels',
  inBlack: 0,
  inWhite: 255,
  gamma: 1.0,
  outBlack: 0,
  outWhite: 255,
  channel: 'rgb',
};

export const DEFAULT_CURVES: CurvesData = {
  type: 'curves',
  activeChannel: 'rgb',
  rgb: [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ],
  red: [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ],
  green: [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ],
  blue: [
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ],
};

const defaultRangeChannel = (): HueSaturationChannelData => ({
  hue: 0,
  saturation: 0,
  lightness: 0,
});

export const DEFAULT_HUE_SATURATION: HueSaturationData = {
  type: 'hue-saturation',
  activeRange: 'master',
  colorize: false,
  colorizeHue: 30,
  colorizeSaturation: 25,
  colorizeLightness: 0,
  ranges: {
    master: defaultRangeChannel(),
    reds: defaultRangeChannel(),
    yellows: defaultRangeChannel(),
    greens: defaultRangeChannel(),
    cyans: defaultRangeChannel(),
    blues: defaultRangeChannel(),
    magentas: defaultRangeChannel(),
  },
};

export const DEFAULT_COLOR_BALANCE: ColorBalanceData = {
  type: 'color-balance',
  activeTone: 'midtones',
  preserveLuminosity: true,
  shadows: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 },
  midtones: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 },
  highlights: { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 },
};

export const DEFAULT_BLACK_WHITE: BlackWhiteData = {
  type: 'black-white',
  preset: 'Por defecto',
  reds: 40,
  yellows: 60,
  greens: 40,
  cyans: 60,
  blues: 20,
  magentas: 80,
  tintEnabled: false,
  tintColor: '#d2a679',
  tintSaturation: 25,
};

export const PHOTO_FILTER_PRESETS: Array<{ name: string; color: string; density: number }> = [
  { name: 'Filtro caliente (85)', color: '#ec8a14', density: 25 },
  { name: 'Filtro caliente (81)', color: '#e89e22', density: 25 },
  { name: 'Filtro frío (80)', color: '#138ee4', density: 25 },
  { name: 'Filtro frío (82)', color: '#2588e0', density: 25 },
  { name: 'Rojo', color: '#e52222', density: 25 },
  { name: 'Naranja', color: '#ff7700', density: 25 },
  { name: 'Amarillo', color: '#ffd000', density: 25 },
  { name: 'Verde', color: '#1db843', density: 25 },
  { name: 'Cian', color: '#00c3ff', density: 25 },
  { name: 'Azul', color: '#1b4ce2', density: 25 },
  { name: 'Violeta', color: '#8d22e0', density: 25 },
  { name: 'Magenta', color: '#e022af', density: 25 },
  { name: 'Sepia', color: '#b87739', density: 25 },
  { name: 'Submarino', color: '#009b91', density: 25 },
  { name: 'Esmeralda', color: '#00af66', density: 25 },
];

export const DEFAULT_PHOTO_FILTER: PhotoFilterData = {
  type: 'photo-filter',
  color: '#ec8a14',
  density: 25,
  preserveLuminosity: true,
  presetName: 'Filtro caliente (85)',
};

export const DEFAULT_INVERT: InvertData = {
  type: 'invert',
};

export const DEFAULT_POSTERIZE: PosterizeData = {
  type: 'posterize',
  levels: 4,
};

export const DEFAULT_THRESHOLD: ThresholdData = {
  type: 'threshold',
  threshold: 128,
};

export const DEFAULT_COLOR_FILL: ColorFillData = {
  type: 'color-fill',
  color: '#3b82f6',
};

export const DEFAULT_GRADIENT_FILL: GradientFillData = {
  type: 'gradient-fill',
  gradientType: 'linear',
  angle: 90,
  scale: 100,
  reverse: false,
  stops: [
    { id: '1', color: '#000000', position: 0, opacity: 1 },
    { id: '2', color: '#ffffff', position: 100, opacity: 1 },
  ],
};

export function createDefaultAdjustmentData(type: AdjustmentType): AdjustmentLayerData {
  switch (type) {
    case 'brightness-contrast':
      return { ...DEFAULT_BRIGHTNESS_CONTRAST };
    case 'levels':
      return { ...DEFAULT_LEVELS };
    case 'curves':
      return JSON.parse(JSON.stringify(DEFAULT_CURVES));
    case 'hue-saturation':
      return JSON.parse(JSON.stringify(DEFAULT_HUE_SATURATION));
    case 'color-balance':
      return JSON.parse(JSON.stringify(DEFAULT_COLOR_BALANCE));
    case 'black-white':
      return { ...DEFAULT_BLACK_WHITE };
    case 'photo-filter':
      return { ...DEFAULT_PHOTO_FILTER };
    case 'invert':
      return { ...DEFAULT_INVERT };
    case 'gradient-map':
      return { type, reverse: false, stops: DEFAULT_GRADIENT_FILL.stops.map(s => ({ ...s })) };
    case 'posterize':
      return { ...DEFAULT_POSTERIZE };
    case 'threshold':
      return { ...DEFAULT_THRESHOLD };
    case 'color-fill':
      return { ...DEFAULT_COLOR_FILL };
    case 'gradient-fill':
      return JSON.parse(JSON.stringify(DEFAULT_GRADIENT_FILL));
  }
}

export function getAdjustmentTypeName(type: AdjustmentType): string {
  switch (type) {
    case 'brightness-contrast':
      return 'Brillo / Contraste';
    case 'levels':
      return 'Niveles';
    case 'curves':
      return 'Curvas';
    case 'hue-saturation':
      return 'Tono / Saturación';
    case 'color-balance':
      return 'Equilibrio de color';
    case 'black-white':
      return 'Blanco y negro';
    case 'photo-filter':
      return 'Filtro de fotografía';
    case 'invert':
      return 'Invertir';
    case 'posterize':
      return 'Posterizar';
    case 'gradient-map':
      return 'Mapa de degradado';
    case 'threshold':
      return 'Umbral';
    case 'color-fill':
      return 'Color uniforme';
    case 'gradient-fill':
      return 'Degradado';
  }
}
