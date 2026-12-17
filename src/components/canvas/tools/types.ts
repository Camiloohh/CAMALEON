/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  BlendMode,
  CropBox,
  DocumentSettings,
  FreeTransformState,
  Layer,
  MirrorConfig,
  Point,
  RectCornerRadii,
  SelectionMode,
  SelectionState,
  SelectionToolSettings,
  ShapeType,
  ToolType,
  VectorObject,
} from '../../../types/editor';
import type { GradientLayerData, GradientToolSettings } from '../../../types/gradient';
import { TiledSurface, TileSurfaceDelta } from '../../../engine/TiledSurface';
import { TiledBrushSession } from '../../../engine/tiledBrushRunner';
import { RetouchSourceSnapshot, TiledRetouchSession } from '../../../engine/retouchEngine';
import { LiveLayerTransformOverride } from '../../../engine/WebGL2Compositor';
import { CompositorQualityMode } from '../../../engine/compositorCache';
import { MagneticEdgeMap } from '../../../engine/magneticLasso';
import { LayerSpatialRect } from '../../../engine/rasterSurfaceExpand';
import { SelectionClipContext } from '../../../engine/selectionOps';
import { ToolSettings } from '../../ToolOptionsBar';
import { BoundingRect } from '../../../utils/rasterBounds';
import { EqualSpacingBadge, SmartGuideLine, SnapConfig, SnapTargetRect } from '../../../utils/snapping';
import { ShapeCornerHandle } from '../../../utils/shapeGeometry';
import { usePenVectorController } from '../usePenVectorController';
import {
  AiBoxPreviewState,
  CropDragState,
  EyedropperSampleDetail,
  GradientDragState,
  GuideDragState,
  MagneticLassoState,
  MarqueePreviewState,
  PolyLassoState,
  RotateDragState,
  SelectionBoxState,
  TransformDragState,
  TransformedElement,
} from '../types';

export interface CornerRadiusDragState {
  layerId: string;
  objId: string;
  handle: ShapeCornerHandle;
  currentRadius: number;
  isSingleCorner: boolean;
  origCornerRadius: number;
  origInnerCornerRadius: number;
  origCornerRadiiLinked: boolean;
  origCornerRadii: RectCornerRadii;
  origVertexRadii: number[];
}

export interface TextBoxDragState {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
}

export interface UseCanvasPointerHandlersParams {
  containerRef: React.RefObject<HTMLDivElement | null>;
  document: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  activeLayer?: Layer;
  selectedLayerIds?: string[];
  selectedVectorObjectId?: string | null;
  activeTool: ToolType;
  activeShape: ShapeType;
  toolSettings: ToolSettings;
  cropBox?: CropBox;
  mirror?: MirrorConfig;
  freeTransform?: FreeTransformState | null;
  snapConfig?: SnapConfig;
  isEditingMaskActive: boolean;
  isEditingFilterMaskActive: boolean;
  maskForegroundColor: string;
  maskBackgroundColor: string;
  isLayerOrParentHidden: (l?: Layer | null) => boolean;
  effectiveLayerIds: string[];
  selectionBox: SelectionBoxState | null;
  selectionState?: SelectionState;
  selectionToolSettingsRef: React.MutableRefObject<SelectionToolSettings | undefined>;
  getDocCoords: (e: { clientX: number; clientY: number }) => { x: number; y: number };
  getDocCoordsFromClient: (clientX: number, clientY: number) => { x: number; y: number };
  getContainerRect?: () => { left: number; top: number; width: number; height: number } | null;
  startRotateViewGesture: (e: { clientX: number; clientY: number }) => boolean;
  handleZoomClick: (e: { clientX: number; clientY: number; altKey?: boolean }) => void;
  panRef: React.MutableRefObject<{ x: number; y: number }>;
  setPan: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  zoomRef: React.MutableRefObject<number>;
  startPanRef: React.MutableRefObject<{ x: number; y: number }>;
  isPanning: boolean;
  setIsPanning: React.Dispatch<React.SetStateAction<boolean>>;
  isPanningRef: React.MutableRefObject<boolean>;
  isSpacePressedRef: React.MutableRefObject<boolean>;
  isAltPressedRef: React.MutableRefObject<boolean>;
  setIsAltPressed: React.Dispatch<React.SetStateAction<boolean>>;
  mouseScreenPosRef: React.MutableRefObject<{ x: number; y: number } | null>;
  isDrawing: boolean;
  setIsDrawing: React.Dispatch<React.SetStateAction<boolean>>;
  isDrawingRef: React.MutableRefObject<boolean>;
  strokeTargetTypeRef: React.MutableRefObject<'layer' | 'mask' | 'filter-mask' | 'selection'>;
  brushSessionRef: React.MutableRefObject<TiledBrushSession | null>;
  retouchSessionRef: React.MutableRefObject<TiledRetouchSession | null>;
  retouchAlignedOffsetRef: React.MutableRefObject<Point | null>;
  strokeSelectionBrushModeRef: React.MutableRefObject<SelectionMode>;
  pendingSelectionClearDeltaRef: React.MutableRefObject<TileSurfaceDelta | null>;
  strokeLayerRef: React.MutableRefObject<Layer | null>;
  strokeLayerRectRef: React.MutableRefObject<LayerSpatialRect | null>;
  pendingExpandedRectRef: React.MutableRefObject<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>;
  expandCounterRef: React.MutableRefObject<number>;
  strokeModeRef: React.MutableRefObject<'brush' | 'eraser'>;
  stabilizedPtRef: React.MutableRefObject<Point | null>;
  curveMidPtRef: React.MutableRefObject<Point | null>;
  lineAnchorRef: React.MutableRefObject<Point | null>;
  lastRawPtRef: React.MutableRefObject<Point | null>;
  carryDistRef: React.MutableRefObject<number>;
  dabCountRef: React.MutableRefObject<number>;
  pendingStrokeDocPtsRef: React.MutableRefObject<Point[]>;
  strokeRafRef: React.MutableRefObject<number | null>;
  buildRetouchSourceSnapshot: (
    layers: Layer[],
    doc: DocumentSettings,
    targetLayer: Layer,
    sampleAllLayers: boolean
  ) => { sourceSnapshot: RetouchSourceSnapshot; baseLayerSnapshot: RetouchSourceSnapshot };
  stampInitialDabOnSession: (
    session: TiledBrushSession,
    localPt: Point,
    docPt: Point,
    originX: number,
    originY: number,
    layerW: number,
    layerH: number,
    rot: number
  ) => void;
  stampInitialRetouchDab: (session: TiledRetouchSession, localPt: Point) => void;
  processStrokePoints: (docPts: Point[], isTailFlush?: boolean) => void;
  processRetouchStrokePoints: (docPts: Point[], isTailFlush?: boolean) => void;
  scheduleStrokeFlush: () => void;
  isEyedropperSampling: boolean;
  setIsEyedropperSampling: React.Dispatch<React.SetStateAction<boolean>>;
  isEyedropperSamplingRef: React.MutableRefObject<boolean>;
  liveSampledColorRef: React.MutableRefObject<string | null>;
  sampleColorAtDocCoords: (coords: Point) => string | null;
  sampleColorDetailAtDocCoords?: (coords: Point) => EyedropperSampleDetail | null;
  syncCursorTransformNow?: (clientX: number, clientY: number) => void;
  updatePointerOverlaysDom: () => void;
  schedulePointerOverlaysUpdate?: (cursorPayload?: {
    docPos: Point | null;
    screenPos: { x: number; y: number } | null;
  }) => void;
  cachedAntsPolylinesRef: React.MutableRefObject<Point[][]>;
  drawMarchingAntsNow: () => void;
  refreshMarchingAntsPolylines: () => void;
  lastAntsStrokeRefreshRef: React.MutableRefObject<number>;
  setLiveSelectionBrushActive: React.Dispatch<React.SetStateAction<boolean>>;
  contourDragRef: React.MutableRefObject<{ startX: number; startY: number; dx: number; dy: number } | null>;
  isContourDragging: boolean;
  setIsContourDragging: React.Dispatch<React.SetStateAction<boolean>>;
  lassoDragRef: React.MutableRefObject<{ points: Point[]; rawPoints?: Point[]; mode: SelectionMode } | null>;
  lassoPreviewPoints: Point[] | null;
  setLassoPreviewPoints: React.Dispatch<React.SetStateAction<Point[] | null>>;
  polyLassoState: PolyLassoState | null;
  setPolyLassoState: React.Dispatch<React.SetStateAction<PolyLassoState | null>>;
  setPolyHoverPt: React.Dispatch<React.SetStateAction<Point | null>>;
  magneticState: MagneticLassoState | null;
  setMagneticState: React.Dispatch<React.SetStateAction<MagneticLassoState | null>>;
  setMagneticPreviewSeg: React.Dispatch<React.SetStateAction<Point[] | null>>;
  aiBoxDragRef: React.MutableRefObject<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    mode: SelectionMode;
  } | null>;
  setAiBoxPreview: React.Dispatch<React.SetStateAction<AiBoxPreviewState | null>>;
  marqueeDragRef: React.MutableRefObject<{
    shape: 'rect' | 'ellipse';
    anchorX: number;
    anchorY: number;
    curX: number;
    curY: number;
    mode: SelectionMode;
    fixedWidth?: number;
    fixedHeight?: number;
  } | null>;
  marqueePreview: MarqueePreviewState | null;
  setMarqueePreview: React.Dispatch<React.SetStateAction<MarqueePreviewState | null>>;
  getEffectiveSelectionMode: (mods?: { shiftKey?: boolean; altKey?: boolean }) => SelectionMode;
  commitPolygonSelection: (points: Point[], mode: SelectionMode, actionName: string) => void;
  snapDocPtToEdge: (docPt: Point) => Point;
  computeLiveWireDocSegment: (fromDoc: Point, toDoc: Point) => Point[];
  hasFreshMagneticEdgeMap: () => boolean;
  ensureMagneticEdgeMap: () => Promise<MagneticEdgeMap | null>;
  bboxDivRef: React.RefObject<HTMLDivElement | null>;
  bboxDimTextRef: React.RefObject<HTMLSpanElement | null>;
  bboxRotTextRef: React.RefObject<HTMLSpanElement | null>;
  cornerHandlesWrapperRef?: React.RefObject<HTMLDivElement | null>;
  rasterBoundsMapRef: React.MutableRefObject<Map<string, BoundingRect | null>>;
  setRasterBoundsVersion: React.Dispatch<React.SetStateAction<number>>;
  getRasterBoundsCacheKey: (l: Layer, surf?: TiledSurface | null) => string;
  getEffectiveRasterBounds: (l: Layer, surf?: TiledSurface | null) => BoundingRect | null | undefined;
  transformOverridesRef: React.MutableRefObject<Map<string, LiveLayerTransformOverride>>;
  pendingDragCommitRef: React.MutableRefObject<{
    vectorUpdates: Array<{ layerId: string; objId: string; updates: Partial<VectorObject> }>;
    layerUpdates: Array<{ layerId: string; updates: Partial<Layer> }>;
    freeTransformUpdates?: Partial<FreeTransformState> | null;
  } | null>;
  lastSnapSigRef: React.MutableRefObject<string>;
  selectedPointIndex: number | null;
  setSelectedPointIndex: React.Dispatch<React.SetStateAction<number | null>>;
  draggingPointTarget: { pointIdx: number; part: 'anchor' | 'handleIn' | 'handleOut' } | null;
  setDraggingPointTarget: React.Dispatch<
    React.SetStateAction<{ pointIdx: number; part: 'anchor' | 'handleIn' | 'handleOut' } | null>
  >;
  transformDrag: TransformDragState | null;
  setTransformDrag: React.Dispatch<React.SetStateAction<TransformDragState | null>>;
  transformDragRef: React.MutableRefObject<TransformDragState | null>;
  rotateDrag: RotateDragState | null;
  setRotateDrag: React.Dispatch<React.SetStateAction<RotateDragState | null>>;
  rotateDragRef: React.MutableRefObject<RotateDragState | null>;
  cropDrag: CropDragState | null;
  setCropDrag: React.Dispatch<React.SetStateAction<CropDragState | null>>;
  setActiveSnapGuides: React.Dispatch<React.SetStateAction<SmartGuideLine[]>>;
  setActiveSpacingBadges: React.Dispatch<React.SetStateAction<EqualSpacingBadge[]>>;
  collectLinkedMasksForSelection: (
    els: TransformedElement[]
  ) => Array<{ layerId: string; origMask: NonNullable<Layer['mask']> }>;
  collectLinkedFilterMasksForSelection: (
    els: TransformedElement[]
  ) => Array<{ layerId: string; origMask: NonNullable<Layer['smartFiltersMask']> }>;
  getSnapTargets: (excludeIds: string[]) => SnapTargetRect[];
  editingTextId: string | null;
  editingTextIdRef?: React.MutableRefObject<string | null>;
  setEditingTextId: React.Dispatch<React.SetStateAction<string | null>>;
  setEditingContent: React.Dispatch<React.SetStateAction<string>>;
  onCommitInlineTextEdit?: () => void;
  renderCompositorNow: (previewScaleOverride?: number, qualityModeOverride?: CompositorQualityMode) => void;
  scheduleCompositorRender: (previewScale?: number, qualityMode?: CompositorQualityMode) => void;
  onSelectLayers?: (ids: string[]) => void;
  onSelectTool?: (tool: ToolType) => void;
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
  onCommitRasterChange: (
    layerId: string,
    payload: {
      surfaceId: string;
      surfaceVersion: number;
      thumbnailUrl: string;
      delta: TileSurfaceDelta;
      bounds?: { x: number; y: number; width: number; height: number } | null;
      layerRectUpdates?: { x: number; y: number; width: number; height: number };
      actionName: string;
    }
  ) => void;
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
  onDeleteVectorObject?: (layerId: string, objId: string) => void;
  onSelectVectorObject: (id: string | null) => void;
  onSampleColor: (
    hex: string,
    detail?: EyedropperSampleDetail,
    options?: { commitRecent?: boolean }
  ) => void;
  onUpdateCropBox?: (updates: Partial<CropBox>) => void;
  onUpdateMirror: (mirror: { axisX: number }) => void;
  onUpdateFreeTransform?: (updates: Partial<FreeTransformState>) => void;
  onCommitHistory?: (actionName: string) => void;
  onRequestRasterizeConfirm?: (layerId: string, layerName: string, layerType: string) => void;
  onCommitMaskChange?: (
    layerId: string,
    payload: {
      surfaceId: string;
      surfaceVersion: number;
      thumbnailUrl: string;
      delta: TileSurfaceDelta;
      maskRectUpdates?: { x: number; y: number; width: number; height: number };
      actionName: string;
    }
  ) => void;
  onCommitFilterMaskChange?: (
    layerId: string,
    payload: {
      surfaceId: string;
      surfaceVersion: number;
      thumbnailUrl: string;
      delta: TileSurfaceDelta;
      maskRectUpdates?: { x: number; y: number; width: number; height: number };
      actionName: string;
    }
  ) => void;
  onCommitSelectionChange?: (payload: { delta: TileSurfaceDelta; actionName: string }) => void;
  onViewRotationChange?: (deg: number) => void;
  onAiSelectPrompt?: (prompt: {
    point?: { x: number; y: number; label: 1 | 0 };
    box?: { x: number; y: number; width: number; height: number };
    mode: SelectionMode;
  }) => void;
  onMarqueeSelect?: (
    shape: 'rect' | 'ellipse',
    rect: { x: number; y: number; width: number; height: number },
    mode: SelectionMode
  ) => void;
  onMagicWandSelect?: (docX: number, docY: number, mode: SelectionMode) => void;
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
  cloneSourceAnchor?: { docX: number; docY: number } | null;
  onChangeCloneSourceAnchor?: (anchor: { docX: number; docY: number } | null) => void;
  onAddGuide?: (orientation: 'horizontal' | 'vertical', position: number, color?: string) => void;
  onUpdateGuide?: (guideId: string, nextPosition: number) => void;
  onRemoveGuide?: (guideId: string) => void;
  onNotifyRetouch?: (notice: { type: 'info' | 'error'; message: string }) => void;
}

export interface CanvasToolContextState {
  pen: ReturnType<typeof usePenVectorController>;
  shapeStart: { x: number; y: number } | null;
  setShapeStart: React.Dispatch<React.SetStateAction<{ x: number; y: number } | null>>;
  shapeCurrent: { x: number; y: number } | null;
  setShapeCurrent: React.Dispatch<React.SetStateAction<{ x: number; y: number } | null>>;
  isDraggingMirrorAxis: boolean;
  setIsDraggingMirrorAxis: React.Dispatch<React.SetStateAction<boolean>>;
  gradientDragRef: React.MutableRefObject<GradientDragState | null>;
  commitGradientDrag: (next: GradientDragState | null) => void;
  setGradientDrag: React.Dispatch<React.SetStateAction<GradientDragState | null>>;
  guideDragRef: React.MutableRefObject<GuideDragState | null>;
  setGuideDrag: React.Dispatch<React.SetStateAction<GuideDragState | null>>;
  textBoxDragRef: React.MutableRefObject<TextBoxDragState | null>;
  setTextBoxDrag: React.Dispatch<React.SetStateAction<TextBoxDragState | null>>;
  cornerRadiusDragRef: React.MutableRefObject<CornerRadiusDragState | null>;
  setCornerRadiusDrag: React.Dispatch<React.SetStateAction<CornerRadiusDragState | null>>;
  layersRef: React.MutableRefObject<Layer[]>;
  freeTransformRef: React.MutableRefObject<FreeTransformState | null>;
  gradientSettingsRef: React.MutableRefObject<GradientToolSettings | undefined>;
  mirrorRef: React.MutableRefObject<MirrorConfig | undefined>;
  tryCapturePointer: (e: React.PointerEvent) => void;
  releaseCapturedPointer: (pointerId?: number) => void;
  resolveTargetSurface: (layer: Layer, target: 'layer' | 'mask' | 'filter-mask') => TiledSurface;
  buildActiveSelectionClip: (
    surfW: number,
    surfH: number,
    layerRect: LayerSpatialRect
  ) => SelectionClipContext | undefined;
  commitTransformDrag: (next: TransformDragState | null) => void;
  commitRotateDrag: (next: RotateDragState | null) => void;
  resetCornerHandlesWrapperDom: () => void;
  snapGradientAngle15: (cx: number, cy: number, px: number, py: number) => { x: number; y: number };
  snapGradientPoint: (pt: { x: number; y: number }, bypassSnap: boolean) => { x: number; y: number };
}

export interface CanvasToolDispatchEvent {
  coords: Point;
  nativeEv: Event;
  rect: { left: number; top: number; width: number; height: number } | null;
  isInsideCanvas: boolean;
  pointerPressure: number;
}

export interface CanvasToolHandler {
  readonly id: string;
  onDown(
    params: UseCanvasPointerHandlersParams,
    state: CanvasToolContextState,
    ev: CanvasToolDispatchEvent,
    e: React.PointerEvent
  ): boolean;
  onMove(
    params: UseCanvasPointerHandlersParams,
    state: CanvasToolContextState,
    ev: CanvasToolDispatchEvent,
    e: React.PointerEvent | PointerEvent
  ): boolean;
  onUp(
    params: UseCanvasPointerHandlersParams,
    state: CanvasToolContextState,
    e?: React.PointerEvent | PointerEvent
  ): boolean;
  onDoubleClick?(
    params: UseCanvasPointerHandlersParams,
    state: CanvasToolContextState,
    e?: React.MouseEvent
  ): boolean;
  onCancel?(
    params: UseCanvasPointerHandlersParams,
    state: CanvasToolContextState,
    e?: React.PointerEvent | PointerEvent
  ): void;
}
