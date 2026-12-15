/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useRef } from 'react';
import {
  BlendMode,
  CropBox,
  DocumentSettings,
  FreeTransformState,
  Layer,
  MirrorConfig,
  SelectionState,
  SerializedSelectionSnapshot,
  ToolType,
  VectorObject,
} from '../../types/editor';
import { GradientLayerData } from '../../types/gradient';
import { ToolSettings } from '../../components/ToolOptionsBar';
import { AdjustmentType, createDefaultAdjustmentData, getAdjustmentTypeName } from '../../types/adjustments';
import {
  ActiveModalState,
  LayerEditTarget,
  MaskViewMode,
  resolveEffectiveEditTarget,
} from '../../state/editorMachines';
import {
  computeLayerDeletion,
  computeSoloVisibilityTransition,
  reorderLayersBatch,
  SoloVisibilityState,
} from '../../state/layersPanelMachine';
import { cloneLayersLightweight } from '../../state/historyMachine';
import { surfaceStore } from '../../engine/SurfaceStore';
import { TiledSurface, TileSurfaceDelta } from '../../engine/TiledSurface';
import { renderDocumentToRgbaSmart, renderDocumentToSurfaceSmart } from '../../engine/gpuExporter';
import {
  canPerformOperationWithCapabilities,
  RendererCapabilities,
} from '../../engine/rendererCapabilities';
import { imageWorkerClient } from '../../engine/workerClient';
import { copySelectedPixelsFromRgba, copySelectedPixelsToSurface } from '../../engine/selectionOps';
import { getVisualLayerOrder } from '../../utils/vector';
import { computeTextBoundingBox } from '../../utils/textLayout';
import { trimRgbaToTightBounds } from '../../utils/rasterBounds';
import { SELECTION_SURFACE_ID } from '../../constants/initialProject';
import {
  applyGradientToSurfaceWithDelta,
  cloneGradientData,
  createDefaultGradientData,
  GRADIENT_SHAPE_LABELS,
  offsetGradientData,
  transformGradientDataForDocumentOp,
} from '../../utils/gradientEngine';
import {
  canLayerBeClipped,
  duplicateClippingSetLayers,
  duplicateLayersPreservingClipping,
  finalizeClippingAfterReorder,
  getClippingBaseLayer,
  getClippingGroupMembers,
  releaseAbandonedClippingDependents,
  sanitizeOrphanClippingMasks,
} from '../../utils/clippingMasks';
import { cloneSmartFilters } from '../../utils/smartFilterEngine';
import { technicalMapStore } from '../../pbr';
import { toSmartObjectOriginalType } from './types';
import { unlinkDeletedTechnicalSources } from './useTechnicalMapOps';
import type { TransformedElement } from '../../components/canvas/types';

export interface UseLayerCrudAndVectorOpsParams {
  doc: DocumentSettings;
  layers: Layer[];
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  selectedLayerIds: string[];
  selectedVectorObjectId: string | null;
  activeEditTarget: LayerEditTarget;
  cropBox: CropBox;
  mirror: MirrorConfig;
  rendererCapabilities: RendererCapabilities;
  selectionStateRef: React.MutableRefObject<SelectionState>;
  getSelectionSurface: () => TiledSurface;
  syncSelectionFromSurface: (selSurfOverride?: TiledSurface) => SelectionState;
  createSelectionSnapshot: (stateOverride?: SelectionState) => SerializedSelectionSnapshot;
  setDoc: React.Dispatch<React.SetStateAction<DocumentSettings>>;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedSmartFilterId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveEditTarget: React.Dispatch<React.SetStateAction<LayerEditTarget>>;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolType>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
  setCropBox: React.Dispatch<React.SetStateAction<CropBox>>;
  setMirror: React.Dispatch<React.SetStateAction<MirrorConfig>>;
  setToolSettings: React.Dispatch<React.SetStateAction<ToolSettings>>;
  setSampledColor: React.Dispatch<React.SetStateAction<string | undefined>>;
  setProjectStatusError: React.Dispatch<React.SetStateAction<string | null>>;
  openModal: (modal: Exclude<ActiveModalState, { type: 'none' }>) => void;
  recomputeTechnicalDependencies: (
    baseLayers: Layer[],
    changedLayerIds: string[],
    options?: { forceTargetId?: string }
  ) => Layer[];
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

function syncTechnicalStroke(layer: Layer, surface: TiledSurface, delta: TileSurfaceDelta) {
  if (!layer.technicalMapMeta) return;
  const { role, bitDepth } = layer.technicalMapMeta;
  technicalMapStore.commitStroke(layer.id, surface, delta, {
    channels: role === 'normal' || role === 'packed' || role === 'seamless' ? 4 : 1,
    bitDepth,
  });
}

export function useLayerCrudAndVectorOps({
  doc,
  layers,
  docRef,
  layersRef,
  activeLayerId,
  selectedLayerIds,
  selectedVectorObjectId,
  activeEditTarget,
  cropBox,
  mirror,
  rendererCapabilities,
  selectionStateRef,
  getSelectionSurface,
  syncSelectionFromSurface,
  createSelectionSnapshot,
  setDoc,
  setLayers,
  setActiveLayerId,
  setSelectedLayerIds,
  setSelectedVectorObjectId,
  setSelectedSmartFilterId,
  setActiveEditTarget,
  setMaskViewMode,
  setActiveTool,
  setFreeTransform,
  setCropBox,
  setMirror,
  setToolSettings,
  setSampledColor,
  setProjectStatusError,
  openModal,
  recomputeTechnicalDependencies,
  pushHistory,
}: UseLayerCrudAndVectorOpsParams) {
  const soloVisibilityRef = useRef<SoloVisibilityState | null>(null);
  const bboxFocusStickyRef = useRef<boolean>(false);

  const resetSoloVisibility = useCallback(() => {
    soloVisibilityRef.current = null;
  }, []);

  const handleSelectLayer = (
    layerId: string | null,
    options?: {
      ctrlKey?: boolean;
      shiftKey?: boolean;
      fromCanvas?: boolean;
      keepBboxFocus?: boolean;
      target?: LayerEditTarget;
    }
  ) => {
    if (!layerId) {
      bboxFocusStickyRef.current = false;
      setActiveLayerId('');
      setSelectedLayerIds([]);
      setSelectedVectorObjectId(null);
      setSelectedSmartFilterId(null);
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
      return;
    }

    if (options?.keepBboxFocus) {
      bboxFocusStickyRef.current = true;
    } else if (options?.fromCanvas) {
      bboxFocusStickyRef.current = false;
    } else {
      bboxFocusStickyRef.current = true;
    }

    if (options?.fromCanvas && options?.shiftKey) {
      setSelectedSmartFilterId(null);
      setSelectedLayerIds(prev => {
        const base = prev.length > 0 ? prev : activeLayerId ? [activeLayerId] : [];
        if (base.includes(layerId)) {
          if (base.length <= 1) return base;
          const next = base.filter(id => id !== layerId);
          setActiveLayerId(next[next.length - 1]);
          if (next.length > 1) setSelectedVectorObjectId(null);
          return next;
        }
        setActiveLayerId(layerId);
        const next = [...base, layerId];
        if (next.length > 1) setSelectedVectorObjectId(null);
        return next;
      });
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
      return;
    }

    if (options?.ctrlKey) {
      setSelectedSmartFilterId(null);
      setSelectedLayerIds(prev => {
        const base = prev.length > 0 ? prev : activeLayerId ? [activeLayerId] : [];
        if (base.includes(layerId)) {
          if (base.length <= 1) return base;
          const next = base.filter(id => id !== layerId);
          setActiveLayerId(next[next.length - 1]);
          if (next.length > 1) setSelectedVectorObjectId(null);
          return next;
        }
        setActiveLayerId(layerId);
        const next = [...base, layerId];
        if (next.length > 1) setSelectedVectorObjectId(null);
        return next;
      });
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
      return;
    }

    if (options?.shiftKey) {
      const visualOrder = getVisualLayerOrder(layers);
      const anchorId = activeLayerId || visualOrder[0];
      const idx1 = visualOrder.indexOf(anchorId);
      const idx2 = visualOrder.indexOf(layerId);

      if (idx1 !== -1 && idx2 !== -1) {
        const start = Math.min(idx1, idx2);
        const end = Math.max(idx1, idx2);
        const rangeIds = visualOrder.slice(start, end + 1);
        setSelectedLayerIds(rangeIds);
        setActiveLayerId(layerId);
        setSelectedSmartFilterId(null);
        if (rangeIds.length > 1) setSelectedVectorObjectId(null);
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
        return;
      }
    }

    setActiveLayerId(layerId);
    setSelectedLayerIds([layerId]);
    const targetLayer = layers.find(l => l.id === layerId);
    const nextTarget = resolveEffectiveEditTarget(options?.target || 'layer', targetLayer);
    setActiveEditTarget(nextTarget);
    if (layerId !== activeLayerId || nextTarget !== 'layer') {
      setSelectedSmartFilterId(null);
    }
    if ((nextTarget !== 'mask' && nextTarget !== 'filter-mask') || layerId !== activeLayerId) {
      setMaskViewMode('normal');
    }
    if (targetLayer && targetLayer.objects && targetLayer.objects.length > 0) {
      setSelectedVectorObjectId(targetLayer.objects[0].id);
    } else {
      setSelectedVectorObjectId(null);
    }
  };

  const handleAddEmptyLayer = () => {
    const activeL = layers.find(l => l.id === activeLayerId);
    const count = layers.filter(l => l.type !== 'group').length + 1;
    const newLayer: Layer = {
      id: `layer_${Date.now()}`,
      name: `Capa ${count}`,
      type: 'empty',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: activeL?.type === 'group' ? activeL.id : activeL?.parentId || null,
      x: 0,
      y: 0,
      objects: [],
    };
    const targetIdx = activeL ? layers.findIndex(l => l.id === activeL.id) : -1;
    const nextLayers =
      targetIdx !== -1
        ? [...layers.slice(0, targetIdx + 1), newLayer, ...layers.slice(targetIdx + 1)]
        : [...layers, newLayer];
    setLayers(nextLayers);
    setActiveLayerId(newLayer.id);
    setSelectedLayerIds([newLayer.id]);
    setSelectedVectorObjectId(null);
    pushHistory(`Nueva Capa (${newLayer.name})`, nextLayers);
  };

  const handleAddFolder = () => {
    const folderCount = layers.filter(l => l.type === 'group').length + 1;
    const newFolder: Layer = {
      id: `group_${Date.now()}`,
      name: `Carpeta ${folderCount}`,
      type: 'group',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      x: 0,
      y: 0,
      collapsed: false,
    };
    const nextLayers = [...layers, newFolder];
    setLayers(nextLayers);
    setActiveLayerId(newFolder.id);
    setSelectedLayerIds([newFolder.id]);
    pushHistory(`Nueva Carpeta (${newFolder.name})`, nextLayers);
  };

  const handleAddAdjustmentLayer = (type: AdjustmentType) => {
    const capCheck = canPerformOperationWithCapabilities('add-adjustment', rendererCapabilities);
    if (!capCheck.allowed) {
      setProjectStatusError(capCheck.reason || 'Las capas de ajuste requieren WebGL 2.');
      return;
    }
    const activeL = layers.find(l => l.id === activeLayerId);
    const typeName = getAdjustmentTypeName(type);
    const count =
      layers.filter(l => l.type === 'adjustment' && l.adjustmentData?.type === type).length + 1;
    const name = count > 1 ? `${typeName} ${count}` : typeName;
    const adjData = createDefaultAdjustmentData(type);

    const newLayer: Layer = {
      id: `adj_${Date.now()}`,
      name,
      type: 'adjustment',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: activeL?.type === 'group' ? activeL.id : activeL?.parentId || null,
      x: 0,
      y: 0,
      width: doc.width,
      height: doc.height,
      adjustmentData: adjData,
    };

    const targetIdx = activeL ? layers.findIndex(l => l.id === activeL.id) : -1;
    const nextLayers =
      targetIdx !== -1
        ? [...layers.slice(0, targetIdx + 1), newLayer, ...layers.slice(targetIdx + 1)]
        : [...layers, newLayer];

    setLayers(nextLayers);
    setActiveLayerId(newLayer.id);
    setSelectedLayerIds([newLayer.id]);
    setSelectedVectorObjectId(null);
    pushHistory(`Nueva Capa de Ajuste (${name})`, nextLayers);
  };

  const handleAddGradientLayer = useCallback(
    (
      data?: GradientLayerData,
      opts?: { name?: string; opacity?: number; blendMode?: BlendMode; actionName?: string }
    ): string => {
      if (opts?.blendMode && opts.blendMode !== 'normal') {
        const capCheck = canPerformOperationWithCapabilities('advanced-blend', rendererCapabilities);
        if (!capCheck.allowed) {
          setProjectStatusError(
            capCheck.reason || 'Los modos de fusión avanzados requieren WebGL 2.'
          );
        }
      }
      const currentDoc = docRef.current;
      const currentLayers = layersRef.current;
      const activeL = currentLayers.find(l => l.id === activeLayerId);
      const gradCount = currentLayers.filter(l => l.type === 'gradient').length + 1;
      const resolvedData = cloneGradientData(
        data || createDefaultGradientData(currentDoc.width, currentDoc.height)
      );
      const shapeLabel = GRADIENT_SHAPE_LABELS[resolvedData.shape] || 'Degradado';
      const layerName =
        opts?.name ||
        (gradCount > 1 ? `Degradado (${shapeLabel}) ${gradCount}` : `Degradado (${shapeLabel})`);
      const newId = `grad_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const newLayer: Layer = {
        id: newId,
        name: layerName,
        type: 'gradient',
        visible: true,
        locked: false,
        opacity: Math.max(0, Math.min(1, opts?.opacity ?? 1)),
        blendMode: opts?.blendMode || 'normal',
        parentId: activeL?.type === 'group' ? activeL.id : activeL?.parentId || null,
        x: 0,
        y: 0,
        width: currentDoc.width,
        height: currentDoc.height,
        rotation: 0,
        gradientData: resolvedData,
      };

      const targetIdx = activeL ? currentLayers.findIndex(l => l.id === activeL.id) : -1;
      const nextLayers =
        targetIdx !== -1
          ? [
              ...currentLayers.slice(0, targetIdx + 1),
              newLayer,
              ...currentLayers.slice(targetIdx + 1),
            ]
          : [...currentLayers, newLayer];

      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(newLayer.id);
      setSelectedLayerIds([newLayer.id]);
      setSelectedVectorObjectId(null);
      setSelectedSmartFilterId(null);
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
      pushHistory(opts?.actionName || `Nueva Capa de Degradado (${layerName})`, nextLayers);
      return newId;
    },
    [
      activeLayerId,
      docRef,
      layersRef,
      pushHistory,
      rendererCapabilities,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setProjectStatusError,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
      setSelectedVectorObjectId,
    ]
  );

  const handleUpdateGradientLayer = useCallback(
    (
      layerId: string,
      nextData: GradientLayerData,
      opts?: { opacity?: number; blendMode?: BlendMode; actionName?: string | null }
    ) => {
      if (opts?.blendMode && opts.blendMode !== 'normal') {
        const capCheck = canPerformOperationWithCapabilities('advanced-blend', rendererCapabilities);
        if (!capCheck.allowed) {
          setProjectStatusError(
            capCheck.reason || 'Los modos de fusión avanzados requieren WebGL 2.'
          );
          return;
        }
      }
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target || target.type !== 'gradient') return;

      const cloned = cloneGradientData(nextData);
      const nextLayers = currentLayers.map(l =>
        l.id === layerId
          ? {
              ...l,
              gradientData: cloned,
              ...(opts?.opacity !== undefined ? { opacity: Math.max(0, Math.min(1, opts.opacity)) } : {}),
              ...(opts?.blendMode !== undefined ? { blendMode: opts.blendMode } : {}),
            }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      if (opts?.actionName !== null) {
        pushHistory(opts?.actionName || `Modificar Degradado (${target.name})`, nextLayers);
      }
    },
    [layersRef, pushHistory, rendererCapabilities, setLayers, setProjectStatusError]
  );

  const handleApplyGradientToTargetSurface = useCallback(
    async (
      data: GradientLayerData,
      opts: { globalOpacity: number; blendMode: BlendMode }
    ): Promise<'applied' | 'needs-rasterize' | 'ignored'> => {
      const currentDoc = docRef.current;
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === activeLayerId);
      if (!target || target.locked || !target.visible) return 'ignored';

      const selSurface = selectionStateRef.current.hasSelection ? getSelectionSurface() : null;

      if (activeEditTarget === 'mask' && target.mask) {
        const m = target.mask;
        const mw = Math.max(1, Math.round(m.width || currentDoc.width));
        const mh = Math.max(1, Math.round(m.height || currentDoc.height));
        const bg = m.backgroundValue ?? 255;
        const sid = m.surfaceId || `surf_${m.id}`;
        let surf = surfaceStore.get(sid);
        if (!surf) {
          surf = surfaceStore.create(sid, mw, mh, [bg, bg, bg, 255], 1);
          if (m.imageDataUrl) {
            const rgba = await imageWorkerClient.decodeDataUrlToRgba(
              m.imageDataUrl,
              mw,
              mh,
              currentDoc.colorSpace
            );
            surf.loadFromFullRgba(rgba);
          }
        }
        const delta = applyGradientToSurfaceWithDelta(surf, data, {
          targetRect: { x: m.x, y: m.y, width: mw, height: mh, rotation: m.rotation || 0 },
          globalOpacity: opts.globalOpacity,
          blendMode: opts.blendMode,
          isMask: true,
          selectionSurface: selSurface,
          docWidth: currentDoc.width,
          docHeight: currentDoc.height,
        });
        const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
        const nextLayers = layersRef.current.map(l =>
          l.id === target.id && l.mask
            ? {
                ...l,
                mask: {
                  ...l.mask,
                  surfaceId: surf!.id,
                  surfaceVersion: surf!.version,
                  thumbnailUrl: thumb,
                  imageDataUrl: '',
                },
              }
            : l
        );
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        pushHistory(`Degradado en Máscara (${target.name})`, nextLayers, undefined, [delta]);
        return 'applied';
      }

      if (activeEditTarget === 'filter-mask' && target.smartFiltersMask) {
        const fm = target.smartFiltersMask;
        const fw = Math.max(1, Math.round(fm.width || currentDoc.width));
        const fh = Math.max(1, Math.round(fm.height || currentDoc.height));
        const bg = fm.backgroundValue ?? 255;
        const sid = fm.surfaceId || `surf_${fm.id}`;
        let surf = surfaceStore.get(sid);
        if (!surf) {
          surf = surfaceStore.create(sid, fw, fh, [bg, bg, bg, 255], 1);
          if (fm.imageDataUrl) {
            const rgba = await imageWorkerClient.decodeDataUrlToRgba(
              fm.imageDataUrl,
              fw,
              fh,
              currentDoc.colorSpace
            );
            surf.loadFromFullRgba(rgba);
          }
        }
        const delta = applyGradientToSurfaceWithDelta(surf, data, {
          targetRect: { x: fm.x, y: fm.y, width: fw, height: fh, rotation: fm.rotation || 0 },
          globalOpacity: opts.globalOpacity,
          blendMode: opts.blendMode,
          isMask: true,
          selectionSurface: selSurface,
          docWidth: currentDoc.width,
          docHeight: currentDoc.height,
        });
        const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
        const nextLayers = layersRef.current.map(l =>
          l.id === target.id && l.smartFiltersMask
            ? {
                ...l,
                smartFiltersMask: {
                  ...l.smartFiltersMask,
                  surfaceId: surf!.id,
                  surfaceVersion: surf!.version,
                  thumbnailUrl: thumb,
                  imageDataUrl: '',
                },
              }
            : l
        );
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        pushHistory(`Degradado en Máscara de Filtros (${target.name})`, nextLayers, undefined, [delta]);
        return 'applied';
      }

      if (target.type === 'raster' || target.type === 'empty') {
        const lw = Math.max(1, Math.round(target.width || currentDoc.width));
        const lh = Math.max(1, Math.round(target.height || currentDoc.height));
        const sid = target.surfaceId || `surf_${target.id}`;
        let surf = surfaceStore.get(sid);
        if (!surf) {
          surf = surfaceStore.create(sid, lw, lh, [0, 0, 0, 0]);
          if (target.imageDataUrl) {
            const rgba = await imageWorkerClient.decodeDataUrlToRgba(
              target.imageDataUrl,
              lw,
              lh,
              currentDoc.colorSpace
            );
            surf.loadFromFullRgba(rgba);
          }
        }
        const delta = applyGradientToSurfaceWithDelta(surf, data, {
          targetRect: {
            x: target.x || 0,
            y: target.y || 0,
            width: lw,
            height: lh,
            rotation: target.rotation || 0,
          },
          globalOpacity: opts.globalOpacity,
          blendMode: opts.blendMode,
          isMask: false,
          selectionSurface: selSurface,
          docWidth: currentDoc.width,
          docHeight: currentDoc.height,
        });
        const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
        const nextBounds = surf.computeContentBounds();
        syncTechnicalStroke(target, surf, delta);
        const updatedLayers = layersRef.current.map(l =>
          l.id === target.id
            ? {
                ...l,
                type: 'raster' as const,
                width: lw,
                height: lh,
                surfaceId: surf!.id,
                surfaceVersion: surf!.version,
                thumbnailUrl: thumb,
                imageDataUrl: '',
                contentBounds: nextBounds,
                technicalMapMeta: l.technicalMapMeta
                  ? { ...l.technicalMapMeta, manuallyEdited: true } : undefined,
              }
            : l
        );
        const nextLayers = technicalMapStore.trackRecomputed(delta, () =>
          recomputeTechnicalDependencies(updatedLayers, [target.id])
        );
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        pushHistory(`Aplicar Degradado (${target.name})`, nextLayers, undefined, [delta]);
        return 'applied';
      }

      if (target.type !== 'group' && target.type !== 'adjustment') {
        openModal({
          type: 'rasterize-confirm',
          layerId: target.id,
          layerName: target.name,
          layerType: target.type,
        });
        return 'needs-rasterize';
      }
      return 'ignored';
    },
    [
      activeEditTarget,
      activeLayerId,
      docRef,
      getSelectionSurface,
      layersRef,
      openModal,
      pushHistory,
      recomputeTechnicalDependencies,
      selectionStateRef,
      setLayers,
    ]
  );

  const handleAddLayer = (type: 'empty' | 'raster' | 'vector' | 'text' | 'group') => {
    if (type === 'empty') {
      handleAddEmptyLayer();
      return;
    }
    if (type === 'group') {
      handleAddFolder();
      return;
    }
    const count = layers.length + 1;
    const newLayer: Layer = {
      id: `layer_${Date.now()}`,
      name:
        type === 'raster'
          ? `Capa Raster ${count}`
          : type === 'vector'
          ? `Capa Vectorial ${count}`
          : `Capa Texto ${count}`,
      type,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      collapsed: false,
      objects: [],
    };
    const nextLayers = [...layers, newLayer];
    setLayers(nextLayers);
    setActiveLayerId(newLayer.id);
    setSelectedLayerIds([newLayer.id]);
    pushHistory(`Nueva ${newLayer.name}`, nextLayers);
  };

  const handleRasterizeLayer = async (layerId: string) => {
    const layer = layers.find(l => l.id === layerId);
    if (!layer || layer.type === 'raster' || layer.type === 'empty' || layer.type === 'group')
      return;

    try {
      const surfaceId = `surf_${layer.id}_${Date.now()}`;
      const docW = Math.max(1, Math.round(doc.width));
      const docH = Math.max(1, Math.round(doc.height));
      const fullRgba = await renderDocumentToRgbaSmart(
        { ...doc, width: docW, height: docH, backgroundColor: 'transparent' },
        [
          {
            ...layer,
            visible: true,
            opacity: 1,
            parentId: null,
            blendMode: 'normal',
            mask: undefined,
            layerStyles: undefined,
          },
        ],
        surfaceStore,
        { includeBackground: false }
      );

      const trimmed = trimRgbaToTightBounds(fullRgba, docW, docH, 0);
      let nextX = Math.round(layer.x || 0);
      let nextY = Math.round(layer.y || 0);
      let nextW = Math.max(1, Math.round(layer.width || 1));
      let nextH = Math.max(1, Math.round(layer.height || 1));
      let surf: TiledSurface;
      let contentBounds: { x: number; y: number; width: number; height: number } | null = null;

      if (trimmed) {
        nextX = trimmed.bounds.x;
        nextY = trimmed.bounds.y;
        nextW = trimmed.bounds.width;
        nextH = trimmed.bounds.height;
        surf = new TiledSurface(surfaceId, nextW, nextH, [0, 0, 0, 0], 4);
        surf.loadFromFullRgba(trimmed.croppedRgba);
        contentBounds = { x: 0, y: 0, width: nextW, height: nextH };
      } else {
        surf = new TiledSurface(surfaceId, nextW, nextH, [0, 0, 0, 0], 4);
      }

      surfaceStore.set(surf);
      const thumbnailUrl = surfaceStore.renderThumbnailDataUrl(surfaceId);

      const nextLayers = layers.map(l => {
        if (l.id === layerId) {
          const {
            smartFilters: _sf,
            smartFiltersEnabled: _sfe,
            smartFiltersCollapsed: _sfc,
            smartFiltersMask: _sfm,
            ...rest
          } = l;
          return {
            ...rest,
            type: 'raster' as const,
            name: `${l.name} (Raster)`,
            x: nextX,
            y: nextY,
            width: nextW,
            height: nextH,
            rotation: 0,
            surfaceId,
            surfaceVersion: surf.version,
            surfaceWidth: nextW,
            surfaceHeight: nextH,
            thumbnailUrl,
            imageDataUrl: '',
            svgDataUrl: undefined,
            contentBounds,
            objects: [],
            gradientData: undefined,
            smartObjectData: undefined,
          };
        }
        return l;
      });
      setLayers(nextLayers);
      setSelectedVectorObjectId(null);
      if (activeLayerId === layerId) {
        setSelectedSmartFilterId(null);
        if (activeEditTarget === 'filter-mask') {
          setActiveEditTarget('layer');
          setMaskViewMode('normal');
        }
      }
      pushHistory(`Rasterizar Capa (${layer.name})`, nextLayers);
    } catch (err) {
      console.error('Error al rasterizar capa:', err);
    }
  };

  const handleConvertToSmartObject = (layerId: string) => {
    const layer = layers.find(l => l.id === layerId);
    if (!layer || layer.type === 'smart_object' || layer.type === 'group') return;

    const smartData = {
      originalType: toSmartObjectOriginalType(layer.type),
      originalObjects: layer.objects ? JSON.parse(JSON.stringify(layer.objects)) : [],
      originalImageDataUrl: layer.imageDataUrl,
      originalSvgDataUrl: layer.svgDataUrl,
      originalWidth: layer.width,
      originalHeight: layer.height,
      originalAdjustmentData: layer.adjustmentData
        ? JSON.parse(JSON.stringify(layer.adjustmentData))
        : undefined,
      originalGradientData: layer.gradientData
        ? cloneGradientData(layer.gradientData)
        : undefined,
    };

    const nextLayers = layers.map(l => {
      if (l.id === layerId) {
        return {
          ...l,
          type: 'smart_object' as const,
          name: l.name.includes('(Objeto Inteligente)')
            ? l.name
            : `${l.name} (Objeto Inteligente)`,
          smartObjectData: smartData,
        };
      }
      return l;
    });

    setLayers(nextLayers);
    pushHistory(`Convertir a Objeto Inteligente (${layer.name})`, nextLayers);
  };

  const handleUnpackSmartObject = (layerId: string) => {
    const layer = layers.find(l => l.id === layerId);
    if (!layer || layer.type !== 'smart_object' || !layer.smartObjectData) return;

    const orig = layer.smartObjectData;
    const nextLayers = layers.map(l => {
      if (l.id === layerId) {
        const {
          smartFilters: _sf,
          smartFiltersEnabled: _sfe,
          smartFiltersCollapsed: _sfc,
          smartFiltersMask: _sfm,
          ...rest
        } = l;
        return {
          ...rest,
          type: orig.originalType,
          name: l.name.replace(' (Objeto Inteligente)', ''),
          objects: orig.originalObjects ? JSON.parse(JSON.stringify(orig.originalObjects)) : [],
          imageDataUrl: l.surfaceId ? l.imageDataUrl ?? '' : orig.originalImageDataUrl,
          svgDataUrl: l.svgDataUrl || orig.originalSvgDataUrl,
          adjustmentData: l.adjustmentData || orig.originalAdjustmentData,
          gradientData:
            l.gradientData ||
            (orig.originalGradientData ? cloneGradientData(orig.originalGradientData) : undefined),
          smartObjectData: undefined,
        };
      }
      return l;
    });

    setLayers(nextLayers);
    if (activeLayerId === layerId) {
      setSelectedSmartFilterId(null);
      if (activeEditTarget === 'filter-mask') {
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
      }
    }
    pushHistory(`Desempaquetar Objeto Inteligente (${layer.name})`, nextLayers);
  };

  const handleOpenEditSmartObject = useCallback(
    (layerId: string) => {
      const target = layersRef.current.find(l => l.id === layerId);
      if (!target || target.type !== 'smart_object') return;
      openModal({ type: 'smart-object-edit', layerId });
    },
    [layersRef, openModal]
  );

  const handleUpdateSmartObjectContent = useCallback(
    async (
      layerId: string,
      updates: {
        name?: string;
        objects?: VectorObject[];
        newImageDataUrl?: string;
        newImageWidth?: number;
        newImageHeight?: number;
      }
    ) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target || target.type !== 'smart_object') return;

      let nextSurfaceId = target.surfaceId;
      let nextSurfaceVersion = target.surfaceVersion;
      let nextThumb = target.thumbnailUrl;
      let nextBounds = target.contentBounds;
      let nextW = target.width;
      let nextH = target.height;
      let nextSmartData = target.smartObjectData
        ? { ...target.smartObjectData }
        : { originalType: 'raster' as const };

      if (updates.newImageDataUrl && updates.newImageWidth && updates.newImageHeight) {
        const w = Math.max(1, Math.round(updates.newImageWidth));
        const h = Math.max(1, Math.round(updates.newImageHeight));
        const rgba = await imageWorkerClient.decodeDataUrlToRgba(
          updates.newImageDataUrl,
          w,
          h,
          docRef.current.colorSpace
        );
        const sid = `surf_so_edit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const surf = surfaceStore.create(sid, w, h, [0, 0, 0, 0]);
        surf.loadFromFullRgba(rgba);
        nextSurfaceId = sid;
        nextSurfaceVersion = surf.version;
        nextThumb = surfaceStore.renderThumbnailDataUrl(sid);
        nextBounds = surf.computeContentBounds();
        nextW = target.width || w;
        nextH = target.height || h;
        nextSmartData = {
          ...nextSmartData,
          originalType: 'raster',
          originalImageDataUrl: updates.newImageDataUrl,
          originalWidth: w,
          originalHeight: h,
        };
      }

      if (updates.objects) {
        nextSmartData = {
          ...nextSmartData,
          originalObjects: JSON.parse(JSON.stringify(updates.objects)),
        };
      }

      const updatedLayers = layersRef.current.map(l => {
        if (l.id !== layerId) return l;
        return {
          ...l,
          ...(updates.name ? { name: updates.name } : {}),
          ...(updates.objects ? { objects: JSON.parse(JSON.stringify(updates.objects)) } : {}),
          surfaceId: nextSurfaceId,
          surfaceVersion: nextSurfaceVersion,
          thumbnailUrl: nextThumb,
          contentBounds: nextBounds,
          width: nextW,
          height: nextH,
          imageDataUrl: updates.newImageDataUrl ? '' : l.imageDataUrl,
          smartObjectData: nextSmartData,
        };
      });
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(`Editar Contenido de Objeto Inteligente (${target.name})`, nextLayers);
    },
    [docRef, layersRef, pushHistory, recomputeTechnicalDependencies, setLayers]
  );

  const handleDeleteLayer = (id: string) => {
    const currentLayers = layersRef.current;
    const deletion = computeLayerDeletion({
      layers: currentLayers,
      targetIds: [id],
      activeLayerId,
    });
    if (!deletion) return;

    const nextLayers = unlinkDeletedTechnicalSources(deletion.nextLayers, deletion.deletedIds);
    layersRef.current = nextLayers;
    setLayers(nextLayers);

    if (deletion.deletedIds.has(activeLayerId) || deletion.replacedWithFallback) {
      setActiveLayerId(deletion.nextActiveLayerId);
      setSelectedLayerIds(deletion.nextSelectedLayerIds);
      setSelectedVectorObjectId(null);
      setSelectedSmartFilterId(null);
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
    } else {
      setSelectedLayerIds(prev => {
        const filtered = prev.filter(layerId => !deletion.deletedIds.has(layerId));
        return filtered.length > 0 ? filtered : [deletion.nextActiveLayerId];
      });
    }
    pushHistory('Eliminar Capa', nextLayers);
  };

  const handleDeleteSelectedLayers = (explicitIds?: string[]) => {
    const currentLayers = layersRef.current;
    const candidateIds =
      explicitIds && explicitIds.length > 0
        ? explicitIds
        : selectedLayerIds.length > 0
        ? selectedLayerIds
        : [activeLayerId];

    const deletion = computeLayerDeletion({
      layers: currentLayers,
      targetIds: candidateIds,
      activeLayerId,
    });
    if (!deletion) return;

    const nextLayers = unlinkDeletedTechnicalSources(deletion.nextLayers, deletion.deletedIds);
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    setActiveLayerId(deletion.nextActiveLayerId);
    setSelectedLayerIds(deletion.nextSelectedLayerIds);
    setSelectedVectorObjectId(null);
    setSelectedSmartFilterId(null);
    setActiveEditTarget('layer');
    setMaskViewMode('normal');
    pushHistory(
      `Eliminar ${deletion.deletedIds.size > 1 ? `${deletion.deletedIds.size} Capas` : 'Capa'}`,
      nextLayers
    );
  };

  const cloneLayerWithSurfacesDetailed = (
    layer: Layer,
    suffix = '',
    overrides?: { parentId?: string | null; name?: string }
  ): { cloned: Layer; vectorIdMap: Record<string, string> } => {
    const cloned = cloneLayersLightweight([layer])[0];
    const rand = Math.random().toString(36).slice(2, 6);
    const nextId = `layer_${Date.now()}${suffix}_${rand}`;
    let nextSurfaceId = cloned.surfaceId;
    if (cloned.surfaceId && surfaceStore.has(cloned.surfaceId)) {
      nextSurfaceId = `surf_${nextId}`;
      surfaceStore.clone(cloned.surfaceId, nextSurfaceId);
    }
    const srcTechBuf = technicalMapStore.get(layer.id);
    if (cloned.technicalMapMeta && srcTechBuf) {
      technicalMapStore.set(
        nextId,
        srcTechBuf.width,
        srcTechBuf.height,
        srcTechBuf.channels,
        srcTechBuf.bitDepth,
        new Uint16Array(srcTechBuf.u16)
      );
    }
    let nextMask = cloned.mask;
    if (nextMask) {
      const nextMaskId = `mask_${Date.now()}${suffix}_${Math.random().toString(36).slice(2, 6)}`;
      let nextMaskSurfId = nextMask.surfaceId;
      if (nextMask.surfaceId && surfaceStore.has(nextMask.surfaceId)) {
        nextMaskSurfId = `surf_${nextMaskId}`;
        surfaceStore.clone(nextMask.surfaceId, nextMaskSurfId);
      }
      nextMask = {
        ...nextMask,
        id: nextMaskId,
        surfaceId: nextMaskSurfId,
      };
    }
    let nextFilterMask = cloned.smartFiltersMask;
    if (nextFilterMask) {
      const nextFMaskId = `fmask_${Date.now()}${suffix}_${Math.random().toString(36).slice(2, 6)}`;
      let nextFMaskSurfId = nextFilterMask.surfaceId;
      if (nextFilterMask.surfaceId && surfaceStore.has(nextFilterMask.surfaceId)) {
        nextFMaskSurfId = `surf_${nextFMaskId}`;
        surfaceStore.clone(nextFilterMask.surfaceId, nextFMaskSurfId);
      }
      nextFilterMask = {
        ...nextFilterMask,
        id: nextFMaskId,
        surfaceId: nextFMaskSurfId,
      };
    }
    const vectorIdMap: Record<string, string> = {};
    const nextObjects = cloned.objects
      ? cloned.objects.map((obj, idx) => {
          const newObjId = `vec_${Date.now()}${suffix}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
          vectorIdMap[obj.id] = newObjId;
          return { ...obj, id: newObjId };
        })
      : undefined;

    return {
      cloned: {
        ...cloned,
        id: nextId,
        name: overrides?.name ?? `${layer.name} Copia`,
        parentId: overrides?.parentId !== undefined ? overrides.parentId : cloned.parentId,
        surfaceId: nextSurfaceId,
        mask: nextMask,
        objects: nextObjects,
        gradientData: cloned.gradientData ? cloneGradientData(cloned.gradientData) : undefined,
        smartObjectData: cloned.smartObjectData
          ? {
              ...cloned.smartObjectData,
              originalGradientData: cloned.smartObjectData.originalGradientData
                ? cloneGradientData(cloned.smartObjectData.originalGradientData)
                : undefined,
            }
          : undefined,
        smartFilters: cloneSmartFilters(cloned.smartFilters),
        smartFiltersMask: nextFilterMask,
        technicalMapMeta: cloned.technicalMapMeta
          ? {
              ...JSON.parse(JSON.stringify(cloned.technicalMapMeta)),
              pbr16BitFile: undefined,
            }
          : undefined,
      },
      vectorIdMap,
    };
  };

  const cloneLayerWithSurfaces = (layer: Layer, suffix = ''): Layer =>
    cloneLayerWithSurfacesDetailed(layer, suffix).cloned;

  const handleDuplicateLayer = (id: string) => {
    const currentLayers = layersRef.current;
    const layer = currentLayers.find(l => l.id === id);
    if (!layer) return;
    const { nextLayers, lastClonedId } = duplicateLayersPreservingClipping(
      currentLayers,
      [id],
      l => cloneLayerWithSurfaces(l)
    );
    if (!lastClonedId) return;
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    setActiveLayerId(lastClonedId);
    setSelectedLayerIds([lastClonedId]);
    setActiveEditTarget('layer');
    setMaskViewMode('normal');
    pushHistory(`Duplicar ${layer.name}`, nextLayers);
  };

  const handleDuplicateSelectedLayers = () => {
    const currentLayers = layersRef.current;
    const idsToDup = selectedLayerIds.length > 0 ? selectedLayerIds : [activeLayerId];
    const targetLayers = currentLayers.filter(l => idsToDup.includes(l.id));
    if (targetLayers.length === 0) return;

    const { nextLayers, clonedIds, lastClonedId } = duplicateLayersPreservingClipping(
      currentLayers,
      idsToDup,
      (l, i) => cloneLayerWithSurfaces(l, `_${i}`)
    );
    if (clonedIds.length === 0 || !lastClonedId) return;

    layersRef.current = nextLayers;
    setLayers(nextLayers);
    setActiveLayerId(lastClonedId);
    setSelectedLayerIds(clonedIds);
    setActiveEditTarget('layer');
    setMaskViewMode('normal');
    pushHistory(
      `Duplicar ${targetLayers.length > 1 ? `${targetLayers.length} Capas` : targetLayers[0].name}`,
      nextLayers
    );
  };

  const handleDuplicateClippingSet = (layerId?: string) => {
    const currentLayers = layersRef.current;
    const targetId = layerId || activeLayerId;
    const res = duplicateClippingSetLayers(currentLayers, targetId, (l, i) =>
      cloneLayerWithSurfaces(l, `_cset_${i}`)
    );
    if (!res || res.clonedIds.length === 0) return;
    layersRef.current = res.nextLayers;
    setLayers(res.nextLayers);
    setActiveLayerId(res.clonedIds[0]);
    setSelectedLayerIds(res.clonedIds);
    setActiveEditTarget('layer');
    setMaskViewMode('normal');
    pushHistory(`Duplicar conjunto de recorte (${res.group.base.name})`, res.nextLayers);
  };

  const handleDuplicateSelectionOrLayer = async () => {
    if (selectionStateRef.current.hasSelection) {
      const activeL = layersRef.current.find(l => l.id === activeLayerId);
      if (!activeL || activeL.type === 'empty') {
        return;
      }

      const docW = Math.max(1, Math.round(docRef.current.width));
      const docH = Math.max(1, Math.round(docRef.current.height));
      const newLayerId = `layer_dup_sel_${Date.now()}`;
      const cutoutSurfaceId = `surf_${newLayerId}`;
      let extracted: {
        surface: TiledSurface;
        bounds: { x: number; y: number; width: number; height: number };
      } | null = null;

      const isPlainRaster =
        activeL.type === 'raster' &&
        !activeL.mask &&
        !(activeL.smartFilters && activeL.smartFilters.length > 0);

      if (isPlainRaster) {
        const lW = Math.max(1, Math.round(activeL.width || docW));
        const lH = Math.max(1, Math.round(activeL.height || docH));
        const sid = activeL.surfaceId || `surf_${activeL.id}`;
        let surf = surfaceStore.get(sid);
        if (!surf && activeL.imageDataUrl) {
          const decoded = await imageWorkerClient.decodeDataUrlToRgba(
            activeL.imageDataUrl,
            lW,
            lH,
            docRef.current.colorSpace
          );
          surf = surfaceStore.create(sid, lW, lH, [0, 0, 0, 0]);
          surf.loadFromFullRgba(decoded);
        }
        if (surf) {
          extracted = copySelectedPixelsToSurface(
            surf,
            getSelectionSurface(),
            { x: activeL.x, y: activeL.y, width: lW, height: lH, rotation: activeL.rotation || 0 },
            docW,
            docH,
            cutoutSurfaceId,
            surfaceStore
          );
        }
      } else {
        const baseNormalized: Layer = {
          ...activeL,
          visible: true,
          opacity: 1,
          blendMode: 'normal',
          parentId: null,
          clippingMask: false,
        };
        let isolatedLayers: Layer[] = [baseNormalized];
        if (activeL.type === 'group') {
          const collectSubtree = (pid: string): Layer[] => {
            const out: Layer[] = [];
            for (const cand of layersRef.current) {
              if (cand.parentId === pid) {
                out.push(cand);
                if (cand.type === 'group') out.push(...collectSubtree(cand.id));
              }
            }
            return out;
          };
          isolatedLayers = [baseNormalized, ...collectSubtree(activeL.id)];
        }
        const rgba = await renderDocumentToRgbaSmart(
          { ...docRef.current, backgroundColor: 'transparent' },
          isolatedLayers,
          surfaceStore,
          {
            includeBackground: false,
            blendColorPolicy: docRef.current.blendColorPolicy,
          }
        );
        extracted = copySelectedPixelsFromRgba(
          rgba,
          docW,
          docH,
          getSelectionSurface(),
          cutoutSurfaceId,
          surfaceStore
        );
      }

      if (extracted) {
        const thumb = surfaceStore.renderThumbnailDataUrl(extracted.surface.id);
        const newLayer: Layer = {
          id: newLayerId,
          name: `${activeL.name} (Selección)`,
          type: 'raster',
          visible: true,
          locked: false,
          opacity: activeL.opacity,
          blendMode: activeL.blendMode,
          parentId: activeL.parentId,
          x: extracted.bounds.x,
          y: extracted.bounds.y,
          width: extracted.bounds.width,
          height: extracted.bounds.height,
          rotation: 0,
          surfaceId: extracted.surface.id,
          surfaceVersion: extracted.surface.version,
          thumbnailUrl: thumb,
          imageDataUrl: '',
          contentBounds: {
            x: 0,
            y: 0,
            width: extracted.bounds.width,
            height: extracted.bounds.height,
          },
        };
        const idx = layersRef.current.findIndex(l => l.id === activeL.id);
        const nextLayers =
          idx !== -1
            ? [
                ...layersRef.current.slice(0, idx + 1),
                newLayer,
                ...layersRef.current.slice(idx + 1),
              ]
            : [...layersRef.current, newLayer];
        layersRef.current = nextLayers;
        bboxFocusStickyRef.current = true;
        setLayers(nextLayers);
        setActiveLayerId(newLayer.id);
        setSelectedLayerIds([newLayer.id]);
        setSelectedVectorObjectId(null);
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
        pushHistory(`Duplicar Selección (${activeL.name})`, nextLayers);
      }
      return;
    }
    handleDuplicateSelectedLayers();
  };

  const handleGroupSelectedLayers = () => {
    const idsToGroup = selectedLayerIds.length > 0 ? selectedLayerIds : [activeLayerId];
    const count = layers.filter(l => l.type === 'group').length + 1;
    const newFolderId = `group_${Date.now()}`;

    const indices = idsToGroup
      .map(id => layers.findIndex(l => l.id === id))
      .filter(i => i !== -1);
    const maxIndex = indices.length > 0 ? Math.max(...indices) : layers.length - 1;

    const newFolder: Layer = {
      id: newFolderId,
      name: `Grupo ${count}`,
      type: 'group',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      x: 0,
      y: 0,
      collapsed: false,
    };

    const updatedLayers = layers.map(l => {
      if (idsToGroup.includes(l.id)) {
        return { ...l, parentId: newFolderId };
      }
      return l;
    });

    const splicedLayers = [
      ...updatedLayers.slice(0, maxIndex + 1),
      newFolder,
      ...updatedLayers.slice(maxIndex + 1),
    ];
    const nextLayers = releaseAbandonedClippingDependents(
      layers,
      splicedLayers,
      new Set(idsToGroup)
    );

    setLayers(nextLayers);
    setActiveLayerId(newFolder.id);
    setSelectedLayerIds([newFolder.id]);
    pushHistory(`Agrupar Capas (${newFolder.name})`, nextLayers);
  };

  const handleMergeLayers = async (layerIdsToMerge?: string[]) => {
    const ids =
      layerIdsToMerge && layerIdsToMerge.length > 0
        ? layerIdsToMerge
        : selectedLayerIds.length > 1
        ? selectedLayerIds
        : [activeLayerId];

    const selectedList = layers.filter(l => ids.includes(l.id));
    if (selectedList.length === 0) return;

    if (selectedList.length === 1) {
      if (
        selectedList[0].type !== 'raster' &&
        selectedList[0].type !== 'empty' &&
        selectedList[0].type !== 'group'
      ) {
        await handleRasterizeLayer(selectedList[0].id);
      }
      return;
    }

    const indices = selectedList.map(l => layers.findIndex(lay => lay.id === l.id));
    const maxIdx = Math.max(...indices);
    const topmostLayer = layers[maxIdx];

    const mergeSubset = selectedList.map(l => ({ ...l, parentId: null }));
    const mergedSurfId = `surf_merged_${Date.now()}`;
    const mergedSurf = await renderDocumentToSurfaceSmart(
      mergedSurfId,
      doc,
      mergeSubset,
      surfaceStore,
      { includeBackground: false }
    );
    const mergedThumb = surfaceStore.renderThumbnailDataUrl(mergedSurfId);
    const mergedBounds = mergedSurf.computeContentBounds();

    const mergedLayer: Layer = {
      id: `layer_merged_${Date.now()}`,
      name: `Capa combinada`,
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: doc.width,
      height: doc.height,
      surfaceId: mergedSurfId,
      surfaceVersion: mergedSurf.version,
      thumbnailUrl: mergedThumb,
      imageDataUrl: '',
      contentBounds: mergedBounds,
      parentId: topmostLayer?.parentId || null,
    };

    const idsSet = new Set(selectedList.map(l => l.id));
    const nextLayers: Layer[] = [];
    let inserted = false;

    for (let i = 0; i < layers.length; i++) {
      if (i === maxIdx) {
        nextLayers.push(mergedLayer);
        inserted = true;
      }
      if (!idsSet.has(layers[i].id)) {
        nextLayers.push(layers[i]);
      }
    }

    if (!inserted) {
      nextLayers.push(mergedLayer);
    }

    const sanitizedLayers = sanitizeOrphanClippingMasks(nextLayers);
    setLayers(sanitizedLayers);
    setActiveLayerId(mergedLayer.id);
    setSelectedLayerIds([mergedLayer.id]);
    pushHistory('Combinar Capas', sanitizedLayers);
  };

  const handleMergeClippingGroup = async (layerId?: string) => {
    const currentLayers = layersRef.current;
    const targetId = layerId || activeLayerId;
    const group = getClippingGroupMembers(currentLayers, targetId);
    if (!group) return;

    const currentDoc = docRef.current;
    const { base, dependents, all } = group;
    const memberIds = new Set(all.map(l => l.id));

    const collectSubtree = (pid: string): Layer[] => {
      const out: Layer[] = [];
      for (const cand of currentLayers) {
        if (cand.parentId === pid) {
          memberIds.add(cand.id);
          out.push(cand);
          if (cand.type === 'group') {
            out.push(...collectSubtree(cand.id));
          }
        }
      }
      return out;
    };

    const mergeSubset: Layer[] = [
      {
        ...base,
        opacity: 1,
        blendMode: 'normal',
        parentId: null,
        clippingMask: false,
      },
    ];
    if (base.type === 'group') {
      mergeSubset.push(...collectSubtree(base.id));
    }
    for (const dep of dependents) {
      mergeSubset.push({
        ...dep,
        parentId: null,
        clippingMask: true,
      });
      if (dep.type === 'group') {
        mergeSubset.push(...collectSubtree(dep.id));
      }
    }

    const mergedSurfId = `surf_clip_merged_${Date.now()}`;
    const mergedSurf = await renderDocumentToSurfaceSmart(
      mergedSurfId,
      { ...currentDoc, backgroundColor: 'transparent' },
      mergeSubset,
      surfaceStore,
      {
        includeBackground: false,
        blendColorPolicy: currentDoc.blendColorPolicy,
      }
    );
    const mergedThumb = surfaceStore.renderThumbnailDataUrl(mergedSurfId);
    const mergedBounds = mergedSurf.computeContentBounds();

    const mergedLayer: Layer = {
      id: `layer_clip_merged_${Date.now()}`,
      name: base.name,
      type: 'raster',
      visible: base.visible,
      locked: base.locked,
      opacity: base.opacity,
      blendMode: base.blendMode,
      x: 0,
      y: 0,
      width: currentDoc.width,
      height: currentDoc.height,
      rotation: 0,
      surfaceId: mergedSurfId,
      surfaceVersion: mergedSurf.version,
      thumbnailUrl: mergedThumb,
      imageDataUrl: '',
      contentBounds: mergedBounds,
      parentId: base.parentId || null,
      clippingMask: false,
    };

    const rawNext: Layer[] = [];
    let inserted = false;
    for (const l of currentLayers) {
      if (l.id === base.id) {
        rawNext.push(mergedLayer);
        inserted = true;
      } else if (!memberIds.has(l.id)) {
        rawNext.push(l);
      }
    }
    if (!inserted) {
      rawNext.push(mergedLayer);
    }

    const nextLayers = unlinkDeletedTechnicalSources(
      sanitizeOrphanClippingMasks(rawNext),
      memberIds
    );
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    setActiveLayerId(mergedLayer.id);
    setSelectedLayerIds([mergedLayer.id]);
    setSelectedSmartFilterId(null);
    setSelectedVectorObjectId(null);
    setActiveEditTarget('layer');
    setMaskViewMode('normal');
    pushHistory(`Fusionar capas recortadas (${base.name})`, nextLayers);
  };

  const handleToggleVisibility = (id: string, options?: { altKey?: boolean }) => {
    const currentLayers = layersRef.current;
    if (options?.altKey) {
      const { nextLayers, nextSoloState, actionLabel } = computeSoloVisibilityTransition(
        currentLayers,
        id,
        soloVisibilityRef.current
      );
      soloVisibilityRef.current = nextSoloState;
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setFreeTransform(prev =>
        prev && (prev.targetId === id || activeLayerId === id) ? null : prev
      );
      pushHistory(actionLabel, nextLayers);
      return;
    }

    soloVisibilityRef.current = null;
    const target = currentLayers.find(l => l.id === id);
    const nextLayers = currentLayers.map(l => (l.id === id ? { ...l, visible: !l.visible } : l));
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    setFreeTransform(prev =>
      prev && (prev.targetId === id || activeLayerId === id) ? null : prev
    );
    pushHistory(
      target?.visible ? `Ocultar ${target.name}` : `Mostrar ${target?.name || 'Capa'}`,
      nextLayers
    );
  };

  const handleToggleLock = (id: string) => {
    const target = layers.find(l => l.id === id);
    const nextLayers = layers.map(l => (l.id === id ? { ...l, locked: !l.locked } : l));
    setLayers(nextLayers);
    pushHistory(
      target ? (target.locked ? `Desbloquear ${target.name}` : `Bloquear ${target.name}`) : 'Bloquear Capa',
      nextLayers
    );
  };

  const handleUpdateLayer = (id: string, updates: Partial<Layer>, actionName?: string | null) => {
    if (updates.blendMode && updates.blendMode !== 'normal') {
      const capCheck = canPerformOperationWithCapabilities('advanced-blend', rendererCapabilities);
      if (!capCheck.allowed) {
        setProjectStatusError(
          capCheck.reason || 'Los modos de fusión avanzados requieren WebGL 2.'
        );
        return;
      }
    }
    if (updates.visible !== undefined) {
      soloVisibilityRef.current = null;
    }
    const currentLayers = layersRef.current;
    const target = currentLayers.find(l => l.id === id);
    if (!target) return;

    let nextLayers: Layer[];
    if (target.type === 'group' && (updates.x !== undefined || updates.y !== undefined)) {
      const dx = (updates.x !== undefined ? updates.x : target.x) - target.x;
      const dy = (updates.y !== undefined ? updates.y : target.y) - target.y;

      nextLayers = currentLayers.map(l => {
        if (l.id === id) {
          return { ...l, ...updates };
        }
        if (l.parentId === id) {
          return {
            ...l,
            x: l.x + dx,
            y: l.y + dy,
          };
        }
        return l;
      });
    } else if (
      target.type === 'gradient' &&
      target.gradientData &&
      (updates.x !== undefined || updates.y !== undefined) &&
      updates.gradientData === undefined
    ) {
      const dx = (updates.x ?? target.x) - target.x;
      const dy = (updates.y ?? target.y) - target.y;
      nextLayers = currentLayers.map(l =>
        l.id === id && l.gradientData
          ? {
              ...l,
              ...updates,
              x: 0,
              y: 0,
              gradientData: offsetGradientData(l.gradientData, dx, dy),
            }
          : l
      );
    } else {
      nextLayers = currentLayers.map(l => (l.id === id ? { ...l, ...updates } : l));
    }

    layersRef.current = nextLayers;
    setLayers(nextLayers);

    if (actionName !== null) {
      const resolvedName =
        actionName ||
        (updates.opacity !== undefined
          ? `Opacidad ${target.name}`
          : updates.blendMode !== undefined
          ? `Modo de Fusión ${target.name}`
          : updates.name !== undefined
          ? `Renombrar ${target.name}`
          : updates.rotation !== undefined
          ? `Rotar ${target.name}`
          : `Modificar ${target.name}`);
      pushHistory(resolvedName, nextLayers);
    }
  };

  const handleSetLayerParent = (layerId: string, parentId: string | null) => {
    const currentLayers = layersRef.current;
    const rawNext = currentLayers.map(l => (l.id === layerId ? { ...l, parentId } : l));
    const nextLayers = finalizeClippingAfterReorder(currentLayers, rawNext, new Set([layerId]));
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    pushHistory('Mover Capa a Carpeta', nextLayers);
  };

  const handleMoveLayer = (id: string, direction: 'up' | 'down') => {
    const currentLayers = layersRef.current;
    const index = currentLayers.findIndex(l => l.id === id);
    if (index === -1) return;
    const targetIdx = direction === 'up' ? index + 1 : index - 1;
    if (targetIdx < 0 || targetIdx >= currentLayers.length) return;

    const rawNext = [...currentLayers];
    const [moved] = rawNext.splice(index, 1);
    rawNext.splice(targetIdx, 0, moved);
    const nextLayers = finalizeClippingAfterReorder(currentLayers, rawNext, new Set([id]));
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    pushHistory('Reordenar Capas', nextLayers);
  };

  const handleReorderLayers = (
    sourceIdOrIds: string | string[],
    targetId: string,
    position: 'above' | 'below' | 'inside-folder'
  ) => {
    const currentLayers = layersRef.current;
    const sourceIds = Array.isArray(sourceIdOrIds) ? sourceIdOrIds : [sourceIdOrIds];
    const rawNext = reorderLayersBatch(currentLayers, sourceIds, targetId, position);
    if (rawNext === currentLayers) return;
    const movedGroupIds = new Set(
      currentLayers.filter(l => sourceIds.includes(l.id) && l.type === 'group').map(l => l.id)
    );
    const movedSet = new Set<string>(sourceIds);
    for (const l of currentLayers) {
      if (l.parentId && movedGroupIds.has(l.parentId)) movedSet.add(l.id);
    }
    const nextLayers = finalizeClippingAfterReorder(currentLayers, rawNext, movedSet);
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    pushHistory(
      sourceIds.length > 1 ? `Reordenar ${sourceIds.length} capas` : 'Reordenar Capas',
      nextLayers
    );
  };

  const handleDuplicateAndReorderLayers = (
    sourceIdOrIds: string | string[],
    targetId: string,
    position: 'above' | 'below' | 'inside-folder'
  ) => {
    const currentLayers = layersRef.current;
    const rawIds = Array.isArray(sourceIdOrIds) ? sourceIdOrIds : [sourceIdOrIds];
    const sourceSet = new Set(rawIds);
    const orderedSources = currentLayers.filter(l => sourceSet.has(l.id));
    if (orderedSources.length === 0 || !targetId) return;

    const clonedLayersToAppend: Layer[] = [];
    const clonedTopIds: string[] = [];
    const srcToClonedId = new Map<string, string>();
    const clonedIdSet = new Set<string>();
    const origWasClippedByClonedId = new Map<string, boolean>();
    const origBaseIdByClonedId = new Map<string, string | null>();
    let seq = 0;

    for (const src of orderedSources) {
      // Skip child layers whose parent group is also in the source set (they are cloned with the group)
      if (src.parentId && sourceSet.has(src.parentId)) continue;
      const { cloned } = cloneLayerWithSurfacesDetailed(src, `_alt${seq++}`);
      srcToClonedId.set(src.id, cloned.id);
      clonedIdSet.add(cloned.id);
      origWasClippedByClonedId.set(cloned.id, Boolean(src.clippingMask));
      origBaseIdByClonedId.set(
        cloned.id,
        src.clippingMask ? getClippingBaseLayer(currentLayers, src.id)?.id ?? null : null
      );
      clonedLayersToAppend.push(cloned);
      clonedTopIds.push(cloned.id);
      if (src.type === 'group') {
        const children = currentLayers.filter(c => c.parentId === src.id);
        for (const child of children) {
          const { cloned: clonedChild } = cloneLayerWithSurfacesDetailed(child, `_alt${seq++}`, {
            parentId: cloned.id,
            name: child.name,
          });
          clonedIdSet.add(clonedChild.id);
          clonedLayersToAppend.push(clonedChild);
        }
      }
    }

    if (clonedTopIds.length === 0) return;
    const withClones = [...currentLayers, ...clonedLayersToAppend];
    const reordered = reorderLayersBatch(withClones, clonedTopIds, targetId, position);
    const clonedTopIdSet = new Set(clonedTopIds);

    const reconciled = reordered.map(l => {
      if (!clonedTopIdSet.has(l.id)) return l;
      const scope = l.parentId ?? null;
      const scopeSibs = reordered.filter(s => (s.parentId ?? null) === scope);
      const idx = scopeSibs.findIndex(s => s.id === l.id);
      let upperNonClonedClipped = false;
      for (let i = idx + 1; i < scopeSibs.length; i++) {
        if (clonedIdSet.has(scopeSibs[i].id)) continue;
        upperNonClonedClipped = Boolean(scopeSibs[i].clippingMask);
        break;
      }

      const wasClipped = origWasClippedByClonedId.get(l.id) ?? false;
      if (wasClipped) {
        const origBaseId = origBaseIdByClonedId.get(l.id);
        const clonedBaseId = origBaseId ? srcToClonedId.get(origBaseId) : undefined;
        const baseNow = getClippingBaseLayer(reordered, l.id);
        if (clonedBaseId && baseNow?.id === clonedBaseId) return l;
        if (origBaseId && baseNow?.id === origBaseId) return l;
        return { ...l, clippingMask: upperNonClonedClipped };
      }

      if (upperNonClonedClipped && canLayerBeClipped(reordered, l.id)) {
        return { ...l, clippingMask: true };
      }
      return l.clippingMask ? { ...l, clippingMask: false } : l;
    });

    const nextLayers = sanitizeOrphanClippingMasks(reconciled);

    layersRef.current = nextLayers;
    setLayers(nextLayers);
    bboxFocusStickyRef.current = true;
    const primaryCloned = clonedTopIds[clonedTopIds.length - 1];
    setActiveLayerId(primaryCloned);
    setSelectedLayerIds(clonedTopIds);
    setActiveEditTarget('layer');
    setMaskViewMode('normal');
    pushHistory('Duplicar capa al arrastrar', nextLayers);
  };

  const handleAltDuplicateElements = useCallback(
    (elements: TransformedElement[]) => {
      const currentLayers = layersRef.current;
      const orderedLayerIds: string[] = [];
      for (const el of elements) {
        if (el.layerId && !orderedLayerIds.includes(el.layerId)) {
          orderedLayerIds.push(el.layerId);
        }
      }
      if (orderedLayerIds.length === 0) return null;

      const nextLayers = [...currentLayers];
      const layerIdMap: Record<string, string> = {};
      const vectorIdMap: Record<string, string> = {};
      const clonedLayerIds: string[] = [];
      let seq = 0;

      for (const lid of orderedLayerIds) {
        const src = currentLayers.find(l => l.id === lid);
        if (!src) continue;
        const { cloned, vectorIdMap: localVecMap } = cloneLayerWithSurfacesDetailed(
          src,
          `_drag${seq++}`
        );
        layerIdMap[src.id] = cloned.id;
        Object.assign(vectorIdMap, localVecMap);
        clonedLayerIds.push(cloned.id);
        const idx = nextLayers.findIndex(l => l.id === src.id);
        if (idx !== -1) {
          nextLayers.splice(idx + 1, 0, cloned);
        } else {
          nextLayers.push(cloned);
        }
      }

      if (clonedLayerIds.length === 0) return null;
      const sanitized = sanitizeOrphanClippingMasks(nextLayers);
      layersRef.current = sanitized;
      setLayers(sanitized);
      bboxFocusStickyRef.current = true;
      const primaryClonedId = clonedLayerIds[clonedLayerIds.length - 1];
      setActiveLayerId(primaryClonedId);
      setSelectedLayerIds(clonedLayerIds);
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
      const primaryLayer = sanitized.find(l => l.id === primaryClonedId);
      if (primaryLayer?.objects && primaryLayer.objects.length > 0) {
        const origPrimaryVecId = elements.find(e => e.layerId === orderedLayerIds[orderedLayerIds.length - 1] && e.type === 'vector')?.id;
        setSelectedVectorObjectId(
          (origPrimaryVecId && vectorIdMap[origPrimaryVecId]) || primaryLayer.objects[0].id
        );
      } else {
        setSelectedVectorObjectId(null);
      }

      return { nextLayers: sanitized, layerIdMap, vectorIdMap };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layersRef, setLayers, setActiveLayerId, setSelectedLayerIds, setActiveEditTarget, setMaskViewMode, setSelectedVectorObjectId]
  );

  const handleExtractLayersFromFolder = (layerIds: string[]) => {
    const currentLayers = layersRef.current;
    const inFolderIds = layerIds.filter(id =>
      Boolean(currentLayers.find(l => l.id === id)?.parentId)
    );
    if (inFolderIds.length === 0) return;
    const firstChild = currentLayers.find(l => l.id === inFolderIds[0]);
    const folderId = firstChild?.parentId;
    if (!folderId) return;
    const rawNext = reorderLayersBatch(currentLayers, inFolderIds, folderId, 'above');
    if (rawNext === currentLayers) return;
    const nextLayers = finalizeClippingAfterReorder(currentLayers, rawNext, new Set(inFolderIds));
    layersRef.current = nextLayers;
    setLayers(nextLayers);
    pushHistory(
      inFolderIds.length > 1
        ? `Extraer ${inFolderIds.length} capas de carpeta`
        : 'Extraer capa de carpeta',
      nextLayers
    );
  };

  const handleApplyCrop = () => {
    const cropX = Math.round(cropBox.x);
    const cropY = Math.round(cropBox.y);
    const cropW = Math.max(10, Math.round(cropBox.width));
    const cropH = Math.max(10, Math.round(cropBox.height));

    const nextDoc: DocumentSettings = {
      ...doc,
      width: cropW,
      height: cropH,
    };

    const nextLayers = layers.map(layer => {
      const origW = layer.width || doc.width;
      const origH = layer.height || doc.height;
      return {
        ...layer,
        x: layer.x - cropX,
        y: layer.y - cropY,
        width: origW,
        height: origH,
        mask: layer.mask
          ? {
              ...layer.mask,
              x: layer.mask.x - cropX,
              y: layer.mask.y - cropY,
            }
          : undefined,
        smartFiltersMask: layer.smartFiltersMask
          ? {
              ...layer.smartFiltersMask,
              x: layer.smartFiltersMask.x - cropX,
              y: layer.smartFiltersMask.y - cropY,
            }
          : undefined,
      };
    });

    setDoc(nextDoc);
    setLayers(nextLayers);
    setCropBox({
      x: 0,
      y: 0,
      width: cropW,
      height: cropH,
      aspectRatio: cropBox.aspectRatio,
    });
    if (mirror.enabled) {
      setMirror(m => ({
        ...m,
        axisX: Math.max(10, Math.min(cropW - 10, m.axisX - cropX)),
      }));
    }
    const resetSel = surfaceStore.create(SELECTION_SURFACE_ID, cropW, cropH, [255, 255, 255, 0]);
    const nextSelState = syncSelectionFromSurface(resetSel);
    setActiveTool('select');
    pushHistory(
      'Recortar Lienzo',
      nextLayers,
      nextDoc,
      undefined,
      createSelectionSnapshot(nextSelState)
    );
  };

  const handleCancelCrop = () => {
    setCropBox({
      x: 0,
      y: 0,
      width: doc.width,
      height: doc.height,
      aspectRatio: 'free',
    });
    setActiveTool('select');
  };

  const handleCommitRasterChange = useCallback(
    (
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
    ) => {
      const targetLayer = layersRef.current.find(l => l.id === layerId);
      const editedSurf = surfaceStore.get(payload.surfaceId);
      if (targetLayer && editedSurf) syncTechnicalStroke(targetLayer, editedSurf, payload.delta);
      const updatedLayers = layersRef.current.map(l =>
        l.id === layerId
          ? {
              ...l,
              type: l.type === 'empty' ? ('raster' as const) : l.type,
              ...(payload.layerRectUpdates
                ? {
                    x: payload.layerRectUpdates.x,
                    y: payload.layerRectUpdates.y,
                    width: payload.layerRectUpdates.width,
                    height: payload.layerRectUpdates.height,
                  }
                : {
                    width: l.width || docRef.current.width,
                    height: l.height || docRef.current.height,
                  }),
              surfaceId: payload.surfaceId,
              surfaceVersion: payload.surfaceVersion,
              surfaceWidth: editedSurf?.width ?? l.surfaceWidth,
              surfaceHeight: editedSurf?.height ?? l.surfaceHeight,
              thumbnailUrl: payload.thumbnailUrl,
              imageDataUrl: '',
              contentBounds: payload.bounds !== undefined ? payload.bounds : l.contentBounds,
              ...(l.technicalMapMeta
                ? {
                    technicalMapMeta: {
                      ...l.technicalMapMeta,
                      manuallyEdited: true,
                    },
                  }
                : {}),
            }
          : l
      );
      const nextLayers = technicalMapStore.trackRecomputed(payload.delta, () =>
        recomputeTechnicalDependencies(updatedLayers, [layerId])
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(payload.actionName, nextLayers, undefined, [payload.delta]);
    },
    [docRef, layersRef, pushHistory, recomputeTechnicalDependencies, setLayers]
  );

  const handleAddVectorObject = (layerId: string, obj: VectorObject) => {
    const targetLayer =
      layers.find(l => l.id === layerId) || layers.find(l => l.id === activeLayerId);

    let desiredType: Layer['type'] = 'vector';
    let desiredName = 'Trazado Vectorial';

    if (obj.type === 'text') {
      desiredType = 'text';
      desiredName =
        obj.text && obj.text.trim() ? `Texto: ${obj.text.trim().slice(0, 15)}` : 'Capa de Texto';
    } else if (obj.type === 'shape') {
      desiredType = 'shape';
      const shapeNames: Record<string, string> = {
        rect: 'Rectángulo',
        ellipse: 'Círculo',
        triangle: 'Triángulo',
        star: 'Estrella',
        polygon: 'Polígono',
        line: 'Línea',
      };
      desiredName = shapeNames[obj.shapeType || 'rect'] || 'Forma';
    }

    let resolvedObj = obj;
    if (obj.type === 'text') {
      const fitted = computeTextBoundingBox(obj, {
        constrainWidth: obj.textMode === 'box',
      });
      resolvedObj = {
        ...obj,
        x: fitted.x,
        width: fitted.width,
        height: fitted.height,
      };
    }

    if (targetLayer && targetLayer.type === 'empty') {
      const nextLayers = layers.map(l => {
        if (l.id === targetLayer.id) {
          return {
            ...l,
            name: desiredName,
            type: desiredType,
            objects: [resolvedObj],
          };
        }
        return l;
      });
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(targetLayer.id);
      setSelectedLayerIds([targetLayer.id]);
      setSelectedVectorObjectId(obj.id);
      pushHistory(`Crear ${desiredName}`, nextLayers);
      return;
    }

    const newLayer: Layer = {
      id: `layer_${desiredType}_${Date.now()}`,
      name: desiredName,
      type: desiredType,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: targetLayer?.parentId || null,
      x: 0,
      y: 0,
      objects: [resolvedObj],
    };

    const targetIdx = targetLayer ? layers.findIndex(l => l.id === targetLayer.id) : -1;
    const nextLayers =
      targetIdx !== -1
        ? [...layers.slice(0, targetIdx + 1), newLayer, ...layers.slice(targetIdx + 1)]
        : [...layers, newLayer];

    layersRef.current = nextLayers;
    setLayers(nextLayers);
    setActiveLayerId(newLayer.id);
    setSelectedLayerIds([newLayer.id]);
    setSelectedVectorObjectId(obj.id);
    pushHistory(`Nueva Capa: ${desiredName}`, nextLayers);
  };

  const handleUpdateVectorObject = (
    layerId: string,
    objId: string,
    updates: Partial<VectorObject>,
    actionName?: string | null
  ) => {
    let changed = false;
    let objType = 'Objeto';
    const nextLayers = layersRef.current.map(l => {
      if ((l.id === layerId || l.objects?.some(o => o.id === objId)) && l.objects) {
        return {
          ...l,
          objects: l.objects.map(o => {
            if (o.id === objId) {
              changed = true;
              objType = o.type === 'text' ? 'Texto' : o.shapeType || 'Forma';
              const merged = { ...o, ...updates };
              if (merged.type === 'text') {
                const typographyChanged =
                  updates.text !== undefined ||
                  updates.fontFamily !== undefined ||
                  updates.fontWeight !== undefined ||
                  updates.fontSize !== undefined ||
                  updates.lineHeight !== undefined ||
                  updates.letterSpacing !== undefined ||
                  updates.wordSpacing !== undefined ||
                  updates.textAlign !== undefined ||
                  updates.textMode !== undefined;
                const widthEditedAlone =
                  updates.width !== undefined &&
                  updates.height === undefined &&
                  !typographyChanged;
                if (widthEditedAlone) {
                  merged.textMode = 'box';
                  const fitted = computeTextBoundingBox(merged, { constrainWidth: true });
                  merged.width = fitted.width;
                  merged.height = fitted.height;
                } else if (typographyChanged) {
                  const fitted = computeTextBoundingBox(merged, {
                    constrainWidth: merged.textMode === 'box',
                  });
                  merged.x = fitted.x;
                  merged.width = fitted.width;
                  merged.height = fitted.height;
                }
              }
              return merged;
            }
            return o;
          }),
        };
      }
      return l;
    });

    if (!changed) return;
    layersRef.current = nextLayers;
    setLayers(nextLayers);

    if (actionName !== null) {
      const resolvedName =
        actionName ||
        (updates.rotation !== undefined
          ? `Rotar ${objType}`
          : updates.fill !== undefined || updates.stroke !== undefined
          ? `Color ${objType}`
          : updates.fontSize !== undefined
          ? `Tamaño de Fuente`
          : updates.text !== undefined
          ? `Editar Texto`
          : updates.x !== undefined || updates.y !== undefined
          ? `Mover ${objType}`
          : updates.width !== undefined || updates.height !== undefined
          ? `Redimensionar ${objType}`
          : `Modificar ${objType}`);
      pushHistory(resolvedName, nextLayers);
    }
  };

  const handleBatchUpdateElements = useCallback(
    (
      vectorUpdates: Array<{ layerId: string; objId: string; updates: Partial<VectorObject> }>,
      layerUpdates: Array<{ layerId: string; updates: Partial<Layer> }>,
      actionName?: string | null
    ) => {
      let next = [...layersRef.current];
      if (layerUpdates.length > 0) {
        const lMap = new Map(layerUpdates.map(u => [u.layerId, u.updates]));
        next = next.map(l => {
          const u = lMap.get(l.id);
          if (!u) return l;
          if (
            l.type === 'gradient' &&
            l.gradientData &&
            (u.x !== undefined || u.y !== undefined) &&
            u.gradientData === undefined
          ) {
            const dx = (u.x ?? l.x) - l.x;
            const dy = (u.y ?? l.y) - l.y;
            return {
              ...l,
              ...u,
              x: 0,
              y: 0,
              gradientData: offsetGradientData(l.gradientData, dx, dy),
            };
          }
          return { ...l, ...u };
        });
      }
      if (vectorUpdates.length > 0) {
        const vMap = new Map(vectorUpdates.map(u => [`${u.layerId}:::${u.objId}`, u.updates]));
        next = next.map(l => {
          if (!l.objects || l.objects.length === 0) return l;
          let changed = false;
          const newObjects = l.objects.map(obj => {
            const u = vMap.get(`${l.id}:::${obj.id}`) || vMap.get(`:::${obj.id}`);
            if (u) {
              changed = true;
              return { ...obj, ...u };
            }
            return obj;
          });
          return changed ? { ...l, objects: newObjects } : l;
        });
      }
      layersRef.current = next;
      setLayers(next);
      if (actionName) {
        pushHistory(actionName, next);
      }
    },
    [layersRef, pushHistory, setLayers]
  );

  const handleDeleteVectorObject = (layerId: string, objId: string) => {
    const nextLayers = layers.map(l => {
      if (l.id === layerId && l.objects) {
        return {
          ...l,
          objects: l.objects.filter(o => o.id !== objId),
        };
      }
      return l;
    });
    setLayers(nextLayers);
    setSelectedVectorObjectId(null);
    pushHistory('Eliminar Objeto Vectorial', nextLayers);
  };

  const handleFlipHorizontal = () => {
    const activeL = layers.find(l => l.id === activeLayerId);
    if (activeL?.type === 'gradient' && activeL.gradientData) {
      handleUpdateGradientLayer(
        activeL.id,
        transformGradientDataForDocumentOp(
          activeL.gradientData,
          docRef.current.width,
          docRef.current.height,
          'flip-h'
        ),
        { actionName: 'Voltear Degradado Horizontal' }
      );
      return;
    }
    if (selectedVectorObjectId) {
      const obj = activeL?.objects?.find(o => o.id === selectedVectorObjectId);
      if (obj) {
        handleUpdateVectorObject(
          activeLayerId,
          selectedVectorObjectId,
          { rotation: (obj.rotation + 180) % 360 },
          'Voltear Horizontal'
        );
      }
    }
  };

  const handleFlipVertical = () => {
    const activeL = layers.find(l => l.id === activeLayerId);
    if (activeL?.type === 'gradient' && activeL.gradientData) {
      handleUpdateGradientLayer(
        activeL.id,
        transformGradientDataForDocumentOp(
          activeL.gradientData,
          docRef.current.width,
          docRef.current.height,
          'flip-v'
        ),
        { actionName: 'Voltear Degradado Vertical' }
      );
      return;
    }
    if (selectedVectorObjectId) {
      const obj = activeL?.objects?.find(o => o.id === selectedVectorObjectId);
      if (obj) {
        handleUpdateVectorObject(
          activeLayerId,
          selectedVectorObjectId,
          { rotation: (obj.rotation + 90) % 360 },
          'Voltear Vertical'
        );
      }
    }
  };

  const handleGlobalColorChange = useCallback(
    (newColor: string, commit: boolean = true) => {
      setToolSettings(prev => ({
        ...prev,
        brushColor: newColor,
        shapeFill: newColor,
        textColor: newColor,
      }));
      setSampledColor(newColor);

      const currentLayers = layersRef.current;
      let objectFound = false;
      let modifiedTargetLabel: string | null = null;

      let nextLayers = currentLayers.map(l => {
        if (!l.objects) return l;
        const targetObj = l.objects.find(o => o.id === selectedVectorObjectId);
        if (!targetObj) return l;
        objectFound = true;
        modifiedTargetLabel = targetObj.type === 'text' ? 'Texto' : targetObj.shapeType || 'Objeto';
        return {
          ...l,
          objects: l.objects.map(o =>
            o.id === selectedVectorObjectId ? { ...o, fill: newColor } : o
          ),
        };
      });

      if (!objectFound) {
        const activeL = currentLayers.find(l => l.id === activeLayerId);
        if (activeL?.type === 'adjustment' && activeL.adjustmentData?.type === 'color-fill') {
          modifiedTargetLabel = activeL.name || 'Color uniforme';
          nextLayers = currentLayers.map(l =>
            l.id === activeLayerId
              ? {
                  ...l,
                  adjustmentData: {
                    type: 'color-fill' as const,
                    color: newColor,
                  },
                }
              : l
          );
        }
      }

      if (modifiedTargetLabel) {
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        if (commit) {
          pushHistory(`Cambiar Color (${modifiedTargetLabel})`, nextLayers);
        }
      }
    },
    [
      activeLayerId,
      layersRef,
      pushHistory,
      selectedVectorObjectId,
      setLayers,
      setSampledColor,
      setToolSettings,
    ]
  );

  return {
    bboxFocusStickyRef,
    resetSoloVisibility,
    handleSelectLayer,
    handleAddEmptyLayer,
    handleAddFolder,
    handleAddAdjustmentLayer,
    handleAddGradientLayer,
    handleUpdateGradientLayer,
    handleApplyGradientToTargetSurface,
    handleAddLayer,
    handleRasterizeLayer,
    handleConvertToSmartObject,
    handleUnpackSmartObject,
    handleOpenEditSmartObject,
    handleUpdateSmartObjectContent,
    handleDeleteLayer,
    handleDeleteSelectedLayers,
    handleDuplicateLayer,
    handleDuplicateSelectedLayers,
    handleDuplicateClippingSet,
    handleDuplicateSelectionOrLayer,
    handleGroupSelectedLayers,
    handleMergeLayers,
    handleMergeClippingGroup,
    handleToggleVisibility,
    handleToggleLock,
    handleUpdateLayer,
    handleSetLayerParent,
    handleMoveLayer,
    handleReorderLayers,
    handleDuplicateAndReorderLayers,
    handleAltDuplicateElements,
    handleExtractLayersFromFolder,
    handleApplyCrop,
    handleCancelCrop,
    handleCommitRasterChange,
    handleAddVectorObject,
    handleUpdateVectorObject,
    handleBatchUpdateElements,
    handleDeleteVectorObject,
    handleFlipHorizontal,
    handleFlipVertical,
    handleGlobalColorChange,
  };
}
