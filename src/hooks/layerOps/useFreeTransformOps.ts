/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback } from 'react';
import {
  DocumentSettings,
  FreeTransformState,
  Layer,
  SelectionState,
  SerializedSelectionSnapshot,
  ToolType,
  VectorObject,
} from '../../types/editor';
import { LayerEditTarget } from '../../state/editorMachines';
import { surfaceStore } from '../../engine/SurfaceStore';
import { TiledSurface, TileSurfaceDelta } from '../../engine/TiledSurface';
import { renderDocumentToSurfaceSmart } from '../../engine/gpuExporter';
import { applyPlacement, editPlacement, originalLayer, placementOf } from '../../engine/smartTransform';
import { stageFlip } from '../../engine/freeTransformFlip';
import type { FlipAxis } from '../../engine/layerFlip';
import { technicalMapStore } from '../../pbr';
import { projectedMasks } from '../../engine/transformProjection';
import { PROJECT_IMPORT_LIMITS } from '../../utils/projectLimits';
import { hasGeometryChange, transformCorners, validQuad } from '../../utils/freeTransformGeometry';
import { expandSelectionTarget, commitSelectionFreeTransform, prepareSelectionFreeTransform } from '../../engine/selectionOps';
import { isLayerOrParentHiddenDeep, isLayerOrParentLocked } from '../../utils/layerHitTest';
import { isRasterBackedLayer } from '../../utils/rasterBounds';
import { renderVectorObjectToContext } from '../../utils/vector';
import { rotateMaskAroundPivot, scaleMaskWithLayerBox } from '../../utils/maskEngine';
import { transformGradientDataForBox } from '../../utils/gradientEngine';
import { QuadCorners, isNonRectangularQuad, warpRgbaByHomography } from '../../utils/perspectiveTransform';

export interface UseFreeTransformOpsParams {
  setProjectStatusError: (message: string) => void;
  doc: DocumentSettings;
  layers: Layer[];
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  selectedLayerIds: string[];
  selectedVectorObjectId: string | null;
  activeEditTarget: LayerEditTarget;
  setActiveEditTarget: (target: LayerEditTarget) => void;
  freeTransform: FreeTransformState | null;
  selectionStateRef: React.MutableRefObject<SelectionState>;
  getSelectionSurface: () => TiledSurface;
  syncSelectionFromSurface: (selSurfOverride?: TiledSurface) => SelectionState;
  createSelectionSnapshot: (stateOverride?: SelectionState) => SerializedSelectionSnapshot;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolType>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

export function useFreeTransformOps({
  setProjectStatusError,
  doc,
  layers,
  docRef,
  layersRef,
  activeLayerId,
  selectedLayerIds,
  selectedVectorObjectId,
  activeEditTarget,
  setActiveEditTarget,
  freeTransform,
  selectionStateRef,
  getSelectionSurface,
  syncSelectionFromSurface,
  createSelectionSnapshot,
  setLayers,
  setActiveLayerId,
  setSelectedLayerIds,
  setSelectedVectorObjectId,
  setActiveTool,
  setFreeTransform,
  pushHistory,
}: UseFreeTransformOpsParams) {
  const handleSmartTransform = (id: string, action: 'edit' | 'toggle' | 'remove') => {
    const layer = layers.find(l => l.id === id);
    const placement = layer?.smartTransform;
    if (!layer || !placement || freeTransform || isLayerOrParentLocked(layers, layer)) return;
    try {
      if (action === 'edit') {
        if (isLayerOrParentHiddenDeep(layers, layer)) {
          setProjectStatusError('Muestra la capa antes de editarla.');
          return;
        }
        const state = editPlacement(layer, placement, surfaceStore);
        setActiveLayerId(id);
        setSelectedLayerIds([id]);
        setActiveEditTarget('layer');
        setSelectedVectorObjectId(null);
        setActiveTool('select');
        setFreeTransform(state);
        return;
      }
      const next = applyPlacement(layer, action === 'remove' ? undefined :
        { ...placement, enabled: !placement.enabled }, surfaceStore);
      const updated = layers.map(l => l.id === id ? next : l);
      layersRef.current = updated;
      setLayers(updated);
      pushHistory(action === 'remove' ? 'Revertir transformación' :
        placement.enabled ? 'Ocultar transformación' : 'Mostrar transformación', updated);
    } catch {
      setProjectStatusError('No se pudo recuperar la transformación.');
    }
  };

  const handleStartFreeTransform = useCallback(() => {
    const activeL = layers.find(l => l.id === activeLayerId);
    if (freeTransform?.active) return;
    if (!activeL || isLayerOrParentLocked(layers, activeL) || isLayerOrParentHiddenDeep(layers, activeL)) {
      setProjectStatusError('Elige una capa visible y desbloqueada.');
      return;
    }

    // Keep the joint handles when a masked adjustment participates in a multi-selection.
    if (selectedLayerIds.length > 1 && layers.some(layer =>
      layer.type === 'adjustment' && layer.mask && selectedLayerIds.includes(layer.id)
    )) {
      setActiveTool('select');
      return;
    }

    if (activeL.mask && ((activeL.type === 'adjustment' && activeL.mask.linked) ||
        (activeEditTarget === 'mask' && !activeL.mask.linked))) {
      const m = activeL.mask;
      setFreeTransform({
        active: true,
        targetType: 'mask',
        targetId: activeL.id,
        origX: m.x,
        origY: m.y,
        origW: m.width || doc.width,
        origH: m.height || doc.height,
        origRotation: m.rotation || 0,
        x: m.x,
        y: m.y,
        width: m.width || doc.width,
        height: m.height || doc.height,
        rotation: m.rotation || 0,
        lockAspectRatio: false,
      });
      setActiveTool('select');
      return;
    }

    if (
      activeEditTarget === 'filter-mask' &&
      activeL.smartFiltersMask &&
      !activeL.smartFiltersMask.linked
    ) {
      const fm = activeL.smartFiltersMask;
      setFreeTransform({
        active: true,
        targetType: 'filter-mask',
        targetId: activeL.id,
        origX: fm.x,
        origY: fm.y,
        origW: fm.width || doc.width,
        origH: fm.height || doc.height,
        origRotation: fm.rotation || 0,
        x: fm.x,
        y: fm.y,
        width: fm.width || doc.width,
        height: fm.height || doc.height,
        rotation: fm.rotation || 0,
        lockAspectRatio: false,
      });
      setActiveTool('select');
      return;
    }

    if (activeL.type === 'empty' || activeL.type === 'group') {
      setProjectStatusError('Elige una capa con contenido.');
      return;
    }

    if (activeL.type === 'smart_object' && activeL.smartTransform) {
      try {
        setFreeTransform(editPlacement(activeL, activeL.smartTransform, surfaceStore));
        setActiveTool('select');
      } catch {
        setProjectStatusError('No se pudo recuperar la transformación.');
      }
      return;
    }
    const targetObj =
      (selectedVectorObjectId && activeL.objects?.find(o => o.id === selectedVectorObjectId)) ||
      (activeL.objects && activeL.objects.length > 0 ? activeL.objects[0] : null);

    if (targetObj) {
      setFreeTransform({
        active: true,
        targetType: 'vector',
        targetId: targetObj.id,
        origX: activeL.x + targetObj.x,
        origY: activeL.y + targetObj.y,
        origW: targetObj.width,
        origH: targetObj.height,
        origRotation: targetObj.rotation || 0,
        x: activeL.x + targetObj.x,
        y: activeL.y + targetObj.y,
        width: targetObj.width,
        height: targetObj.height,
        rotation: targetObj.rotation || 0,
        lockAspectRatio: false,
      });
      setActiveTool('select');
      return;
    }

    if (activeL.type === 'raster' && selectionStateRef.current.hasSelection) {
      const lW = Math.max(1, Math.round(activeL.width || doc.width));
      const lH = Math.max(1, Math.round(activeL.height || doc.height));
      const surfId = activeL.surfaceId || `layer_${activeL.id}`;
      const layerSurface = surfaceStore.get(surfId);
      if (layerSurface) {
        const prep = prepareSelectionFreeTransform(
          layerSurface,
          getSelectionSurface(),
          { x: activeL.x, y: activeL.y, width: lW, height: lH, rotation: activeL.rotation || 0 },
          doc.width,
          doc.height,
          surfaceStore
        );
        if (prep && prep.bounds.width > 0 && prep.bounds.height > 0) {
          setFreeTransform({
            active: true,
            targetType: 'selection-content',
            targetId: activeL.id,
            origX: prep.bounds.x,
            origY: prep.bounds.y,
            origW: prep.bounds.width,
            origH: prep.bounds.height,
            origRotation: 0,
            x: prep.bounds.x,
            y: prep.bounds.y,
            width: prep.bounds.width,
            height: prep.bounds.height,
            rotation: 0,
            lockAspectRatio: false,
            cutoutSurfaceId: prep.cutoutSurface.id,
            baseSurfaceId: prep.baseHoleSurface.id,
            origLayerSurfaceId: layerSurface.id,
            origLayerX: activeL.x,
            origLayerY: activeL.y,
            origLayerW: lW,
            origLayerH: lH,
            origLayerRot: activeL.rotation || 0,
          });
          setActiveTool('select');
          return;
        }
      }
      setProjectStatusError('No hay píxeles disponibles en la selección.');
      return;
    }

    if (activeL.type === 'gradient' && activeL.gradientData) {
      setFreeTransform({
        active: true,
        targetType: 'layer',
        targetId: activeL.id,
        origX: 0,
        origY: 0,
        origW: doc.width,
        origH: doc.height,
        origRotation: 0,
        x: 0,
        y: 0,
        width: doc.width,
        height: doc.height,
        rotation: 0,
        lockAspectRatio: false,
      });
      setActiveTool('select');
      return;
    }

    if (
      (isRasterBackedLayer(activeL) || Boolean(activeL.svgDataUrl)) &&
      (activeL.surfaceId ||
        activeL.imageDataUrl ||
        activeL.svgDataUrl ||
        activeL.smartObjectData?.originalImageDataUrl)
    ) {
      setFreeTransform({
        active: true,
        targetType: 'layer',
        targetId: activeL.id,
        origX: activeL.x,
        origY: activeL.y,
        origW: activeL.width || doc.width,
        origH: activeL.height || doc.height,
        origRotation: activeL.rotation || 0,
        x: activeL.x,
        y: activeL.y,
        width: activeL.width || doc.width,
        height: activeL.height || doc.height,
        rotation: activeL.rotation || 0,
        lockAspectRatio: false,
      });
      setActiveTool('select');
      return;
    }
    setProjectStatusError('Elige una imagen, un objeto o una máscara.');
  }, [
    freeTransform,
    setProjectStatusError,
    layers,
    activeLayerId,
    selectedLayerIds,
    activeEditTarget,
    selectedVectorObjectId,
    doc.width,
    doc.height,
    selectionStateRef,
    getSelectionSurface,
    setActiveTool,
    setFreeTransform,
  ]);

  const current = layers.find(l => l.id === activeLayerId);
  const flipSource = current && freeTransform?.targetType === 'layer' ? originalLayer(current) : current;
  const canFlipTransform = !!(freeTransform && flipSource && (freeTransform.targetType === 'mask' ||
    freeTransform.targetType === 'filter-mask' || freeTransform.targetType === 'selection-content' ||
    (freeTransform.targetType === 'layer' && isRasterBackedLayer(flipSource) && !technicalMapStore.get(flipSource.id))));
  const handleTransformFlip = (axis: FlipAxis) => {
    if (!canFlipTransform || !freeTransform || !flipSource) {
      setProjectStatusError('Aplica o cancela la transformación antes de voltear esta capa.');
      return;
    }
    try {
      const flip = stageFlip(freeTransform, flipSource, axis, surfaceStore);
      setFreeTransform({ ...freeTransform, flip });
    } catch {
      setProjectStatusError('No se pudo voltear el contenido.');
    }
  };
  const previewLayers = React.useMemo(() => {
    const flip = freeTransform?.flip;
    if (!freeTransform || (!flip && freeTransform.targetType !== 'layer')) return layers;
    return layers.map(l => {
      if (l.id !== freeTransform.targetId) return l;
      const source = freeTransform.targetType === 'layer' ? originalLayer(l) : l;
      return flip ? { ...source, ...flip.patch } : source;
    });
  }, [layers, freeTransform]);

  const handleCommitFreeTransform = useCallback(() => {
    if (!freeTransform) return;
    const activeL = previewLayers.find(l => l.id === activeLayerId);
    const ft = freeTransform;
    if (!activeL || (ft.targetType !== 'vector' && ft.targetId !== activeL.id) ||
        isLayerOrParentLocked(previewLayers, activeL) || isLayerOrParentHiddenDeep(previewLayers, activeL) ||
        (!hasGeometryChange(ft) && !(ft.targetType === 'layer' && activeL.smartTransform))) {
      setFreeTransform(null);
      return;
    }
    const projective = ft.quadCorners && isNonRectangularQuad(ft.quadCorners);
    if (!(ft.width > 0 && ft.height > 0) || Math.max(ft.width, ft.height) > PROJECT_IMPORT_LIMITS.maxImageDimension ||
        (projective && (!validQuad(ft.quadCorners!) || ft.width * ft.height > PROJECT_IMPORT_LIMITS.maxPixelsPerSurface))) {
      setProjectStatusError('Reduce el tamaño o ajusta las esquinas.');
      return;
    }
    if (ft.targetType === 'layer' && activeL.type === 'smart_object' && activeL.surfaceId) {
      const original = layersRef.current.find(l => l.id === ft.targetId);
      if (!original) return;
      try {
        const placed = applyPlacement(original, hasGeometryChange(ft) ? placementOf(ft) : undefined, surfaceStore, ft);
        const updated = layersRef.current.map(l => l.id === original.id ? placed : l);
        layersRef.current = updated;
        setLayers(updated);
        pushHistory('Transformación libre', updated);
        setFreeTransform(null);
      } catch {
        setProjectStatusError('No se pudo transformar el objeto.');
      }
      return;
    }
    const warpedMasks = projective ? projectedMasks(ft, activeL, surfaceStore) : {};
    if (projective && ((ft.targetType === 'mask' && !warpedMasks.mask) ||
        (ft.targetType === 'filter-mask' && !warpedMasks.smartFiltersMask))) {
      setProjectStatusError('La máscara aún no está disponible.');
      return;
    }

    if (freeTransform.targetType === 'selection-content') {
      const targetLayer = previewLayers.find(l => l.id === freeTransform.targetId) || activeL;
      const original = surfaceStore.get(ft.origLayerSurfaceId || targetLayer.surfaceId || '');
      const baseHoleSurface = freeTransform.baseSurfaceId
        ? surfaceStore.get(freeTransform.baseSurfaceId)
        : undefined;
      const cutoutSurface = freeTransform.cutoutSurfaceId
        ? surfaceStore.get(ft.flip?.cutoutId ?? freeTransform.cutoutSurfaceId)
        : undefined;
      if (original && baseHoleSurface && cutoutSurface) {
        const selSurface = getSelectionSurface();
        const lW = Math.max(1, Math.round(targetLayer.width || docRef.current.width));
        const lH = Math.max(1, Math.round(targetLayer.height || docRef.current.height));
        const rect = { x: targetLayer.x, y: targetLayer.y, width: lW, height: lH, rotation: targetLayer.rotation || 0 };
        const expanded = expandSelectionTarget(baseHoleSurface, rect, transformCorners(ft));
        if (expanded === false) {
          setProjectStatusError('La transformación supera el tamaño máximo de capa.');
          return;
        }
        const layerSurface = expanded?.surface ?? original;
        const res = commitSelectionFreeTransform({
          layerSurface,
          baseHoleSurface: expanded?.surface ?? baseHoleSurface,
          cutoutSurface,
          selSurface,
          layerRect: expanded?.rect ?? rect,
          quadCorners: ft.quadCorners,
          flipHorizontal: ft.flip?.horizontal,
          flipVertical: ft.flip?.vertical,
          origCutoutBox: {
            x: freeTransform.origX,
            y: freeTransform.origY,
            width: freeTransform.origW,
            height: freeTransform.origH,
          },
          nextCutoutBox: {
            x: freeTransform.x,
            y: freeTransform.y,
            width: Math.max(1, Math.round(freeTransform.width)),
            height: Math.max(1, Math.round(freeTransform.height)),
            rotation: freeTransform.rotation,
          },
          docW: docRef.current.width,
          docH: docRef.current.height,
        });
        if (expanded) surfaceStore.set(layerSurface);
        const nextThumb = surfaceStore.renderThumbnailDataUrl(layerSurface.id);
        const nextBounds = layerSurface.computeContentBounds();
        const nextLayers = layersRef.current.map(l =>
          l.id === targetLayer.id
            ? {
                ...l,
                ...expanded?.rect,
                surfaceId: layerSurface.id, surfaceWidth: layerSurface.width, surfaceHeight: layerSurface.height,
                imageDataUrl: undefined,
                surfaceVersion: layerSurface.version,
                thumbnailUrl: nextThumb,
                contentBounds: nextBounds,
              }
            : l
        );
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        const nextSel = syncSelectionFromSurface(selSurface);
        const deltas = [...(expanded ? [] : [res.deltaLayer]), ...(res.deltaSelection ? [res.deltaSelection] : [])];
        pushHistory(
          'Transformar Contenido Seleccionado',
          nextLayers,
          docRef.current,
          deltas,
          createSelectionSnapshot(nextSel)
        );
      } else {
        setProjectStatusError('No se pudo recuperar la selección.');
        return;
      }
      setFreeTransform(null);
      return;
    }

    if (freeTransform.targetType === 'mask') {
      const targetLayer = previewLayers.find(l => l.id === freeTransform.targetId) || activeL;
      if (!targetLayer.mask) {
        setFreeTransform(null);
        return;
      }
      const nextLayers = previewLayers.map(l =>
        l.id === targetLayer.id && l.mask
          ? {
              ...l,
              mask: warpedMasks.mask ?? {
                ...l.mask,
                x: freeTransform.x,
                y: freeTransform.y,
                width: Math.max(1, Math.round(freeTransform.width)),
                height: Math.max(1, Math.round(freeTransform.height)),
                rotation: freeTransform.rotation,
              },
            }
          : l
      );
      setLayers(nextLayers);
      pushHistory('Transformación Libre Máscara', nextLayers);
    } else if (freeTransform.targetType === 'filter-mask') {
      const targetLayer = previewLayers.find(l => l.id === freeTransform.targetId) || activeL;
      if (!targetLayer.smartFiltersMask) {
        setFreeTransform(null);
        return;
      }
      const nextLayers = previewLayers.map(l =>
        l.id === targetLayer.id && l.smartFiltersMask
          ? {
              ...l,
              smartFiltersMask: warpedMasks.smartFiltersMask ?? {
                ...l.smartFiltersMask,
                x: freeTransform.x,
                y: freeTransform.y,
                width: Math.max(1, Math.round(freeTransform.width)),
                height: Math.max(1, Math.round(freeTransform.height)),
                rotation: freeTransform.rotation,
              },
            }
          : l
      );
      setLayers(nextLayers);
      pushHistory('Transformación Libre Máscara de Filtros', nextLayers);
    } else if (freeTransform.targetType === 'vector' && activeL.objects) {
      if (
        freeTransform.quadCorners &&
        isNonRectangularQuad(freeTransform.quadCorners as QuadCorners)
      ) {
        const targetObj = activeL.objects.find(o => o.id === freeTransform.targetId);
        if (targetObj) {
          const srcW = Math.max(1, Math.round(freeTransform.origW));
          const srcH = Math.max(1, Math.round(freeTransform.origH));
          const off = window.document.createElement('canvas');
          off.width = srcW;
          off.height = srcH;
          const offCtx = off.getContext('2d', { willReadFrequently: true });
          if (offCtx) {
            const shiftX = freeTransform.origX - (activeL.x || 0);
            const shiftY = freeTransform.origY - (activeL.y || 0);
            const shiftedObj: VectorObject = {
              ...targetObj,
              x: targetObj.x - shiftX,
              y: targetObj.y - shiftY,
              rotation: 0,
              ...(targetObj.points
                ? {
                    points: targetObj.points.map(p => ({
                      ...p,
                      x: p.x - shiftX,
                      y: p.y - shiftY,
                      handleIn: p.handleIn
                        ? { x: p.handleIn.x - shiftX, y: p.handleIn.y - shiftY }
                        : undefined,
                      handleOut: p.handleOut
                        ? { x: p.handleOut.x - shiftX, y: p.handleOut.y - shiftY }
                        : undefined,
                    })),
                  }
                : {}),
            };
            renderVectorObjectToContext(offCtx, shiftedObj, 0, 0);
            const srcRgba = offCtx.getImageData(0, 0, srcW, srcH).data;
            const warped = warpRgbaByHomography(
              srcRgba,
              srcW,
              srcH,
              freeTransform.quadCorners as QuadCorners
            );
            const nextSurfId = `surf_${activeL.id}_warp_${Date.now()}`;
            const nextSurf = new TiledSurface(
              nextSurfId,
              warped.width,
              warped.height,
              [0, 0, 0, 0],
              4
            );
            nextSurf.writeRect(0, 0, warped.width, warped.height, warped.rgba);
            surfaceStore.set(nextSurf);
            const nextThumb = surfaceStore.renderThumbnailDataUrl(nextSurfId);
            const nextBounds = nextSurf.computeContentBounds();

            if (activeL.objects.length <= 1) {
              const nextLayers = previewLayers.map(l => {
                if (l.id !== activeL.id) return l;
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
                  ...warpedMasks,
                  surfaceId: nextSurfId,
                  surfaceVersion: nextSurf.version,
                  surfaceWidth: warped.width,
                  surfaceHeight: warped.height,
                  imageDataUrl: undefined,
                  svgDataUrl: undefined,
                  thumbnailUrl: nextThumb,
                  contentBounds: nextBounds,
                  objects: [],
                  gradientData: undefined,
                  smartObjectData: undefined,
                  x: warped.x,
                  y: warped.y,
                  width: warped.width,
                  height: warped.height,
                  rotation: 0,
                };
              });
              setLayers(nextLayers);
              setSelectedVectorObjectId(null);
              pushHistory('Transformación en Perspectiva / Distorsión', nextLayers);
              setFreeTransform(null);
              return;
            } else {
              const newLayerId = `layer_warp_${Date.now()}`;
              const newWarpedLayer: Layer = {
                id: newLayerId,
                name: `${activeL.name} (Perspectiva)`,
                type: 'raster',
                visible: true,
                locked: false,
                opacity: activeL.opacity,
                blendMode: activeL.blendMode,
                parentId: activeL.parentId ?? null,
                x: warped.x,
                y: warped.y,
                width: warped.width,
                height: warped.height,
                rotation: 0,
                surfaceId: nextSurfId,
                surfaceVersion: nextSurf.version,
                surfaceWidth: warped.width,
                surfaceHeight: warped.height,
                thumbnailUrl: nextThumb,
                contentBounds: nextBounds,
              };
              const nextLayers: Layer[] = [];
              for (const l of previewLayers) {
                if (l.id === activeL.id) {
                  nextLayers.push({
                    ...l,
                    objects: (l.objects || []).filter(o => o.id !== targetObj.id),
                  });
                  nextLayers.push(newWarpedLayer);
                } else {
                  nextLayers.push(l);
                }
              }
              setLayers(nextLayers);
              setActiveLayerId(newLayerId);
              setSelectedLayerIds([newLayerId]);
              setSelectedVectorObjectId(null);
              pushHistory('Transformación en Perspectiva / Distorsión', nextLayers);
              setFreeTransform(null);
              return;
            }
          }
        }
      }

      const nextX = freeTransform.x;
      const nextY = freeTransform.y;
      const nextW = Math.max(1, Math.round(freeTransform.width));
      const nextH = Math.max(1, Math.round(freeTransform.height));
      const nextRot = freeTransform.rotation;
      const nextObjs = activeL.objects.map(o => {
        if (o.id === freeTransform.targetId) {
          return {
            ...o,
            x: nextX - activeL.x,
            y: nextY - activeL.y,
            width: nextW,
            height: nextH,
            rotation: nextRot,
          };
        }
        return o;
      });

      const origBox = {
        x: freeTransform.origX,
        y: freeTransform.origY,
        width: freeTransform.origW,
        height: freeTransform.origH,
      };
      const nextBox = { x: nextX, y: nextY, width: nextW, height: nextH };
      const angleDiff = nextRot - (freeTransform.origRotation || 0);

      let nextMask = activeL.mask;
      if (nextMask && nextMask.linked) {
        nextMask = scaleMaskWithLayerBox(
          nextMask,
          origBox,
          nextBox,
          freeTransform.origRotation || 0
        );
        if (Math.abs(angleDiff) > 0.01) {
          nextMask = rotateMaskAroundPivot(
            nextMask,
            nextBox.x + nextBox.width / 2,
            nextBox.y + nextBox.height / 2,
            angleDiff
          );
        }
      }

      let nextFilterMask = activeL.smartFiltersMask;
      if (nextFilterMask && nextFilterMask.linked) {
        nextFilterMask = scaleMaskWithLayerBox(
          nextFilterMask,
          origBox,
          nextBox,
          freeTransform.origRotation || 0
        );
        if (Math.abs(angleDiff) > 0.01) {
          nextFilterMask = rotateMaskAroundPivot(
            nextFilterMask,
            nextBox.x + nextBox.width / 2,
            nextBox.y + nextBox.height / 2,
            angleDiff
          );
        }
      }

      const nextLayers = previewLayers.map(l =>
        l.id === activeL.id
          ? { ...l, objects: nextObjs, mask: nextMask, smartFiltersMask: nextFilterMask }
          : l
      );
      setLayers(nextLayers);
      pushHistory('Transformación Libre Objeto', nextLayers);
    } else {
      const nextX = freeTransform.x;
      const nextY = freeTransform.y;
      const nextW = Math.max(1, Math.round(freeTransform.width));
      const nextH = Math.max(1, Math.round(freeTransform.height));
      const nextRot = freeTransform.rotation;
      const dx = nextX - activeL.x;
      const dy = nextY - activeL.y;

      const origBox = {
        x: freeTransform.origX,
        y: freeTransform.origY,
        width: freeTransform.origW,
        height: freeTransform.origH,
      };
      const nextBox = { x: nextX, y: nextY, width: nextW, height: nextH };
      const angleDiff = nextRot - (freeTransform.origRotation || 0);

      if (
        freeTransform.quadCorners &&
        isNonRectangularQuad(freeTransform.quadCorners as QuadCorners)
      ) {
        if (isRasterBackedLayer(activeL)) {
          const surfId = activeL.surfaceId || 'layer_' + activeL.id;
          const origSurf = surfId ? surfaceStore.get(surfId) : undefined;
          if (origSurf) {
            const srcRgba = origSurf.readRect(0, 0, origSurf.width, origSurf.height);
            const warped = warpRgbaByHomography(
              srcRgba,
              origSurf.width,
              origSurf.height,
              freeTransform.quadCorners as QuadCorners
            );
            const nextSurfId = `surf_${activeL.id}_warp_${Date.now()}`;
            const nextSurf = new TiledSurface(nextSurfId, warped.width, warped.height, [0, 0, 0, 0], 4);
            nextSurf.writeRect(0, 0, warped.width, warped.height, warped.rgba);
            surfaceStore.set(nextSurf);
            const nextThumb = surfaceStore.renderThumbnailDataUrl(nextSurfId);
            const nextBounds = nextSurf.computeContentBounds();

            const nextLayers = previewLayers.map(l =>
              l.id === activeL.id
                ? {
                    ...l,
                    ...warpedMasks,
                    surfaceId: nextSurfId,
                    surfaceVersion: nextSurf.version,
                    surfaceWidth: warped.width,
                    surfaceHeight: warped.height,
                    imageDataUrl: undefined,
                    thumbnailUrl: nextThumb,
                    contentBounds: nextBounds,
                    x: warped.x,
                    y: warped.y,
                    width: warped.width,
                    height: warped.height,
                    rotation: 0,
                  }
                : l
            );
            setLayers(nextLayers);
            pushHistory('Transformación en Perspectiva / Distorsión', nextLayers);
            setFreeTransform(null);
            return;
          }
          setProjectStatusError('La imagen aún no está disponible.');
          return;
        } else {
          const srcW = Math.max(1, Math.round(freeTransform.origW));
          const srcH = Math.max(1, Math.round(freeTransform.origH));
          const quadSnapshot = freeTransform.quadCorners as QuadCorners;
          const targetLayerSnapshot = { ...activeL };
          const sourceDoc = docRef.current;
          const tempSurfId = `surf_${activeL.id}_prewarp_${Date.now()}`;
          void renderDocumentToSurfaceSmart(
            tempSurfId,
            { ...docRef.current, width: srcW, height: srcH },
            [
              {
                ...targetLayerSnapshot,
                x: 0,
                y: 0,
                width: srcW,
                height: srcH,
                rotation: 0,
                visible: true,
                opacity: 1,
                parentId: null,
                blendMode: 'normal',
                mask: undefined,
                smartFiltersMask: undefined,
              },
            ],
            surfaceStore,
            { includeBackground: false }
          )
            .then(tempSurf => {
              surfaceStore.delete(tempSurfId);
              if (docRef.current !== sourceDoc || !layersRef.current.includes(activeL)) return;
              const srcRgba = tempSurf.readRect(0, 0, srcW, srcH);
              const warped = warpRgbaByHomography(srcRgba, srcW, srcH, quadSnapshot);
              const nextSurfId = `surf_${targetLayerSnapshot.id}_warp_${Date.now()}`;
              const nextSurf = new TiledSurface(
                nextSurfId,
                warped.width,
                warped.height,
                [0, 0, 0, 0],
                4
              );
              nextSurf.writeRect(0, 0, warped.width, warped.height, warped.rgba);
              surfaceStore.set(nextSurf);
              const nextThumb = surfaceStore.renderThumbnailDataUrl(nextSurfId);
              const nextBounds = nextSurf.computeContentBounds();

              const nextLayers = layersRef.current.map(l => {
                if (l.id !== targetLayerSnapshot.id) return l;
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
                  ...warpedMasks,
                  surfaceId: nextSurfId,
                  surfaceVersion: nextSurf.version,
                  surfaceWidth: warped.width,
                  surfaceHeight: warped.height,
                  imageDataUrl: undefined,
                  svgDataUrl: undefined,
                  thumbnailUrl: nextThumb,
                  contentBounds: nextBounds,
                  objects: [],
                  gradientData: undefined,
                  smartObjectData: undefined,
                  x: warped.x,
                  y: warped.y,
                  width: warped.width,
                  height: warped.height,
                  rotation: 0,
                };
              });
              setLayers(nextLayers);
              setSelectedVectorObjectId(null);
              pushHistory('Transformación en Perspectiva / Distorsión', nextLayers);
            })
            .catch(err => {
              surfaceStore.delete(tempSurfId);
              setProjectStatusError('No se pudo aplicar la perspectiva.');
              console.error('Error al aplicar transformación en perspectiva:', err);
            });
          setFreeTransform(null);
          return;
        }
      }

      const nextLayers = previewLayers.map(l => {
        if (l.id === activeL.id) {
          let nextMask = l.mask;
          if (nextMask && nextMask.linked) {
            nextMask = scaleMaskWithLayerBox(
              nextMask,
              origBox,
              nextBox,
              freeTransform.origRotation || 0
            );
            if (Math.abs(angleDiff) > 0.01) {
              nextMask = rotateMaskAroundPivot(
                nextMask,
                nextBox.x + nextBox.width / 2,
                nextBox.y + nextBox.height / 2,
                angleDiff
              );
            }
          }
          let nextFilterMask = l.smartFiltersMask;
          if (nextFilterMask && nextFilterMask.linked) {
            nextFilterMask = scaleMaskWithLayerBox(
              nextFilterMask,
              origBox,
              nextBox,
              freeTransform.origRotation || 0
            );
            if (Math.abs(angleDiff) > 0.01) {
              nextFilterMask = rotateMaskAroundPivot(
                nextFilterMask,
                nextBox.x + nextBox.width / 2,
                nextBox.y + nextBox.height / 2,
                angleDiff
              );
            }
          }
          if (l.type === 'gradient' && l.gradientData) {
            return {
              ...l,
              x: 0,
              y: 0,
              width: docRef.current.width,
              height: docRef.current.height,
              rotation: 0,
              gradientData: transformGradientDataForBox(
                l.gradientData,
                { ...origBox, rotation: freeTransform.origRotation || 0 },
                { ...nextBox, rotation: nextRot }
              ),
              mask: nextMask,
              smartFiltersMask: nextFilterMask,
            };
          }
          return {
            ...l,
            x: nextX,
            y: nextY,
            width: nextW,
            height: nextH,
            rotation: nextRot,
            mask: nextMask,
            smartFiltersMask: nextFilterMask,
          };
        }
        if (activeL.type === 'group' && l.parentId === activeL.id) {
          return {
            ...l,
            x: l.x + dx,
            y: l.y + dy,
            mask:
              l.mask && l.mask.linked
                ? { ...l.mask, x: l.mask.x + dx, y: l.mask.y + dy }
                : l.mask,
            smartFiltersMask:
              l.smartFiltersMask && l.smartFiltersMask.linked
                ? {
                    ...l.smartFiltersMask,
                    x: l.smartFiltersMask.x + dx,
                    y: l.smartFiltersMask.y + dy,
                  }
                : l.smartFiltersMask,
          };
        }
        return l;
      });
      setLayers(nextLayers);
      pushHistory('Transformación Libre Capa', nextLayers);
    }
    setFreeTransform(null);
  }, [
    freeTransform,
    setProjectStatusError,
    previewLayers,
    activeLayerId,
    docRef,
    layersRef,
    pushHistory,
    getSelectionSurface,
    syncSelectionFromSurface,
    createSelectionSnapshot,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setFreeTransform,
    setLayers,
  ]);

  const handleCancelFreeTransform = useCallback(() => {
    setFreeTransform(null);
  }, [setFreeTransform]);

  return {
    handleSmartTransform,
    handleStartFreeTransform,
    previewLayers,
    canFlipTransform,
    handleTransformFlip,
    handleCommitFreeTransform,
    handleCancelFreeTransform,
  };
}
