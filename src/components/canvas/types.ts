import React from 'react';
import {
  BezierPoint,
  CropBox,
  DocumentSettings,
  FreeTransformState,
  Layer,
  LayerMask,
  MirrorConfig,
  Point,
  SelectionMode,
  SelectionState,
  SelectionToolSettings,
  ShapeType,
  ToolType,
  VectorObject,
} from '../../types/editor';
import { ToolSettings } from '../ToolOptionsBar';
import { DetectedObjectBox } from '../../ai/aiGeometry';
import { GeneralPreferences, ThemeConfig } from '../../constants/theme';
import { SnapConfig } from '../../utils/snapping';
import { BrushPreset } from '../../types/brushes';
import { LayerEditTarget, MaskViewMode } from '../../state/editorMachines';
import { TileSurfaceDelta } from '../../engine/TiledSurface';
import { RendererBackend } from '../../engine/rendererCapabilities';
import { ScaleHandleType } from '../../utils/jointBoundingBox';
import type { GradientLayerData, GradientToolSettings } from '../../types/gradient';
import type { BlendMode } from '../../types/editor';
import type { GradientHandleKind } from './GradientCanvasOverlay';
import type { EyedropperSampleTarget } from '../../utils/colorManagement/types';
import type { CompositorViewColorState } from '../../engine/webgl/types';
import type { LiveLayerTransformOverride } from '../../engine/WebGL2Compositor';
import type { LiquifyToolMode } from '../../filters/liquifyField';
import type { LiquifyData } from '../../filters/types';
import type { ActiveLiquifySession } from './LiquifyWorkspaceOverlay';
import type { MotionBlurCanvasState } from './MotionBlurCenterOverlay';
import type { CreativeFilterCanvasOverlayState } from './CreativeFilterOverlay';

export interface EyedropperSampleDetail {
  hex: string;
  r: number;
  g: number;
  b: number;
  docX: number;
  docY: number;
  target: EyedropperSampleTarget;
}

export interface TransformedElement {
  id: string;
  layerId: string;
  type: 'vector' | 'raster' | 'mask' | 'filter-mask';
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  origRotation?: number;
  origFontSize?: number;
  origLayerX: number;
  origLayerY: number;
  origFullW?: number;
  origFullH?: number;
  origPoints?: BezierPoint[];
}

export interface RasterCommitPayload {
  surfaceId: string;
  surfaceVersion: number;
  thumbnailUrl: string;
  delta: TileSurfaceDelta;
  bounds?: { x: number; y: number; width: number; height: number } | null;
  layerRectUpdates?: { x: number; y: number; width: number; height: number };
  actionName: string;
}

export interface MaskCommitPayload {
  surfaceId: string;
  surfaceVersion: number;
  thumbnailUrl: string;
  delta: TileSurfaceDelta;
  maskRectUpdates?: { x: number; y: number; width: number; height: number };
  actionName: string;
}

export interface TransformDragState {
  targetType: 'vector' | 'layer' | 'freeTransform' | 'joint';
  id: string;
  layerId?: string;
  handle: ScaleHandleType | 'move';
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  origRotation?: number;
  origFontSize?: number;
  origQuadCorners?: [Point, Point, Point, Point];
  elements?: TransformedElement[];
  linkedMasks?: Array<{ layerId: string; origMask: LayerMask }>;
  linkedFilterMasks?: Array<{ layerId: string; origMask: LayerMask }>;
  shiftClickLayerId?: string;
  duplicateOnMove?: boolean;
  hasDuplicated?: boolean;
}

export interface GuideDragState {
  mode: 'create' | 'move';
  guideId?: string;
  orientation: 'horizontal' | 'vertical';
  position: number;
  isOutsideDelete: boolean;
}

export interface RotateDragState {
  initialTransform?: FreeTransformState;
  centerX: number;
  centerY: number;
  startAngle: number;
  startRotation: number;
  origX?: number;
  origY?: number;
  origW?: number;
  origH?: number;
  currentRotation?: number;
  elements?: Array<TransformedElement & { origCx: number; origCy: number; origRot: number }>;
  linkedMasks?: Array<{ layerId: string; origMask: LayerMask; pivotX: number; pivotY: number }>;
  linkedFilterMasks?: Array<{ layerId: string; origMask: LayerMask; pivotX: number; pivotY: number }>;
}

export interface CropDragState {
  handle: ScaleHandleType | 'move';
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
}

export interface SelectionBoxState {
  targetType: 'vector' | 'freeTransform' | 'joint';
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  name: string;
  isMulti: boolean;
  elements: TransformedElement[];
}

export interface PolyLassoState {
  points: Point[];
  mode: SelectionMode;
}

export interface MagneticLassoState {
  anchors: Array<{ anchor: Point; segmentToHere: Point[] }>;
  mode: SelectionMode;
}

export interface AiBoxPreviewState {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MarqueePreviewState {
  shape: 'rect' | 'ellipse';
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GradientDragState {
  kind: 'handle' | 'create-or-apply' | 'edit-vector';
  handle?: GradientHandleKind;
  layerId?: string;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  origData: GradientLayerData;
  previewData: GradientLayerData;
}

export interface CanvasWorkspaceProps {
  canvasPort?: React.MutableRefObject<import('../../core/canvasCommands').CanvasPort | null>;
  fitOnMount?: boolean;
  document: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  selectedLayerIds?: string[];
  onSelectLayers?: (ids: string[]) => void;
  onSelectLayer?: (
    id: string | null,
    options?: { ctrlKey?: boolean; shiftKey?: boolean; fromCanvas?: boolean; keepBboxFocus?: boolean }
  ) => void;
  isBboxFocusStickyRef?: React.MutableRefObject<boolean>;
  onAltDuplicateElements?: (elements: TransformedElement[]) => {
    nextLayers: Layer[];
    layerIdMap: Record<string, string>;
    vectorIdMap: Record<string, string>;
  } | null;
  activeTool: ToolType;
  onSelectTool?: (tool: ToolType) => void;
  toolSettings: ToolSettings;
  onUpdateToolSettings?: (partial: Partial<ToolSettings>) => void;
  activeShape: ShapeType;
  onCommitRasterChange: (layerId: string, payload: RasterCommitPayload) => void;
  onAddVectorObject: (layerId: string, obj: VectorObject) => void;
  onUpdateVectorObject: (
    layerId: string,
    objId: string,
    updates: Partial<VectorObject>,
    actionName?: string | null
  ) => void;
  onBatchUpdateElements?: (
    vectorUpdates: Array<{ layerId: string; objId: string; updates: Partial<VectorObject> }>,
    layerUpdates: Array<{ layerId: string; updates: Partial<Layer> }>,
    actionName?: string | null
  ) => void;
  onDeleteVectorObject: (layerId: string, objId: string) => void;
  selectedVectorObjectId?: string | null;
  onSelectVectorObject: (id: string | null) => void;
  onSampleColor: (
    hex: string,
    detail?: EyedropperSampleDetail,
    options?: { commitRecent?: boolean }
  ) => void;
  colorView?: CompositorViewColorState;
  eyedropperTarget?: EyedropperSampleTarget;
  compositeCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  cropBox?: CropBox;
  onUpdateCropBox?: (updates: Partial<CropBox>) => void;
  onApplyCrop?: () => void;
  onCancelCrop?: () => void;
  onCropDocument?: (cropBox: { x: number; y: number; width: number; height: number }) => void;
  mirror: MirrorConfig;
  onUpdateMirror: (mirror: Partial<MirrorConfig>) => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>, actionName?: string | null) => void;
  freeTransform?: FreeTransformState | null;
  onUpdateFreeTransform?: (updates: Partial<FreeTransformState>) => void;
  onStartFreeTransform?: () => void;
  onCommitHistory?: (actionName: string) => void;
  onImportImage?: (file: File) => void;
  onImportFiles?: (files: File[], dropDocPos?: Point | null) => void;
  onRequestRasterizeConfirm?: (layerId: string, layerName: string, layerType: string) => void;
  generalPreferences?: GeneralPreferences;
  themeConfig?: ThemeConfig;
  snapConfig?: SnapConfig;
  onUpdateSnapConfig?: (partial: Partial<SnapConfig>) => void;
  activeBrushPreset?: BrushPreset;
  activeEditTarget?: LayerEditTarget;
  maskForegroundColor?: string;
  maskBackgroundColor?: string;
  maskViewMode?: MaskViewMode;
  onExitMaskPreview?: () => void;
  onCommitMaskChange?: (layerId: string, payload: MaskCommitPayload) => void;
  onCommitFilterMaskChange?: (layerId: string, payload: MaskCommitPayload) => void;
  isModalOpen?: boolean;
  selectionState?: SelectionState;
  selectionToolSettings?: SelectionToolSettings;
  selectionVersion?: number;
  onCommitSelectionChange?: (payload: { delta: TileSurfaceDelta; actionName: string }) => void;
  extraKeepSurfaceIds?: string[];
  viewRotation?: number;
  viewFlipH?: boolean;
  viewFlipV?: boolean;
  onViewRotationChange?: (deg: number) => void;
  onToggleFlipView?: () => void;
  onToggleFlipViewVertical?: () => void;
  onResetViewTransform?: () => void;
  detectedObjects?: DetectedObjectBox[];
  aiProcessingStatus?: string | null;
  aiNotice?: { type: 'info' | 'error'; message: string } | null;
  onDismissAiNotice?: () => void;
  onAiSelectPrompt?: (prompt: {
    point?: { x: number; y: number; label: 1 | 0 };
    box?: { x: number; y: number; width: number; height: number };
    mode: SelectionMode;
  }) => void;
  onAiSelectDetectedBox?: (obj: DetectedObjectBox) => void;
  onMarqueeSelect?: (
    shape: 'rect' | 'ellipse',
    rect: { x: number; y: number; width: number; height: number },
    mode: SelectionMode
  ) => void;
  onMagicWandSelect?: (docX: number, docY: number, mode: SelectionMode) => void;
  onRendererBackendChange?: (backend: RendererBackend) => void;
  gradientSettings?: GradientToolSettings;
  onUpdateGradientSettings?: (
    updater:
      | Partial<GradientToolSettings>
      | ((prev: GradientToolSettings) => GradientToolSettings)
  ) => void;
  onAddGradientLayer?: (
    data?: GradientLayerData,
    opts?: { name?: string; opacity?: number; blendMode?: BlendMode; actionName?: string }
  ) => string;
  onUpdateGradientLayer?: (
    layerId: string,
    nextData: GradientLayerData,
    opts?: { opacity?: number; blendMode?: BlendMode; actionName?: string | null }
  ) => void;
  onApplyGradientToTargetSurface?: (
    data: GradientLayerData,
    opts: { globalOpacity: number; blendMode: BlendMode }
  ) => Promise<'applied' | 'needs-rasterize' | 'ignored'>;
  onApplyGradientTool?: () => void;
  onResetGradientTool?: () => void;
  cloneSourceAnchor?: { docX: number; docY: number } | null;
  onChangeCloneSourceAnchor?: (anchor: { docX: number; docY: number } | null) => void;
  onAddGuide?: (orientation: 'horizontal' | 'vertical', position: number, color?: string) => void;
  onUpdateGuide?: (guideId: string, nextPosition: number) => void;
  onRemoveGuide?: (guideId: string) => void;
  onNotifyRetouch?: (notice: { type: 'info' | 'error'; message: string }) => void;
  externalLayerOverrides?: Map<string, LiveLayerTransformOverride>;
  externalLayerOverridesVersion?: number;
  activeMotionBlurOverlay?: MotionBlurCanvasState | null;
  activeCreativeOverlay?: CreativeFilterCanvasOverlayState | null;
  activeLiquifySession?: ActiveLiquifySession | null;
  onLiquifyStrokeStart?: () => void;
  onLiquifyDab?: (docX: number, docY: number, prevDocX: number, prevDocY: number) => void;
  onLiquifyStrokeEnd?: () => void;
  onLiquifyChangeTool?: (tool: LiquifyToolMode) => void;
  onLiquifyUpdateBrush?: (
    updates: Partial<{
      brushSize: number;
      brushStrength: number;
      brushHardness: number;
      brushSpeed: number;
    }>
  ) => void;
  onLiquifyUpdateData?: (updates: Partial<LiquifyData>) => void;
  onLiquifyToggleMeshGrid?: () => void;
  onLiquifyToggleCompare?: (val?: boolean) => void;
  onLiquifyUndoStroke?: () => void;
  onLiquifyResetDistortion?: () => void;
  onLiquifyClearFreeze?: () => void;
  onLiquifyApply?: (mode: 'smart-object' | 'destructive') => void;
  onLiquifyCancel?: () => void;
  onUndo?: () => void;
  onWebGLContextLostChange?: (lost: boolean) => void;
}
