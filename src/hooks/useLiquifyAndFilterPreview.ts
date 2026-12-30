/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CreativeCanvasFilterData,
  CreativeFilterCanvasOverlayState,
} from '../components/canvas/CreativeFilterOverlay';
import type { ActiveLiquifySession } from '../components/canvas/LiquifyWorkspaceOverlay';
import type { MotionBlurCanvasState } from '../components/canvas/MotionBlurCenterOverlay';
import { buildOrUpdateLayerMaskFromSelection, getSelectionAlphaAt } from '../engine/selectionEngine';
import { surfaceStore } from '../engine/SurfaceStore';
import type { LiveLayerTransformOverride } from '../engine/WebGL2Compositor';
import { findBrightestDocPoint } from '../filters/creativeCpuFilters';
import {
  applyLiquifyBrushDab,
  clearLiquifyFreeze,
  cloneLiquifyField,
  decodeLiquifyFieldFromBase64,
  encodeLiquifyFieldToBase64,
  LiquifyToolMode,
  packLiquifyDisplacementToRgba,
  resetLiquifyDisplacement,
} from '../filters/liquifyField';
import { computeLiquifyGridDimensions, createDefaultFilterData } from '../filters/registry';
import type {
  GlassmorphismData,
  LensFlareData,
  LiquifyData,
  ProfessionalFilterData,
  ProfessionalFilterType,
} from '../filters/types';
import {
  applyTechnicalVisualPreviewToRgba,
  hasActiveTechnicalVisualPreview,
} from '../pbr';
import { ActiveModalState } from '../state/editorMachines';
import { isPixelAdjustmentType, type AdjustmentLayerData, type SmartFilterItem } from '../types/adjustments';
import { DocumentSettings, Layer, SelectionState } from '../types/editor';
import { createSmartFilterItem } from '../utils/smartFilterEngine';

interface UseLiquifyAndFilterPreviewParams {
  doc: DocumentSettings;
  layers: Layer[];
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  activeLayerObj?: Layer;
  activeModalType: ActiveModalState['type'];
  isAnyMaskEditing: boolean;
  selectedSmartFilterId: string | null;
  selectionStateRef: React.MutableRefObject<SelectionState>;
  getSelectionSurface: () => ReturnType<typeof surfaceStore.getOrCreate>;
  commitCurrentStateToHistory: (actionName: string) => void;
  handleAddSmartFilter: (
    layerId: string,
    filterType: ProfessionalFilterType,
    customData?: ProfessionalFilterData
  ) => void;
  handleUpdateSmartFilter: (
    layerId: string,
    filterId: string,
    updates: Partial<SmartFilterItem>,
    actionName?: string | null
  ) => void;
  handleUpdateSpecialEffectLayer: (
    layerId: string,
    nextData: LensFlareData | GlassmorphismData,
    actionName?: string | null
  ) => void;
  handleConfirmProfessionalFilter: (
    mode: 'linked-layer' | 'smart-object' | 'destructive' | 'special-layer',
    filterType: ProfessionalFilterType,
    layerId: string,
    customData: ProfessionalFilterData
  ) => Promise<void>;
}

export function useLiquifyAndFilterPreview({
  doc,
  layers,
  docRef,
  layersRef,
  activeLayerId,
  activeLayerObj,
  activeModalType,
  isAnyMaskEditing,
  selectedSmartFilterId,
  selectionStateRef,
  getSelectionSurface,
  commitCurrentStateToHistory,
  handleAddSmartFilter,
  handleUpdateSmartFilter,
  handleUpdateSpecialEffectLayer,
  handleConfirmProfessionalFilter,
}: UseLiquifyAndFilterPreviewParams) {
  const [smartFilterCompareOriginal, setSmartFilterCompareOriginal] = useState(false);
  const filterPreviewSeqRef = useRef(0);
  const [adjustmentPreview, setAdjustmentPreview] = useState<{
    layerId: string;
    filter: SmartFilterItem;
    seq: number;
  } | null>(null);
  const [previewMask, setPreviewMask] = useState<Layer['mask']>();

  const handleAdjustmentPreview = useCallback((layerId: string, data: AdjustmentLayerData | null) => {
    if (!data || !isPixelAdjustmentType(data.type)) {
      setAdjustmentPreview(null);
      return;
    }
    const filter = createSmartFilterItem(data.type, 'live_adjustment_preview', data);
    setAdjustmentPreview({ layerId, filter, seq: ++filterPreviewSeqRef.current });
  }, []);

  // Make one temporary grayscale mask per dialog, never per slider event.
  useEffect(() => {
    if (activeModalType !== 'raster-adj-confirm' || !selectionStateRef.current.hasSelection ||
        activeLayerObj?.smartFiltersMask) return;
    const { mask } = buildOrUpdateLayerMaskFromSelection(
      getSelectionSurface(), doc.width, doc.height, 'replace', surfaceStore
    );
    setPreviewMask(mask);
    return () => {
      if (mask.surfaceId) surfaceStore.delete(mask.surfaceId);
      setPreviewMask(undefined);
    };
  }, [activeModalType, activeLayerObj?.smartFiltersMask, doc.width, doc.height, getSelectionSurface, selectionStateRef]);

  const [filterModalPreview, setFilterModalPreview] = useState<{
    layerId: string;
    data: ProfessionalFilterData;
    previewEnabled: boolean;
    compareOriginal: boolean;
    seq: number;
    fromOverlay?: boolean;
  } | null>(null);
  const [liquifySession, setLiquifySession] = useState<ActiveLiquifySession | null>(null);
  const liquifySessionRef = useRef<ActiveLiquifySession | null>(null);
  liquifySessionRef.current = liquifySession;
  const liquifyPackedRgbaRef = useRef<Uint8Array | null>(null);
  const [techVisualPreview, setTechVisualPreview] = useState<{
    layerId: string;
    surfaceId: string;
    version: number;
  } | null>(null);

  useEffect(() => {
    if (activeModalType !== 'filter-confirm') {
      setFilterModalPreview(null);
    }
  }, [activeModalType]);

  useEffect(() => {
    setSmartFilterCompareOriginal(false);
  }, [activeLayerId, selectedSmartFilterId]);

  const handleStartLiquifySession = useCallback(
    (layer: Layer, existingFilter?: SmartFilterItem) => {
      if (layer.type === 'group' || layer.type === 'adjustment') return;
      const docW = docRef.current.width;
      const docH = docRef.current.height;
      const dims = computeLiquifyGridDimensions(docW, docH);
      const baseData: LiquifyData =
        existingFilter?.data.type === 'liquify'
          ? { ...existingFilter.data }
          : (createDefaultFilterData('liquify', { width: docW, height: docH }) as LiquifyData);

      const gridW = baseData.gridWidth || dims.gridWidth;
      const gridH = baseData.gridHeight || dims.gridHeight;
      const maxDisp = baseData.maxDisplacementPx || 256;
      const field = decodeLiquifyFieldFromBase64(
        gridW,
        gridH,
        maxDisp,
        baseData.encodedFieldBase64,
        baseData.encodedFreezeBase64
      );
      liquifyPackedRgbaRef.current = packLiquifyDisplacementToRgba(field);

      setLiquifySession({
        layerId: layer.id,
        layerName: layer.name,
        layerType: layer.type,
        filterId: existingFilter?.id,
        isSmartObject: layer.type === 'smart_object',
        data: {
          ...baseData,
          gridWidth: field.gridWidth,
          gridHeight: field.gridHeight,
          maxDisplacementPx: field.maxDisplacementPx,
        },
        field,
        fieldVersion: field.version,
        undoStack: [],
        activeTool: baseData.lastTool ?? 'push',
        brushSize: baseData.brushSize ?? 96,
        brushStrength: baseData.brushStrength ?? 55,
        brushHardness: baseData.brushHardness ?? 35,
        brushSpeed: baseData.brushSpeed ?? 65,
        showMeshGrid: true,
        compareOriginal: false,
      });
    },
    [docRef]
  );

  const handleFilterModalPreviewChange = useCallback(
    (
      layerId: string,
      data: ProfessionalFilterData | null,
      previewEnabled: boolean,
      compareOriginal: boolean
    ) => {
      if (!data) {
        setFilterModalPreview(null);
        return;
      }
      filterPreviewSeqRef.current += 1;
      setFilterModalPreview({
        layerId,
        data,
        previewEnabled,
        compareOriginal,
        seq: filterPreviewSeqRef.current,
      });
    },
    []
  );

  useEffect(() => {
    const meta = activeLayerObj?.technicalMapMeta;
    if (
      !activeLayerObj ||
      !meta ||
      !activeLayerObj.surfaceId ||
      activeModalType === 'filter-confirm' ||
      Boolean(liquifySession) ||
      !hasActiveTechnicalVisualPreview(meta.filterData)
    ) {
      setTechVisualPreview(null);
      return;
    }

    const bakedSurf = surfaceStore.get(activeLayerObj.surfaceId);
    if (!bakedSurf) {
      setTechVisualPreview(null);
      return;
    }

    const previewRgba = applyTechnicalVisualPreviewToRgba(
      bakedSurf.readFullRgba(),
      bakedSurf.width,
      bakedSurf.height,
      meta.filterData
    );
    if (!previewRgba) {
      setTechVisualPreview(null);
      return;
    }

    const previewSurfId = `surf_preview_tech_${activeLayerObj.id}`;
    const existing = surfaceStore.get(previewSurfId);
    if (existing && (existing.width !== bakedSurf.width || existing.height !== bakedSurf.height)) {
      surfaceStore.delete(previewSurfId);
    }
    const targetSurf =
      surfaceStore.get(previewSurfId) ||
      surfaceStore.create(previewSurfId, bakedSurf.width, bakedSurf.height, [0, 0, 0, 0], 4);
    targetSurf.loadFromFullRgba(previewRgba);

    setTechVisualPreview(prev => ({
      layerId: activeLayerObj.id,
      surfaceId: previewSurfId,
      version: (prev?.version ?? 0) + 1,
    }));
  }, [activeLayerObj, activeModalType, liquifySession]);

  const handleOpenLiquifyWorkspaceFromPanel = useCallback(
    (layerId: string, filterId: string) => {
      const target = layersRef.current.find(l => l.id === layerId);
      if (!target) return;
      const sf = target.smartFilters?.find(f => f.id === filterId);
      handleStartLiquifySession(target, sf);
    },
    [handleStartLiquifySession, layersRef]
  );

  const handleLiquifyStrokeStart = useCallback(() => {
    setLiquifySession(prev => {
      if (!prev) return null;
      const cloned = cloneLiquifyField(prev.field);
      const nextStack = [
        ...prev.undoStack.slice(-24),
        { dx: cloned.dx, dy: cloned.dy, freeze: cloned.freeze },
      ];
      return { ...prev, undoStack: nextStack };
    });
  }, []);

  const handleLiquifyDab = useCallback(
    (docX: number, docY: number, prevDocX: number, prevDocY: number) => {
      const s = liquifySessionRef.current;
      if (!s) return;
      const selSurf =
        !s.isSmartObject && selectionStateRef.current.hasSelection ? getSelectionSurface() : null;
      const sampleSelection01 = selSurf
        ? (x: number, y: number) => getSelectionAlphaAt(selSurf, Math.round(x), Math.round(y)) / 255
        : undefined;

      const changed = applyLiquifyBrushDab(s.field, {
        tool: s.activeTool,
        docX,
        docY,
        deltaX: docX - prevDocX,
        deltaY: docY - prevDocY,
        docWidth: docRef.current.width,
        docHeight: docRef.current.height,
        brushSizePx: s.brushSize,
        strength01: s.brushStrength / 100,
        hardness01: s.brushHardness / 100,
        speed01: s.brushSpeed / 100,
        sampleSelection01,
      });

      if (changed) {
        liquifyPackedRgbaRef.current = packLiquifyDisplacementToRgba(s.field);
        setLiquifySession(prev => (prev ? { ...prev, fieldVersion: s.field.version } : null));
      }
      return changed;
    },
    [docRef, getSelectionSurface, selectionStateRef]
  );

  const handleLiquifyStrokeEnd = useCallback(() => {}, []);

  const handleLiquifyChangeTool = useCallback((tool: LiquifyToolMode) => {
    setLiquifySession(prev => (prev ? { ...prev, activeTool: tool } : null));
  }, []);

  const handleLiquifyUpdateBrush = useCallback(
    (
      updates: Partial<{
        brushSize: number;
        brushStrength: number;
        brushHardness: number;
        brushSpeed: number;
      }>
    ) => {
      setLiquifySession(prev => (prev ? { ...prev, ...updates } : null));
    },
    []
  );

  const handleLiquifyUpdateData = useCallback((updates: Partial<LiquifyData>) => {
    setLiquifySession(prev =>
      prev ? { ...prev, data: { ...prev.data, ...updates } } : null
    );
  }, []);

  const handleLiquifyToggleMeshGrid = useCallback(() => {
    setLiquifySession(prev => (prev ? { ...prev, showMeshGrid: !prev.showMeshGrid } : null));
  }, []);

  const handleLiquifyToggleCompare = useCallback((val?: boolean) => {
    setLiquifySession(prev =>
      prev ? { ...prev, compareOriginal: val ?? !prev.compareOriginal } : null
    );
  }, []);

  const handleLiquifyUndoStroke = useCallback(() => {
    setLiquifySession(prev => {
      if (!prev || prev.undoStack.length === 0) return prev;
      const last = prev.undoStack[prev.undoStack.length - 1];
      prev.field.dx.set(last.dx);
      prev.field.dy.set(last.dy);
      prev.field.freeze.set(last.freeze);
      prev.field.version += 1;
      liquifyPackedRgbaRef.current = packLiquifyDisplacementToRgba(prev.field);
      return {
        ...prev,
        fieldVersion: prev.field.version,
        undoStack: prev.undoStack.slice(0, -1),
      };
    });
  }, []);

  const handleLiquifyResetDistortion = useCallback(() => {
    setLiquifySession(prev => {
      if (!prev) return null;
      const cloned = cloneLiquifyField(prev.field);
      resetLiquifyDisplacement(prev.field);
      liquifyPackedRgbaRef.current = packLiquifyDisplacementToRgba(prev.field);
      return {
        ...prev,
        fieldVersion: prev.field.version,
        undoStack: [
          ...prev.undoStack.slice(-24),
          { dx: cloned.dx, dy: cloned.dy, freeze: cloned.freeze },
        ],
      };
    });
  }, []);

  const handleLiquifyClearFreeze = useCallback(() => {
    setLiquifySession(prev => {
      if (!prev) return null;
      const cloned = cloneLiquifyField(prev.field);
      clearLiquifyFreeze(prev.field);
      return {
        ...prev,
        fieldVersion: prev.field.version,
        undoStack: [
          ...prev.undoStack.slice(-24),
          { dx: cloned.dx, dy: cloned.dy, freeze: cloned.freeze },
        ],
      };
    });
  }, []);

  const handleLiquifyCancel = useCallback(() => {
    liquifyPackedRgbaRef.current = null;
    setLiquifySession(null);
  }, []);

  const handleLiquifyApply = useCallback(
    async (mode: 'smart-object' | 'destructive') => {
      const s = liquifySessionRef.current;
      if (!s) return;
      const { encodedFieldBase64, encodedFreezeBase64 } = encodeLiquifyFieldToBase64(s.field);
      const finalData: LiquifyData = {
        ...s.data,
        gridWidth: s.field.gridWidth,
        gridHeight: s.field.gridHeight,
        maxDisplacementPx: s.field.maxDisplacementPx,
        encodedFieldBase64,
        encodedFreezeBase64,
        lastTool: s.activeTool,
        brushSize: s.brushSize,
        brushStrength: s.brushStrength,
        brushHardness: s.brushHardness,
        brushSpeed: s.brushSpeed,
      };
      liquifyPackedRgbaRef.current = null;
      setLiquifySession(null);

      if (s.filterId && s.isSmartObject) {
        handleUpdateSmartFilter(s.layerId, s.filterId, { data: finalData }, 'Editar Licuar');
      } else if (s.isSmartObject) {
        handleAddSmartFilter(s.layerId, 'liquify', finalData);
      } else {
        await handleConfirmProfessionalFilter(mode, 'liquify', s.layerId, finalData);
      }
    },
    [handleAddSmartFilter, handleConfirmProfessionalFilter, handleUpdateSmartFilter]
  );

  const { externalLayerOverrides, externalLayerOverridesVersion } = React.useMemo(() => {
    const map = new Map<string, LiveLayerTransformOverride>();
    let ver = 0;

    if (liquifySession) {
      ver =
        liquifySession.fieldVersion * 1000 +
        Math.round(liquifySession.data.meshIntensity) +
        (liquifySession.compareOriginal ? 1 : 0);
      const targetLayer = layers.find(l => l.id === liquifySession.layerId);
      const existingFilters = targetLayer?.smartFilters || [];

      if (liquifySession.compareOriginal) {
        if (liquifySession.filterId) {
          map.set(liquifySession.layerId, {
            smartFiltersOverride: existingFilters.map(f =>
              f.id === liquifySession.filterId ? { ...f, enabled: false } : f
            ),
          });
        }
      } else {
        const liveFilter = createSmartFilterItem(
          'liquify',
          liquifySession.filterId || 'live_liquify_preview',
          liquifySession.data,
          { width: doc.width, height: doc.height }
        );
        const smartFiltersOverride = liquifySession.filterId
          ? existingFilters.map(f =>
              f.id === liquifySession.filterId
                ? { ...f, enabled: true, data: liquifySession.data }
                : f
            )
          : [...existingFilters, liveFilter];
        const packed =
          liquifyPackedRgbaRef.current || packLiquifyDisplacementToRgba(liquifySession.field);
        map.set(liquifySession.layerId, {
          smartFiltersOverride,
          liveLiquifyField: {
            width: liquifySession.field.gridWidth,
            height: liquifySession.field.gridHeight,
            rgba: packed,
            version: liquifySession.fieldVersion,
            maxDisplacementPx: liquifySession.field.maxDisplacementPx,
            meshIntensity: liquifySession.data.meshIntensity,
            edgeMode: liquifySession.data.edgeMode,
          },
        });
      }
    } else if (activeModalType === 'raster-adj-confirm' && adjustmentPreview) {
      const { layerId, filter, seq } = adjustmentPreview;
      const target = layers.find(layer => layer.id === layerId);
      map.set(layerId, {
        smartFiltersOverride: [...(target?.smartFilters ?? []), filter],
        filterMask: previewMask,
      });
      ver = 100 + seq;
    } else if (
      activeModalType === 'filter-confirm' &&
      filterModalPreview &&
      filterModalPreview.previewEnabled &&
      !filterModalPreview.compareOriginal
    ) {
      const targetLayer = layers.find(l => l.id === filterModalPreview.layerId);
      const existingFilters = targetLayer?.smartFilters || [];
      const previewFilter = createSmartFilterItem(
        filterModalPreview.data.type,
        'live_filter_modal_preview',
        filterModalPreview.data,
        { width: doc.width, height: doc.height }
      );
      map.set(filterModalPreview.layerId, {
        smartFiltersOverride: [...existingFilters, previewFilter],
      });
      ver = 100 + filterModalPreview.seq;
    } else if (
      smartFilterCompareOriginal &&
      activeLayerObj?.type === 'smart_object' &&
      selectedSmartFilterId &&
      activeLayerObj.smartFilters?.some(f => f.id === selectedSmartFilterId)
    ) {
      map.set(activeLayerObj.id, {
        smartFiltersOverride: activeLayerObj.smartFilters.map(f =>
          f.id === selectedSmartFilterId ? { ...f, enabled: false } : f
        ),
      });
      ver = 2;
    } else if (techVisualPreview && surfaceStore.has(techVisualPreview.surfaceId)) {
      map.set(techVisualPreview.layerId, {
        surfaceId: techVisualPreview.surfaceId,
      });
      ver = 10000 + techVisualPreview.version;
    }

    return {
      externalLayerOverrides: map.size > 0 ? map : undefined,
      externalLayerOverridesVersion: ver,
    };
  }, [
    activeLayerObj,
    activeModalType,
    adjustmentPreview,
    previewMask,
    doc.height,
    doc.width,
    filterModalPreview,
    layers,
    liquifySession,
    selectedSmartFilterId,
    smartFilterCompareOriginal,
    techVisualPreview,
  ]);

  const activeMotionBlurOverlay = React.useMemo<MotionBlurCanvasState | null>(() => {
    if (liquifySession) return null;
    if (activeModalType === 'filter-confirm' && filterModalPreview?.data.type === 'motion-blur') {
      return {
        data: filterModalPreview.data,
        onChangeCenter: (centerX: number, centerY: number) => {
          setFilterModalPreview(prev =>
            prev && prev.data.type === 'motion-blur'
              ? { ...prev, data: { ...prev.data, centerX, centerY } }
              : prev
          );
        },
      };
    }

    if (
      activeModalType === 'none' &&
      !isAnyMaskEditing &&
      activeLayerObj?.type === 'smart_object' &&
      selectedSmartFilterId
    ) {
      const sf = activeLayerObj.smartFilters?.find(f => f.id === selectedSmartFilterId);
      if (sf && sf.enabled !== false && sf.data.type === 'motion-blur') {
        const mbData = sf.data;
        const targetLayerId = activeLayerObj.id;
        const targetFilterId = sf.id;
        return {
          data: mbData,
          onChangeCenter: (centerX: number, centerY: number) => {
            handleUpdateSmartFilter(
              targetLayerId,
              targetFilterId,
              { data: { ...mbData, centerX, centerY } },
              null
            );
          },
          onCommitCenter: () => {
            commitCurrentStateToHistory('Mover centro de Desenfoque de movimiento');
          },
        };
      }
    }
    return null;
  }, [
    activeLayerObj,
    activeModalType,
    commitCurrentStateToHistory,
    filterModalPreview,
    handleUpdateSmartFilter,
    isAnyMaskEditing,
    liquifySession,
    selectedSmartFilterId,
  ]);

  const handleLocateBrightestFlare = useCallback(
    (targetLayerId?: string): { centerX: number; centerY: number } | null => {
      const currentLayers = layersRef.current;
      const target = targetLayerId
        ? currentLayers.find(l => l.id === targetLayerId)
        : activeLayerObj;

      const scanLayerSurface = (l: Layer) => {
        if (!l.surfaceId) return null;
        const surf = surfaceStore.get(l.surfaceId);
        if (!surf) return null;
        return findBrightestDocPoint(surf.readFullRgba(), surf.width, surf.height, {
          docWidth: doc.width,
          docHeight: doc.height,
          offsetX: l.x || 0,
          offsetY: l.y || 0,
          scaleX: (l.width || surf.width) / Math.max(1, surf.width),
          scaleY: (l.height || surf.height) / Math.max(1, surf.height),
        });
      };

      if (target && !target.specialEffectMeta) {
        const direct = scanLayerSurface(target);
        if (direct) return direct;
      }

      for (let i = currentLayers.length - 1; i >= 0; i--) {
        const candidate = currentLayers[i];
        if (!candidate.visible || candidate.specialEffectMeta) continue;
        const found = scanLayerSurface(candidate);
        if (found) return found;
      }
      return { centerX: 0.35, centerY: 0.3 };
    },
    [activeLayerObj, doc.height, doc.width, layersRef]
  );

  const activeCreativeOverlay = React.useMemo<CreativeFilterCanvasOverlayState | null>(() => {
    if (liquifySession) return null;
    const isHandleFilter = (d: ProfessionalFilterData): d is CreativeCanvasFilterData =>
      d.type === 'lens-flare' ||
      d.type === 'vignette' ||
      d.type === 'field-blur' ||
      d.type === 'tilt-shift' ||
      d.type === 'chromatic-aberration' ||
      d.type === 'prism-dispersion';

    if (
      activeModalType === 'filter-confirm' &&
      filterModalPreview &&
      isHandleFilter(filterModalPreview.data)
    ) {
      return {
        data: filterModalPreview.data,
        onPatchData: partial => {
          setFilterModalPreview(prev => {
            if (!prev || !isHandleFilter(prev.data)) return prev;
            filterPreviewSeqRef.current += 1;
            return {
              ...prev,
              data: { ...prev.data, ...partial } as ProfessionalFilterData,
              fromOverlay: true,
              seq: filterPreviewSeqRef.current,
            };
          });
        },
      };
    }

    if (activeModalType === 'none' && !isAnyMaskEditing && activeLayerObj) {
      if (
        activeLayerObj.specialEffectMeta?.kind === 'lens-flare' &&
        !selectedSmartFilterId
      ) {
        const lfData = activeLayerObj.specialEffectMeta.data;
        const targetLayerId = activeLayerObj.id;
        return {
          data: lfData,
          onPatchData: partial => {
            handleUpdateSpecialEffectLayer(
              targetLayerId,
              { ...lfData, ...partial } as typeof lfData,
              null
            );
          },
          onCommit: () => {
            commitCurrentStateToHistory('Mover origen de Lens Flare');
          },
        };
      }

      if (activeLayerObj.type === 'smart_object' && selectedSmartFilterId) {
        const sf = activeLayerObj.smartFilters?.find(f => f.id === selectedSmartFilterId);
        if (sf && sf.enabled !== false && isHandleFilter(sf.data as ProfessionalFilterData)) {
          const sfData = sf.data as CreativeCanvasFilterData;
          const targetLayerId = activeLayerObj.id;
          const targetFilterId = sf.id;
          return {
            data: sfData,
            onPatchData: partial => {
              handleUpdateSmartFilter(
                targetLayerId,
                targetFilterId,
                { data: { ...sfData, ...partial } as ProfessionalFilterData },
                null
              );
            },
            onCommit: () => {
              commitCurrentStateToHistory(`Ajustar centro de ${sf.name}`);
            },
          };
        }
      }
    }

    return null;
  }, [
    activeLayerObj,
    activeModalType,
    commitCurrentStateToHistory,
    filterModalPreview,
    handleUpdateSmartFilter,
    handleUpdateSpecialEffectLayer,
    isAnyMaskEditing,
    liquifySession,
    selectedSmartFilterId,
  ]);

  return {
    smartFilterCompareOriginal,
    setSmartFilterCompareOriginal,
    filterModalPreview,
    setFilterModalPreview,
    liquifySession,
    techVisualPreview,
    externalLayerOverrides,
    externalLayerOverridesVersion,
    activeMotionBlurOverlay,
    activeCreativeOverlay,
    handleStartLiquifySession,
    handleAdjustmentPreview,
    previewMask,
    handleFilterModalPreviewChange,
    handleOpenLiquifyWorkspaceFromPanel,
    handleLiquifyStrokeStart,
    handleLiquifyDab,
    handleLiquifyStrokeEnd,
    handleLiquifyChangeTool,
    handleLiquifyUpdateBrush,
    handleLiquifyUpdateData,
    handleLiquifyToggleMeshGrid,
    handleLiquifyToggleCompare,
    handleLiquifyUndoStroke,
    handleLiquifyResetDistortion,
    handleLiquifyClearFreeze,
    handleLiquifyCancel,
    handleLiquifyApply,
    handleLocateBrightestFlare,
  };
}
