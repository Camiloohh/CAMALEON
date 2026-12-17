import { BlendMode, DocumentSettings, Layer, LayerMask, Point, VectorObject } from '../../types/editor';
import { GradientLayerData } from '../../types/gradient';
import { BlendColorPolicy, ViewColorMode } from '../../utils/colorManagement/types';
import { SurfaceStore } from '../SurfaceStore';
import { CompositorQualityMode, DocRect } from '../compositorCache';

export interface CompositorViewColorState {
  blendColorPolicy?: BlendColorPolicy;
  viewColorMode?: ViewColorMode;
  compareOriginal?: boolean;
  lut3D?: { data: Uint8Array; size: number; signature: string } | null;
  gamutWarningColor?: string;
}

export interface LiveLayerTransformOverride {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  quadCorners?: [Point, Point, Point, Point];
  surfaceId?: string;
  objects?: VectorObject[];
  mask?: LayerMask;
  filterMask?: LayerMask;
  gradientData?: GradientLayerData;
  layerStyles?: import('../../utils/layerStyles').LayerStylesConfig;
  smartFiltersOverride?: import('../../types/adjustments').SmartFilterItem[];
  liveLiquifyField?: {
    width: number;
    height: number;
    rgba: Uint8Array;
    version: number;
    maxDisplacementPx: number;
    meshIntensity: number;
    edgeMode: 'clamp' | 'transparent';
  };
  cutoutOverlay?: {
    surfaceId: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
  };
}

export interface ActiveStrokeRenderInfo {
  strokeId: string;
  layerId: string;
  surfaceId: string;
  mode: 'brush' | 'eraser' | 'mask';
  frameDirtyDocRect: DocRect | null;
  strokeDirtyDocRect: DocRect | null;
  isActive: boolean;
}

export interface CompositorRenderState {
  document: DocumentSettings;
  layers: Layer[];
  surfaceStore: SurfaceStore;
  pan: { x: number; y: number };
  zoom: number;
  /** Temporary non-destructive viewport rotation in degrees */
  viewRotation?: number;
  /** Temporary non-destructive viewport horizontal flip */
  viewFlipH?: boolean;
  /** Temporary non-destructive viewport vertical flip */
  viewFlipV?: boolean;
  viewportWidth: number;
  viewportHeight: number;
  dpr?: number;
  /** Optional adaptive quality factor (0.5..1.0) during fast interactions */
  previewScale?: number;
  /** Adaptive quality mode: fast interactive caps vs settled high-res vs full document precision */
  qualityMode?: CompositorQualityMode;
  /** Currently active layer ID used to split lower/upper caches around editing focus */
  activeLayerId?: string | null;
  /** Active painting/erasing stroke overlay state for incremental scissored recomposition */
  activeStroke?: ActiveStrokeRenderInfo | null;
  /** Optional grayscale mask preview mode */
  maskPreviewLayerId?: string | null;
  /** Which mask on maskPreviewLayerId to preview in grayscale ('mask' or 'filter-mask') */
  maskPreviewTarget?: 'mask' | 'filter-mask';
  /** Live drag/transform overrides applied without React re-renders */
  transformOverrides?: Map<string, LiveLayerTransformOverride>;
  /** End-to-end color management view & blend policy state */
  colorView?: CompositorViewColorState;
}

export interface CompositorStats {
  backend: 'webgl2' | 'canvas2d-fallback';
  vramBytes: number;
  tileTextures: number;
  cachedAuxTextures: number;
  fboCount: number;
  lastRenderMs: number;
  fboWidth: number;
  fboHeight: number;
  qualityMode: CompositorQualityMode;
  lastMaskMaxCap: number;
  sceneCacheHits: number;
  prefixCacheHits: number;
  suffixCacheHits: number;
  groupCacheHits: number;
  layerCacheHits: number;
  incrementalScissorPasses: number;
  strokeOverlayPasses: number;
  fullRebuilds: number;
  maskHighResUpgrades: number;
}

export interface FboTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
  channels?: 1 | 4;
}

export interface TileGpuEntry {
  tex: WebGLTexture;
  w: number;
  h: number;
  bytes: number;
  version: number;
}

export interface SurfaceGpuArrayChunk {
  tex: WebGLTexture;
  capacity: number;
  bytes: number;
}

export interface SurfaceGpuTileSlot {
  chunkIdx: number;
  sliceIdx: number;
  w: number;
  h: number;
  version: number;
}

export interface SurfaceGpuArrayCache {
  channels: 1 | 4;
  chunks: SurfaceGpuArrayChunk[];
  tileSlots: Map<number, SurfaceGpuTileSlot>;
  freeSlots: Array<{ chunkIdx: number; sliceIdx: number }>;
}

export interface VectorTexCacheEntry {
  sig: string;
  tex: WebGLTexture;
  w: number;
  h: number;
  bytes: number;
}

export interface FeatheredMaskCacheEntry {
  sig: string;
  baseSig: string;
  maxCap: number;
  fbo: FboTarget;
}

export interface CachedTargetEntry {
  sig: string;
  baseSig?: string;
  maxMaskCap?: number;
  visKey: string;
  visDoc?: { x: number; y: number; w: number; h: number };
  fbo: FboTarget;
}

export interface CachedLayerEntry extends CachedTargetEntry {
  hasPixels: boolean;
}

export interface PreparedMaskShaderInfo {
  tex: WebGLTexture;
  preprocessedDocSpace: boolean;
  singleChannel: boolean;
  rect: [number, number, number, number];
  rotRad: number;
  density01: number;
  edgeFill: number;
}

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
};
