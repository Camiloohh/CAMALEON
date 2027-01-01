/**
 * Core type definitions for Camaleon Graphic Editor
 */

export type DocumentMode = 'hybrid' | 'raster' | 'vector';

export type LengthUnit = 'px' | 'mm' | 'cm' | 'in';

export type BlendMode =
  | 'normal'
  | 'dissolve'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'linear-dodge'
  | 'linear-burn'
  | 'hard-light'
  | 'soft-light'
  | 'vivid-light'
  | 'linear-light'
  | 'pin-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

export type SelectionToolType =
  | 'marquee-rect'
  | 'marquee-ellipse'
  | 'magic-wand'
  | 'select-brush'
  | 'lasso'
  | 'poly-lasso'
  | 'magnetic-lasso'
  | 'ai-select';

export type SelectionMode = 'new' | 'add' | 'subtract' | 'intersect';

export type ModifySelectionKind = 'expand' | 'contract' | 'smooth' | 'feather';

export type MaskSelectionConflictAction = 'replace' | 'add' | 'subtract';

export interface SelectionState {
  surfaceId: string;
  surfaceVersion: number;
  hasSelection: boolean;
  bounds: { x: number; y: number; width: number; height: number } | null;
}

export interface SerializedSelectionSnapshot {
  surfaceId: string;
  hasSelection: boolean;
  bounds: { x: number; y: number; width: number; height: number } | null;
}

export interface SavedSelectionEntry {
  id: string;
  name: string;
  width: number;
  height: number;
  surfaceId: string;
  thumbnailUrl?: string;
  createdAt: number;
}

export interface SelectionClipboard {
  surfaceId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  sourceLayerName?: string;
}

export type MarqueeProportionMode = 'free' | '1:1' | 'fixed-size';

export interface SelectionToolSettings {
  mode: SelectionMode;
  feather: number; // 0 to 100 px
  antialias: boolean;
  brushSize: number; // 1 to 500 px
  brushHardness: number; // 0 to 100
  magneticWidth: number; // 4 to 128 px
  magneticContrast: number; // 1 to 100 %
  magneticFrequency: number; // 0 to 100 %
  marqueeMode?: MarqueeProportionMode;
  marqueeWidth?: number; // fixed px width when marqueeMode === 'fixed-size'
  marqueeHeight?: number; // fixed px height when marqueeMode === 'fixed-size'
  wandTolerance?: number; // 0 to 255
  wandContiguous?: boolean;
  wandSampleAllLayers?: boolean;
}

export type PenToolType =
  | 'pen'
  | 'pen-freeform'
  | 'pen-curvature'
  | 'pen-add-point'
  | 'pen-delete-point'
  | 'pen-convert-point';

export type ToolType =
  | 'select'
  | 'direct-select' // Node / Point editing tool (shortcut 'A')
  | SelectionToolType
  | 'brush'
  | 'eraser'
  | 'clone-stamp'
  | 'healing-brush'
  | 'fill'
  | 'gradient'
  | 'eyedropper'
  | PenToolType
  | 'shape'
  | 'text'
  | 'crop'
  | 'hand'
  | 'rotate-view'
  | 'zoom';

export type ShapeType = 'rect' | 'ellipse' | 'triangle' | 'polygon' | 'star' | 'line';

export interface Point {
  x: number;
  y: number;
  pressure?: number;
  tiltX?: number;
  tiltY?: number;
  twist?: number;
}

export interface BezierPoint {
  x: number;
  y: number;
  handleIn?: Point;
  handleOut?: Point;
}

export interface RectCornerRadii {
  nw: number;
  ne: number;
  se: number;
  sw: number;
}

export interface VectorObject {
  id: string;
  type: 'shape' | 'path' | 'text';
  shapeType?: ShapeType;
  points?: BezierPoint[];
  d?: string; // Raw SVG path data (e.g. for imported SVGs)
  svgMarkup?: string; // Embedded SVG element markup
  closed?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  fill: string; // hex or 'none'
  stroke: string;
  strokeWidth: number;
  strokeLinecap?: 'round' | 'square' | 'butt';
  strokeDash?: number[];
  opacity: number;
  // Text specific properties
  text?: string;
  textMode?: 'point' | 'box';
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string;
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right';
  letterSpacing?: number; // interletrado en px (ej. -2 a 40px)
  lineHeight?: number;    // interlinaje (ej. 0.8 a 3.0)
  wordSpacing?: number;   // espaciado entre palabras en px
  textPathData?: string;  // SVG path `d` for text-on-path layout
  textPathOffset?: number; // startOffset percentage along path (0..100)
  textPathBox?: { x: number; y: number; width: number; height: number };
  textPathFit?: boolean;
  textPathReverse?: boolean;
  textPathPerspective?: number;
  printEffect?:import('../core/typography').PrintEffect;
  textPathTrail?: number;
  textPathLines?: number;
  openTypeLigatures?: boolean;
  openTypeStylisticAlternates?: boolean;
  kerningMode?: 'auto' | 'normal' | 'none';
  variableAxes?: Record<string, number>; // e.g. { wght: 500, wdth: 100 }
  sides?: number; // for polygon & star
  cornerRadius?: number; // uniform (or outer star) corner rounding radius in px
  innerCornerRadius?: number; // inner angle rounding radius in px for star
  vertexRadii?: number[]; // per-vertex corner rounding radii (Alt single-corner editing)
  cornerRadii?: RectCornerRadii; // independent corner radii for rect
  cornerRadiiLinked?: boolean; // whether rect corners are linked together
  mirrorX?: boolean;
  mirrorY?: boolean;
  lineFlipped?: boolean; // diagonal flip for line shapes (bottom-left to top-right)
}

export interface SmartObjectData {
  textSourceId?: string; // Live typography source for independent effect layers.
  sourceId?: string; // Shared by placed instances in the same document.
  originalType: 'empty' | 'raster' | 'vector' | 'shape' | 'text' | 'adjustment' | 'gradient';
  originalObjects?: VectorObject[];
  originalImageDataUrl?: string;
  originalSvgDataUrl?: string;
  originalWidth?: number;
  originalHeight?: number;
  originalAdjustmentData?: import('./adjustments').AdjustmentLayerData;
  originalGradientData?: import('./gradient').GradientLayerData;
  detectedColorProfile?: string;
}

export interface LayerMask {
  id: string;
  imageDataUrl: string;
  surfaceId?: string;
  surfaceVersion?: number;
  thumbnailUrl?: string;
  enabled: boolean;
  linked: boolean;
  density: number; // 0 to 100
  feather: number; // 0 to 100 px blur
  expandContract?: number; // -50 to +50 px (0 = center pivot; <0 contract, >0 expand)
  smooth?: number; // 0 to 40 px edge rounding/smoothing
  backgroundValue?: 0 | 255; // edge extension outside shifted/unlinked mask bounds (default 255)
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}

export type SmartPlacement = Pick<FreeTransformState,
  'x' | 'y' | 'width' | 'height' | 'rotation' | 'quadCorners' | 'transformMode'
> & { enabled: boolean; horizontal?: boolean; vertical?: boolean };

export type TransformSource = Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation' |
  'surfaceId' | 'surfaceVersion' | 'surfaceWidth' | 'surfaceHeight' | 'thumbnailUrl' |
  'contentBounds' | 'imageDataUrl' | 'mask' | 'smartFiltersMask'>;

export interface Layer {
  /** Internal opening identity. Omitted from .cami manifests. */
  workspaceOrigin?: { runtimeId: string; fileId: string };
  id: string;
  name: string;
  type:
    | 'empty'
    | 'raster'
    | 'vector'
    | 'shape'
    | 'text'
    | 'group'
    | 'adjustment'
    | 'gradient'
    | 'smart_object';
  visible: boolean;
  locked: boolean;
  opacity: number; // 0 to 1
  blendMode: BlendMode;
  // Folder / Group hierarchy
  parentId?: string | null;
  collapsed?: boolean;
  passThrough?: boolean;
  folderColor?: string;
  // Non-destructive clipping mask coupled to the nearest non-clipped layer beneath it
  clippingMask?: boolean;
  // Raster layer data: stored in TiledSurface (surfaceId) and/or legacy/import data URL
  imageDataUrl?: string;
  surfaceId?: string;
  surfaceVersion?: number;
  surfaceWidth?: number;
  surfaceHeight?: number;
  thumbnailUrl?: string;
  // Embedded SVG data URL
  svgDataUrl?: string;
  // Vector layer data: list of vector objects
  objects?: VectorObject[];
  smartTransform?: SmartPlacement;
  transformSource?: TransformSource;
  // Smart Object preserved data
  smartObjectData?: SmartObjectData;
  // Layer positioning & scaling
  x: number;
  y: number;
  width?: number;
  height?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  // Real visible bounds of raster/painted content (excluding empty transparency)
  contentBounds?: { x: number; y: number; width: number; height: number } | null;
  // Adjustment Layer configuration data
  adjustmentData?: import('./adjustments').AdjustmentLayerData;
  // Non-destructive Gradient Layer configuration data
  gradientData?: import('./gradient').GradientLayerData;
  // Non-destructive Smart Filters stack (for smart_object layers)
  smartFilters?: import('./adjustments').SmartFilterItem[];
  smartFiltersEnabled?: boolean;
  smartFiltersCollapsed?: boolean;
  // Shared single grayscale filter mask for the Smart Filters stack
  smartFiltersMask?: LayerMask;
  // Non-destructive grayscale Layer Mask
  mask?: LayerMask;
  // Non-destructive live GPU Layer Styles (fx)
  layerStyles?: import('../utils/layerStyles').LayerStylesConfig;
  // Color profile provenance & conversion status
  colorProfileInfo?: import('../utils/colorManagement/types').LayerColorProfileInfo;
  // Stage 2: Linked technical / PBR map metadata (DAG linking, precision, non-color semantics)
  technicalMapMeta?: TechnicalMapLayerMeta;
  // Stage 1.5: Standalone editable special effect layers (Lens Flare / Glassmorphism)
  specialEffectMeta?: SpecialEffectLayerMeta;
}

export type SpecialEffectLayerMeta =
  | {
      kind: 'lens-flare';
      data: import('../filters/types').LensFlareData;
    }
  | {
      kind: 'glassmorphism';
      data: import('../filters/types').GlassmorphismData;
    };

export type TechnicalMapRole =
  | 'height'
  | 'normal'
  | 'roughness'
  | 'ao'
  | 'curvature'
  | 'seamless'
  | 'packed';

export interface TechnicalMapLayerMeta {
  role: TechnicalMapRole;
  filterData: import('../filters/types').ProfessionalFilterData;
  sourceLayerId?: string | null;
  bitDepth: 8 | 16;
  isNonColorData: boolean; // true for Normal/Height/Roughness/AO/Curvature/Packed; false for Seamless Color
  autoUpdate: boolean;
  manuallyEdited?: boolean;
  /** File path inside .cami archive when 16-bit precision data is persisted */
  pbr16BitFile?: string;
}

export interface MirrorConfig {
  enabled: boolean;
  axisX: number; // X coordinate on the canvas for vertical mirror line
  orientation: 'vertical' | 'horizontal';
  color?: string; // e.g. '#90de4d' (color de marca)
  lineStyle?: 'solid' | 'dashed';
  showAxis?: boolean;
  lockAxis?: boolean;
}

export interface KeyboardShortcutsConfig {
  select: string;
  directSelect: string;
  marquee: string;
  magicWand: string;
  selectBrush: string;
  lasso: string;
  polyLasso: string;
  magneticLasso: string;
  aiSelect: string;
  brush: string;
  eraser: string;
  cloneStamp: string;
  healingBrush: string;
  fill: string;
  gradient: string;
  eyedropper: string;
  pen: string;
  shape: string;
  text: string;
  crop: string;
  hand: string;
  rotateView: string;
  zoom: string;
  brushSizeDecrease: string;
  brushSizeIncrease: string;
  brushHardnessDecrease: string;
  brushHardnessIncrease: string;
  swapMaskColors: string;
  resetMaskColors: string;
  mirror: string;
  flipViewHorizontal: string;
  flipViewVertical: string; // with shift
  resetView: string;
  compositionGuideCycle: string; // with ctrl/meta + shift
  selectAll: string; // with ctrl/meta
  deselect: string; // with ctrl/meta
  invertSelection: string; // with ctrl/meta + shift
  undo: string; // with ctrl/meta
  redo: string; // with ctrl/meta
  save: string; // with ctrl/meta
  duplicate: string; // with ctrl/meta
  mergeLayers: string; // with ctrl/meta
  groupLayers: string; // with ctrl/meta
  curves: string; // with ctrl/meta
  invert: string; // with ctrl/meta
  transform: string; // Ctrl + T for Free Transform like Photoshop
  snapToggle: string; // with ctrl/meta
  smartGuides: string; // with ctrl/meta
  gridToggle: string; // with ctrl/meta
}

export interface FreeTransformState {
  active: boolean;
  targetType: 'layer' | 'vector' | 'mask' | 'filter-mask' | 'selection-content';
  targetId: string;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  origRotation: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  lockAspectRatio?: boolean;
  transformMode?: 'free' | 'skew' | 'distort' | 'perspective';
  quadCorners?: [Point, Point, Point, Point];
  flip?: { horizontal: boolean; vertical: boolean; patch: Partial<Layer>; cutoutId?: string };
  /** Selection cutout runtime metadata when targetType === 'selection-content' */
  cutoutSurfaceId?: string;
  baseSurfaceId?: string;
  origLayerSurfaceId?: string;
  origLayerX?: number;
  origLayerY?: number;
  origLayerW?: number;
  origLayerH?: number;
  origLayerRot?: number;
}

export interface DocumentSettings {
  bitDepth?: 8 | 16 | 32;
  exposureEV?: number;
  compressHighlights?: boolean;
  id: string;
  name: string;
  mode: DocumentMode;
  width: number; // in pixels
  height: number; // in pixels
  unit: LengthUnit;
  dpi: number;
  backgroundColor: string; // 'transparent' or hex
  colorSpace: 'srgb' | 'display-p3';
  workingProfile?: string;
  workingProfileName?: string;
  workingCustomIccBase64?: string;
  blendColorPolicy?: import('../utils/colorManagement/types').BlendColorPolicy;
  colorManagementVersion?: number;
  guides?: import('../utils/guides').GuideLine[];
  snapshots?: import('../utils/project/versionSnapshots').VersionSnapshot[];
  comments?: import('../utils/project/versionSnapshots').DocumentComment[];
}

export interface DocumentPreset {
  name: string;
  category: 'social' | 'web' | 'print' | 'photo';
  width: number;
  height: number;
  unit: LengthUnit;
  dpi: number;
  description: string;
}

export interface ProjectManifest {
  version: string;
  camaleonVersion: string;
  created: string;
  modified: string;
  document: DocumentSettings;
  previewIcon?: string; // relative path inside .cami zip, e.g. "preview-icon.svg"
  layers: Array<{
    id: string;
    name: string;
    type: Layer['type'];
    visible: boolean;
    locked: boolean;
    opacity: number;
    blendMode: BlendMode;
    x: number;
    y: number;
    width?: number;
    height?: number;
    rotation?: number;
    scaleX?: number;
    scaleY?: number;
    parentId?: string | null;
    collapsed?: boolean;
    passThrough?: boolean;
    folderColor?: string;
    clippingMask?: boolean;
    rasterFile?: string; // relative path inside .cami zip, e.g. "layers/layer_1.tiles" or "layers/layer_1.png"
    surfaceWidth?: number;
    surfaceHeight?: number;
    thumbnailUrl?: string;
    svgFile?: string; // relative path inside .cami zip, e.g. "layers/svg_1.svg"
    svgDataUrl?: string; // inline fallback SVG data URL
    maskFile?: string; // relative path inside .cami zip, e.g. "layers/mask_1.tiles" or "layers/mask_1.png"
    mask?: Omit<LayerMask, 'imageDataUrl'>;
    objects?: VectorObject[];
    adjustmentData?: import('./adjustments').AdjustmentLayerData;
    gradientData?: import('./gradient').GradientLayerData;
    smartObjectData?: SmartObjectData;
    smartObjectOriginalRasterFile?: string;
    smartObjectOriginalRasterMime?: string;
    smartObjectOriginalSvgFile?: string;
    smartTransform?: SmartPlacement;
    smartFilters?: import('./adjustments').SmartFilterItem[];
    smartFiltersEnabled?: boolean;
    smartFiltersCollapsed?: boolean;
    smartFiltersMaskFile?: string;
    smartFiltersMask?: Omit<LayerMask, 'imageDataUrl'>;
    layerStyles?: import('../utils/layerStyles').LayerStylesConfig;
    contentBounds?: { x: number; y: number; width: number; height: number } | null;
    colorProfileInfo?: import('../utils/colorManagement/types').LayerColorProfileInfo;
    technicalMapMeta?: TechnicalMapLayerMeta;
    specialEffectMeta?: SpecialEffectLayerMeta;
  }>;
  savedSelections?: Array<{
    id: string;
    name: string;
    width: number;
    height: number;
    selectionFile: string;
    createdAt: string;
  }>;
  customFonts?: Array<{
    id: string;
    name: string;
    format: string;
    fileName: string;
    fileSize: number;
    dateAdded: number;
    fontFile: string;
    mimeType: string;
  }>;
}

export interface ImageAdjustments {
  brightness: number; // -100 to 100
  contrast: number; // -100 to 100
  saturation: number; // -100 to 100
  hue: number; // -180 to 180
  exposure: number; // -100 to 100
  invert: boolean;
  grayscale: boolean;
  sepia: boolean;
  threshold: number; // 0 to 255 (0 = off)
  posterize: number; // 2 to 32 (0 = off)
  blur: number; // 0 to 20 px
  sharpen: number; // 0 to 10
}

export interface CurvePoint {
  x: number; // 0 - 255
  y: number; // 0 - 255
}

export interface CropBox {
  x: number;
  y: number;
  width: number;
  height: number;
  aspectRatio?: 'free' | '1:1' | '16:9' | '4:3' | '9:16' | 'original';
}

export interface CustomFont {
  id: string;
  name: string; // Font family name, e.g. "Bebas Neue"
  format: string; // "truetype" | "opentype" | "woff" | "woff2"
  fileName: string;
  fileSize: number;
  dataUrl: string; // base64 data:font/...
  dateAdded: number;
}
