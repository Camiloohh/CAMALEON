export type BrushCategory = 'basic' | 'artistic' | 'texture' | 'custom';

export type BrushTipType =
  | 'round'
  | 'chalk'
  | 'watercolor'
  | 'bristle'
  | 'calligraphy'
  | 'splatter'
  | 'stipple'
  | 'image';

export interface BrushPreset {
  id: string;
  name: string;
  category: BrushCategory;
  tipType: BrushTipType;
  hardness: number; // 0 to 100
  spacing: number; // fraction of brushSize, e.g. 0.08
  angle: number; // degrees, 0 to 360
  roundness: number; // 0.1 to 1.0
  scatter: number; // fraction of brushSize, 0 to 1.5
  sizeJitter: number; // 0 to 0.8
  angleJitter: number; // 0 to 360
  grain?: number; // 0 to 1
  defaultFlow?: number; // optional suggested flow (1..100)
  tipDataUrl?: string; // grayscale alpha mask PNG data URL for image/ABR tips
  isCustom?: boolean;
}

export const BUILTIN_BRUSHES: BrushPreset[] = [
  {
    id: 'round-soft',
    name: 'Redondo Suave',
    category: 'basic',
    tipType: 'round',
    hardness: 0,
    spacing: 0.08,
    angle: 0,
    roundness: 1,
    scatter: 0,
    sizeJitter: 0,
    angleJitter: 0,
  },
  {
    id: 'round-medium',
    name: 'Redondo Difuso',
    category: 'basic',
    tipType: 'round',
    hardness: 50,
    spacing: 0.08,
    angle: 0,
    roundness: 1,
    scatter: 0,
    sizeJitter: 0,
    angleJitter: 0,
  },
  {
    id: 'round-hard',
    name: 'Redondo Duro',
    category: 'basic',
    tipType: 'round',
    hardness: 95,
    spacing: 0.07,
    angle: 0,
    roundness: 1,
    scatter: 0,
    sizeJitter: 0,
    angleJitter: 0,
  },
  {
    id: 'airbrush',
    name: 'Aerógrafo Suave',
    category: 'basic',
    tipType: 'round',
    hardness: 0,
    spacing: 0.08,
    angle: 0,
    roundness: 1,
    scatter: 0,
    sizeJitter: 0,
    angleJitter: 0,
    defaultFlow: 35,
  },
  {
    id: 'calligraphy',
    name: 'Caligráfico Plano',
    category: 'artistic',
    tipType: 'calligraphy',
    hardness: 92,
    spacing: 0.06,
    angle: -35,
    roundness: 0.28,
    scatter: 0,
    sizeJitter: 0,
    angleJitter: 0,
  },
  {
    id: 'bristle',
    name: 'Cerdas / Óleo',
    category: 'artistic',
    tipType: 'bristle',
    hardness: 78,
    spacing: 0.09,
    angle: 15,
    roundness: 0.78,
    scatter: 0.06,
    sizeJitter: 0.08,
    angleJitter: 20,
    grain: 0.45,
  },
  {
    id: 'watercolor',
    name: 'Acuarela Húmeda',
    category: 'artistic',
    tipType: 'watercolor',
    hardness: 25,
    spacing: 0.12,
    angle: 0,
    roundness: 0.9,
    scatter: 0.08,
    sizeJitter: 0.15,
    angleJitter: 360,
    grain: 0.35,
    defaultFlow: 65,
  },
  {
    id: 'chalk',
    name: 'Tiza / Carboncillo',
    category: 'texture',
    tipType: 'chalk',
    hardness: 60,
    spacing: 0.14,
    angle: 25,
    roundness: 0.82,
    scatter: 0.12,
    sizeJitter: 0.15,
    angleJitter: 50,
    grain: 0.65,
  },
  {
    id: 'stipple',
    name: 'Grano / Puntillismo',
    category: 'texture',
    tipType: 'stipple',
    hardness: 65,
    spacing: 0.22,
    angle: 0,
    roundness: 1,
    scatter: 0.38,
    sizeJitter: 0.25,
    angleJitter: 360,
    grain: 0.5,
  },
  {
    id: 'splatter',
    name: 'Salpicadura / Spray',
    category: 'texture',
    tipType: 'splatter',
    hardness: 80,
    spacing: 0.3,
    angle: 0,
    roundness: 1,
    scatter: 0.85,
    sizeJitter: 0.45,
    angleJitter: 360,
    grain: 0.4,
  },
];
