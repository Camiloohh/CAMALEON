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
import { commitSelectionFreeTransform, prepareSelectionFreeTransform } from '../../engine/selectionOps';
import { isLayerOrParentLocked } from '../../utils/layerHitTest';
import { isRasterBackedLayer } from '../../utils/rasterBounds';
import { renderVectorObjectToContext } from '../../utils/vector';
import { rotateMaskAroundPivot, scaleMaskWithLayerBox } from '../../utils/maskEngine';
import { transformGradientDataForBox } from '../../utils/gradientEngine';
import { QuadCorners, isNonRectangularQuad, warpRgbaByHomography } from '../../utils/perspectiveTransform';

export interface UseFreeTransformOpsParams {
  doc: DocumentSettings;
  layers: Layer[];
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  selectedLayerIds: string[];
  selectedVectorObjectId: string | null;
  activeEditTarget: LayerEditTarget;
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
  doc,
  layers,
  docRef,
  layersRef,
  activeLayerId,
  selectedLayerIds,
  selectedVectorObjectId,
  activeEditTarget,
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
  const handleStartFreeTransform = useCallback(() => {
    const activeL = layers.find(l => l.id === activeLayerId);
    if (!activeL || !activeL.visible || activeL.locked) return;
    if (activeL.parentId) {
      const parentFolder = layers.find(l => l.id === activeL.parentId);
      if (parentFolder && !parentFolder.visible) return;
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
      if (isLayerOrParentLocked(layers, activeL)) return;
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

    if (activeL.type === 'empty' || activeL.type === 'group') return;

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
      const surfId = activeL.surfaceId || `surf_${activeL.id}`;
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
        }
        return;
      }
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
    }
  }, [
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

  const handleCommitFreeTransform = useCallback(() => {
    if (!freeTransform) return;
    const activeL = layers.find(l => l.id === activeLayerId);
    if (!activeL) {
      setFreeTransform(null);
      return;
    }

    if (freeTransform.targetType === 'selection-content') {
      const targetLayer = layers.find(l => l.id === freeTransform.targetId) || activeL;
      const layerSurface = targetLayer.surfaceId ? surfaceStore.get(targetLayer.surfaceId) : undefined;
      const baseHoleSurface = freeTransform.baseSurfaceId
        ? surfaceStore.get(freeTransform.baseSurfaceId)
        : undefined;
      const cutoutSurface = freeTransform.cutoutSurfaceId
        ? surfaceStore.get(freeTransform.cutoutSurfaceId)
        : undefined;
      if (layerSurface && baseHoleSurface && cutoutSurface) {
        const selSurface = getSelectionSurface();
        const lW = Math.max(1, Math.round(targetLayer.width || docRef.current.width));
        const lH = Math.max(1, Math.round(targetLayer.height || docRef.current.height));
        const res = commitSelectionFreeTransform({
          layerSurface,
          baseHoleSurface,
          cutoutSurface,
          selSurface,
          layerRect: {
            x: targetLayer.x,
            y: targetLayer.y,
            width: lW,
            height: lH,
            rotation: targetLayer.rotation || 0,
          },
          origCutoutBox: {
            x: freeTransform.origX,
            y: freeTransform.origY,
            width: freeTransform.origW,
            height: freeTransform.origH,
          },
          nextCutoutBox: {
            x: Math.round(freeTransform.x),
            y: Math.round(freeTransform.y),
            width: Math.max(1, Math.round(freeTransform.width)),
            height: Math.max(1, Math.round(freeTransform.height)),
            rotation: freeTransform.rotation,
          },
          docW: docRef.current.width,
          docH: docRef.current.height,
        });
        const nextThumb = surfaceStore.renderThumbnailDataUrl(layerSurface.id);
        const nextBounds = layerSurface.computeContentBounds();
        const nextLayers = layersRef.current.map(l =>
          l.id === targetLayer.id
            ? {
                ...l,
                surfaceVersion: layerSurface.version,
                thumbnailUrl: nextThumb,
                contentBounds: nextBounds,
              }
            : l
        );
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        const nextSel = syncSelectionFromSurface(selSurface);
        const deltas = [res.deltaLayer, ...(res.deltaSelection ? [res.deltaSelection] : [])];
        pushHistory(
          'Transformar Contenido Seleccionado',
          nextLayers,
          docRef.current,
          deltas,
          createSelectionSnapshot(nextSel)
        );
      }
      setFreeTransform(null);
      return;
    }

    if (freeTransform.targetType === 'mask') {
      const targetLayer = layers.find(l => l.id === freeTransform.targetId) || activeL;
      if (!targetLayer.mask) {
        setFreeTransform(null);
        return;
      }
      const nextLayers = layers.map(l =>
        l.id === targetLayer.id && l.mask
          ? {
              ...l,
              mask: {
                ...l.mask,
                x: Math.round(freeTransform.x),
                y: Math.round(freeTransform.y),
                width: Math.max(10, Math.round(freeTransform.width)),
                height: Math.max(10, Math.round(freeTransform.height)),
                rotation: Math.round(freeTransform.rotation),
              },
            }
          : l
      );
      setLayers(nextLayers);
      pushHistory('Transformación Libre Máscara', nextLayers);
    } else if (freeTransform.targetType === 'filter-mask') {
      const targetLayer = layers.find(l => l.id === freeTransform.targetId) || activeL;
      if (!targetLayer.smartFiltersMask) {
        setFreeTransform(null);
        return;
      }
      const nextLayers = layers.map(l =>
        l.id === targetLayer.id && l.smartFiltersMask
          ? {
              ...l,
              smartFiltersMask: {
                ...l.smartFiltersMask,
                x: Math.round(freeTransform.x),
                y: Math.round(freeTransform.y),
                width: Math.max(10, Math.round(freeTransform.width)),
                height: Math.max(10, Math.round(freeTransform.height)),
                rotation: Math.round(freeTransform.rotation),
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
              const nextLayers = layers.map(l => {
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
              for (const l of layers) {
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

      const nextX = Math.round(freeTransform.x);
      const nextY = Math.round(freeTransform.y);
      const nextW = Math.max(5, Math.round(freeTransform.width));
      const nextH = Math.max(5, Math.round(freeTransform.height));
      const nextRot = Math.round(freeTransform.rotation);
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

      const nextLayers = layers.map(l =>
        l.id === activeL.id
          ? { ...l, objects: nextObjs, mask: nextMask, smartFiltersMask: nextFilterMask }
          : l
      );
      setLayers(nextLayers);
      pushHistory('Transformación Libre Objeto', nextLayers);
    } else {
      const nextX = Math.round(freeTransform.x);
      const nextY = Math.round(freeTransform.y);
      const nextW = Math.max(10, Math.round(freeTransform.width));
      const nextH = Math.max(10, Math.round(freeTransform.height));
      const nextRot = Math.round(freeTransform.rotation);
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
          const surfId = activeL.surfaceId;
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

            const nextLayers = layers.map(l =>
              l.id === activeL.id
                ? {
                    ...l,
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
        } else {
          const srcW = Math.max(1, Math.round(freeTransform.origW));
          const srcH = Math.max(1, Math.round(freeTransform.origH));
          const quadSnapshot = freeTransform.quadCorners as QuadCorners;
          const targetLayerSnapshot = { ...activeL };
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
              const srcRgba = tempSurf.readRect(0, 0, srcW, srcH);
              surfaceStore.delete(tempSurfId);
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
              console.error('Error al aplicar transformación en perspectiva:', err);
            });
          setFreeTransform(null);
          return;
        }
      }

      const nextLayers = layers.map(l => {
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
    layers,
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
    handleStartFreeTransform,
    handleCommitFreeTransform,
    handleCancelFreeTransform,
  };
}
