export type FilterCategoryId =
  | 'photo'
  | 'blur'
  | 'sharpen-noise'
  | 'effects'
  | 'distort'
  | 'technical-pbr'
  | 'ai';

export type ProfessionalFilterType =
  | 'camera-raw'
  | 'field-blur'
  | 'gaussian-blur'
  | 'motion-blur'
  | 'smart-sharpen'
  | 'median'
  | 'reduce-noise'
  | 'bloom'
  | 'halftone'
  | 'mosaic'
  | 'liquify'
  | 'normal-map'
  | 'height-map'
  | 'roughness-map'
  | 'ambient-occlusion'
  | 'curvature-map'
  | 'seamless-texture'
  | 'channel-packing'
  | 'chromatic-aberration'
  | 'add-noise'
  | 'lens-flare'
  | 'neon-glow'
  | 'vignette'
  | 'duotone-tritone'
  | 'glass'
  | 'rgb-glitch'
  | 'tilt-shift'
  | 'prism-dispersion'
  | 'bokeh-blur'
  | 'glassmorphism';

export const STAGE1_FILTER_TYPES: ReadonlyArray<ProfessionalFilterType> = [
  'field-blur',
  'gaussian-blur',
  'motion-blur',
  'smart-sharpen',
  'median',
  'reduce-noise',
  'bloom',
  'halftone',
  'mosaic',
  'liquify',
];

export type Stage15CreativeFilterType =
  | 'chromatic-aberration'
  | 'add-noise'
  | 'lens-flare'
  | 'neon-glow'
  | 'vignette'
  | 'duotone-tritone'
  | 'glass'
  | 'rgb-glitch'
  | 'tilt-shift'
  | 'prism-dispersion'
  | 'bokeh-blur'
  | 'glassmorphism';

export const STAGE1_5_CREATIVE_FILTER_TYPES: ReadonlyArray<Stage15CreativeFilterType> = [
  'chromatic-aberration',
  'add-noise',
  'lens-flare',
  'neon-glow',
  'vignette',
  'duotone-tritone',
  'glass',
  'rgb-glitch',
  'tilt-shift',
  'prism-dispersion',
  'bokeh-blur',
  'glassmorphism',
];

export const STAGE2_PBR_FILTER_TYPES: ReadonlyArray<ProfessionalFilterType> = [
  'normal-map',
  'height-map',
  'roughness-map',
  'ambient-occlusion',
  'curvature-map',
  'seamless-texture',
  'channel-packing',
];

export const PROFESSIONAL_FILTER_TYPES: ReadonlyArray<ProfessionalFilterType> = [
  'camera-raw',
  ...STAGE1_FILTER_TYPES,
  ...STAGE1_5_CREATIVE_FILTER_TYPES,
  ...STAGE2_PBR_FILTER_TYPES,
];

export type FilterQuality = 'fast' | 'balanced' | 'high';
export type FilterEdgeMode = 'clamp' | 'transparent' | 'mirror';
export type TechnicalEdgeMode = 'clamp' | 'mirror' | 'repeat';
export type TechnicalBitDepth = 8 | 16;

export interface FieldBlurData {
  type: 'field-blur';
  version?: number;
  pins: { x: number; y: number; radius: number }[];
  selected: number;
}

export interface GaussianBlurData {
  type: 'gaussian-blur';
  version?: number;
  radius: number; // 0 .. 150 px
  intensity: number; // 0 .. 100 %
  edgeMode: FilterEdgeMode;
  quality: FilterQuality;
}

export type MotionBlurMode = 'linear' | 'radial' | 'zoom';

export interface MotionBlurData {
  type: 'motion-blur';
  version?: number;
  mode: MotionBlurMode;
  distance: number; // 0 .. 2000 for linear, otherwise 0 .. 250 (px for linear, radial angle/arc intensity, zoom distance)
  angle: number; // -180 .. 180 deg
  centerX: number; // 0 .. 1 normalized document X
  centerY: number; // 0 .. 1 normalized document Y
  samples: number; // 8 .. 64
  quality: FilterQuality;
  directionBalance: number; // -100 .. 100 (0 = symmetric bidirectional)
}

export interface SmartSharpenData {
  type: 'smart-sharpen';
  version?: number;
  amount: number; // 0 .. 300 %
  radius: number; // 0.2 .. 15 px
  threshold: number; // 0 .. 64 levels
  edgeProtection: number; // 0 .. 100 %
  haloReduction: number; // 0 .. 100 %
  noiseGuard: number; // 0 .. 100 %
}

export interface ReduceNoiseData {
  type: 'reduce-noise';
  version?: number;
  luminanceStrength: number; // 0 .. 100
  chromaStrength: number; // 0 .. 100
  detailPreservation: number; // 0 .. 100
  edgePreservation: number; // 0 .. 100
  quality: FilterQuality;
}

export interface BloomData {
  type: 'bloom';
  version?: number;
  threshold: number; // 0 .. 100 %
  intensity: number; // 0 .. 200 %
  radius: number; // 1 .. 150 px
  softness: number; // 0 .. 100 %
  tintEnabled: boolean;
  tintColor: string; // hex
  saturation: number; // 0 .. 200 %
  mix: number; // 0 .. 100 %
}

export type HalftoneMode = 'circle' | 'line' | 'pen' | 'cmyk' | 'square';

export interface HalftoneData {
  type: 'halftone';
  version?: number;
  mode: HalftoneMode;
  dotSize: number; // 2 .. 80 px cell pitch
  frequency: number; // 0.2 .. 4.0 multiplier
  angle: number; // -180 .. 180 deg
  contrast: number; // -50 .. 100
  shapeSoftness: number; // 0 .. 100 % (shape edge softness / morphology blend)
  inkColor: string; // hex
  paperColor: string; // hex
  preserveSourceColor: boolean;
  cmykAngles: {
    c: number;
    m: number;
    y: number;
    k: number;
  };
  channelSeparation: number; // 0 .. 100 %
}

export type MosaicMode = 'square' | 'rectangle' | 'hexagon';
export type MosaicSamplingMode = 'average' | 'center';

export interface MosaicData {
  type: 'mosaic';
  version?: number;
  mode: MosaicMode;
  cellSize: number; // 2 .. 160 px
  aspectRatio: number; // 0.25 .. 4.0
  offsetX: number; // -200 .. 200 px
  offsetY: number; // -200 .. 200 px
  rotation: number; // -180 .. 180 deg
  sampling: MosaicSamplingMode;
}

export type LiquifyToolType =
  | 'push'
  | 'bloat'
  | 'pucker'
  | 'twirl'
  | 'reconstruct'
  | 'freeze'
  | 'thaw';

export interface LiquifyData {
  type: 'liquify';
  version?: number;
  gridWidth: number; // e.g. 64 .. 256
  gridHeight: number; // e.g. 64 .. 256
  maxDisplacementPx: number; // e.g. 256
  meshIntensity: number; // 0 .. 100 %
  edgeMode: 'clamp' | 'transparent';
  encodedFieldBase64?: string;
  encodedFreezeBase64?: string;
  lastTool?: LiquifyToolType;
  brushSize?: number; // 10 .. 400 px
  brushStrength?: number; // 1 .. 100 %
  brushHardness?: number; // 0 .. 100 %
  brushSpeed?: number; // 10 .. 100 %
}

// ---------- Stage 2: Technical Maps & PBR Tools ----------

export type NormalConvention = 'opengl' | 'directx';

export interface NormalMapData {
  type: 'normal-map';
  version?: number;
  sourceLayerId?: string | null; // null / undefined = current layer luminance
  strength: number; // 0.1 .. 20
  scaleX: number; // 0.1 .. 5
  scaleY: number; // 0.1 .. 5
  sampleRadius: number; // 1 .. 8 px
  smoothing: number; // 0 .. 20 px
  detailLevel: number; // 0 .. 100 %
  invertX: boolean;
  invertY: boolean;
  convention: NormalConvention;
  normalizeVectors: boolean;
  edgeMode: TechnicalEdgeMode;
  bitDepth: TechnicalBitDepth;
  // Visual-only movable light preview (never mutates exported normal data)
  lightPreviewEnabled?: boolean;
  lightAzimuthDeg?: number; // -180 .. 180
  lightElevationDeg?: number; // 5 .. 88
  lightIntensity?: number; // 0 .. 200 %
}

export type HeightSourceMode = 'luminance' | 'r' | 'g' | 'b' | 'alpha';

export interface HeightCurvePoint {
  x: number; // 0 .. 1
  y: number; // 0 .. 1
}

export interface HeightMapData {
  type: 'height-map';
  version?: number;
  sourceLayerId?: string | null;
  sourceChannel: HeightSourceMode;
  contrast: number; // -100 .. 100
  minLevel: number; // 0 .. 0.98
  maxLevel: number; // 0.02 .. 1
  invert: boolean;
  smoothing: number; // 0 .. 25 px
  detailPreservation: number; // 0 .. 100 %
  microDetail: number; // 0 .. 100 %
  noiseReduction: number; // 0 .. 100 %
  curvePoints: HeightCurvePoint[];
  bitDepth: TechnicalBitDepth;
  reliefPreviewEnabled?: boolean; // visual-only simulated relief lighting
  lightAzimuthDeg?: number;
  lightElevationDeg?: number;
}

export type RoughnessOutputMode = 'roughness' | 'glossiness';

export interface RoughnessMapData {
  type: 'roughness-map';
  version?: number;
  sourceLayerId?: string | null;
  baseRoughness: number; // 0 .. 100 % (mean target)
  varianceWeight: number; // 0 .. 100 % (contribution of local texture micro-contrast)
  contrast: number; // -100 .. 100
  minLevel: number; // 0 .. 0.98
  maxLevel: number; // 0.02 .. 1
  invert: boolean;
  detailStrength: number; // 0 .. 100 %
  smoothing: number; // 0 .. 20 px
  noiseReduction: number; // 0 .. 100 %
  outputMode: RoughnessOutputMode;
  bitDepth: TechnicalBitDepth;
  specularPreviewEnabled?: boolean; // visual-only lit specular inspection
  lightAzimuthDeg?: number;
  lightElevationDeg?: number;
}

export interface AmbientOcclusionData {
  type: 'ambient-occlusion';
  version?: number;
  sourceLayerId?: string | null; // height map layer or grayscale source
  radius: number; // 2 .. 64 px
  intensity: number; // 0 .. 250 %
  samples: number; // 4 .. 24 directional rays
  smoothing: number; // 0 .. 16 px
  contrast: number; // -50 .. 100
  distanceAttenuation: number; // 0 .. 100 %
  invert: boolean;
  quality: FilterQuality;
  edgeMode: TechnicalEdgeMode;
  bitDepth: TechnicalBitDepth;
  litPreviewEnabled?: boolean;
}

export type CurvatureMode = 'combined' | 'convex' | 'concave' | 'signed';
export type CurvatureSourceType = 'auto' | 'height' | 'normal';

export interface CurvatureMapData {
  type: 'curvature-map';
  version?: number;
  sourceLayerId?: string | null;
  sourceKind: CurvatureSourceType;
  mode: CurvatureMode;
  radius: number; // 1 .. 16 px
  intensity: number; // 0.2 .. 10
  convexWeight: number; // 0 .. 200 %
  concaveWeight: number; // 0 .. 200 %
  contrast: number; // -50 .. 100
  smoothing: number; // 0 .. 16 px
  threshold: number; // 0 .. 50 %
  invert: boolean;
  edgeMode: TechnicalEdgeMode;
  bitDepth: TechnicalBitDepth;
}

export type SeamlessMode =
  | 'smart-edge-blend'
  | 'offset-repair'
  | 'mirror-symmetry'
  | 'frequency-seam-fix';

export interface SeamlessTextureData {
  type: 'seamless-texture';
  version?: number;
  sourceLayerId?: string | null;
  mode: SeamlessMode;
  offsetX: number; // -100 .. 100 %
  offsetY: number; // -100 .. 100 %
  blendWidth: number; // 2 .. 50 % of dimension
  softness: number; // 0 .. 100 %
  detailPreservation: number; // 0 .. 100 % (high-frequency seam preservation)
  luminanceEqualization: number; // 0 .. 100 %
  tileHorizontal: boolean;
  tileVertical: boolean;
  patternScale: number; // 0.25 .. 4.0
  // Visual-only inspection helpers (never baked into saved pixels)
  preview3x3?: boolean;
  showSeamGuides?: boolean;
}

export type ChannelSourceKind = 'self' | 'layer' | 'mask' | 'constant';
export type SourceChannelPick = 'luminance' | 'r' | 'g' | 'b' | 'a';
export type ChannelPackResample = 'nearest' | 'bilinear' | 'bicubic';
export type ChannelPackPreset = 'custom' | 'orm' | 'rma' | 'unreal-orm' | 'unity-hdrp';
export type ChannelPreviewMode = 'rgba' | 'rgb' | 'r' | 'g' | 'b' | 'a';

export interface ChannelRouteConfig {
  kind: ChannelSourceKind;
  layerId?: string | null;
  sourceChannel: SourceChannelPick;
  constantValue: number; // 0 .. 1 (when kind === 'constant')
  invert: boolean;
  minOut: number; // 0 .. 1
  maxOut: number; // 0 .. 1
}

export interface ChannelPackingData {
  type: 'channel-packing';
  version?: number;
  preset: ChannelPackPreset;
  r: ChannelRouteConfig;
  g: ChannelRouteConfig;
  b: ChannelRouteConfig;
  a: ChannelRouteConfig;
  resampleMode: ChannelPackResample;
  bitDepth: TechnicalBitDepth;
  previewChannel: ChannelPreviewMode; // visual-only grayscale inspection
}

export type ProfessionalFilterData =
  | import('./cameraRaw').CameraRawData
  | FieldBlurData
  | GaussianBlurData
  | MotionBlurData
  | SmartSharpenData
  | { type: 'median'; version: 1; radius: number }
  | ReduceNoiseData
  | BloomData
  | HalftoneData
  | MosaicData
  | LiquifyData
  | NormalMapData
  | HeightMapData
  | RoughnessMapData
  | AmbientOcclusionData
  | CurvatureMapData
  | SeamlessTextureData
  | ChannelPackingData
  | ChromaticAberrationData
  | AddNoiseData
  | LensFlareData
  | NeonGlowData
  | VignetteData
  | DuotoneTritoneData
  | GlassData
  | RgbGlitchData
  | TiltShiftData
  | PrismDispersionData
  | BokehBlurData
  | GlassmorphismData;

// ---------- Stage 1.5: Creative & Cinematic Filters ----------

export type ChromaticAberrationMode = 'optical' | 'linear' | 'radial' | 'glitch';

export interface ChromaticAberrationData {
  type: 'chromatic-aberration';
  version?: number;
  mode: ChromaticAberrationMode;
  intensity: number; // 0 .. 200 %
  shiftR: number; // -50 .. 50 px
  shiftG: number; // -50 .. 50 px
  shiftB: number; // -50 .. 50 px
  angle: number; // -180 .. 180 deg
  centerX: number; // 0 .. 1 normalized doc X
  centerY: number; // 0 .. 1 normalized doc Y
  radius: number; // 0 .. 100 %
  softness: number; // 0 .. 100 %
  edgeDistortion: number; // 0 .. 100 %
  mix: number; // 0 .. 100 %
}

export type AddNoiseMode =
  | 'gaussian'
  | 'uniform'
  | 'luminance'
  | 'chroma'
  | 'film-grain'
  | 'digital-iso'
  | 'sensor-noise'
  | 'scanned-film';

export type NoiseBlendMode = 'overlay' | 'soft-light' | 'screen' | 'normal';

export interface AddNoiseData {
  type: 'add-noise';
  version?: number;
  mode: AddNoiseMode;
  amount: number; // 0 .. 100 %
  grainSize: number; // 0.5 .. 8.0 px
  density: number; // 10 .. 100 %
  roughness: number; // 0 .. 100 %
  softness: number; // 0 .. 100 %
  chromaStrength: number; // 0 .. 100 %
  shadowWeight: number; // 0 .. 200 %
  midtoneWeight: number; // 0 .. 200 %
  highlightWeight: number; // 0 .. 200 %
  blendMode: NoiseBlendMode;
  opacity: number; // 0 .. 100 %
  seed: number; // deterministic integer seed
  stylizedPresetLabel?: string; // explicitly labeled stylized camera/film recreation
}

export type LensFlareBlendMode = 'screen' | 'normal' | 'color-dodge' | 'lighten';

export interface LensFlareData {
  type: 'lens-flare';
  version?: number;
  centerX: number; // 0 .. 1 normalized doc X
  centerY: number; // 0 .. 1 normalized doc Y
  targetX: number; // 0 .. 1 secondary axis target X (default 0.5)
  targetY: number; // 0 .. 1 secondary axis target Y (default 0.5)
  intensity: number; // 0 .. 250 %
  scale: number; // 0.2 .. 3.0
  exposure: number; // 0.2 .. 3.0
  temperature: number; // -100 (cool blue) .. +100 (warm amber)
  mainColor: string; // hex
  anamorphicStrength: number; // 0 .. 200 %
  anamorphicWidth: number; // 10 .. 100 %
  starburstRays: number; // 0 .. 16
  starburstStrength: number; // 0 .. 200 %
  angle: number; // -180 .. 180 deg
  irisCount: number; // 0 .. 12
  irisSpacing: number; // 0.1 .. 2.0
  irisSize: number; // 0.2 .. 2.5
  dispersion: number; // 0 .. 100 %
  softness: number; // 0 .. 100 %
  opacity: number; // 0 .. 100 %
  blendMode: LensFlareBlendMode;
  trackBrightest?: boolean;
}

export type NeonGlowSourceMode = 'silhouette' | 'luminance' | 'both';
export type NeonGlowBlendMode = 'screen' | 'normal' | 'color-dodge' | 'lighten';

export interface NeonGlowData {
  type: 'neon-glow';
  version?: number;
  sourceMode: NeonGlowSourceMode;
  threshold: number; // 0 .. 100 %
  outerRadius: number; // 0 .. 120 px
  innerRadius: number; // 0 .. 60 px
  intensity: number; // 0 .. 250 %
  spread: number; // 0 .. 100 %
  softness: number; // 0 .. 100 %
  color: string; // hex
  secondaryColor: string; // hex (core plasma)
  blendMode: NeonGlowBlendMode;
  opacity: number; // 0 .. 100 %
  knockoutCore: boolean;
}

export type VignetteMode = 'darken' | 'lighten' | 'tint';

export interface VignetteData {
  type: 'vignette';
  version?: number;
  mode: VignetteMode;
  intensity: number; // 0 .. 100 %
  radius: number; // 10 .. 120 %
  roundness: number; // -100 .. 100
  softness: number; // 5 .. 100 %
  centerX: number; // 0 .. 1
  centerY: number; // 0 .. 1
  color: string; // hex
  respectAspectRatio: boolean;
}

export type DuotoneMode = 'duotone' | 'tritone';
export type DuotoneInterpolation = 'oklab' | 'rgb';

export interface DuotoneTritoneData {
  type: 'duotone-tritone';
  version?: number;
  mode: DuotoneMode;
  shadowColor: string; // hex
  midtoneColor: string; // hex
  highlightColor: string; // hex
  midtonePosition: number; // 0.1 .. 0.9
  contrast: number; // -50 .. 100
  curveBias: number; // -50 .. 50
  interpolation: DuotoneInterpolation;
  mix: number; // 0 .. 100 %
}

export interface GlassData {
  type: 'glass';
  version: 1;
  distortion: number;
  smoothness: number;
  scale: number;
  angle: number;
  twist: number;
  invert: boolean;
  texture: { width: number; height: number; pixels: string } | null;
}

export interface RgbGlitchData {
  type: 'rgb-glitch';
  version?: number;
  amount: number; // 0 .. 100 %
  blockSize: number; // 4 .. 120 px
  sliceDisplacement: number; // 0 .. 150 px
  rgbTear: number; // 0 .. 100 px
  scanlineIntensity: number; // 0 .. 100 %
  interferenceDensity: number; // 0 .. 100 %
  digitalNoise: number; // 0 .. 100 %
  verticalGlitch: number; // 0 .. 100 %
  seed: number; // deterministic integer seed
  mix: number; // 0 .. 100 %
}

export type TiltShiftMode = 'linear' | 'radial';

export interface TiltShiftData {
  type: 'tilt-shift';
  version?: number;
  mode: TiltShiftMode;
  blurRadius: number; // 0 .. 80 px
  angle: number; // -180 .. 180 deg
  centerX: number; // 0 .. 1
  centerY: number; // 0 .. 1
  focusWidth: number; // 2 .. 80 %
  transitionSoftness: number; // 2 .. 80 %
  saturationBoost: number; // -50 .. 100
  contrastBoost: number; // -50 .. 100
  quality: FilterQuality;
}

export type PrismMode = 'linear-facets' | 'radial-crystal' | 'kaleido-edge';

export interface PrismDispersionData {
  type: 'prism-dispersion';
  version?: number;
  mode: PrismMode;
  strength: number; // 0 .. 150 px/scale
  dispersion: number; // 0 .. 100 %
  angle: number; // -180 .. 180 deg
  centerX: number; // 0 .. 1
  centerY: number; // 0 .. 1
  facetCount: number; // 2 .. 24
  softness: number; // 0 .. 100 %
  mix: number; // 0 .. 100 %
}

export type BokehApertureShape =
  | 'circle'
  | 'hexagon'
  | 'octagon'
  | 'anamorphic'
  | 'heart'
  | 'star';

export type BokehDepthSource = 'uniform' | 'layer' | 'focal-mask';

export interface BokehBlurData {
  type: 'bokeh-blur';
  version?: number;
  radius: number; // 1 .. 60 px
  apertureShape: BokehApertureShape;
  bladeRotation: number; // -180 .. 180 deg
  bladeCurvature: number; // 0 .. 100 %
  highlightBoost: number; // 0 .. 300 %
  highlightThreshold: number; // 0 .. 100 %
  quality: FilterQuality;
  edgeOcclusion: number; // 0 .. 100 %
  depthSource: BokehDepthSource;
  sourceLayerId?: string | null;
  invertDepth: boolean;
  focalDistance: number; // 0 .. 100 %
  focalRange: number; // 5 .. 100 %
  focusCenterX: number; // 0 .. 1
  focusCenterY: number; // 0 .. 1
  focusRadius: number; // 5 .. 100 %
}

export interface GlassmorphismData {
  type: 'glassmorphism';
  version?: number;
  blurRadius: number; // 0 .. 60 px
  refraction: number; // 0 .. 100 %
  edgeBevel: number; // 0 .. 40 px
  saturation: number; // 50 .. 200 %
  brightness: number; // -50 .. 50
  tintColor: string; // hex
  tintOpacity: number; // 0 .. 95 %
  frostedGrain: number; // 0 .. 100 %
  rimWidth: number; // 0 .. 12 px
  rimIntensity: number; // 0 .. 100 %
  rimColor: string; // hex
  specularAngle: number; // -180 .. 180 deg
  specularIntensity: number; // 0 .. 100 %
  shadowEnabled: boolean;
  shadowOpacity: number; // 0 .. 100 %
  shadowBlur: number; // 0 .. 60 px
  shadowOffsetY: number; // -30 .. 40 px
}

export interface FilterParamRange {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit?: string;
}

export interface FilterPresetItem<T extends ProfessionalFilterData = ProfessionalFilterData> {
  id: string;
  name: string;
  builtIn?: boolean;
  data: T;
}

export interface FilterDescriptor<T extends ProfessionalFilterData = ProfessionalFilterData> {
  id: ProfessionalFilterType;
  name: string;
  shortName?: string;
  category: FilterCategoryId;
  categoryLabel: string;
  description: string;
  supportsSmartObject: boolean;
  supportsDestructive: boolean;
  hasCanvasHandles?: boolean;
  isInteractiveWorkspace?: boolean;
  createDefaultData: () => T;
  builtInPresets: FilterPresetItem<T>[];
}

export interface FilterCoordContext {
  /** Total document width in px */
  docWidth: number;
  /** Total document height in px */
  docHeight: number;
  /** Offset of this buffer's top-left pixel in document-pixel coordinates */
  offsetX?: number;
  offsetY?: number;
  /** Scale from buffer pixels to document pixels (default 1) */
  scaleX?: number;
  scaleY?: number;
}
