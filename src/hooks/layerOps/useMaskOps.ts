/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useState } from 'react';
import {
  DocumentSettings,
  FreeTransformState,
  Layer,
  LayerMask,
  MaskSelectionConflictAction,
  SelectionState,
  SerializedSelectionSnapshot,
} from '../../types/editor';
import {
  ActiveModalState,
  LayerEditTarget,
  MaskViewMode,
  canLayerHaveMask,
} from '../../state/editorMachines';
import { surfaceStore } from '../../engine/SurfaceStore';
import { TiledSurface, TileSurfaceDelta } from '../../engine/TiledSurface';
import { renderDocumentToSurfaceSmart } from '../../engine/gpuExporter';
import {
  canPerformOperationWithCapabilities,
  RendererCapabilities,
} from '../../engine/rendererCapabilities';
import { imageWorkerClient } from '../../engine/workerClient';
import { buildOrUpdateLayerMaskFromSelection } from '../../engine/selectionEngine';
import { createWhiteLayerMask, hexToGrayscaleHex, invertMaskDataUrl } from '../../utils/maskEngine';
import { sanitizeOrphanClippingMasks } from '../../utils/clippingMasks';

export interface UseMaskOpsParams {
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  activeEditTarget: LayerEditTarget;
  activeModal: ActiveModalState;
  rendererCapabilities: RendererCapabilities;
  selectionStateRef: React.MutableRefObject<SelectionState>;
  getSelectionSurface: () => TiledSurface;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setSelectedSmartFilterId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveEditTarget: React.Dispatch<React.SetStateAction<LayerEditTarget>>;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
  setProjectStatusError: React.Dispatch<React.SetStateAction<string | null>>;
  openModal: (modal: Exclude<ActiveModalState, { type: 'none' }>) => void;
  closeModal: () => void;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

export function useMaskOps({
  docRef,
  layersRef,
  activeLayerId,
  activeEditTarget,
  activeModal,
  rendererCapabilities,
  selectionStateRef,
  getSelectionSurface,
  setLayers,
  setActiveLayerId,
  setSelectedLayerIds,
  setSelectedVectorObjectId,
  setSelectedSmartFilterId,
  setActiveEditTarget,
  setMaskViewMode,
  setFreeTransform,
  setProjectStatusError,
  openModal,
  closeModal,
  pushHistory,
}: UseMaskOpsParams) {
  const [maskForegroundColor, setMaskForegroundColor] = useState<string>('#000000');
  const [maskBackgroundColor, setMaskBackgroundColor] = useState<string>('#ffffff');
  const [copiedMask, setCopiedMask] = useState<LayerMask | null>(null);

  const handleMaskForegroundColorChange = useCallback((color: string) => {
    setMaskForegroundColor(hexToGrayscaleHex(color));
  }, []);

  const handleMaskBackgroundColorChange = useCallback((color: string) => {
    setMaskBackgroundColor(hexToGrayscaleHex(color));
  }, []);

  const handleSwapMaskColors = useCallback(() => {
    setMaskForegroundColor(prevFg => {
      const prevBg = maskBackgroundColor;
      setMaskBackgroundColor(prevFg);
      return prevBg;
    });
  }, [maskBackgroundColor]);

  const handleResetMaskColors = useCallback(() => {
    setMaskForegroundColor('#000000');
    setMaskBackgroundColor('#ffffff');
  }, []);

  const handleAddLayerMask = useCallback(
    (layerId?: string) => {
      const capCheck = canPerformOperationWithCapabilities('add-mask', rendererCapabilities);
      if (!capCheck.allowed) {
        setProjectStatusError(capCheck.reason || 'Las máscaras de capa requieren WebGL 2.');
        return;
      }
      const targetId = layerId || activeLayerId;
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === targetId);
      if (!target || !canLayerHaveMask(target)) return;

      if (selectionStateRef.current.hasSelection) {
        if (target.mask) {
          openModal({
            type: 'mask-selection-confirm',
            layerId: target.id,
            layerName: target.name,
          });
          return;
        }
        const { mask } = buildOrUpdateLayerMaskFromSelection(
          getSelectionSurface(),
          docRef.current.width,
          docRef.current.height,
          'replace',
          surfaceStore
        );
        const nextLayers = currentLayers.map(l => (l.id === target.id ? { ...l, mask } : l));
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        setActiveLayerId(target.id);
        setSelectedLayerIds([target.id]);
        setActiveEditTarget('mask');
        setMaskViewMode('normal');
        pushHistory(`Crear Máscara desde Selección (${target.name})`, nextLayers);
        return;
      }

      if (target.mask) {
        setActiveLayerId(target.id);
        setSelectedLayerIds([target.id]);
        setActiveEditTarget('mask');
        return;
      }

      const newMask = createWhiteLayerMask(docRef.current.width, docRef.current.height);
      const nextLayers = currentLayers.map(l =>
        l.id === target.id ? { ...l, mask: newMask } : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(target.id);
      setSelectedLayerIds([target.id]);
      setActiveEditTarget('mask');
      setMaskViewMode('normal');
      pushHistory(`Añadir Máscara (${target.name})`, nextLayers);
    },
    [
      activeLayerId,
      docRef,
      getSelectionSurface,
      layersRef,
      openModal,
      pushHistory,
      rendererCapabilities,
      selectionStateRef,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setProjectStatusError,
      setSelectedLayerIds,
    ]
  );

  const handleConfirmMaskSelectionConflict = useCallback(
    (action: MaskSelectionConflictAction) => {
      if (activeModal.type !== 'mask-selection-confirm') return;
      const { layerId } = activeModal;
      closeModal();

      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target) return;

      const { mask, delta } = buildOrUpdateLayerMaskFromSelection(
        getSelectionSurface(),
        docRef.current.width,
        docRef.current.height,
        action,
        surfaceStore,
        target.mask
      );
      const nextLayers = currentLayers.map(l => (l.id === target.id ? { ...l, mask } : l));
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(target.id);
      setSelectedLayerIds([target.id]);
      setActiveEditTarget('mask');
      setMaskViewMode('normal');
      const actionLabel =
        action === 'replace'
          ? `Reemplazar Máscara desde Selección (${target.name})`
          : action === 'add'
          ? `Añadir Selección a Máscara (${target.name})`
          : `Restar Selección de Máscara (${target.name})`;
      pushHistory(actionLabel, nextLayers, undefined, delta ? [delta] : undefined);
    },
    [
      activeModal,
      closeModal,
      docRef,
      getSelectionSurface,
      layersRef,
      pushHistory,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setSelectedLayerIds,
    ]
  );

  const handleUpdateLayerMask = useCallback(
    (layerId: string, updates: Partial<LayerMask>, actionName?: string | null) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target || !target.mask) return;

      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.mask
          ? {
              ...l,
              mask: {
                ...l.mask,
                ...updates,
              },
            }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);

      if (actionName !== null) {
        const resolved =
          actionName ||
          (updates.density !== undefined
            ? `Densidad de Máscara (${target.name})`
            : updates.feather !== undefined
            ? `Desvanecimiento de Máscara (${target.name})`
            : updates.expandContract !== undefined
            ? `Expandir/Contraer Máscara (${target.name})`
            : updates.smooth !== undefined
            ? `Redondear/Suavizar Máscara (${target.name})`
            : `Modificar Máscara (${target.name})`);
        pushHistory(resolved, nextLayers);
      }
    },
    [layersRef, pushHistory, setLayers]
  );

  const handleCommitMaskChange = useCallback(
    (
      layerId: string,
      payload: {
        surfaceId: string;
        surfaceVersion: number;
        thumbnailUrl: string;
        delta: TileSurfaceDelta;
        maskRectUpdates?: { x: number; y: number; width: number; height: number };
        actionName: string;
      }
    ) => {
      const currentLayers = layersRef.current;
      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.mask
          ? {
              ...l,
              mask: {
                ...l.mask,
                ...(payload.maskRectUpdates
                  ? {
                      x: payload.maskRectUpdates.x,
                      y: payload.maskRectUpdates.y,
                      width: payload.maskRectUpdates.width,
                      height: payload.maskRectUpdates.height,
                    }
                  : {}),
                surfaceId: payload.surfaceId,
                surfaceVersion: payload.surfaceVersion,
                thumbnailUrl: payload.thumbnailUrl,
                imageDataUrl: '',
              },
            }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(payload.actionName, nextLayers, undefined, [payload.delta]);
    },
    [layersRef, pushHistory, setLayers]
  );

  const handleToggleMaskLink = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.mask) return;
      const nextLinked = !target.mask.linked;
      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.mask ? { ...l, mask: { ...l.mask, linked: nextLinked } } : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      if (nextLinked) {
        setFreeTransform(prev =>
          prev?.targetType === 'mask' && prev.targetId === layerId ? null : prev
        );
      }
      pushHistory(
        nextLinked ? `Enlazar Máscara (${target.name})` : `Desenlazar Máscara (${target.name})`,
        nextLayers
      );
    },
    [layersRef, pushHistory, setFreeTransform, setLayers]
  );

  const handleToggleMaskEnabled = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.mask) return;
      const nextEnabled = !target.mask.enabled;
      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.mask ? { ...l, mask: { ...l.mask, enabled: nextEnabled } } : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(
        nextEnabled ? `Activar Máscara (${target.name})` : `Desactivar Máscara (${target.name})`,
        nextLayers
      );
    },
    [layersRef, pushHistory, setLayers]
  );

  const handleInvertLayerMask = useCallback(
    async (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.mask) return;
      const m = target.mask;
      const mw = Math.max(1, Math.round(m.width || docRef.current.width));
      const mh = Math.max(1, Math.round(m.height || docRef.current.height));
      const surf = m.surfaceId ? surfaceStore.get(m.surfaceId) : undefined;
      if (surf) {
        const delta = surf.invertGrayscaleWithDelta();
        const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
        const nextBg: 0 | 255 = (m.backgroundValue ?? 255) === 255 ? 0 : 255;
        const nextLayers = layersRef.current.map(l =>
          l.id === layerId && l.mask
            ? {
                ...l,
                mask: {
                  ...l.mask,
                  surfaceVersion: surf.version,
                  thumbnailUrl: thumb,
                  imageDataUrl: '',
                  backgroundValue: nextBg,
                },
              }
            : l
        );
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        pushHistory(`Invertir Máscara (${target.name})`, nextLayers, undefined, [delta]);
        return;
      }

      const invertedUrl = await invertMaskDataUrl(m.imageDataUrl);
      const nextSurfId = `surf_${m.id}`;
      const rgba = await imageWorkerClient.decodeDataUrlToRgba(invertedUrl, mw, mh);
      const nextBg: 0 | 255 = (m.backgroundValue ?? 255) === 255 ? 0 : 255;
      const newSurf = surfaceStore.create(nextSurfId, mw, mh, [nextBg, nextBg, nextBg, 255], 1);
      newSurf.loadFromFullRgba(rgba);
      const latestLayers = layersRef.current;
      const nextLayers = latestLayers.map(l =>
        l.id === layerId && l.mask
          ? {
              ...l,
              mask: {
                ...l.mask,
                surfaceId: nextSurfId,
                surfaceVersion: newSurf.version,
                thumbnailUrl: surfaceStore.renderThumbnailDataUrl(nextSurfId),
                imageDataUrl: '',
                backgroundValue: nextBg,
              },
            }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(`Invertir Máscara (${target.name})`, nextLayers);
    },
    [docRef, layersRef, pushHistory, setLayers]
  );

  const handleResetLayerMask = useCallback(
    (layerId: string, value: 0 | 255) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.mask) return;
      const w = Math.max(1, Math.round(target.mask.width || docRef.current.width));
      const h = Math.max(1, Math.round(target.mask.height || docRef.current.height));
      const surfId = target.mask.surfaceId || `surf_${target.mask.id}`;
      const surf =
        surfaceStore.get(surfId) || surfaceStore.create(surfId, w, h, [255, 255, 255, 255], 1);
      const delta = surf.fillSolidWithDelta([value, value, value, 255]);
      const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.mask
          ? {
              ...l,
              mask: {
                ...l.mask,
                surfaceId: surf.id,
                surfaceVersion: surf.version,
                thumbnailUrl: thumb,
                imageDataUrl: '',
                backgroundValue: value,
              },
            }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(
        value === 255
          ? `Restablecer Máscara a Blanco (${target.name})`
          : `Llenar Máscara en Negro (${target.name})`,
        nextLayers,
        undefined,
        [delta]
      );
    },
    [docRef, layersRef, pushHistory, setLayers]
  );

  const handleDeleteLayerMask = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.mask) return;
      const nextLayers = currentLayers.map(l => {
        if (l.id !== layerId) return l;
        const { mask: _removed, ...rest } = l;
        return rest as Layer;
      });
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      if (activeLayerId === layerId) {
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
      }
      setFreeTransform(prev =>
        prev?.targetType === 'mask' && prev.targetId === layerId ? null : prev
      );
      pushHistory(`Eliminar Máscara (${target.name})`, nextLayers);
    },
    [
      activeLayerId,
      layersRef,
      pushHistory,
      setActiveEditTarget,
      setFreeTransform,
      setLayers,
      setMaskViewMode,
    ]
  );

  const handleRequestApplyMask = useCallback(
    (layerId: string) => {
      const target = layersRef.current.find(l => l.id === layerId);
      if (!target?.mask) return;
      openModal({ type: 'apply-mask-confirm', layerId: target.id, layerName: target.name });
    },
    [layersRef, openModal]
  );

  const handleConfirmApplyMask = useCallback(async () => {
    if (activeModal.type !== 'apply-mask-confirm') return;
    const { layerId } = activeModal;
    closeModal();

    const currentLayers = layersRef.current;
    const target = currentLayers.find(l => l.id === layerId);
    if (!target?.mask) return;

    const currentDoc = docRef.current;
    const subset =
      target.type === 'group'
        ? [
            { ...target, parentId: null },
            ...currentLayers.filter(c => c.parentId === target.id),
          ]
        : [{ ...target, parentId: null }];
    const bakedSurfId = `surf_baked_${Date.now()}`;
    const bakedSurf = await renderDocumentToSurfaceSmart(
      bakedSurfId,
      currentDoc,
      subset,
      surfaceStore,
      { includeBackground: false }
    );
    const bakedThumb = surfaceStore.renderThumbnailDataUrl(bakedSurfId);
    const bakedBounds = bakedSurf.computeContentBounds();

    const latestLayers = layersRef.current;
    let nextLayers: Layer[];
    if (target.type === 'group') {
      const childIds = new Set(latestLayers.filter(c => c.parentId === target.id).map(c => c.id));
      nextLayers = latestLayers
        .filter(l => !childIds.has(l.id))
        .map(l => {
          if (l.id !== target.id) return l;
          const {
            mask: _removed,
            smartObjectData: _so,
            smartFilters: _sf,
            smartFiltersEnabled: _sfe,
            smartFiltersCollapsed: _sfc,
            smartFiltersMask: _sfm,
            ...rest
          } = l;
          return {
            ...rest,
            type: 'raster' as const,
            x: 0,
            y: 0,
            width: currentDoc.width,
            height: currentDoc.height,
            rotation: 0,
            objects: [],
            surfaceId: bakedSurfId,
            surfaceVersion: 0,
            thumbnailUrl: bakedThumb,
            imageDataUrl: '',
            contentBounds: bakedBounds,
          };
        });
    } else {
      nextLayers = latestLayers.map(l => {
        if (l.id !== target.id) return l;
        const {
          mask: _removed,
          smartObjectData: _so,
          smartFilters: _sf,
          smartFiltersEnabled: _sfe,
          smartFiltersCollapsed: _sfc,
          smartFiltersMask: _sfm,
          ...rest
        } = l;
        return {
          ...rest,
          type: 'raster' as const,
          x: 0,
          y: 0,
          width: currentDoc.width,
          height: currentDoc.height,
          rotation: 0,
          objects: [],
          surfaceId: bakedSurfId,
          surfaceVersion: 0,
          thumbnailUrl: bakedThumb,
          imageDataUrl: '',
          contentBounds: bakedBounds,
        };
      });
    }

    const sanitizedLayers = sanitizeOrphanClippingMasks(nextLayers);
    layersRef.current = sanitizedLayers;
    setLayers(sanitizedLayers);
    setSelectedVectorObjectId(null);
    if (activeLayerId === target.id) {
      setSelectedSmartFilterId(null);
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
    }
    pushHistory(`Aplicar Máscara (${target.name})`, sanitizedLayers);
  }, [
    activeLayerId,
    activeModal,
    closeModal,
    docRef,
    layersRef,
    pushHistory,
    setActiveEditTarget,
    setLayers,
    setMaskViewMode,
    setSelectedSmartFilterId,
    setSelectedVectorObjectId,
  ]);

  const handleCopyMask = useCallback(
    (layerId: string) => {
      const target = layersRef.current.find(l => l.id === layerId);
      if (!target?.mask) return;
      let clipSurfId = target.mask.surfaceId;
      if (target.mask.surfaceId && surfaceStore.has(target.mask.surfaceId)) {
        clipSurfId = `clip_mask_${Date.now()}`;
        surfaceStore.clone(target.mask.surfaceId, clipSurfId);
      }
      setCopiedMask({ ...target.mask, surfaceId: clipSurfId });
    },
    [layersRef]
  );

  const handlePasteMask = useCallback(
    (targetLayerId: string) => {
      if (!copiedMask) return;
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === targetLayerId);
      if (!target || !canLayerHaveMask(target)) return;

      const pastedId = `mask_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      let pastedSurfId = copiedMask.surfaceId;
      if (copiedMask.surfaceId && surfaceStore.has(copiedMask.surfaceId)) {
        pastedSurfId = `surf_${pastedId}`;
        surfaceStore.clone(copiedMask.surfaceId, pastedSurfId);
      }
      const pasted: LayerMask = {
        ...copiedMask,
        id: pastedId,
        surfaceId: pastedSurfId,
      };
      const nextLayers = currentLayers.map(l =>
        l.id === targetLayerId ? { ...l, mask: pasted } : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(targetLayerId);
      setSelectedLayerIds([targetLayerId]);
      setActiveEditTarget('mask');
      setMaskViewMode('normal');
      pushHistory(`Pegar Máscara en ${target.name}`, nextLayers);
    },
    [
      copiedMask,
      layersRef,
      pushHistory,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setSelectedLayerIds,
    ]
  );

  const handleCopyMaskToLayer = useCallback(
    (sourceLayerId: string, targetLayerId: string) => {
      if (sourceLayerId === targetLayerId) return;
      const currentLayers = layersRef.current;
      const src = currentLayers.find(l => l.id === sourceLayerId);
      const dst = currentLayers.find(l => l.id === targetLayerId);
      if (!src?.mask || !dst || !canLayerHaveMask(dst)) return;

      const clonedMaskId = `mask_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      let clonedSurfId = src.mask.surfaceId;
      if (src.mask.surfaceId && surfaceStore.has(src.mask.surfaceId)) {
        clonedSurfId = `surf_${clonedMaskId}`;
        surfaceStore.clone(src.mask.surfaceId, clonedSurfId);
      }
      const clonedMask: LayerMask = {
        ...src.mask,
        id: clonedMaskId,
        surfaceId: clonedSurfId,
      };
      const nextLayers = currentLayers.map(l =>
        l.id === targetLayerId ? { ...l, mask: clonedMask } : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(targetLayerId);
      setSelectedLayerIds([targetLayerId]);
      setActiveEditTarget('mask');
      setMaskViewMode('normal');
      pushHistory(`Duplicar Máscara a ${dst.name}`, nextLayers);
    },
    [
      layersRef,
      pushHistory,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setSelectedLayerIds,
    ]
  );

  const handleToggleMaskPreview = useCallback(
    (layerId?: string) => {
      const targetId = layerId || activeLayerId;
      const target = layersRef.current.find(l => l.id === targetId);
      if (!target?.mask) return;

      if (targetId !== activeLayerId) {
        setActiveLayerId(targetId);
        setSelectedLayerIds([targetId]);
        setActiveEditTarget('mask');
        setMaskViewMode('grayscale-preview');
        return;
      }

      setActiveEditTarget('mask');
      setMaskViewMode(prev => (prev === 'grayscale-preview' ? 'normal' : 'grayscale-preview'));
    },
    [
      activeLayerId,
      layersRef,
      setActiveEditTarget,
      setActiveLayerId,
      setMaskViewMode,
      setSelectedLayerIds,
    ]
  );

  // ---------- Smart Filter Shared Mask Operations ----------

  const handleAddFilterMask = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target || target.type !== 'smart_object') return;
      if (target.smartFiltersMask) {
        setActiveLayerId(layerId);
        setSelectedLayerIds([layerId]);
        setSelectedSmartFilterId(null);
        setActiveEditTarget('filter-mask');
        return;
      }
      const newMask = createWhiteLayerMask(docRef.current.width, docRef.current.height);
      const nextLayers = currentLayers.map(l =>
        l.id === layerId ? { ...l, smartFiltersMask: newMask } : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(layerId);
      setSelectedLayerIds([layerId]);
      setSelectedSmartFilterId(null);
      setActiveEditTarget('filter-mask');
      setMaskViewMode('normal');
      pushHistory(`Añadir Máscara de Filtros (${target.name})`, nextLayers);
    },
    [
      docRef,
      layersRef,
      pushHistory,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
    ]
  );

  const handleUpdateFilterMask = useCallback(
    (layerId: string, updates: Partial<LayerMask>, actionName?: string | null) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.smartFiltersMask) return;

      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.smartFiltersMask
          ? { ...l, smartFiltersMask: { ...l.smartFiltersMask, ...updates } }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);

      if (actionName !== null) {
        const resolved =
          actionName ||
          (updates.density !== undefined
            ? `Densidad Máscara de Filtros (${target.name})`
            : updates.feather !== undefined
            ? `Desvanecimiento Máscara de Filtros (${target.name})`
            : updates.expandContract !== undefined
            ? `Expandir/Contraer Máscara de Filtros (${target.name})`
            : updates.smooth !== undefined
            ? `Suavizar Máscara de Filtros (${target.name})`
            : `Modificar Máscara de Filtros (${target.name})`);
        pushHistory(resolved, nextLayers);
      }
    },
    [layersRef, pushHistory, setLayers]
  );

  const handleCommitFilterMaskChange = useCallback(
    (
      layerId: string,
      payload: {
        surfaceId: string;
        surfaceVersion: number;
        thumbnailUrl: string;
        delta: TileSurfaceDelta;
        maskRectUpdates?: { x: number; y: number; width: number; height: number };
        actionName: string;
      }
    ) => {
      const currentLayers = layersRef.current;
      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.smartFiltersMask
          ? {
              ...l,
              smartFiltersMask: {
                ...l.smartFiltersMask,
                ...(payload.maskRectUpdates
                  ? {
                      x: payload.maskRectUpdates.x,
                      y: payload.maskRectUpdates.y,
                      width: payload.maskRectUpdates.width,
                      height: payload.maskRectUpdates.height,
                    }
                  : {}),
                surfaceId: payload.surfaceId,
                surfaceVersion: payload.surfaceVersion,
                thumbnailUrl: payload.thumbnailUrl,
                imageDataUrl: '',
              },
            }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(payload.actionName, nextLayers, undefined, [payload.delta]);
    },
    [layersRef, pushHistory, setLayers]
  );

  const handleToggleFilterMaskLink = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.smartFiltersMask) return;
      const nextLinked = !target.smartFiltersMask.linked;
      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.smartFiltersMask
          ? { ...l, smartFiltersMask: { ...l.smartFiltersMask, linked: nextLinked } }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      if (nextLinked) {
        setFreeTransform(prev =>
          prev?.targetType === 'filter-mask' && prev.targetId === layerId ? null : prev
        );
      }
      pushHistory(
        nextLinked
          ? `Enlazar Máscara de Filtros (${target.name})`
          : `Desenlazar Máscara de Filtros (${target.name})`,
        nextLayers
      );
    },
    [layersRef, pushHistory, setFreeTransform, setLayers]
  );

  const handleToggleFilterMaskEnabled = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.smartFiltersMask) return;
      const nextEnabled = !target.smartFiltersMask.enabled;
      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.smartFiltersMask
          ? { ...l, smartFiltersMask: { ...l.smartFiltersMask, enabled: nextEnabled } }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(
        nextEnabled
          ? `Activar Máscara de Filtros (${target.name})`
          : `Desactivar Máscara de Filtros (${target.name})`,
        nextLayers
      );
    },
    [layersRef, pushHistory, setLayers]
  );

  const handleInvertFilterMask = useCallback(
    async (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.smartFiltersMask) return;
      const m = target.smartFiltersMask;
      const mw = Math.max(1, Math.round(m.width || docRef.current.width));
      const mh = Math.max(1, Math.round(m.height || docRef.current.height));
      const surf = m.surfaceId ? surfaceStore.get(m.surfaceId) : undefined;
      if (surf) {
        const delta = surf.invertGrayscaleWithDelta();
        const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
        const nextBg: 0 | 255 = (m.backgroundValue ?? 255) === 255 ? 0 : 255;
        const nextLayers = layersRef.current.map(l =>
          l.id === layerId && l.smartFiltersMask
            ? {
                ...l,
                smartFiltersMask: {
                  ...l.smartFiltersMask,
                  surfaceVersion: surf.version,
                  thumbnailUrl: thumb,
                  imageDataUrl: '',
                  backgroundValue: nextBg,
                },
              }
            : l
        );
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        pushHistory(`Invertir Máscara de Filtros (${target.name})`, nextLayers, undefined, [delta]);
        return;
      }

      const invertedUrl = await invertMaskDataUrl(m.imageDataUrl);
      const nextSurfId = `surf_${m.id}`;
      const rgba = await imageWorkerClient.decodeDataUrlToRgba(invertedUrl, mw, mh);
      const nextBg: 0 | 255 = (m.backgroundValue ?? 255) === 255 ? 0 : 255;
      const newSurf = surfaceStore.create(nextSurfId, mw, mh, [nextBg, nextBg, nextBg, 255], 1);
      newSurf.loadFromFullRgba(rgba);
      const latestLayers = layersRef.current;
      const nextLayers = latestLayers.map(l =>
        l.id === layerId && l.smartFiltersMask
          ? {
              ...l,
              smartFiltersMask: {
                ...l.smartFiltersMask,
                surfaceId: nextSurfId,
                surfaceVersion: newSurf.version,
                thumbnailUrl: surfaceStore.renderThumbnailDataUrl(nextSurfId),
                imageDataUrl: '',
                backgroundValue: nextBg,
              },
            }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(`Invertir Máscara de Filtros (${target.name})`, nextLayers);
    },
    [docRef, layersRef, pushHistory, setLayers]
  );

  const handleResetFilterMask = useCallback(
    (layerId: string, value: 0 | 255) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.smartFiltersMask) return;
      const w = Math.max(1, Math.round(target.smartFiltersMask.width || docRef.current.width));
      const h = Math.max(1, Math.round(target.smartFiltersMask.height || docRef.current.height));
      const surfId = target.smartFiltersMask.surfaceId || `surf_${target.smartFiltersMask.id}`;
      const surf =
        surfaceStore.get(surfId) || surfaceStore.create(surfId, w, h, [255, 255, 255, 255], 1);
      const delta = surf.fillSolidWithDelta([value, value, value, 255]);
      const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
      const nextLayers = currentLayers.map(l =>
        l.id === layerId && l.smartFiltersMask
          ? {
              ...l,
              smartFiltersMask: {
                ...l.smartFiltersMask,
                surfaceId: surf.id,
                surfaceVersion: surf.version,
                thumbnailUrl: thumb,
                imageDataUrl: '',
                backgroundValue: value,
              },
            }
          : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(
        value === 255
          ? `Restablecer Máscara de Filtros (${target.name})`
          : `Ocultar Máscara de Filtros (${target.name})`,
        nextLayers,
        undefined,
        [delta]
      );
    },
    [docRef, layersRef, pushHistory, setLayers]
  );

  const handleDeleteFilterMask = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.smartFiltersMask) return;
      const nextLayers = currentLayers.map(l => {
        if (l.id !== layerId) return l;
        const { smartFiltersMask: _removed, ...rest } = l;
        return rest as Layer;
      });
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      if (activeLayerId === layerId && activeEditTarget === 'filter-mask') {
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
      }
      setFreeTransform(prev =>
        prev?.targetType === 'filter-mask' && prev.targetId === layerId ? null : prev
      );
      pushHistory(`Eliminar Máscara de Filtros (${target.name})`, nextLayers);
    },
    [
      activeEditTarget,
      activeLayerId,
      layersRef,
      pushHistory,
      setActiveEditTarget,
      setFreeTransform,
      setLayers,
      setMaskViewMode,
    ]
  );

  const handleCopyFilterMask = useCallback(
    (layerId: string) => {
      const target = layersRef.current.find(l => l.id === layerId);
      if (!target?.smartFiltersMask) return;
      let clipSurfId = target.smartFiltersMask.surfaceId;
      if (target.smartFiltersMask.surfaceId && surfaceStore.has(target.smartFiltersMask.surfaceId)) {
        clipSurfId = `clip_fmask_${Date.now()}`;
        surfaceStore.clone(target.smartFiltersMask.surfaceId, clipSurfId);
      }
      setCopiedMask({ ...target.smartFiltersMask, surfaceId: clipSurfId });
    },
    [layersRef]
  );

  const handlePasteFilterMask = useCallback(
    (targetLayerId: string) => {
      if (!copiedMask) return;
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === targetLayerId);
      if (!target || target.type !== 'smart_object') return;

      const pastedId = `fmask_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      let pastedSurfId = copiedMask.surfaceId;
      if (copiedMask.surfaceId && surfaceStore.has(copiedMask.surfaceId)) {
        pastedSurfId = `surf_${pastedId}`;
        surfaceStore.clone(copiedMask.surfaceId, pastedSurfId);
      }
      const pasted: LayerMask = {
        ...copiedMask,
        id: pastedId,
        surfaceId: pastedSurfId,
      };
      const nextLayers = currentLayers.map(l =>
        l.id === targetLayerId ? { ...l, smartFiltersMask: pasted } : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(targetLayerId);
      setSelectedLayerIds([targetLayerId]);
      setSelectedSmartFilterId(null);
      setActiveEditTarget('filter-mask');
      setMaskViewMode('normal');
      pushHistory(`Pegar Máscara de Filtros en ${target.name}`, nextLayers);
    },
    [
      copiedMask,
      layersRef,
      pushHistory,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
    ]
  );

  const handleToggleFilterMaskPreview = useCallback(
    (layerId?: string) => {
      const targetId = layerId || activeLayerId;
      const target = layersRef.current.find(l => l.id === targetId);
      if (!target?.smartFiltersMask) return;

      setSelectedSmartFilterId(null);
      if (targetId !== activeLayerId) {
        setActiveLayerId(targetId);
        setSelectedLayerIds([targetId]);
        setActiveEditTarget('filter-mask');
        setMaskViewMode('grayscale-preview');
        return;
      }

      setActiveEditTarget('filter-mask');
      setMaskViewMode(prev => (prev === 'grayscale-preview' ? 'normal' : 'grayscale-preview'));
    },
    [
      activeLayerId,
      layersRef,
      setActiveEditTarget,
      setActiveLayerId,
      setMaskViewMode,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
    ]
  );

  return {
    maskForegroundColor,
    maskBackgroundColor,
    setMaskForegroundColor,
    copiedMask,
    handleMaskForegroundColorChange,
    handleMaskBackgroundColorChange,
    handleSwapMaskColors,
    handleResetMaskColors,
    handleAddLayerMask,
    handleConfirmMaskSelectionConflict,
    handleUpdateLayerMask,
    handleCommitMaskChange,
    handleToggleMaskLink,
    handleToggleMaskEnabled,
    handleInvertLayerMask,
    handleResetLayerMask,
    handleDeleteLayerMask,
    handleRequestApplyMask,
    handleConfirmApplyMask,
    handleCopyMask,
    handlePasteMask,
    handleCopyMaskToLayer,
    handleToggleMaskPreview,
    handleAddFilterMask,
    handleUpdateFilterMask,
    handleCommitFilterMaskChange,
    handleToggleFilterMaskLink,
    handleToggleFilterMaskEnabled,
    handleInvertFilterMask,
    handleResetFilterMask,
    handleDeleteFilterMask,
    handleCopyFilterMask,
    handlePasteFilterMask,
    handleToggleFilterMaskPreview,
  };
}
