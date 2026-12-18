import { isEditorMenuKey, isEditableElement } from '../../state/editorMachines';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  DocumentSettings,
  FreeTransformState,
  Layer,
  LayerMask,
  Point,
  SelectionState,
  ToolType,
  VectorObject,
} from '../../types/editor';
import { isSelectionTool } from '../../constants/shortcuts';
import { translateSelectionMaskWithDelta } from '../../engine/selectionEngine';
import { extractAdaptiveMarchingAntsPolylines } from '../../engine/marchingAnts';
import { isLayerOrParentLocked } from '../../utils/layerHitTest';
import { computeBoundingBox } from '../../utils/vector';
import {
  BoundingRect,
  computeRasterElementOrientedBox,
  isRasterBackedLayer,
} from '../../utils/rasterBounds';
import {
  calculateJointBoundingBox,
  getElementRotatedCorners,
  rotatePoint,
  ScaleHandleType,
} from '../../utils/jointBoundingBox';
import {
  EqualSpacingBadge,
  SmartGuideLine,
  SnapConfig,
  SnapTargetRect,
} from '../../utils/snapping';
import { computeNudgeUpdates, getArrowNudgeDelta } from '../../utils/nudge';
import { TiledSurface, TileSurfaceDelta } from '../../engine/TiledSurface';
import { projectSurface, projectedMasks, refreshPreview, TRANSFORM_PREVIEWS } from '../../engine/transformProjection';
import { surfaceStore } from '../../engine/SurfaceStore';
import { LiveLayerTransformOverride } from '../../engine/WebGL2Compositor';
import { CompositorQualityMode } from '../../engine/compositorCache';
import { convertShapeToPoints } from './canvasHelpers';
import { canConvertVectorObjectToEditablePath } from '../../utils/shapeGeometry';
import { outlineAngle, translateTransform } from '../../utils/freeTransformGeometry';
import { computeFreeTransformOverrideEntry } from './freeTransformOverride';
import {
  isNonRectangularQuad,
  cloneQuadCorners,
  getDefaultQuadCorners,
  QuadCorners,
} from '../../utils/perspectiveTransform';
import {
  CropDragState,
  RotateDragState,
  SelectionBoxState,
  TransformDragState,
  TransformedElement,
} from './types';

export interface UseTransformSystemParams {
  document: DocumentSettings;
  docRef: React.MutableRefObject<DocumentSettings>;
  layers: Layer[];
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  activeLayer?: Layer;
  selectedLayerIds?: string[];
  selectedVectorObjectId?: string | null;
  activeTool: ToolType;
  activeToolRef: React.MutableRefObject<ToolType>;
  isEditingMaskActive: boolean;
  isEditingFilterMaskActive: boolean;
  isLayerOrParentHidden: (l?: Layer | null) => boolean;
  freeTransform?: FreeTransformState | null;
  freeTransformRef: React.MutableRefObject<FreeTransformState | null | undefined>;
  editingTextIdRef: React.MutableRefObject<string | null>;
  isDrawingRef: React.MutableRefObject<boolean>;
  snapConfig?: SnapConfig;
  isModalOpen: boolean;
  cropBox?: { x: number; y: number; width: number; height: number };
  panRef: React.MutableRefObject<{ x: number; y: number }>;
  startPanRef: React.MutableRefObject<{ x: number; y: number }>;
  setIsPanning: React.Dispatch<React.SetStateAction<boolean>>;
  getDocCoords: (e: { clientX: number; clientY: number }) => { x: number; y: number };
  scheduleCompositorRender: (previewScale?: number, qualityMode?: CompositorQualityMode) => void;
  onBatchUpdateElements?: (
    vectorUpdates: Array<{ layerId: string; objId: string; updates: Partial<VectorObject> }>,
    layerUpdates: Array<{ layerId: string; updates: Partial<Layer> }>,
    actionName?: string | null
  ) => void;
  onUpdateVectorObject: (
    layerId: string,
    objId: string,
    updates: Partial<VectorObject>,
    actionName?: string | null
  ) => void;
  onDeleteVectorObject: (layerId: string, objId: string) => void;
  onSelectVectorObject: (id: string | null) => void;
  onUpdateFreeTransform?: (updates: Partial<FreeTransformState>) => void;
  selectionStateRef: React.MutableRefObject<SelectionState | undefined>;
  onCommitSelectionChangeRef: React.MutableRefObject<
    ((payload: { delta: TileSurfaceDelta; actionName: string }) => void) | undefined
  >;
  cachedAntsPolylinesRef: React.MutableRefObject<Point[][]>;
  drawMarchingAntsNowRef: React.MutableRefObject<(() => void) | null>;
  externalLayerOverridesRef?: React.MutableRefObject<
    Map<string, LiveLayerTransformOverride> | undefined
  >;
}

export function useTransformSystem({
  document,
  docRef: _docRef,
  layers,
  layersRef,
  activeLayerId,
  activeLayer,
  selectedLayerIds,
  selectedVectorObjectId,
  activeTool,
  activeToolRef,
  isEditingMaskActive,
  isEditingFilterMaskActive,
  isLayerOrParentHidden,
  freeTransform,
  freeTransformRef,
  editingTextIdRef,
  isDrawingRef,
  snapConfig,
  isModalOpen,
  cropBox,
  panRef,
  startPanRef,
  setIsPanning,
  getDocCoords,
  scheduleCompositorRender,
  onBatchUpdateElements,
  onUpdateVectorObject,
  onDeleteVectorObject,
  onSelectVectorObject,
  onUpdateFreeTransform,
  selectionStateRef,
  onCommitSelectionChangeRef,
  cachedAntsPolylinesRef,
  drawMarchingAntsNowRef,
  externalLayerOverridesRef,
}: UseTransformSystemParams) {
  const bboxDivRef = useRef<HTMLDivElement>(null);
  const bboxDimTextRef = useRef<HTMLSpanElement>(null);
  const bboxRotTextRef = useRef<HTMLSpanElement>(null);
  const cornerHandlesWrapperRef = useRef<HTMLDivElement>(null);

  const rasterBoundsMapRef = useRef<Map<string, BoundingRect | null>>(new Map());
  const [rasterBoundsVersion, setRasterBoundsVersion] = useState(0);

  const transformOverridesRef = useRef<Map<string, LiveLayerTransformOverride>>(new Map());
  const pendingDragCommitRef = useRef<{
    vectorUpdates: Array<{ layerId: string; objId: string; updates: Partial<VectorObject> }>;
    layerUpdates: Array<{ layerId: string; updates: Partial<Layer> }>;
    freeTransformUpdates?: Partial<FreeTransformState> | null;
  } | null>(null);
  const lastSnapSigRef = useRef<string>('');
  const nudgePendingRef = useRef<boolean>(false);

  const [selectedPointIndex, setSelectedPointIndex] = useState<number | null>(null);
  const [draggingPointTarget, setDraggingPointTarget] = useState<{
    pointIdx: number;
    part: 'anchor' | 'handleIn' | 'handleOut';
  } | null>(null);

  const [transformDrag, setTransformDrag] = useState<TransformDragState | null>(null);
  const transformDragRef = useRef(transformDrag);
  transformDragRef.current = transformDrag;

  const [rotateDrag, setRotateDrag] = useState<RotateDragState | null>(null);
  const rotateDragRef = useRef(rotateDrag);
  rotateDragRef.current = rotateDrag;

  // Escape can end a session while the pointer is still held down.
  const wasTransforming = useRef(false);
  React.useLayoutEffect(() => {
    if (wasTransforming.current && !freeTransform?.active) {
      pendingDragCommitRef.current = null;
      transformOverridesRef.current.clear();
      transformDragRef.current = null;
      rotateDragRef.current = null;
      setTransformDrag(null);
      setRotateDrag(null);
      if (cornerHandlesWrapperRef.current) {
        cornerHandlesWrapperRef.current.style.opacity = '';
        cornerHandlesWrapperRef.current.style.transform = '';
      }
    }
    wasTransforming.current = !!freeTransform?.active;
  }, [freeTransform?.active]);

  const [cropDrag, setCropDrag] = useState<CropDragState | null>(null);

  const [activeSnapGuides, setActiveSnapGuides] = useState<SmartGuideLine[]>([]);
  const [activeSpacingBadges, setActiveSpacingBadges] = useState<EqualSpacingBadge[]>([]);

  const selectedObject =
    (selectedVectorObjectId
      ? activeLayer?.objects?.find(o => o.id === selectedVectorObjectId) || null
      : null) ||
    ((!selectedLayerIds || selectedLayerIds.length <= 1) &&
    activeLayer?.objects?.length === 1
      ? activeLayer.objects[0]
      : null);

  const getRasterBoundsCacheKey = (l: Layer, surf?: TiledSurface | null): string =>
    `${l.id}::${l.surfaceId || ''}::${surf?.version ?? l.surfaceVersion ?? 0}`;

  const getEffectiveRasterBounds = (
    l: Layer,
    surf?: TiledSurface | null
  ): BoundingRect | null | undefined => {
    if (l.contentBounds !== undefined) return l.contentBounds;
    const key = getRasterBoundsCacheKey(l, surf);
    if (rasterBoundsMapRef.current.has(key)) {
      return rasterBoundsMapRef.current.get(key);
    }
    if (surf) {
      const computed = surf.computeContentBounds();
      rasterBoundsMapRef.current.set(key, computed);
      return computed;
    }
    return undefined;
  };

  const projection = useRef<{ key: string; override: LiveLayerTransformOverride } | null>(null);
  useEffect(() => {
    if (!freeTransform?.active) return;
    return () => {
      projection.current = null;
      for (const id of Object.values(TRANSFORM_PREVIEWS)) surfaceStore.delete(id);
    };
  }, [freeTransform?.active]);

  // Build merged transformOverrides map (includes active Free Transform + editingTextId hide + live drag)
  const buildEffectiveOverrides = useCallback(():
    | Map<string, LiveLayerTransformOverride>
    | undefined => {
    const out = new Map<string, LiveLayerTransformOverride>(transformOverridesRef.current);
    const ft = freeTransformRef.current;
    const curLayers = layersRef.current;
    const curEditTextId = editingTextIdRef.current;

    if (ft && ft.active && out.size === 0) {
      const ftEntry = computeFreeTransformOverrideEntry(ft, curLayers);
      if (ftEntry) {
        out.set(ftEntry.layerId, ftEntry.override);
      }
    }

    // The compositor handles the layer quad directly. Masks and selection overlays
    // normally take rectangular textures, so project just those once per changed frame.
    if (ft?.active && out.size) {
      const current = { ...ft, ...pendingDragCommitRef.current?.freeTransformUpdates };
      const q = current.quadCorners;
      if (q && isNonRectangularQuad(q)) {
        const owner = curLayers.find(l => out.has(l.id));
        if (owner && (owner.mask || owner.smartFiltersMask || current.cutoutSurfaceId)) {
          const cutId = current.flip?.cutoutId ?? current.cutoutSurfaceId;
          const key = JSON.stringify([owner.id, owner.mask?.surfaceId, owner.smartFiltersMask?.surfaceId, owner.mask?.surfaceVersion, owner.smartFiltersMask?.surfaceVersion,
            current.targetType, cutId, current.x, current.y, current.width, current.height, q]);
          if (projection.current?.key !== key) {
            const masks = projectedMasks(current, owner, surfaceStore, true);
            const patch: LiveLayerTransformOverride = {};
            if (masks.mask) patch.mask = masks.mask;
            if (masks.smartFiltersMask) patch.filterMask = masks.smartFiltersMask;
            const cut = cutId && surfaceStore.get(cutId);
            if (cut) {
              const surf = projectSurface(current, cut, TRANSFORM_PREVIEWS.selection, undefined, 768);
              if (surf) {
                refreshPreview(surfaceStore, surf);
                patch.cutoutOverlay = { surfaceId: surf.id, x: current.x, y: current.y,
                  width: current.width, height: current.height, rotation: 0 };
              }
            }
            projection.current = { key, override: patch };
          }
          out.set(owner.id, { ...out.get(owner.id), ...projection.current.override });
        }
      }
    }

    if (curEditTextId) {
      const owner = curLayers.find(l => l.objects?.some(o => o.id === curEditTextId));
      if (owner && owner.objects) {
        const existing = out.get(owner.id) || {};
        const srcObjs = existing.objects || owner.objects;
        out.set(owner.id, {
          ...existing,
          objects: srcObjs.filter(o => o.id !== curEditTextId),
        });
      }
    }

    const ext = externalLayerOverridesRef?.current;
    if (ext && ext.size > 0) {
      for (const [k, v] of ext.entries()) {
        out.set(k, { ...(out.get(k) || {}), ...v });
      }
    }

    return out.size > 0 ? out : undefined;
  }, [editingTextIdRef, externalLayerOverridesRef, freeTransformRef, layersRef]);

  // Bake shape/rotation when switching to direct-select or Pen node-editing tools
  useEffect(() => {
    const isNodeEditTool =
      activeTool === 'direct-select' ||
      activeTool === 'pen-add-point' ||
      activeTool === 'pen-delete-point' ||
      activeTool === 'pen-convert-point';
    if (!isNodeEditTool || !selectedVectorObjectId || !activeLayer?.objects) return;
    const targetObj = activeLayer.objects.find(o => o.id === selectedVectorObjectId);
    if (!targetObj || !canConvertVectorObjectToEditablePath(targetObj)) return;

    if (!targetObj.points || targetObj.points.length === 0) {
      const pts = convertShapeToPoints(targetObj);
      const bbox = computeBoundingBox(pts);
      onUpdateVectorObject(
        activeLayer.id,
        targetObj.id,
        {
          type: 'path',
          points: pts,
          closed: targetObj.shapeType !== 'line',
          rotation: 0,
          x: bbox.x,
          y: bbox.y,
          width: bbox.width,
          height: bbox.height,
        },
        null
      );
    } else if (targetObj.rotation && targetObj.rotation !== 0) {
      const cx = targetObj.x + targetObj.width / 2;
      const cy = targetObj.y + targetObj.height / 2;
      const baked = targetObj.points.map(pt => {
        const rAnchor = rotatePoint(pt.x, pt.y, cx, cy, targetObj.rotation);
        const rIn = pt.handleIn ? rotatePoint(pt.handleIn.x, pt.handleIn.y, cx, cy, targetObj.rotation) : undefined;
        const rOut = pt.handleOut ? rotatePoint(pt.handleOut.x, pt.handleOut.y, cx, cy, targetObj.rotation) : undefined;
        return {
          x: Math.round(rAnchor.x * 10) / 10,
          y: Math.round(rAnchor.y * 10) / 10,
          handleIn: rIn ? { x: Math.round(rIn.x * 10) / 10, y: Math.round(rIn.y * 10) / 10 } : undefined,
          handleOut: rOut ? { x: Math.round(rOut.x * 10) / 10, y: Math.round(rOut.y * 10) / 10 } : undefined,
        };
      });
      const bbox = computeBoundingBox(baked);
      onUpdateVectorObject(
        activeLayer.id,
        targetObj.id,
        {
          points: baked,
          rotation: 0,
          x: bbox.x,
          y: bbox.y,
          width: bbox.width,
          height: bbox.height,
        },
        null
      );
    }
  }, [activeTool, selectedVectorObjectId, activeLayerId, activeLayer, onUpdateVectorObject]);

  // Direct Select Delete anchor point
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && activeTool === 'direct-select') {
        if (isEditorMenuKey(e) || isEditableElement(e.target)) return;
        if (selectedPointIndex !== null && selectedObject && selectedObject.points) {
          e.preventDefault();
          e.stopPropagation();
          if (selectedObject.points.length > 2) {
            const nextPts = selectedObject.points.filter((_, idx) => idx !== selectedPointIndex);
            const bbox = computeBoundingBox(nextPts);
            onUpdateVectorObject(
              activeLayerId,
              selectedObject.id,
              {
                points: nextPts,
                x: bbox.x,
                y: bbox.y,
                width: bbox.width,
                height: bbox.height,
              },
              'Eliminar Punto de Ancla'
            );
            setSelectedPointIndex(null);
          } else {
            onDeleteVectorObject(activeLayerId, selectedObject.id);
            setSelectedPointIndex(null);
            onSelectVectorObject(null);
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    activeTool,
    selectedPointIndex,
    selectedObject,
    activeLayerId,
    onUpdateVectorObject,
    onDeleteVectorObject,
    onSelectVectorObject,
  ]);

  const getSnapTargets = useCallback(
    (excludedIds: string[]): SnapTargetRect[] => {
      if (!snapConfig?.snapToObjects && !snapConfig?.equalSpacing) return [];
      const targets: SnapTargetRect[] = [];
      const excludedSet = new Set(excludedIds);

      for (const l of layers) {
        if (!l.visible) continue;
        if (excludedSet.has(l.id)) continue;

        if (isRasterBackedLayer(l)) {
          const surf = surfaceStore.get(l.surfaceId || `layer_${l.id}`);
          const bounds = getEffectiveRasterBounds(l, surf);
          const oriented = computeRasterElementOrientedBox({
            layerX: l.x || 0,
            layerY: l.y || 0,
            layerW: l.width || document.width,
            layerH: l.height || document.height,
            rotation: l.rotation || 0,
            surfW: surf?.width || l.width || document.width,
            surfH: surf?.height || l.height || document.height,
            contentBounds: bounds,
          });
          if (oriented) {
            const corners = getElementRotatedCorners(oriented);
            const minX = Math.min(...corners.map(c => c.x));
            const minY = Math.min(...corners.map(c => c.y));
            const maxX = Math.max(...corners.map(c => c.x));
            const maxY = Math.max(...corners.map(c => c.y));
            targets.push({
              id: l.id,
              name: l.name,
              x: minX,
              y: minY,
              width: maxX - minX,
              height: maxY - minY,
            });
          }
        } else if (l.objects && l.objects.length > 0) {
          for (const obj of l.objects) {
            if (excludedSet.has(obj.id)) continue;
            targets.push({
              id: obj.id,
              name: obj.text ? `Texto: ${obj.text.slice(0, 15)}` : l.name,
              x: (l.x || 0) + obj.x,
              y: (l.y || 0) + obj.y,
              width: obj.width,
              height: obj.height,
            });
          }
        }
      }

      return targets;
    },
    [layers, document.width, document.height, snapConfig]
  );

  const effectiveLayerIds =
    selectedLayerIds && selectedLayerIds.length > 0
      ? selectedLayerIds
      : activeLayerId
      ? [activeLayerId]
      : [];

  const collectedElements: TransformedElement[] = [];
  const seenIds = new Set<string>();

  const collectFromLayer = (l: Layer) => {
    if (isLayerOrParentHidden(l) || l.locked) return;

    if (
      isEditingFilterMaskActive &&
      l.id === activeLayerId &&
      l.smartFiltersMask &&
      !l.smartFiltersMask.linked &&
      effectiveLayerIds.length === 1
    ) {
      const fm = l.smartFiltersMask;
      if (!seenIds.has(fm.id)) {
        seenIds.add(fm.id);
        collectedElements.push({
          id: fm.id,
          layerId: l.id,
          type: 'filter-mask',
          origX: fm.x || 0,
          origY: fm.y || 0,
          origW: fm.width || document.width,
          origH: fm.height || document.height,
          origRotation: fm.rotation || 0,
          origLayerX: fm.x || 0,
          origLayerY: fm.y || 0,
        });
      }
      return;
    }

    // Adjustment layers have no pixel geometry. Their linked mask is the transform target.
    const adjustmentMask = l.type === 'adjustment' && l.mask?.linked;
    const editingDetachedMask = isEditingMaskActive && l.id === activeLayerId &&
      !l.mask?.linked && effectiveLayerIds.length === 1;
    if (l.mask && (adjustmentMask || editingDetachedMask)) {
      if (isLayerOrParentLocked(layers, l)) return;
      if (!seenIds.has(l.mask.id)) {
        seenIds.add(l.mask.id);
        collectedElements.push({
          id: l.mask.id,
          layerId: l.id,
          type: 'mask',
          origX: l.mask.x || 0,
          origY: l.mask.y || 0,
          origW: l.mask.width || document.width,
          origH: l.mask.height || document.height,
          origRotation: l.mask.rotation || 0,
          origLayerX: l.mask.x || 0,
          origLayerY: l.mask.y || 0,
        });
      }
      return;
    }

    if (l.type === 'empty') return;

    if (l.type === 'group') {
      const children = layers.filter(child => child.parentId === l.id);
      children.forEach(child => collectFromLayer(child));
      return;
    }

    if (l.objects && l.objects.length > 0) {
      if (effectiveLayerIds.length === 1 && selectedVectorObjectId) {
        const specificObj = l.objects.find(o => o.id === selectedVectorObjectId);
        if (specificObj && !seenIds.has(specificObj.id)) {
          seenIds.add(specificObj.id);
          collectedElements.push({
            id: specificObj.id,
            layerId: l.id,
            type: 'vector',
            origX: (l.x || 0) + specificObj.x,
            origY: (l.y || 0) + specificObj.y,
            origW: specificObj.width,
            origH: specificObj.height,
            origRotation: (l.rotation || 0) + (specificObj.rotation || 0),
            origFontSize: specificObj.fontSize,
            origLayerX: l.x || 0,
            origLayerY: l.y || 0,
            origPoints: specificObj.points ? JSON.parse(JSON.stringify(specificObj.points)) : undefined,
          });
          return;
        }
      }

      for (const obj of l.objects) {
        if (!seenIds.has(obj.id)) {
          seenIds.add(obj.id);
          collectedElements.push({
            id: obj.id,
            layerId: l.id,
            type: 'vector',
            origX: (l.x || 0) + obj.x,
            origY: (l.y || 0) + obj.y,
            origW: obj.width,
            origH: obj.height,
            origRotation: (l.rotation || 0) + (obj.rotation || 0),
            origFontSize: obj.fontSize,
            origLayerX: l.x || 0,
            origLayerY: l.y || 0,
            origPoints: obj.points ? JSON.parse(JSON.stringify(obj.points)) : undefined,
          });
        }
      }
      return;
    }

    if (isRasterBackedLayer(l)) {
      if (seenIds.has(l.id)) return;
      seenIds.add(l.id);
      const surf = surfaceStore.get(l.surfaceId || `layer_${l.id}`);
      const bounds = getEffectiveRasterBounds(l, surf);
      const oriented = computeRasterElementOrientedBox({
        layerX: l.x || 0,
        layerY: l.y || 0,
        layerW: l.width || document.width,
        layerH: l.height || document.height,
        rotation: l.rotation || 0,
        surfW: surf?.width || l.width || document.width,
        surfH: surf?.height || l.height || document.height,
        contentBounds: bounds,
      });
      if (!oriented) return;

      collectedElements.push({
        id: l.id,
        layerId: l.id,
        type: 'raster',
        origX: oriented.x,
        origY: oriented.y,
        origW: oriented.width,
        origH: oriented.height,
        origRotation: oriented.rotation,
        origLayerX: l.x || 0,
        origLayerY: l.y || 0,
        origFullW: oriented.fullW,
        origFullH: oriented.fullH,
      });
    } else if (l.svgDataUrl || (l.type === 'smart_object' && l.smartObjectData?.originalSvgDataUrl)) {
      if (seenIds.has(l.id)) return;
      seenIds.add(l.id);
      const fullW = Math.max(1, l.width || document.width);
      const fullH = Math.max(1, l.height || document.height);
      collectedElements.push({
        id: l.id,
        layerId: l.id,
        type: 'raster',
        origX: l.x || 0,
        origY: l.y || 0,
        origW: fullW,
        origH: fullH,
        origRotation: l.rotation || 0,
        origLayerX: l.x || 0,
        origLayerY: l.y || 0,
        origFullW: fullW,
        origFullH: fullH,
      });
    }
  };

  for (const id of effectiveLayerIds) {
    const l = layers.find(item => item.id === id);
    if (l) collectFromLayer(l);
  }
  void rasterBoundsVersion;

  const collectLinkedMasksForSelection = (
    els: TransformedElement[]
  ): Array<{ layerId: string; origMask: LayerMask }> => {
    const map = new Map<string, LayerMask>();
    for (const el of els) {
      if (el.type === 'mask' || el.type === 'filter-mask') continue;
      const owner = layers.find(l => l.id === el.layerId);
      if (owner?.mask && owner.mask.linked && !map.has(owner.id)) {
        map.set(owner.id, { ...owner.mask });
      }
      if (owner?.parentId && effectiveLayerIds.includes(owner.parentId)) {
        const grp = layers.find(l => l.id === owner.parentId);
        if (grp?.mask && grp.mask.linked && !map.has(grp.id)) {
          map.set(grp.id, { ...grp.mask });
        }
      }
    }
    return Array.from(map.entries()).map(([layerId, origMask]) => ({ layerId, origMask }));
  };

  const collectLinkedFilterMasksForSelection = (
    els: TransformedElement[]
  ): Array<{ layerId: string; origMask: LayerMask }> => {
    const map = new Map<string, LayerMask>();
    for (const el of els) {
      if (el.type === 'mask' || el.type === 'filter-mask') continue;
      const owner = layers.find(l => l.id === el.layerId);
      if (owner?.smartFiltersMask && owner.smartFiltersMask.linked && !map.has(owner.id)) {
        map.set(owner.id, { ...owner.smartFiltersMask });
      }
    }
    return Array.from(map.entries()).map(([layerId, origMask]) => ({ layerId, origMask }));
  };

  let selectionBox: SelectionBoxState | null = null;

  if (rotateDrag && rotateDrag.origW && rotateDrag.origH && !rotateDrag.initialTransform?.quadCorners) {
    const isFtRot = Boolean(freeTransform && freeTransform.active);
    const isMultiRot = !isFtRot && Boolean(rotateDrag.elements && rotateDrag.elements.length > 1);
    selectionBox = {
      targetType: isFtRot ? 'freeTransform' : 'joint',
      id: isFtRot
        ? freeTransform!.targetId
        : isMultiRot
        ? 'joint_selection'
        : rotateDrag.elements?.[0]?.id || 'rotating',
      x: rotateDrag.origX ?? 0,
      y: rotateDrag.origY ?? 0,
      width: rotateDrag.origW,
      height: rotateDrag.origH,
      rotation: rotateDrag.currentRotation ?? rotateDrag.startRotation,
      name: isMultiRot ? `${rotateDrag.elements?.length} Elementos` : 'Objeto',
      isMulti: isMultiRot,
      elements: rotateDrag.elements || [],
    };
  } else if (freeTransform && freeTransform.active) {
    const ftTargetLayer = layers.find(
      l =>
        l.id ===
        (freeTransform.targetType === 'layer' ||
        freeTransform.targetType === 'mask' ||
        freeTransform.targetType === 'filter-mask' ||
        freeTransform.targetType === 'selection-content'
          ? freeTransform.targetId
          : activeLayerId)
    );
    if (
      !isLayerOrParentHidden(ftTargetLayer) &&
      (freeTransform.targetType === 'mask' ||
        freeTransform.targetType === 'filter-mask' ||
        (ftTargetLayer?.type !== 'empty' && ftTargetLayer?.type !== 'group'))
    ) {
      selectionBox = {
        targetType: 'freeTransform',
        id: freeTransform.targetId,
        x: freeTransform.x,
        y: freeTransform.y,
        width: freeTransform.width,
        height: freeTransform.height,
        rotation: freeTransform.rotation,
        name:
          freeTransform.targetType === 'selection-content'
            ? 'Contenido Seleccionado'
            : freeTransform.targetType === 'filter-mask'
            ? 'Máscara de Filtros'
            : freeTransform.targetType === 'mask'
            ? 'Máscara de Capa'
            : freeTransform.targetType === 'vector'
            ? 'Objeto Vectorial'
            : activeLayer?.name || 'Capa',
        isMulti: false,
        elements: collectedElements,
      };
    }
  } else if (activeTool === 'select' && collectedElements.length > 0) {
    const joint = calculateJointBoundingBox(
      collectedElements.map(e => ({
        id: e.id,
        layerId: e.layerId,
        type: e.type === 'mask' || e.type === 'filter-mask' ? 'raster' : e.type,
        x: e.origX,
        y: e.origY,
        width: e.origW,
        height: e.origH,
        rotation: e.origRotation,
        fontSize: e.origFontSize,
      }))
    );

    if (joint) {
      selectionBox = {
        targetType: 'joint',
        id: joint.isMulti ? 'joint_selection' : collectedElements[0].id,
        x: joint.x,
        y: joint.y,
        width: joint.width,
        height: joint.height,
        rotation: joint.rotation,
        name: joint.isMulti
          ? `${collectedElements.length} Elementos`
          : collectedElements[0].type === 'filter-mask'
          ? 'Máscara de Filtros'
          : collectedElements[0].type === 'mask'
          ? 'Máscara de Capa'
          : collectedElements[0].type === 'vector'
          ? 'Objeto Vectorial'
          : 'Capa Raster',
        isMulti: joint.isMulti,
        elements: collectedElements,
      };
    }
  }

  const selectionBoxRef = useRef(selectionBox);
  selectionBoxRef.current = selectionBox;
  const collectedElementsRef = useRef(collectedElements);
  collectedElementsRef.current = collectedElements;

  // Arrow-key nudging (1px per press, 10px with Shift) for Bounding Boxes & Free Transform
  useEffect(() => {
    const flushPendingNudgeHistory = () => {
      if (nudgePendingRef.current) {
        nudgePendingRef.current = false;
        onBatchUpdateElements?.([], [], 'Mover con Flechas');
      }
    };

    const handleNudgeKeyDown = (e: KeyboardEvent) => {
      if (isModalOpen) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const targetEl = e.target as HTMLElement | null;
      if (
        targetEl?.tagName === 'INPUT' ||
        targetEl?.tagName === 'TEXTAREA' ||
        targetEl?.tagName === 'SELECT' ||
        targetEl?.isContentEditable
      ) {
        return;
      }
      if (editingTextIdRef.current !== null) return;
      if (isDrawingRef.current || transformDragRef.current || rotateDragRef.current) return;

      const delta = getArrowNudgeDelta(e.key, e.shiftKey);
      if (!delta) return;

      const ft = freeTransformRef.current;
      if (ft && ft.active) {
        e.preventDefault();
        onUpdateFreeTransform?.(translateTransform(ft, delta.dx, delta.dy));
        scheduleCompositorRender(1);
        return;
      }

      if (
        isSelectionTool(activeToolRef.current) &&
        selectionStateRef.current?.hasSelection &&
        selectionStateRef.current.surfaceId
      ) {
        const selSurf = surfaceStore.get(selectionStateRef.current.surfaceId);
        if (selSurf) {
          e.preventDefault();
          const tDelta = translateSelectionMaskWithDelta(selSurf, delta.dx, delta.dy);
          if (tDelta) {
            cachedAntsPolylinesRef.current = extractAdaptiveMarchingAntsPolylines(selSurf, 128).polylines;
            drawMarchingAntsNowRef.current?.();
            onCommitSelectionChangeRef.current?.({ delta: tDelta, actionName: 'Mover Selección' });
          }
        }
        return;
      }

      if (selectionBoxRef.current && collectedElementsRef.current.length > 0) {
        e.preventDefault();
        const res = computeNudgeUpdates(
          collectedElementsRef.current,
          layersRef.current,
          delta.dx,
          delta.dy
        );
        nudgePendingRef.current = true;
        onBatchUpdateElements?.(res.vectorUpdates, res.layerUpdates, null);
      }
    };

    const handleNudgeKeyUp = (e: KeyboardEvent) => {
      if (getArrowNudgeDelta(e.key, false)) {
        flushPendingNudgeHistory();
      }
    };

    window.addEventListener('keydown', handleNudgeKeyDown);
    window.addEventListener('keyup', handleNudgeKeyUp);
    window.addEventListener('blur', flushPendingNudgeHistory);
    return () => {
      window.removeEventListener('keydown', handleNudgeKeyDown);
      window.removeEventListener('keyup', handleNudgeKeyUp);
      window.removeEventListener('blur', flushPendingNudgeHistory);
    };
  }, [
    activeToolRef,
    cachedAntsPolylinesRef,
    drawMarchingAntsNowRef,
    editingTextIdRef,
    freeTransformRef,
    isDrawingRef,
    isModalOpen,
    layersRef,
    onBatchUpdateElements,
    onCommitSelectionChangeRef,
    onUpdateFreeTransform,
    scheduleCompositorRender,
    selectionStateRef,
  ]);

  useEffect(() => {
    if (transformDrag || rotateDrag || !bboxDivRef.current || !selectionBox) return;
    bboxDivRef.current.style.left = `${selectionBox.x}px`;
    bboxDivRef.current.style.top = `${selectionBox.y}px`;
    bboxDivRef.current.style.width = `${selectionBox.width}px`;
    bboxDivRef.current.style.height = `${selectionBox.height}px`;
    bboxDivRef.current.style.transform = selectionBox.rotation ? `rotate(${selectionBox.rotation}deg)` : '';
  }, [transformDrag, rotateDrag, selectionBox]);

  const startCropDrag = (handle: ScaleHandleType | 'move', e: React.PointerEvent | React.MouseEvent) => {
    if (e.button === 1) {
      startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
      setIsPanning(true);
      return;
    }
    if (e.button !== 0) return;
    e.stopPropagation();
    if (!cropBox) return;
    const coords = getDocCoords(e);
    setCropDrag({
      handle,
      startX: coords.x,
      startY: coords.y,
      origX: cropBox.x,
      origY: cropBox.y,
      origW: cropBox.width,
      origH: cropBox.height,
    });
  };

  const startMove = (e: React.PointerEvent | React.MouseEvent) => {
    if (e.button === 1) {
      startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
      setIsPanning(true);
      return;
    }
    if (e.button !== 0 || !selectionBox) return;
    e.stopPropagation();
    const coords = getDocCoords(e);
    const ft = freeTransformRef.current;
    const origQuadCorners =
      selectionBox.targetType === 'freeTransform'
        ? ft?.quadCorners
          ? cloneQuadCorners(ft.quadCorners as QuadCorners)
          : getDefaultQuadCorners(
              selectionBox.x,
              selectionBox.y,
              selectionBox.width,
              selectionBox.height,
              selectionBox.rotation || 0
            )
        : undefined;
    const hasOnlyMasks =
      selectionBox.elements.length > 0 &&
      selectionBox.elements.every(el => el.type === 'mask' || el.type === 'filter-mask');
    const nextDrag: TransformDragState = {
      targetType: selectionBox.targetType,
      id: selectionBox.id,
      layerId: selectionBox.elements[0]?.layerId,
      handle: 'move',
      startX: coords.x,
      startY: coords.y,
      origX: selectionBox.x,
      origY: selectionBox.y,
      origW: selectionBox.width,
      origH: selectionBox.height,
      origRotation: selectionBox.rotation || 0,
      origQuadCorners,
      elements: selectionBox.elements,
      linkedMasks: collectLinkedMasksForSelection(selectionBox.elements),
      linkedFilterMasks: collectLinkedFilterMasksForSelection(selectionBox.elements),
      duplicateOnMove: Boolean(e.altKey && selectionBox.targetType !== 'freeTransform' && !hasOnlyMasks),
    };
    transformDragRef.current = nextDrag;
    setTransformDrag(nextDrag);
  };

  const startScale = (handle: ScaleHandleType, e: React.PointerEvent | React.MouseEvent) => {
    if (e.button === 1) {
      startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
      setIsPanning(true);
      return;
    }
    if (e.button !== 0 || !selectionBox) return;
    e.stopPropagation();
    const coords = getDocCoords(e);
    let origFontSize: number | undefined = undefined;
    if (selectionBox.elements?.length === 1 && selectionBox.elements[0].origFontSize) {
      origFontSize = selectionBox.elements[0].origFontSize;
    }
    const ft = freeTransformRef.current;
    const origQuadCorners =
      selectionBox.targetType === 'freeTransform'
        ? ft?.quadCorners
          ? cloneQuadCorners(ft.quadCorners as QuadCorners)
          : getDefaultQuadCorners(
              selectionBox.x,
              selectionBox.y,
              selectionBox.width,
              selectionBox.height,
              selectionBox.rotation || 0
            )
        : undefined;
    const nextDrag: TransformDragState = {
      targetType: selectionBox.targetType,
      id: selectionBox.id,
      handle,
      startX: coords.x,
      startY: coords.y,
      origX: selectionBox.x,
      origY: selectionBox.y,
      origW: selectionBox.width,
      origH: selectionBox.height,
      origRotation: selectionBox.rotation || 0,
      origFontSize,
      origQuadCorners,
      elements: selectionBox.elements,
      linkedMasks: collectLinkedMasksForSelection(selectionBox.elements),
      linkedFilterMasks: collectLinkedFilterMasksForSelection(selectionBox.elements),
    };
    transformDragRef.current = nextDrag;
    setTransformDrag(nextDrag);
  };

  const startRotate = (e: React.PointerEvent | React.MouseEvent) => {
    if (e.button === 1) {
      startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
      setIsPanning(true);
      return;
    }
    if (e.button !== 0 || !selectionBox) return;
    e.stopPropagation();
    const coords = getDocCoords(e);
    const cx = selectionBox.x + selectionBox.width / 2;
    const cy = selectionBox.y + selectionBox.height / 2;
    const startAngle = Math.atan2(coords.y - cy, coords.x - cx) * (180 / Math.PI);
    const linked = collectLinkedMasksForSelection(selectionBox.elements || []);
    const linkedFilter = collectLinkedFilterMasksForSelection(selectionBox.elements || []);
    const nextRotate: RotateDragState = {
      centerX: cx,
      centerY: cy,
      startAngle,
      initialTransform: freeTransformRef.current ?? undefined,
      startRotation: freeTransformRef.current ? outlineAngle(freeTransformRef.current) : selectionBox.rotation || 0,
      origX: selectionBox.x,
      origY: selectionBox.y,
      origW: selectionBox.width,
      origH: selectionBox.height,
      currentRotation: selectionBox.rotation || 0,
      elements: selectionBox.elements?.map(el => ({
        ...el,
        origCx: el.origX + el.origW / 2,
        origCy: el.origY + el.origH / 2,
        origRot: el.origRotation || 0,
      })),
      linkedMasks: linked.map(lm => ({ ...lm, pivotX: cx, pivotY: cy })),
      linkedFilterMasks: linkedFilter.map(lm => ({ ...lm, pivotX: cx, pivotY: cy })),
    };
    rotateDragRef.current = nextRotate;
    setRotateDrag(nextRotate);
  };

  return {
    bboxDivRef,
    bboxDimTextRef,
    bboxRotTextRef,
    cornerHandlesWrapperRef,
    rasterBoundsMapRef,
    setRasterBoundsVersion,
    transformOverridesRef,
    pendingDragCommitRef,
    lastSnapSigRef,
    selectedPointIndex,
    setSelectedPointIndex,
    draggingPointTarget,
    setDraggingPointTarget,
    transformDrag,
    setTransformDrag,
    transformDragRef,
    rotateDrag,
    setRotateDrag,
    rotateDragRef,
    cropDrag,
    setCropDrag,
    activeSnapGuides,
    setActiveSnapGuides,
    activeSpacingBadges,
    setActiveSpacingBadges,
    selectedObject,
    effectiveLayerIds,
    collectedElements,
    selectionBox,
    getRasterBoundsCacheKey,
    getEffectiveRasterBounds,
    buildEffectiveOverrides,
    getSnapTargets,
    collectLinkedMasksForSelection,
    collectLinkedFilterMasksForSelection,
    startCropDrag,
    startMove,
    startScale,
    startRotate,
  };
}
