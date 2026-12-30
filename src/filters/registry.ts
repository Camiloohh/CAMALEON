import { rawSettings, rawPresets, rawSteps } from './cameraRaw';
import {
  AmbientOcclusionData,
  BloomData,
  ChannelPackingData,
  ChannelRouteConfig,
  CurvatureMapData,
  FilterCategoryId,
  FilterDescriptor,
  FilterEdgeMode,
  FilterPresetItem,
  FilterQuality,
  GaussianBlurData,
  HalftoneData,
  HeightCurvePoint,
  HeightMapData,
  LiquifyData,
  MotionBlurData,
  MosaicData,
  NormalMapData,
  PROFESSIONAL_FILTER_TYPES,
  ProfessionalFilterData,
  ProfessionalFilterType,
  ReduceNoiseData,
  RoughnessMapData,
  SeamlessTextureData,
  SmartSharpenData,
  STAGE2_PBR_FILTER_TYPES,
  TechnicalBitDepth,
  TechnicalEdgeMode,
} from './types';
import { computeLiquifyGridDimensions } from './liquifyField';
import {
  CREATIVE_FILTER_REGISTRY,
  computeCreativeFilterMaxExtentPx,
  createDefaultCreativeFilterData,
  isSpecialEffectLayerFilterType,
  isStage15CreativeFilterType,
  normalizeCreativeFilterData,
} from './creativeRegistry';
export {
  PROFESSIONAL_FILTER_TYPES,
  STAGE2_PBR_FILTER_TYPES,
  computeLiquifyGridDimensions,
  isSpecialEffectLayerFilterType,
  isStage15CreativeFilterType,
};

export interface FilterMenuCategoryGroup {
  category: FilterCategoryId;
  label: string;
  items: ProfessionalFilterType[];
  extensibleHint?: string;
}

export const FILTER_MENU_CATEGORIES: ReadonlyArray<FilterMenuCategoryGroup> = [
  {
    category: 'blur',
    label: 'Desenfoque',
    items: ['gaussian-blur', 'field-blur', 'motion-blur', 'bokeh-blur', 'tilt-shift'],
  },
  {
    category: 'sharpen-noise',
    label: 'Nitidez y ruido',
    items: ['smart-sharpen', 'median', 'reduce-noise', 'add-noise'],
  },
  {
    category: 'effects',
    label: 'Efectos',
    items: [
      'bloom',
      'halftone',
      'mosaic',
      'chromatic-aberration',
      'lens-flare',
      'glassmorphism',
      'neon-glow',
      'vignette',
      'duotone-tritone',
    ],
  },
  {
    category: 'distort',
    label: 'Distorsión',
    items: ['liquify', 'glass', 'rgb-glitch', 'prism-dispersion'],
  },
  {
    category: 'technical-pbr',
    label: 'Mapas técnicos',
    items: [
      'normal-map',
      'height-map',
      'roughness-map',
      'ambient-occlusion',
      'curvature-map',
      'seamless-texture',
      'channel-packing',
    ],
  },
  { category: 'photo', label: 'Fotografía', items: ['camera-raw'] },
];

export const DEFAULT_GAUSSIAN_BLUR: GaussianBlurData = {
  type: 'gaussian-blur',
  version: 1,
  radius: 8,
  intensity: 100,
  edgeMode: 'clamp',
  quality: 'balanced',
};

export const DEFAULT_MOTION_BLUR: MotionBlurData = {
  type: 'motion-blur',
  version: 1,
  mode: 'linear',
  distance: 24,
  angle: 0,
  centerX: 0.5,
  centerY: 0.5,
  samples: 24,
  quality: 'balanced',
  directionBalance: 0,
};

export const DEFAULT_SMART_SHARPEN: SmartSharpenData = {
  type: 'smart-sharpen',
  version: 1,
  amount: 80,
  radius: 1.6,
  threshold: 4,
  edgeProtection: 45,
  haloReduction: 40,
  noiseGuard: 25,
};

export const DEFAULT_REDUCE_NOISE: ReduceNoiseData = {
  type: 'reduce-noise',
  version: 1,
  luminanceStrength: 40,
  chromaStrength: 55,
  detailPreservation: 60,
  edgePreservation: 65,
  quality: 'balanced',
};

export const DEFAULT_BLOOM: BloomData = {
  type: 'bloom',
  version: 1,
  threshold: 62,
  intensity: 85,
  radius: 28,
  softness: 60,
  tintEnabled: false,
  tintColor: '#ffe3a8',
  saturation: 110,
  mix: 100,
};

export const DEFAULT_HALFTONE: HalftoneData = {
  type: 'halftone',
  version: 1,
  mode: 'circle',
  dotSize: 10,
  frequency: 1.0,
  angle: 45,
  contrast: 15,
  shapeSoftness: 12,
  inkColor: '#111111',
  paperColor: '#f8f6f0',
  preserveSourceColor: false,
  cmykAngles: { c: 15, m: 75, y: 0, k: 45 },
  channelSeparation: 100,
};

export const DEFAULT_MOSAIC: MosaicData = {
  type: 'mosaic',
  version: 1,
  mode: 'square',
  cellSize: 16,
  aspectRatio: 1.0,
  offsetX: 0,
  offsetY: 0,
  rotation: 0,
  sampling: 'average',
};

export const DEFAULT_LIQUIFY: LiquifyData = {
  type: 'liquify',
  version: 1,
  gridWidth: 192,
  gridHeight: 108,
  maxDisplacementPx: 256,
  meshIntensity: 100,
  edgeMode: 'clamp',
  lastTool: 'push',
  brushSize: 96,
  brushStrength: 55,
  brushHardness: 35,
  brushSpeed: 65,
};

export const DEFAULT_NORMAL_MAP: NormalMapData = {
  type: 'normal-map',
  version: 1,
  sourceLayerId: null,
  strength: 3.5,
  scaleX: 1.0,
  scaleY: 1.0,
  sampleRadius: 2,
  smoothing: 0,
  detailLevel: 65,
  invertX: false,
  invertY: false,
  convention: 'opengl',
  normalizeVectors: true,
  edgeMode: 'clamp',
  bitDepth: 8,
  lightPreviewEnabled: false,
  lightAzimuthDeg: -45,
  lightElevationDeg: 45,
  lightIntensity: 120,
};

export const DEFAULT_HEIGHT_MAP: HeightMapData = {
  type: 'height-map',
  version: 1,
  sourceLayerId: null,
  sourceChannel: 'luminance',
  contrast: 10,
  minLevel: 0,
  maxLevel: 1,
  invert: false,
  smoothing: 0,
  detailPreservation: 75,
  microDetail: 25,
  noiseReduction: 15,
  curvePoints: [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
  bitDepth: 16,
  reliefPreviewEnabled: false,
  lightAzimuthDeg: -45,
  lightElevationDeg: 45,
};

export const DEFAULT_ROUGHNESS_MAP: RoughnessMapData = {
  type: 'roughness-map',
  version: 1,
  sourceLayerId: null,
  baseRoughness: 55,
  varianceWeight: 55,
  contrast: 15,
  minLevel: 0.05,
  maxLevel: 0.95,
  invert: false,
  detailStrength: 50,
  smoothing: 1,
  noiseReduction: 20,
  outputMode: 'roughness',
  bitDepth: 8,
  specularPreviewEnabled: false,
  lightAzimuthDeg: -40,
  lightElevationDeg: 50,
};

export const DEFAULT_AMBIENT_OCCLUSION: AmbientOcclusionData = {
  type: 'ambient-occlusion',
  version: 1,
  sourceLayerId: null,
  radius: 14,
  intensity: 120,
  samples: 12,
  smoothing: 1,
  contrast: 10,
  distanceAttenuation: 65,
  invert: false,
  quality: 'balanced',
  edgeMode: 'clamp',
  bitDepth: 8,
  litPreviewEnabled: false,
};

export const DEFAULT_CURVATURE_MAP: CurvatureMapData = {
  type: 'curvature-map',
  version: 1,
  sourceLayerId: null,
  sourceKind: 'auto',
  mode: 'combined',
  radius: 2,
  intensity: 2.5,
  convexWeight: 100,
  concaveWeight: 100,
  contrast: 15,
  smoothing: 0.5,
  threshold: 2,
  invert: false,
  edgeMode: 'clamp',
  bitDepth: 8,
};

export const DEFAULT_SEAMLESS_TEXTURE: SeamlessTextureData = {
  type: 'seamless-texture',
  version: 1,
  sourceLayerId: null,
  mode: 'smart-edge-blend',
  offsetX: 50,
  offsetY: 50,
  blendWidth: 18,
  softness: 65,
  detailPreservation: 80,
  luminanceEqualization: 60,
  tileHorizontal: true,
  tileVertical: true,
  patternScale: 1,
  preview3x3: false,
  showSeamGuides: false,
};

const makeDefaultChannelRoute = (
  kind: ChannelRouteConfig['kind'],
  sourceChannel: ChannelRouteConfig['sourceChannel'],
  constantValue = 0
): ChannelRouteConfig => ({
  kind,
  layerId: null,
  sourceChannel,
  constantValue,
  invert: false,
  minOut: 0,
  maxOut: 1,
});

export const DEFAULT_CHANNEL_PACKING: ChannelPackingData = {
  type: 'channel-packing',
  version: 1,
  preset: 'orm',
  r: makeDefaultChannelRoute('self', 'r', 1),
  g: makeDefaultChannelRoute('self', 'g', 0.5),
  b: makeDefaultChannelRoute('constant', 'luminance', 0),
  a: makeDefaultChannelRoute('constant', 'a', 1),
  resampleMode: 'bilinear',
  bitDepth: 8,
  previewChannel: 'rgba',
};

export function createDefaultFilterData(
  type: ProfessionalFilterType,
  docSize?: { width: number; height: number }
): ProfessionalFilterData {
  switch (type) {
    case 'field-blur':
      return { type, version: 1, pins: [{ x: 0.5, y: 0.5, radius: 15 }], selected: 0 };
    case 'camera-raw': return rawSettings();
    case 'gaussian-blur':
      return { ...DEFAULT_GAUSSIAN_BLUR };
    case 'motion-blur':
      return { ...DEFAULT_MOTION_BLUR };
    case 'smart-sharpen':
      return { ...DEFAULT_SMART_SHARPEN };
    case 'median': return { type, version: 1, radius: 2 };
    case 'reduce-noise':
      return { ...DEFAULT_REDUCE_NOISE };
    case 'bloom':
      return { ...DEFAULT_BLOOM };
    case 'halftone':
      return {
        ...DEFAULT_HALFTONE,
        cmykAngles: { ...DEFAULT_HALFTONE.cmykAngles },
      };
    case 'mosaic':
      return { ...DEFAULT_MOSAIC };
    case 'liquify': {
      const dims = docSize
        ? computeLiquifyGridDimensions(docSize.width, docSize.height)
        : { gridWidth: DEFAULT_LIQUIFY.gridWidth, gridHeight: DEFAULT_LIQUIFY.gridHeight };
      return { ...DEFAULT_LIQUIFY, ...dims };
    }
    case 'normal-map':
      return { ...DEFAULT_NORMAL_MAP };
    case 'height-map':
      return {
        ...DEFAULT_HEIGHT_MAP,
        curvePoints: DEFAULT_HEIGHT_MAP.curvePoints.map(p => ({ ...p })),
      };
    case 'roughness-map':
      return { ...DEFAULT_ROUGHNESS_MAP };
    case 'ambient-occlusion':
      return { ...DEFAULT_AMBIENT_OCCLUSION };
    case 'curvature-map':
      return { ...DEFAULT_CURVATURE_MAP };
    case 'seamless-texture':
      return { ...DEFAULT_SEAMLESS_TEXTURE };
    case 'channel-packing':
      return {
        ...DEFAULT_CHANNEL_PACKING,
        r: { ...DEFAULT_CHANNEL_PACKING.r },
        g: { ...DEFAULT_CHANNEL_PACKING.g },
        b: { ...DEFAULT_CHANNEL_PACKING.b },
        a: { ...DEFAULT_CHANNEL_PACKING.a },
      };
    default:
      if (isStage15CreativeFilterType(type)) {
        return createDefaultCreativeFilterData(type);
      }
      return { ...DEFAULT_GAUSSIAN_BLUR };
  }
}

export const FILTER_REGISTRY: Record<ProfessionalFilterType, FilterDescriptor> = {
  'camera-raw': {
    id: 'camera-raw', name: 'Camera Raw', category: 'photo', categoryLabel: 'Fotografía',
    description: 'Revelado fotográfico', supportsSmartObject: true, supportsDestructive: false,
    isInteractiveWorkspace: true, createDefaultData: () => rawSettings(),
    builtInPresets: rawPresets.map(([name, values], i) => ({ id: 'raw-' + i, name, builtIn: true, data: rawSettings(values) })),
  },
  'field-blur': {
    id: 'field-blur', name: 'Desenfoque de campo', category: 'blur', categoryLabel: 'Desenfoque',
    description: 'Ajusta el desenfoque por puntos.', supportsSmartObject: true, supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('field-blur'), builtInPresets: [],
  },
  'gaussian-blur': {
    id: 'gaussian-blur',
    name: 'Desenfoque gaussiano',
    category: 'blur',
    categoryLabel: 'Desenfoque',
    description: 'Desenfoque separable preciso con control de bordes y transparencia limpia.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('gaussian-blur'),
    builtInPresets: [
      { id: 'gb-subtle', name: 'Sutil (3 px)', builtIn: true, data: { ...DEFAULT_GAUSSIAN_BLUR, radius: 3, intensity: 100 } },
      { id: 'gb-bokeh', name: 'Fondo suave (24 px)', builtIn: true, data: { ...DEFAULT_GAUSSIAN_BLUR, radius: 24, intensity: 100, quality: 'high' } },
      { id: 'gb-dream', name: 'Velo difuso (55%)', builtIn: true, data: { ...DEFAULT_GAUSSIAN_BLUR, radius: 14, intensity: 55 } },
    ],
  },
  'motion-blur': {
    id: 'motion-blur',
    name: 'Desenfoque de movimiento',
    category: 'blur',
    categoryLabel: 'Desenfoque',
    description: 'Simulación de movimiento Lineal, Radial o Zoom con punto focal editable en el lienzo.',
    supportsSmartObject: true,
    supportsDestructive: true,
    hasCanvasHandles: true,
    createDefaultData: () => createDefaultFilterData('motion-blur'),
    builtInPresets: [
      { id: 'mb-pan', name: 'Barrido horizontal', builtIn: true, data: { ...DEFAULT_MOTION_BLUR, mode: 'linear', distance: 32, angle: 0 } },
      { id: 'mb-spin', name: 'Giro radial', builtIn: true, data: { ...DEFAULT_MOTION_BLUR, mode: 'radial', distance: 26, samples: 32 } },
      { id: 'mb-zoom', name: 'Velocidad Zoom', builtIn: true, data: { ...DEFAULT_MOTION_BLUR, mode: 'zoom', distance: 35, samples: 32 } },
    ],
  },
  'smart-sharpen': {
    id: 'smart-sharpen',
    name: 'Enfoque inteligente',
    category: 'sharpen-noise',
    categoryLabel: 'Nitidez y ruido',
    description: 'Realce perceptual controlado con protección de bordes, reducción de halos y guardia contra ruido.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('smart-sharpen'),
    builtInPresets: [
      { id: 'ss-web', name: 'Nitidez editorial', builtIn: true, data: { ...DEFAULT_SMART_SHARPEN, amount: 75, radius: 1.2, threshold: 4, haloReduction: 50 } },
      { id: 'ss-portrait', name: 'Retrato seguro', builtIn: true, data: { ...DEFAULT_SMART_SHARPEN, amount: 55, radius: 1.4, threshold: 10, edgeProtection: 70, noiseGuard: 60 } },
      { id: 'ss-crisp', name: 'Microdetalle alto', builtIn: true, data: { ...DEFAULT_SMART_SHARPEN, amount: 145, radius: 2.0, threshold: 2, haloReduction: 60 } },
    ],
  },
  median: {
    id: 'median',
    name: 'Mediana',
    category: 'sharpen-noise',
    categoryLabel: 'Nitidez y ruido',
    description: 'Sobre un objeto inteligente usar effects.action con action filter y kind median. En Propiedades elegir un radio entero de 0 a 8 px. Filtra cada canal RGBA en un cuadrado con borde repetido. Cero conserva el original. Revisar los detalles finos y la transparencia.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('median'),
    builtInPresets: [],
  },
  'reduce-noise': {
    id: 'reduce-noise',
    name: 'Reducir ruido',
    category: 'sharpen-noise',
    categoryLabel: 'Nitidez y ruido',
    description: 'Filtrado bilateral algorítmico con separación independiente de luminancia y crominancia.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('reduce-noise'),
    builtInPresets: [
      { id: 'rn-chroma', name: 'Solo ruido de color', builtIn: true, data: { ...DEFAULT_REDUCE_NOISE, luminanceStrength: 12, chromaStrength: 80, detailPreservation: 78 } },
      { id: 'rn-iso', name: 'ISO alto equilibrado', builtIn: true, data: { ...DEFAULT_REDUCE_NOISE, luminanceStrength: 55, chromaStrength: 70, detailPreservation: 55, edgePreservation: 70 } },
      { id: 'rn-smooth', name: 'Limpieza intensa', builtIn: true, data: { ...DEFAULT_REDUCE_NOISE, luminanceStrength: 82, chromaStrength: 88, detailPreservation: 40, quality: 'high' } },
    ],
  },
  bloom: {
    id: 'bloom',
    name: 'Resplandor (Bloom)',
    category: 'effects',
    categoryLabel: 'Efectos',
    description: 'Halo luminoso multirresolución sobre altas luces respetando la gestión de color.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('bloom'),
    builtInPresets: [
      { id: 'bl-cine', name: 'Cinematográfico cálido', builtIn: true, data: { ...DEFAULT_BLOOM, threshold: 66, intensity: 75, radius: 36, tintEnabled: true, tintColor: '#ffd399' } },
      { id: 'bl-neon', name: 'Neón intenso', builtIn: true, data: { ...DEFAULT_BLOOM, threshold: 45, intensity: 140, radius: 42, saturation: 145 } },
      { id: 'bl-soft', name: 'Orton suave', builtIn: true, data: { ...DEFAULT_BLOOM, threshold: 35, intensity: 60, radius: 52, softness: 85 } },
    ],
  },
  halftone: {
    id: 'halftone',
    name: 'Semitono (Halftone)',
    category: 'effects',
    categoryLabel: 'Efectos',
    description: 'Trama gráfica en coordenadas del documento (puntos, líneas y simulación CMYK).',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('halftone'),
    builtInPresets: [
      { id: 'ht-print', name: 'Cómic clásico', builtIn: true, data: { ...DEFAULT_HALFTONE, mode: 'circle', dotSize: 10, angle: 45, contrast: 25 } },
      { id: 'ht-cmyk', name: 'Simulación CMYK', builtIn: true, data: { ...DEFAULT_HALFTONE, mode: 'cmyk', dotSize: 12, contrast: 15, channelSeparation: 100 } },
      { id: 'ht-lines', name: 'Grabado en líneas', builtIn: true, data: { ...DEFAULT_HALFTONE, mode: 'line', dotSize: 8, angle: 0, contrast: 30 } },
    ],
  },
  mosaic: {
    id: 'mosaic',
    name: 'Mosaico / Pixelado',
    category: 'effects',
    categoryLabel: 'Efectos',
    description: 'Teselado uniforme estable en coordenadas del documento (cuadrados, rectángulos y hexágonos).',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('mosaic'),
    builtInPresets: [
      { id: 'ms-pixel', name: 'Pixelado clásico', builtIn: true, data: { ...DEFAULT_MOSAIC, mode: 'square', cellSize: 16 } },
      { id: 'ms-hex', name: 'Panal hexagonal', builtIn: true, data: { ...DEFAULT_MOSAIC, mode: 'hexagon', cellSize: 22 } },
      { id: 'ms-bricks', name: 'Bloques panorámicos', builtIn: true, data: { ...DEFAULT_MOSAIC, mode: 'rectangle', cellSize: 18, aspectRatio: 2.2 } },
    ],
  },
  liquify: {
    id: 'liquify',
    name: 'Licuar',
    category: 'distort',
    categoryLabel: 'Distorsión',
    description: 'Deformación interactiva por campo de desplazamiento con reconstrucción y máscara congelada.',
    supportsSmartObject: true,
    supportsDestructive: true,
    isInteractiveWorkspace: true,
    createDefaultData: () => createDefaultFilterData('liquify'),
    builtInPresets: [],
  },
  'normal-map': {
    id: 'normal-map',
    name: 'Normal Map',
    category: 'technical-pbr',
    categoryLabel: 'Mapas técnicos',
    description: 'Genera normales en Tangent Space (OpenGL Y+ / DirectX Y-) desde mapa de altura o luminancia.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('normal-map'),
    builtInPresets: [
      { id: 'nm-ogl', name: 'OpenGL (Y+) Estándar', builtIn: true, data: { ...DEFAULT_NORMAL_MAP, convention: 'opengl', strength: 3.5 } },
      { id: 'nm-dx', name: 'DirectX (Y-) Unreal/3ds', builtIn: true, data: { ...DEFAULT_NORMAL_MAP, convention: 'directx', strength: 3.5 } },
      { id: 'nm-tile-crisp', name: 'Relieve fino repetible', builtIn: true, data: { ...DEFAULT_NORMAL_MAP, strength: 5.5, sampleRadius: 1, detailLevel: 90, edgeMode: 'repeat' } },
    ],
  },
  'height-map': {
    id: 'height-map',
    name: 'Height Map',
    category: 'technical-pbr',
    categoryLabel: 'Mapas técnicos',
    description: 'Mapa de desplazamiento en escala de grises con curvas de altura, microdetalle y precisión de hasta 16 bits.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('height-map'),
    builtInPresets: [
      { id: 'hm-clean', name: 'Altura equilibrada (16-bit)', builtIn: true, data: { ...DEFAULT_HEIGHT_MAP, bitDepth: 16 } },
      { id: 'hm-macro', name: 'Volumen suave (sin ruido)', builtIn: true, data: { ...DEFAULT_HEIGHT_MAP, smoothing: 4, noiseReduction: 55, microDetail: 10 } },
      { id: 'hm-micro', name: 'Microdetalle nítido', builtIn: true, data: { ...DEFAULT_HEIGHT_MAP, contrast: 28, detailPreservation: 90, microDetail: 65 } },
    ],
  },
  'roughness-map': {
    id: 'roughness-map',
    name: 'Roughness Map',
    category: 'technical-pbr',
    categoryLabel: 'Mapas técnicos',
    description: 'Estimación artística de rugosidad/brillo basada en varianza superficial y niveles editables.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('roughness-map'),
    builtInPresets: [
      { id: 'rm-matte', name: 'Mate / Piedra', builtIn: true, data: { ...DEFAULT_ROUGHNESS_MAP, baseRoughness: 75, minLevel: 0.45, maxLevel: 0.98 } },
      { id: 'rm-satin', name: 'Satinado PBR', builtIn: true, data: { ...DEFAULT_ROUGHNESS_MAP, baseRoughness: 45, minLevel: 0.15, maxLevel: 0.78 } },
      { id: 'rm-gloss', name: 'Glossiness (Invertido)', builtIn: true, data: { ...DEFAULT_ROUGHNESS_MAP, outputMode: 'glossiness', baseRoughness: 45 } },
    ],
  },
  'ambient-occlusion': {
    id: 'ambient-occlusion',
    name: 'Ambient Occlusion',
    category: 'technical-pbr',
    categoryLabel: 'Mapas técnicos',
    description: 'Oclusión ambiental direccional (HBAO 2D) por trazado de horizontes sobre mapa de altura.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('ambient-occlusion'),
    builtInPresets: [
      { id: 'ao-contact', name: 'Contacto nítido', builtIn: true, data: { ...DEFAULT_AMBIENT_OCCLUSION, radius: 10, intensity: 140, samples: 12 } },
      { id: 'ao-soft', name: 'Cavidad amplia', builtIn: true, data: { ...DEFAULT_AMBIENT_OCCLUSION, radius: 28, intensity: 115, smoothing: 2.5, quality: 'high' } },
      { id: 'ao-tile', name: 'Repetible (Seamless)', builtIn: true, data: { ...DEFAULT_AMBIENT_OCCLUSION, edgeMode: 'repeat', radius: 16 } },
    ],
  },
  'curvature-map': {
    id: 'curvature-map',
    name: 'Curvature Map',
    category: 'technical-pbr',
    categoryLabel: 'Mapas técnicos',
    description: 'Curvatura diferencial convexa/cóncava desde altura o normales para máscaras de desgaste y suciedad.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('curvature-map'),
    builtInPresets: [
      { id: 'cm-edgewear', name: 'Desgaste de bordes (Convexo)', builtIn: true, data: { ...DEFAULT_CURVATURE_MAP, mode: 'convex', intensity: 3.5, contrast: 25 } },
      { id: 'cm-crevice', name: 'Grietas y cavidades (Cóncavo)', builtIn: true, data: { ...DEFAULT_CURVATURE_MAP, mode: 'concave', intensity: 3.5, contrast: 25 } },
      { id: 'cm-balanced', name: 'Dual Neutro 50%', builtIn: true, data: { ...DEFAULT_CURVATURE_MAP, mode: 'combined', intensity: 2.5 } },
    ],
  },
  'seamless-texture': {
    id: 'seamless-texture',
    name: 'Seamless Texture',
    category: 'technical-pbr',
    categoryLabel: 'Mapas técnicos',
    description: 'Textura repetible H/V con separación de frecuencias y preservación de microdetalle sin desenfoque global.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('seamless-texture'),
    builtInPresets: [
      { id: 'st-smart', name: 'Fusión por frecuencia', builtIn: true, data: { ...DEFAULT_SEAMLESS_TEXTURE, mode: 'frequency-seam-fix', blendWidth: 20, detailPreservation: 85 } },
      { id: 'st-offset', name: 'Offset + Reparación suave', builtIn: true, data: { ...DEFAULT_SEAMLESS_TEXTURE, mode: 'smart-edge-blend', offsetX: 50, offsetY: 50, blendWidth: 16 } },
      { id: 'st-mirror', name: 'Simetría especular', builtIn: true, data: { ...DEFAULT_SEAMLESS_TEXTURE, mode: 'mirror-symmetry', blendWidth: 18 } },
    ],
  },
  'channel-packing': {
    id: 'channel-packing',
    name: 'Channel Packing',
    category: 'technical-pbr',
    categoryLabel: 'Mapas técnicos',
    description: 'Empaquetado exacto por canales (ORM, RMA, Unity/Unreal) en datos lineales sin alteración sRGB.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultFilterData('channel-packing'),
    builtInPresets: [
      {
        id: 'cp-orm',
        name: 'ORM (R:AO G:Roughness B:Metallic)',
        builtIn: true,
        data: { ...DEFAULT_CHANNEL_PACKING, preset: 'orm' },
      },
      {
        id: 'cp-rma',
        name: 'RMA (R:Roughness G:Metallic B:AO)',
        builtIn: true,
        data: {
          ...DEFAULT_CHANNEL_PACKING,
          preset: 'rma',
          r: makeDefaultChannelRoute('self', 'r', 0.5),
          g: makeDefaultChannelRoute('constant', 'luminance', 0),
          b: makeDefaultChannelRoute('self', 'g', 1),
        },
      },
    ],
  },
  ...CREATIVE_FILTER_REGISTRY,
};

export function isStage2PbrFilterType(type: unknown): boolean {
  return typeof type === 'string' && (STAGE2_PBR_FILTER_TYPES as readonly string[]).includes(type);
}

export function isProfessionalFilterType(type: unknown): type is ProfessionalFilterType {
  return typeof type === 'string' && (PROFESSIONAL_FILTER_TYPES as readonly string[]).includes(type);
}

export function getFilterTypeName(type: ProfessionalFilterType): string {
  return FILTER_REGISTRY[type]?.name ?? type;
}

export function getFilterDescriptor(type: ProfessionalFilterType): FilterDescriptor {
  return FILTER_REGISTRY[type];
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const num = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function safeHex(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim().toLowerCase();
  }
  return fallback;
}

function safeQuality(val: unknown, fallback: FilterQuality = 'balanced'): FilterQuality {
  return val === 'fast' || val === 'balanced' || val === 'high' ? val : fallback;
}

function safeEdgeMode(val: unknown, fallback: FilterEdgeMode = 'clamp'): FilterEdgeMode {
  return val === 'clamp' || val === 'transparent' || val === 'mirror' ? val : fallback;
}

function safeTechEdgeMode(val: unknown, fallback: TechnicalEdgeMode = 'clamp'): TechnicalEdgeMode {
  return val === 'clamp' || val === 'mirror' || val === 'repeat' ? val : fallback;
}

function safeBitDepth(val: unknown, fallback: TechnicalBitDepth = 8): TechnicalBitDepth {
  return val === 16 ? 16 : val === 8 ? 8 : fallback;
}

function safeLayerIdRef(val: unknown): string | null {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

function normalizeChannelRoute(raw: unknown, fallback: ChannelRouteConfig): ChannelRouteConfig {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const o = raw as Record<string, unknown>;
  const kind =
    o.kind === 'self' || o.kind === 'layer' || o.kind === 'mask' || o.kind === 'constant'
      ? o.kind
      : fallback.kind;
  const sourceChannel =
    o.sourceChannel === 'luminance' ||
    o.sourceChannel === 'r' ||
    o.sourceChannel === 'g' ||
    o.sourceChannel === 'b' ||
    o.sourceChannel === 'a'
      ? o.sourceChannel
      : fallback.sourceChannel;
  const minOut = clamp(o.minOut, 0, 0.99, fallback.minOut);
  const maxOut = clamp(o.maxOut, minOut + 0.01, 1, fallback.maxOut);
  return {
    kind,
    layerId: safeLayerIdRef(o.layerId),
    sourceChannel,
    constantValue: clamp(o.constantValue, 0, 1, fallback.constantValue),
    invert: Boolean(o.invert),
    minOut,
    maxOut,
  };
}

function normalizeHeightCurve(raw: unknown): HeightCurvePoint[] {
  if (!Array.isArray(raw) || raw.length < 2) {
    return DEFAULT_HEIGHT_MAP.curvePoints.map(p => ({ ...p }));
  }
  const cleaned: HeightCurvePoint[] = raw
    .filter(pt => pt && typeof pt === 'object')
    .slice(0, 16)
    .map(pt => {
      const p = pt as Record<string, unknown>;
      return {
        x: clamp(p.x, 0, 1, 0.5),
        y: clamp(p.y, 0, 1, 0.5),
      };
    })
    .sort((a, b) => a.x - b.x);
  if (cleaned.length < 2) {
    return DEFAULT_HEIGHT_MAP.curvePoints.map(p => ({ ...p }));
  }
  cleaned[0].x = 0;
  cleaned[cleaned.length - 1].x = 1;
  return cleaned;
}

export function normalizeFilterData(
  raw: unknown,
  expectedType?: ProfessionalFilterType
): ProfessionalFilterData | null {
  if (!raw || typeof raw !== 'object') {
    return expectedType ? createDefaultFilterData(expectedType) : null;
  }
  const obj = raw as Record<string, unknown>;
  const type = (expectedType ?? obj.type) as ProfessionalFilterType;
  if (!isProfessionalFilterType(type)) return null;

  switch (type) {
    case 'field-blur': {
      if (!Array.isArray(obj.pins) || !obj.pins.length) return createDefaultFilterData(type);
      const pins = obj.pins.slice(0, 16).map(pin => ({
        x: clamp(pin?.x, 0, 1, 0.5), y: clamp(pin?.y, 0, 1, 0.5), radius: clamp(pin?.radius, 0, 150, 0),
      }));
      return { type, version: 1, pins, selected: Math.round(clamp(obj.selected, 0, pins.length - 1, 0)) };
    }
    case 'camera-raw': return rawSettings(obj);
    case 'gaussian-blur':
      return {
        type: 'gaussian-blur',
        version: 1,
        radius: clamp(obj.radius, 0, 150, DEFAULT_GAUSSIAN_BLUR.radius),
        intensity: clamp(obj.intensity, 0, 100, DEFAULT_GAUSSIAN_BLUR.intensity),
        edgeMode: safeEdgeMode(obj.edgeMode, DEFAULT_GAUSSIAN_BLUR.edgeMode),
        quality: safeQuality(obj.quality, DEFAULT_GAUSSIAN_BLUR.quality),
      };
    case 'motion-blur': {
      const mode =
        obj.mode === 'linear' || obj.mode === 'radial' || obj.mode === 'zoom'
          ? obj.mode
          : DEFAULT_MOTION_BLUR.mode;
      return {
        type: 'motion-blur',
        version: 1,
        mode,
        distance: clamp(obj.distance, 0, mode === 'linear' ? 2000 : 250, DEFAULT_MOTION_BLUR.distance),
        angle: clamp(obj.angle, -180, 180, DEFAULT_MOTION_BLUR.angle),
        centerX: clamp(obj.centerX, 0, 1, DEFAULT_MOTION_BLUR.centerX),
        centerY: clamp(obj.centerY, 0, 1, DEFAULT_MOTION_BLUR.centerY),
        samples: Math.round(clamp(obj.samples, 8, 64, DEFAULT_MOTION_BLUR.samples)),
        quality: safeQuality(obj.quality, DEFAULT_MOTION_BLUR.quality),
        directionBalance: clamp(
          obj.directionBalance,
          -100,
          100,
          DEFAULT_MOTION_BLUR.directionBalance
        ),
      };
    }
    case 'smart-sharpen':
      return {
        type: 'smart-sharpen',
        version: 1,
        amount: clamp(obj.amount, 0, 300, DEFAULT_SMART_SHARPEN.amount),
        radius: clamp(obj.radius, 0.2, 15, DEFAULT_SMART_SHARPEN.radius),
        threshold: clamp(obj.threshold, 0, 64, DEFAULT_SMART_SHARPEN.threshold),
        edgeProtection: clamp(obj.edgeProtection, 0, 100, DEFAULT_SMART_SHARPEN.edgeProtection),
        haloReduction: clamp(obj.haloReduction, 0, 100, DEFAULT_SMART_SHARPEN.haloReduction),
        noiseGuard: clamp(obj.noiseGuard, 0, 100, DEFAULT_SMART_SHARPEN.noiseGuard),
      };
    case 'median': return { type, version: 1, radius: Math.round(clamp(obj.radius, 0, 8, 2)) };
    case 'reduce-noise':
      return {
        type: 'reduce-noise',
        version: 1,
        luminanceStrength: clamp(
          obj.luminanceStrength,
          0,
          100,
          DEFAULT_REDUCE_NOISE.luminanceStrength
        ),
        chromaStrength: clamp(obj.chromaStrength, 0, 100, DEFAULT_REDUCE_NOISE.chromaStrength),
        detailPreservation: clamp(
          obj.detailPreservation,
          0,
          100,
          DEFAULT_REDUCE_NOISE.detailPreservation
        ),
        edgePreservation: clamp(
          obj.edgePreservation,
          0,
          100,
          DEFAULT_REDUCE_NOISE.edgePreservation
        ),
        quality: safeQuality(obj.quality, DEFAULT_REDUCE_NOISE.quality),
      };
    case 'bloom':
      return {
        type: 'bloom',
        version: 1,
        threshold: clamp(obj.threshold, 0, 100, DEFAULT_BLOOM.threshold),
        intensity: clamp(obj.intensity, 0, 200, DEFAULT_BLOOM.intensity),
        radius: clamp(obj.radius, 1, 150, DEFAULT_BLOOM.radius),
        softness: clamp(obj.softness, 0, 100, DEFAULT_BLOOM.softness),
        tintEnabled: Boolean(obj.tintEnabled),
        tintColor: safeHex(obj.tintColor, DEFAULT_BLOOM.tintColor),
        saturation: clamp(obj.saturation, 0, 200, DEFAULT_BLOOM.saturation),
        mix: clamp(obj.mix, 0, 100, DEFAULT_BLOOM.mix),
      };
    case 'halftone': {
      const mode =
        obj.mode === 'circle' || obj.mode === 'line' || obj.mode === 'pen' || obj.mode === 'cmyk' || obj.mode === 'square'
          ? obj.mode
          : DEFAULT_HALFTONE.mode;
      const rawAngles = (obj.cmykAngles && typeof obj.cmykAngles === 'object'
        ? obj.cmykAngles
        : {}) as Record<string, unknown>;
      return {
        type: 'halftone',
        version: 1,
        mode,
        dotSize: clamp(obj.dotSize, 2, 80, DEFAULT_HALFTONE.dotSize),
        frequency: clamp(obj.frequency, 0.2, 4.0, DEFAULT_HALFTONE.frequency),
        angle: clamp(obj.angle, -180, 180, DEFAULT_HALFTONE.angle),
        contrast: clamp(obj.contrast, -50, 100, DEFAULT_HALFTONE.contrast),
        shapeSoftness: clamp(obj.shapeSoftness, 0, 100, DEFAULT_HALFTONE.shapeSoftness),
        inkColor: safeHex(obj.inkColor, DEFAULT_HALFTONE.inkColor),
        paperColor: safeHex(obj.paperColor, DEFAULT_HALFTONE.paperColor),
        preserveSourceColor: Boolean(obj.preserveSourceColor),
        cmykAngles: {
          c: clamp(rawAngles.c, -180, 180, DEFAULT_HALFTONE.cmykAngles.c),
          m: clamp(rawAngles.m, -180, 180, DEFAULT_HALFTONE.cmykAngles.m),
          y: clamp(rawAngles.y, -180, 180, DEFAULT_HALFTONE.cmykAngles.y),
          k: clamp(rawAngles.k, -180, 180, DEFAULT_HALFTONE.cmykAngles.k),
        },
        channelSeparation: clamp(
          obj.channelSeparation,
          0,
          100,
          DEFAULT_HALFTONE.channelSeparation
        ),
      };
    }
    case 'mosaic': {
      const mode =
        obj.mode === 'square' || obj.mode === 'rectangle' || obj.mode === 'hexagon'
          ? obj.mode
          : DEFAULT_MOSAIC.mode;
      const sampling = obj.sampling === 'center' || obj.sampling === 'average' ? obj.sampling : 'average';
      return {
        type: 'mosaic',
        version: 1,
        mode,
        cellSize: clamp(obj.cellSize, 2, 160, DEFAULT_MOSAIC.cellSize),
        aspectRatio: clamp(obj.aspectRatio, 0.25, 4.0, DEFAULT_MOSAIC.aspectRatio),
        offsetX: clamp(obj.offsetX, -200, 200, DEFAULT_MOSAIC.offsetX),
        offsetY: clamp(obj.offsetY, -200, 200, DEFAULT_MOSAIC.offsetY),
        rotation: clamp(obj.rotation, -180, 180, DEFAULT_MOSAIC.rotation),
        sampling,
      };
    }
    case 'liquify': {
      const edgeMode = obj.edgeMode === 'transparent' ? 'transparent' : 'clamp';
      const validTools = ['push', 'bloat', 'pucker', 'twirl', 'reconstruct', 'freeze', 'thaw'];
      const lastTool =
        typeof obj.lastTool === 'string' && validTools.includes(obj.lastTool)
          ? (obj.lastTool as LiquifyData['lastTool'])
          : 'push';
      return {
        type: 'liquify',
        version: 1,
        gridWidth: Math.round(clamp(obj.gridWidth, 8, 512, DEFAULT_LIQUIFY.gridWidth)),
        gridHeight: Math.round(clamp(obj.gridHeight, 8, 512, DEFAULT_LIQUIFY.gridHeight)),
        maxDisplacementPx: clamp(
          obj.maxDisplacementPx,
          16,
          1024,
          DEFAULT_LIQUIFY.maxDisplacementPx
        ),
        meshIntensity: clamp(obj.meshIntensity, 0, 100, DEFAULT_LIQUIFY.meshIntensity),
        edgeMode,
        encodedFieldBase64:
          typeof obj.encodedFieldBase64 === 'string' ? obj.encodedFieldBase64 : undefined,
        encodedFreezeBase64:
          typeof obj.encodedFreezeBase64 === 'string' ? obj.encodedFreezeBase64 : undefined,
        lastTool,
        brushSize: clamp(obj.brushSize, 10, 400, DEFAULT_LIQUIFY.brushSize ?? 96),
        brushStrength: clamp(obj.brushStrength, 1, 100, DEFAULT_LIQUIFY.brushStrength ?? 55),
        brushHardness: clamp(obj.brushHardness, 0, 100, DEFAULT_LIQUIFY.brushHardness ?? 35),
        brushSpeed: clamp(obj.brushSpeed, 10, 100, DEFAULT_LIQUIFY.brushSpeed ?? 65),
      };
    }
    case 'normal-map':
      return {
        type: 'normal-map',
        version: 1,
        sourceLayerId: safeLayerIdRef(obj.sourceLayerId),
        strength: clamp(obj.strength, 0.1, 20, DEFAULT_NORMAL_MAP.strength),
        scaleX: clamp(obj.scaleX, 0.1, 5, DEFAULT_NORMAL_MAP.scaleX),
        scaleY: clamp(obj.scaleY, 0.1, 5, DEFAULT_NORMAL_MAP.scaleY),
        sampleRadius: Math.round(clamp(obj.sampleRadius, 1, 8, DEFAULT_NORMAL_MAP.sampleRadius)),
        smoothing: clamp(obj.smoothing, 0, 20, DEFAULT_NORMAL_MAP.smoothing),
        detailLevel: clamp(obj.detailLevel, 0, 100, DEFAULT_NORMAL_MAP.detailLevel),
        invertX: Boolean(obj.invertX),
        invertY: Boolean(obj.invertY),
        convention: obj.convention === 'directx' ? 'directx' : 'opengl',
        normalizeVectors: obj.normalizeVectors !== false,
        edgeMode: safeTechEdgeMode(obj.edgeMode, DEFAULT_NORMAL_MAP.edgeMode),
        bitDepth: safeBitDepth(obj.bitDepth, DEFAULT_NORMAL_MAP.bitDepth),
        lightPreviewEnabled: Boolean(obj.lightPreviewEnabled),
        lightAzimuthDeg: clamp(obj.lightAzimuthDeg, -180, 180, DEFAULT_NORMAL_MAP.lightAzimuthDeg ?? -45),
        lightElevationDeg: clamp(obj.lightElevationDeg, 5, 88, DEFAULT_NORMAL_MAP.lightElevationDeg ?? 45),
        lightIntensity: clamp(obj.lightIntensity, 0, 200, DEFAULT_NORMAL_MAP.lightIntensity ?? 120),
      };
    case 'height-map': {
      const ch =
        obj.sourceChannel === 'r' ||
        obj.sourceChannel === 'g' ||
        obj.sourceChannel === 'b' ||
        obj.sourceChannel === 'alpha' ||
        obj.sourceChannel === 'luminance'
          ? obj.sourceChannel
          : DEFAULT_HEIGHT_MAP.sourceChannel;
      const minLevel = clamp(obj.minLevel, 0, 0.96, DEFAULT_HEIGHT_MAP.minLevel);
      const maxLevel = clamp(obj.maxLevel, minLevel + 0.02, 1, DEFAULT_HEIGHT_MAP.maxLevel);
      return {
        type: 'height-map',
        version: 1,
        sourceLayerId: safeLayerIdRef(obj.sourceLayerId),
        sourceChannel: ch,
        contrast: clamp(obj.contrast, -100, 100, DEFAULT_HEIGHT_MAP.contrast),
        minLevel,
        maxLevel,
        invert: Boolean(obj.invert),
        smoothing: clamp(obj.smoothing, 0, 25, DEFAULT_HEIGHT_MAP.smoothing),
        detailPreservation: clamp(obj.detailPreservation, 0, 100, DEFAULT_HEIGHT_MAP.detailPreservation),
        microDetail: clamp(obj.microDetail, 0, 100, DEFAULT_HEIGHT_MAP.microDetail),
        noiseReduction: clamp(obj.noiseReduction, 0, 100, DEFAULT_HEIGHT_MAP.noiseReduction),
        curvePoints: normalizeHeightCurve(obj.curvePoints),
        bitDepth: safeBitDepth(obj.bitDepth, DEFAULT_HEIGHT_MAP.bitDepth),
        reliefPreviewEnabled: Boolean(obj.reliefPreviewEnabled),
        lightAzimuthDeg: clamp(obj.lightAzimuthDeg, -180, 180, DEFAULT_HEIGHT_MAP.lightAzimuthDeg ?? -45),
        lightElevationDeg: clamp(obj.lightElevationDeg, 5, 88, DEFAULT_HEIGHT_MAP.lightElevationDeg ?? 45),
      };
    }
    case 'roughness-map': {
      const minLevel = clamp(obj.minLevel, 0, 0.96, DEFAULT_ROUGHNESS_MAP.minLevel);
      const maxLevel = clamp(obj.maxLevel, minLevel + 0.02, 1, DEFAULT_ROUGHNESS_MAP.maxLevel);
      return {
        type: 'roughness-map',
        version: 1,
        sourceLayerId: safeLayerIdRef(obj.sourceLayerId),
        baseRoughness: clamp(obj.baseRoughness, 0, 100, DEFAULT_ROUGHNESS_MAP.baseRoughness),
        varianceWeight: clamp(obj.varianceWeight, 0, 100, DEFAULT_ROUGHNESS_MAP.varianceWeight),
        contrast: clamp(obj.contrast, -100, 100, DEFAULT_ROUGHNESS_MAP.contrast),
        minLevel,
        maxLevel,
        invert: Boolean(obj.invert),
        detailStrength: clamp(obj.detailStrength, 0, 100, DEFAULT_ROUGHNESS_MAP.detailStrength),
        smoothing: clamp(obj.smoothing, 0, 20, DEFAULT_ROUGHNESS_MAP.smoothing),
        noiseReduction: clamp(obj.noiseReduction, 0, 100, DEFAULT_ROUGHNESS_MAP.noiseReduction),
        outputMode: obj.outputMode === 'glossiness' ? 'glossiness' : 'roughness',
        bitDepth: safeBitDepth(obj.bitDepth, DEFAULT_ROUGHNESS_MAP.bitDepth),
        specularPreviewEnabled: Boolean(obj.specularPreviewEnabled),
        lightAzimuthDeg: clamp(obj.lightAzimuthDeg, -180, 180, DEFAULT_ROUGHNESS_MAP.lightAzimuthDeg ?? -40),
        lightElevationDeg: clamp(obj.lightElevationDeg, 5, 88, DEFAULT_ROUGHNESS_MAP.lightElevationDeg ?? 50),
      };
    }
    case 'ambient-occlusion':
      return {
        type: 'ambient-occlusion',
        version: 1,
        sourceLayerId: safeLayerIdRef(obj.sourceLayerId),
        radius: clamp(obj.radius, 2, 64, DEFAULT_AMBIENT_OCCLUSION.radius),
        intensity: clamp(obj.intensity, 0, 250, DEFAULT_AMBIENT_OCCLUSION.intensity),
        samples: Math.round(clamp(obj.samples, 4, 24, DEFAULT_AMBIENT_OCCLUSION.samples)),
        smoothing: clamp(obj.smoothing, 0, 16, DEFAULT_AMBIENT_OCCLUSION.smoothing),
        contrast: clamp(obj.contrast, -50, 100, DEFAULT_AMBIENT_OCCLUSION.contrast),
        distanceAttenuation: clamp(obj.distanceAttenuation, 0, 100, DEFAULT_AMBIENT_OCCLUSION.distanceAttenuation),
        invert: Boolean(obj.invert),
        quality: safeQuality(obj.quality, DEFAULT_AMBIENT_OCCLUSION.quality),
        edgeMode: safeTechEdgeMode(obj.edgeMode, DEFAULT_AMBIENT_OCCLUSION.edgeMode),
        bitDepth: safeBitDepth(obj.bitDepth, DEFAULT_AMBIENT_OCCLUSION.bitDepth),
        litPreviewEnabled: Boolean(obj.litPreviewEnabled),
      };
    case 'curvature-map': {
      const sourceKind =
        obj.sourceKind === 'height' || obj.sourceKind === 'normal' || obj.sourceKind === 'auto'
          ? obj.sourceKind
          : DEFAULT_CURVATURE_MAP.sourceKind;
      const mode =
        obj.mode === 'combined' ||
        obj.mode === 'convex' ||
        obj.mode === 'concave' ||
        obj.mode === 'signed'
          ? obj.mode
          : DEFAULT_CURVATURE_MAP.mode;
      return {
        type: 'curvature-map',
        version: 1,
        sourceLayerId: safeLayerIdRef(obj.sourceLayerId),
        sourceKind,
        mode,
        radius: Math.round(clamp(obj.radius, 1, 16, DEFAULT_CURVATURE_MAP.radius)),
        intensity: clamp(obj.intensity, 0.2, 10, DEFAULT_CURVATURE_MAP.intensity),
        convexWeight: clamp(obj.convexWeight, 0, 200, DEFAULT_CURVATURE_MAP.convexWeight),
        concaveWeight: clamp(obj.concaveWeight, 0, 200, DEFAULT_CURVATURE_MAP.concaveWeight),
        contrast: clamp(obj.contrast, -50, 100, DEFAULT_CURVATURE_MAP.contrast),
        smoothing: clamp(obj.smoothing, 0, 16, DEFAULT_CURVATURE_MAP.smoothing),
        threshold: clamp(obj.threshold, 0, 50, DEFAULT_CURVATURE_MAP.threshold),
        invert: Boolean(obj.invert),
        edgeMode: safeTechEdgeMode(obj.edgeMode, DEFAULT_CURVATURE_MAP.edgeMode),
        bitDepth: safeBitDepth(obj.bitDepth, DEFAULT_CURVATURE_MAP.bitDepth),
      };
    }
    case 'seamless-texture': {
      const mode =
        obj.mode === 'smart-edge-blend' ||
        obj.mode === 'offset-repair' ||
        obj.mode === 'mirror-symmetry' ||
        obj.mode === 'frequency-seam-fix'
          ? obj.mode
          : DEFAULT_SEAMLESS_TEXTURE.mode;
      return {
        type: 'seamless-texture',
        version: 1,
        sourceLayerId: safeLayerIdRef(obj.sourceLayerId),
        mode,
        offsetX: clamp(obj.offsetX, -100, 100, DEFAULT_SEAMLESS_TEXTURE.offsetX),
        offsetY: clamp(obj.offsetY, -100, 100, DEFAULT_SEAMLESS_TEXTURE.offsetY),
        blendWidth: clamp(obj.blendWidth, 2, 50, DEFAULT_SEAMLESS_TEXTURE.blendWidth),
        softness: clamp(obj.softness, 0, 100, DEFAULT_SEAMLESS_TEXTURE.softness),
        detailPreservation: clamp(obj.detailPreservation, 0, 100, DEFAULT_SEAMLESS_TEXTURE.detailPreservation),
        luminanceEqualization: clamp(obj.luminanceEqualization, 0, 100, DEFAULT_SEAMLESS_TEXTURE.luminanceEqualization),
        tileHorizontal: obj.tileHorizontal !== false,
        tileVertical: obj.tileVertical !== false,
        patternScale: clamp(obj.patternScale, 0.25, 4, DEFAULT_SEAMLESS_TEXTURE.patternScale),
        preview3x3: Boolean(obj.preview3x3),
        showSeamGuides: Boolean(obj.showSeamGuides),
      };
    }
    case 'channel-packing': {
      const preset =
        obj.preset === 'orm' ||
        obj.preset === 'rma' ||
        obj.preset === 'unreal-orm' ||
        obj.preset === 'unity-hdrp' ||
        obj.preset === 'custom'
          ? obj.preset
          : DEFAULT_CHANNEL_PACKING.preset;
      const resampleMode =
        obj.resampleMode === 'nearest' ||
        obj.resampleMode === 'bilinear' ||
        obj.resampleMode === 'bicubic'
          ? obj.resampleMode
          : DEFAULT_CHANNEL_PACKING.resampleMode;
      const previewChannel =
        obj.previewChannel === 'rgba' ||
        obj.previewChannel === 'rgb' ||
        obj.previewChannel === 'r' ||
        obj.previewChannel === 'g' ||
        obj.previewChannel === 'b' ||
        obj.previewChannel === 'a'
          ? obj.previewChannel
          : DEFAULT_CHANNEL_PACKING.previewChannel;
      return {
        type: 'channel-packing',
        version: 1,
        preset,
        r: normalizeChannelRoute(obj.r, DEFAULT_CHANNEL_PACKING.r),
        g: normalizeChannelRoute(obj.g, DEFAULT_CHANNEL_PACKING.g),
        b: normalizeChannelRoute(obj.b, DEFAULT_CHANNEL_PACKING.b),
        a: normalizeChannelRoute(obj.a, DEFAULT_CHANNEL_PACKING.a),
        resampleMode,
        bitDepth: safeBitDepth(obj.bitDepth, DEFAULT_CHANNEL_PACKING.bitDepth),
        previewChannel,
      };
    }
    default:
      if (isStage15CreativeFilterType(type)) {
        return normalizeCreativeFilterData(obj, type);
      }
      return null;
  }
}

export function validateFilterData(raw: unknown): { ok: boolean; error?: string; normalized?: ProfessionalFilterData } {
  const norm = normalizeFilterData(raw);
  if (!norm) return { ok: false, error: 'Tipo o estructura de filtro inválida.' };
  return { ok: true, normalized: norm };
}

/**
 * Computes conservative spatial sampling halo radius in document pixels for
 * zero-seam GPU horizontal export bands and padded tile extraction.
 */
export function computeFilterMaxExtentPx(data: unknown): number {
  if (!data || typeof data !== 'object') return 0;
  const obj = data as { type?: unknown };
  if (!isProfessionalFilterType(obj.type)) return 0;

  switch (obj.type) {
    case 'camera-raw': {
      const raw = rawSettings(obj);
      const { before, after } = rawSteps(raw);
      return [...before, ...after].reduce((sum, f) => sum + computeFilterMaxExtentPx(f), (raw.clarity ? 26 : 0) + (raw.texture ? 5 : 0));
    }
    case 'field-blur': {
      const field = normalizeFilterData(data);
      return field?.type === 'field-blur' ? Math.ceil(Math.max(...field.pins.map(p => p.radius)) * 2.2) : 0;
    }
    case 'gaussian-blur': {
      const d = obj as GaussianBlurData;
      if ((d.intensity ?? 100) <= 0 || (d.radius ?? 0) <= 0) return 0;
      return Math.min(180, Math.ceil(d.radius * 2.2));
    }
    case 'motion-blur': {
      const d = obj as MotionBlurData;
      return Math.min(2000, Math.ceil(Math.max(0, d.distance || 0)));
    }
    case 'smart-sharpen': {
      const d = obj as SmartSharpenData;
      if ((d.amount ?? 0) <= 0) return 0;
      return Math.min(48, Math.ceil((d.radius || 1) * 2.5 + 2));
    }
    case 'median': return Math.round(clamp((obj as {radius:number}).radius, 0, 8, 2));
    case 'reduce-noise': {
      const d = obj as ReduceNoiseData;
      if ((d.luminanceStrength ?? 0) <= 0 && (d.chromaStrength ?? 0) <= 0) return 0;
      return d.quality === 'high' ? 8 : d.quality === 'balanced' ? 5 : 3;
    }
    case 'bloom': {
      const d = obj as BloomData;
      if ((d.intensity ?? 0) <= 0 || (d.mix ?? 100) <= 0) return 0;
      return Math.min(200, Math.ceil((d.radius || 1) * 2.0));
    }
    case 'mosaic': {
      const d = obj as MosaicData;
      const cell = (d.cellSize || 16) * Math.max(1, d.aspectRatio || 1);
      return Math.min(160, Math.ceil(cell * 1.1));
    }
    case 'halftone': {
      const d = obj as HalftoneData;
      const pitch = (d.dotSize || 10) / Math.max(0.2, d.frequency || 1);
      return Math.min(64, Math.ceil(pitch * 0.75 + 2));
    }
    case 'liquify': {
      const d = obj as LiquifyData;
      if ((d.meshIntensity ?? 100) <= 0 || !d.encodedFieldBase64) return 0;
      return Math.min(256, Math.ceil((d.maxDisplacementPx || 256) * ((d.meshIntensity ?? 100) / 100)));
    }
    case 'normal-map': {
      const d = obj as NormalMapData;
      return Math.min(48, Math.ceil((d.sampleRadius || 2) + (d.smoothing || 0) * 1.5 + 2));
    }
    case 'height-map': {
      const d = obj as HeightMapData;
      return Math.min(48, Math.ceil((d.smoothing || 0) * 1.5 + 4));
    }
    case 'roughness-map': {
      const d = obj as RoughnessMapData;
      return Math.min(40, Math.ceil((d.smoothing || 0) * 1.5 + 6));
    }
    case 'ambient-occlusion': {
      const d = obj as AmbientOcclusionData;
      return Math.min(80, Math.ceil((d.radius || 14) + (d.smoothing || 0) * 1.5 + 2));
    }
    case 'curvature-map': {
      const d = obj as CurvatureMapData;
      return Math.min(48, Math.ceil((d.radius || 2) * 2 + (d.smoothing || 0) * 1.5 + 2));
    }
    case 'seamless-texture':
      // Seamless texture requires full-frame cyclic boundary knowledge
      return 256;
    case 'channel-packing':
      return 2;
    default:
      if (isStage15CreativeFilterType(obj.type)) {
        return computeCreativeFilterMaxExtentPx(obj as ProfessionalFilterData);
      }
      return 0;
  }
}

export function computeSmartFiltersMaxExtentPx(
  filters: ReadonlyArray<{ enabled?: boolean; opacity?: number; data?: unknown }> | undefined
): number {
  if (!filters || filters.length === 0) return 0;
  let maxExt = 0;
  for (const f of filters) {
    if (f.enabled === false || (f.opacity ?? 1) <= 0) continue;
    // Each spatial pass reads the previous pass, so their margins add up.
    maxExt += computeFilterMaxExtentPx(f.data);
  }
  return maxExt;
}

// ---------- User-Configurable Presets Storage ----------

const FILTER_PRESETS_STORAGE_KEY = 'camaleon_filter_presets_v1';

type StoredPresetMap = Partial<Record<ProfessionalFilterType, FilterPresetItem[]>>;

function readStoredPresets(): StoredPresetMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(FILTER_PRESETS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredPresets(map: StoredPresetMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(FILTER_PRESETS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getPresetsForFilter(type: ProfessionalFilterType): FilterPresetItem[] {
  const builtIn = FILTER_REGISTRY[type]?.builtInPresets ?? [];
  const custom = readStoredPresets()[type] ?? [];
  const validCustom = custom
    .map<FilterPresetItem | null>(p => {
      const norm = normalizeFilterData(p.data, type);
      if (!norm) return null;
      return { id: String(p.id), name: String(p.name), builtIn: false, data: norm };
    })
    .filter((p): p is FilterPresetItem => p !== null);
  return [...builtIn, ...validCustom];
}

export function saveUserFilterPreset(
  type: ProfessionalFilterType,
  name: string,
  data: ProfessionalFilterData
): FilterPresetItem {
  const norm = normalizeFilterData(data, type) ?? createDefaultFilterData(type);
  const item: FilterPresetItem = {
    id: `fp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || `${getFilterTypeName(type)} personalizado`,
    builtIn: false,
    data: norm,
  };
  const map = readStoredPresets();
  const prev = Array.isArray(map[type]) ? map[type]! : [];
  map[type] = [...prev.slice(-19), item];
  writeStoredPresets(map);
  return item;
}

export function deleteUserFilterPreset(type: ProfessionalFilterType, presetId: string): void {
  const map = readStoredPresets();
  const prev = map[type];
  if (!Array.isArray(prev)) return;
  map[type] = prev.filter(p => p.id !== presetId);
  writeStoredPresets(map);
}
