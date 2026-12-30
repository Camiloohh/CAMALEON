import {transformNativeTiles} from '../../engine/layerFlip';
import {changePrecision,loadSamples,convertSamples,type Depth} from '../../engine/highPrecision';
import {normalizeBuiltinProfileId} from '../../utils/colorManagement/iccProfiles';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback } from 'react';
import {
  CropBox,
  DocumentSettings,
  FreeTransformState,
  Layer,
  LayerMask,
  MirrorConfig,
  SelectionState,
  SerializedSelectionSnapshot,
  VectorObject,
} from '../../types/editor';
import { WorkingColorSpace } from '../../utils/imageColorManagement';
import {
  ColorManagementSettings,
  ColorProfileId,
  CustomIccProfileRecord,
  LayerColorProfileInfo,
  RenderingIntent,
} from '../../utils/colorManagement/types';
import {
  getProfileDisplayName,
  toCanvasWorkingColorSpace,
} from '../../utils/colorManagement/iccProfiles';
import {
  resolveLayerIccBytes,
  DEFAULT_COLOR_MANAGEMENT_SETTINGS,
  resolveCustomProfileBytes,
} from '../../utils/colorManagement/colorSettingsStore';
import { transformRgbaBuffer } from '../../utils/colorManagement/lcmsService';
import {
  CanvasAnchor,
  DocumentRotateOp,
  computeCanvasResizeOffset,
  resizeRgbaBufferBilinear,
  rotateOrFlipRgbaBuffer,
  transformRectForDocumentOp,
  transformVectorObjectForDocumentOp,
} from '../../utils/smartFilterEngine';
import { surfaceStore } from '../../engine/SurfaceStore';
import { TileSurfaceDelta } from '../../engine/TiledSurface';
import { imageWorkerClient } from '../../engine/workerClient';
import { isRasterBackedLayer } from '../../utils/rasterBounds';
import { SELECTION_SURFACE_ID } from '../../constants/initialProject';
import {
  offsetGradientData,
  scaleGradientData,
  transformGradientDataForDocumentOp,
} from '../../utils/gradientEngine';

export interface UseDocumentResizeOpsParams {
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  cropBox: CropBox;
  colorSettingsRef?: React.MutableRefObject<ColorManagementSettings>;
  syncSelectionFromSurface: (selSurfOverride?: any) => SelectionState;
  createSelectionSnapshot: (stateOverride?: SelectionState) => SerializedSelectionSnapshot;
  setDoc: React.Dispatch<React.SetStateAction<DocumentSettings>>;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setCropBox: React.Dispatch<React.SetStateAction<CropBox>>;
  setMirror: React.Dispatch<React.SetStateAction<MirrorConfig>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

export function useDocumentResizeOps({
  docRef,
  layersRef,
  activeLayerId,
  cropBox,
  colorSettingsRef,
  syncSelectionFromSurface,
  createSelectionSnapshot,
  setDoc,
  setLayers,
  setCropBox,
  setMirror,
  setFreeTransform,
  pushHistory,
}: UseDocumentResizeOpsParams) {
  const handlePrecision = useCallback(
    (bitDepth: Depth, exposureEV: number, compressHighlights: boolean) => {
      const prev = docRef.current;
      const next = { ...prev, bitDepth, exposureEV: bitDepth === 8 ? 0 : exposureEV, compressHighlights };
      const layers = layersRef.current.map(layer => {
        if (bitDepth === (prev.bitDepth ?? 8) || !layer.surfaceId || layer.technicalMapMeta) return layer;
        const s = surfaceStore.get(layer.surfaceId);
        if (!s || s.channels !== 4) return layer;
        const clone = s.clone('precision_' + crypto.randomUUID());
        changePrecision(clone, bitDepth, prev.workingProfile || prev.colorSpace);
        surfaceStore.set(clone);
        return {
          ...layer,
          surfaceId: clone.id,
          surfaceVersion: clone.version,
          thumbnailUrl: surfaceStore.renderThumbnailDataUrl(clone.id),
        };
      });
      docRef.current = next;
      layersRef.current = layers;
      setDoc(next);
      setLayers(layers);
      pushHistory('Profundidad y exposición · ' + bitDepth + ' bits', layers, next);
    },
    [docRef, layersRef, setDoc, setLayers, pushHistory]
  );

  const handleImageSize = useCallback(
    async (targetWidth: number, targetHeight: number, resample: boolean) => {
      const currentDoc = docRef.current;
      const oldW = Math.max(1, Math.round(currentDoc.width));
      const oldH = Math.max(1, Math.round(currentDoc.height));
      const newW = Math.max(10, Math.min(10000, Math.round(targetWidth)));
      const newH = Math.max(10, Math.min(10000, Math.round(targetHeight)));
      if (oldW === newW && oldH === newH) return;

      const sx = newW / oldW;
      const sy = newH / oldH;
      const nextDoc: DocumentSettings = { ...currentDoc, width: newW, height: newH };
      const currentLayers = layersRef.current;
      const nextLayers: Layer[] = [];

      const scaleMaskForDoc = async (m: LayerMask | undefined): Promise<LayerMask | undefined> => {
        if (!m) return undefined;
        const mw = Math.max(1, Math.round(m.width || oldW));
        const mh = Math.max(1, Math.round(m.height || oldH));
        const nextMw = Math.max(1, Math.round(mw * sx));
        const nextMh = Math.max(1, Math.round(mh * sy));
        let nextSurfId = m.surfaceId;
        let nextThumb = m.thumbnailUrl;
        let nextVer = m.surfaceVersion;

        if (resample) {
          let srcSurf = m.surfaceId ? surfaceStore.get(m.surfaceId) : undefined;
          if (!srcSurf && m.imageDataUrl) {
            const bg = m.backgroundValue ?? 255;
            const decoded = await imageWorkerClient.decodeDataUrlToRgba(m.imageDataUrl, mw, mh);
            const tmpId = m.surfaceId || `tmp_${m.id}`;
            srcSurf = surfaceStore.create(tmpId, mw, mh, [bg, bg, bg, 255], 1);
            srcSurf.loadFromFullRgba(decoded);
          }
          if (srcSurf) {
            const rgba = srcSurf.readRect(0, 0, srcSurf.width, srcSurf.height);
            const scaledRgba = resizeRgbaBufferBilinear(rgba, srcSurf.width, srcSurf.height, nextMw, nextMh);
            nextSurfId = `surf_${m.id}_imgsz_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
            const bg = m.backgroundValue ?? 255;
            const dstSurf = surfaceStore.create(nextSurfId, nextMw, nextMh, [bg, bg, bg, 255], 1);
            dstSurf.loadFromFullRgba(scaledRgba);
            nextVer = dstSurf.version;
            nextThumb = surfaceStore.renderThumbnailDataUrl(nextSurfId);
          }
        }
        return {
          ...m,
          x: Math.round(m.x * sx),
          y: Math.round(m.y * sy),
          width: nextMw,
          height: nextMh,
          surfaceId: nextSurfId,
          surfaceVersion: nextVer,
          thumbnailUrl: nextThumb,
        };
      };

      for (const layer of currentLayers) {
        const nextX = Math.round(layer.x * sx);
        const nextY = Math.round(layer.y * sy);
        const origW = Math.max(1, Math.round(layer.width || oldW));
        const origH = Math.max(1, Math.round(layer.height || oldH));
        const nextLayerW = Math.max(1, Math.round(origW * sx));
        const nextLayerH = Math.max(1, Math.round(origH * sy));

        let nextSurfaceId = layer.surfaceId;
        let nextSurfaceVersion = layer.surfaceVersion;
        let nextThumb = layer.thumbnailUrl;
        let nextBounds = layer.contentBounds;

        if (isRasterBackedLayer(layer)) {
          let srcSurf = layer.surfaceId ? surfaceStore.get(layer.surfaceId) : undefined;
          const fallbackUrl =
            layer.imageDataUrl ||
            (layer.type === 'smart_object' ? layer.smartObjectData?.originalImageDataUrl : undefined);
          if (!srcSurf && fallbackUrl) {
            const decoded = await imageWorkerClient.decodeDataUrlToRgba(
              fallbackUrl,
              origW,
              origH,
              currentDoc.colorSpace
            );
            const tmpId = layer.surfaceId || `tmp_${layer.id}`;
            srcSurf = surfaceStore.create(tmpId, origW, origH, [0, 0, 0, 0]);
            srcSurf.loadFromFullRgba(decoded);
          }
          if (srcSurf && resample) {
            const dstSurfW = Math.max(1, Math.round(srcSurf.width * sx));
            const dstSurfH = Math.max(1, Math.round(srcSurf.height * sy));
            nextSurfaceId = `surf_${layer.id}_imgsz_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
            const dstSurf = surfaceStore.create(nextSurfaceId, dstSurfW, dstSurfH, [0, 0, 0, 0]);
            if (srcSurf.precision) {
              const { sampleBand } = await import('../../engine/linearComposite');
              const id = srcSurf.precision.profile;
              const linear = sampleBand(
                srcSurf,
                { x: 0, y: 0, width: dstSurfW, height: dstSurfH },
                { w: dstSurfW, h: dstSurfH, y: 0, sx: 1, sy: 1, id, doc: currentDoc }
              );
              loadSamples(dstSurf, convertSamples(linear, srcSurf.precision.depth, id, id), id);
            } else {
              const rgba = srcSurf.readFullRgba();
              dstSurf.loadFromFullRgba(
                resizeRgbaBufferBilinear(rgba, srcSurf.width, srcSurf.height, dstSurfW, dstSurfH)
              );
            }
            nextSurfaceVersion = dstSurf.version;
            nextThumb = surfaceStore.renderThumbnailDataUrl(nextSurfaceId);
            nextBounds = dstSurf.computeContentBounds();
          }
        }

        const scaleVec = (o: VectorObject): VectorObject => ({
          ...o,
          x: Math.round(o.x * sx),
          y: Math.round(o.y * sy),
          width: Math.max(1, Math.round(o.width * sx)),
          height: Math.max(1, Math.round(o.height * sy)),
          fontSize: o.fontSize ? Math.max(4, Math.round(o.fontSize * Math.min(sx, sy))) : o.fontSize,
          strokeWidth: o.strokeWidth ? Math.max(0, o.strokeWidth * Math.min(sx, sy)) : o.strokeWidth,
          points: o.points
            ? o.points.map(pt => ({
                x: pt.x * sx,
                y: pt.y * sy,
                handleIn: pt.handleIn ? { x: pt.handleIn.x * sx, y: pt.handleIn.y * sy } : undefined,
                handleOut: pt.handleOut ? { x: pt.handleOut.x * sx, y: pt.handleOut.y * sy } : undefined,
              }))
            : undefined,
        });

        const nextMask = await scaleMaskForDoc(layer.mask);
        const nextFilterMask = await scaleMaskForDoc(layer.smartFiltersMask);

        nextLayers.push({
          ...layer,
          x: nextX,
          y: nextY,
          width: nextLayerW,
          height: nextLayerH,
          surfaceId: nextSurfaceId,
          surfaceVersion: nextSurfaceVersion,
          thumbnailUrl: nextThumb,
          contentBounds: nextBounds,
          objects: layer.objects ? layer.objects.map(scaleVec) : layer.objects,
          gradientData: layer.gradientData
            ? scaleGradientData(layer.gradientData, sx, sy)
            : undefined,
          mask: nextMask,
          smartFiltersMask: nextFilterMask,
          smartObjectData: layer.smartObjectData
            ? {
                ...layer.smartObjectData,
                originalObjects: layer.smartObjectData.originalObjects?.map(scaleVec),
                originalGradientData: layer.smartObjectData.originalGradientData
                  ? scaleGradientData(layer.smartObjectData.originalGradientData, sx, sy)
                  : undefined,
              }
            : undefined,
        });
      }

      docRef.current = nextDoc;
      layersRef.current = nextLayers;
      setDoc(nextDoc);
      setLayers(nextLayers);
      setCropBox({ x: 0, y: 0, width: newW, height: newH, aspectRatio: cropBox.aspectRatio });
      setMirror(m => ({ ...m, axisX: Math.max(10, Math.min(newW - 10, Math.round(m.axisX * sx))) }));
      const resetSel = surfaceStore.create(SELECTION_SURFACE_ID, newW, newH, [255, 255, 255, 0]);
      const nextSelState = syncSelectionFromSurface(resetSel);
      setFreeTransform(null);
      pushHistory(
        `Tamaño de Imagen (${newW}×${newH})`,
        nextLayers,
        nextDoc,
        undefined,
        createSelectionSnapshot(nextSelState)
      );
    },
    [
      createSelectionSnapshot,
      cropBox.aspectRatio,
      docRef,
      layersRef,
      pushHistory,
      setCropBox,
      setDoc,
      setFreeTransform,
      setLayers,
      setMirror,
      syncSelectionFromSurface,
    ]
  );

  const handleCanvasSize = useCallback(
    (targetWidth: number, targetHeight: number, anchor: CanvasAnchor) => {
      const currentDoc = docRef.current;
      const oldW = Math.max(1, Math.round(currentDoc.width));
      const oldH = Math.max(1, Math.round(currentDoc.height));
      const newW = Math.max(10, Math.min(10000, Math.round(targetWidth)));
      const newH = Math.max(10, Math.min(10000, Math.round(targetHeight)));
      if (oldW === newW && oldH === newH) return;

      const { dx, dy } = computeCanvasResizeOffset(oldW, oldH, newW, newH, anchor);
      const nextDoc: DocumentSettings = { ...currentDoc, width: newW, height: newH };
      const nextLayers = layersRef.current.map(layer => {
        if (layer.type === 'adjustment') {
          return {
            ...layer,
            width: newW,
            height: newH,
            mask: layer.mask ? { ...layer.mask, x: layer.mask.x + dx, y: layer.mask.y + dy } : undefined,
          };
        }
        if (layer.type === 'gradient' && layer.gradientData) {
          return {
            ...layer,
            x: 0,
            y: 0,
            width: newW,
            height: newH,
            gradientData: offsetGradientData(layer.gradientData, dx, dy),
            mask: layer.mask ? { ...layer.mask, x: layer.mask.x + dx, y: layer.mask.y + dy } : undefined,
            smartFiltersMask: layer.smartFiltersMask
              ? {
                  ...layer.smartFiltersMask,
                  x: layer.smartFiltersMask.x + dx,
                  y: layer.smartFiltersMask.y + dy,
                }
              : undefined,
          };
        }
        return {
          ...layer,
          x: layer.x + dx,
          y: layer.y + dy,
          gradientData: layer.gradientData ? offsetGradientData(layer.gradientData, dx, dy) : undefined,
          smartObjectData: layer.smartObjectData
            ? {
                ...layer.smartObjectData,
                originalGradientData: layer.smartObjectData.originalGradientData
                  ? offsetGradientData(layer.smartObjectData.originalGradientData, dx, dy)
                  : undefined,
              }
            : undefined,
          mask: layer.mask ? { ...layer.mask, x: layer.mask.x + dx, y: layer.mask.y + dy } : undefined,
          smartFiltersMask: layer.smartFiltersMask
            ? {
                ...layer.smartFiltersMask,
                x: layer.smartFiltersMask.x + dx,
                y: layer.smartFiltersMask.y + dy,
              }
            : undefined,
        };
      });

      docRef.current = nextDoc;
      layersRef.current = nextLayers;
      setDoc(nextDoc);
      setLayers(nextLayers);
      setCropBox({ x: 0, y: 0, width: newW, height: newH, aspectRatio: cropBox.aspectRatio });
      setMirror(m => ({ ...m, axisX: Math.max(10, Math.min(newW - 10, m.axisX + dx)) }));
      const resetSel = surfaceStore.create(SELECTION_SURFACE_ID, newW, newH, [255, 255, 255, 0]);
      const nextSelState = syncSelectionFromSurface(resetSel);
      setFreeTransform(null);
      pushHistory(
        `Tamaño de Lienzo (${newW}×${newH})`,
        nextLayers,
        nextDoc,
        undefined,
        createSelectionSnapshot(nextSelState)
      );
    },
    [
      createSelectionSnapshot,
      cropBox.aspectRatio,
      docRef,
      layersRef,
      pushHistory,
      setCropBox,
      setDoc,
      setFreeTransform,
      setLayers,
      setMirror,
      syncSelectionFromSurface,
    ]
  );

  const handleRotateDocument = useCallback(
    async (op: DocumentRotateOp) => {
      const currentDoc = docRef.current;
      const sourceLayers = layersRef.current;
      const oldW = Math.max(1, Math.round(currentDoc.width));
      const oldH = Math.max(1, Math.round(currentDoc.height));
      const isSwap = op === 'cw90' || op === 'ccw90';
      const newW = isSwap ? oldH : oldW;
      const newH = isSwap ? oldW : oldH;
      const nextDoc: DocumentSettings = { ...currentDoc, width: newW, height: newH };
      const isFlip = op === 'flip-h' || op === 'flip-v';

      const rotateMaskForDoc = async (m: LayerMask | undefined): Promise<LayerMask | undefined> => {
        if (!m) return undefined;
        const mw = Math.max(1, Math.round(m.width || oldW));
        const mh = Math.max(1, Math.round(m.height || oldH));
        const origRot = (((m.rotation || 0) % 360) + 360) % 360;
        const rect = transformRectForDocumentOp(m.x, m.y, mw, mh, origRot, oldW, oldH, op);
        const nextRot = isFlip ? (360 - origRot) % 360 : origRot;

        let srcSurf = m.surfaceId ? surfaceStore.get(m.surfaceId) : undefined;
        if (!srcSurf && m.imageDataUrl) {
          const bg = m.backgroundValue ?? 255;
          const decoded = await imageWorkerClient.decodeDataUrlToRgba(m.imageDataUrl, mw, mh);
          const tmpId = m.surfaceId || `tmp_${m.id}`;
          srcSurf = surfaceStore.create(tmpId, mw, mh, [bg, bg, bg, 255], 1);
          srcSurf.loadFromFullRgba(decoded);
        }
        let nextSurfId = m.surfaceId;
        let nextVer = m.surfaceVersion;
        let nextThumb = m.thumbnailUrl;
        if (srcSurf) {
          const rgba = srcSurf.readRect(0, 0, srcSurf.width, srcSurf.height);
          const rotated = rotateOrFlipRgbaBuffer(rgba, srcSurf.width, srcSurf.height, op);
          nextSurfId = `surf_${m.id}_rot_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          const bg = m.backgroundValue ?? 255;
          const dstSurf = surfaceStore.create(nextSurfId, rotated.width, rotated.height, [bg, bg, bg, 255], 1);
          dstSurf.loadFromFullRgba(rotated.data);
          nextVer = dstSurf.version;
          nextThumb = surfaceStore.renderThumbnailDataUrl(nextSurfId);
        }
        return {
          ...m,
          x: Math.round(rect.x),
          y: Math.round(rect.y),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          rotation: nextRot,
          surfaceId: nextSurfId,
          surfaceVersion: nextVer,
          thumbnailUrl: nextThumb,
          imageDataUrl: '',
        };
      };

      const nextLayers: Layer[] = [];
      for (const layer of layersRef.current) {
        const nextMask = await rotateMaskForDoc(layer.mask);
        const nextFilterMask = await rotateMaskForDoc(layer.smartFiltersMask);

        if (layer.type === 'adjustment') {
          let nextAdj = layer.adjustmentData;
          if (nextAdj?.type === 'gradient-fill') {
            const deltaDeg = op === 'cw90' ? 90 : op === 'ccw90' ? 270 : op === '180' ? 180 : 0;
            const curAng = nextAdj.angle || 0;
            nextAdj = {
              ...nextAdj,
              angle: isFlip ? (360 - curAng) % 360 : (curAng + deltaDeg) % 360,
            };
          }
          nextLayers.push({
            ...layer,
            width: newW,
            height: newH,
            adjustmentData: nextAdj,
            mask: nextMask,
            smartFiltersMask: nextFilterMask,
          });
          continue;
        }

        if (layer.type === 'gradient' && layer.gradientData) {
          nextLayers.push({
            ...layer,
            x: 0,
            y: 0,
            width: newW,
            height: newH,
            rotation: 0,
            gradientData: transformGradientDataForDocumentOp(layer.gradientData, oldW, oldH, op),
            mask: nextMask,
            smartFiltersMask: nextFilterMask,
          });
          continue;
        }

        if (layer.type === 'group' || layer.type === 'empty') {
          nextLayers.push({
            ...layer,
            mask: nextMask,
            smartFiltersMask: nextFilterMask,
          });
          continue;
        }

        const lw = Math.max(1, Math.round(layer.width || oldW));
        const lh = Math.max(1, Math.round(layer.height || oldH));
        const origRot = (((layer.rotation || 0) % 360) + 360) % 360;

        if (isRasterBackedLayer(layer)) {
          const rect = transformRectForDocumentOp(layer.x, layer.y, lw, lh, origRot, oldW, oldH, op);
          const nextRot = isFlip ? (360 - origRot) % 360 : origRot;
          let srcSurf = layer.surfaceId ? surfaceStore.get(layer.surfaceId) : undefined;
          const fallbackUrl =
            layer.imageDataUrl ||
            (layer.type === 'smart_object' ? layer.smartObjectData?.originalImageDataUrl : undefined);
          if (!srcSurf && fallbackUrl) {
            const decoded = await imageWorkerClient.decodeDataUrlToRgba(
              fallbackUrl,
              lw,
              lh,
              currentDoc.colorSpace
            );
            const tmpId = layer.surfaceId || `tmp_${layer.id}`;
            srcSurf = surfaceStore.create(tmpId, lw, lh, [0, 0, 0, 0]);
            srcSurf.loadFromFullRgba(decoded);
          }
          let nextSurfId = layer.surfaceId;
          let nextVer = layer.surfaceVersion;
          let nextThumb = layer.thumbnailUrl;
          let nextBounds = layer.contentBounds;
          if (srcSurf) {
            nextSurfId = 'surf_rot_' + crypto.randomUUID();
            const dstSurf = surfaceStore.create(
              nextSurfId,
              isSwap ? srcSurf.height : srcSurf.width,
              isSwap ? srcSurf.width : srcSurf.height,
              [...srcSurf.defaultFill]
            );
            if (srcSurf.precision) transformNativeTiles(srcSurf, dstSurf, op);
            else
              dstSurf.loadFromFullRgba(
                rotateOrFlipRgbaBuffer(srcSurf.readFullRgba(), srcSurf.width, srcSurf.height, op).data
              );
            nextVer = dstSurf.version;
            nextThumb = surfaceStore.renderThumbnailDataUrl(nextSurfId);
            nextBounds = dstSurf.computeContentBounds();
          }
          nextLayers.push({
            ...layer,
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            rotation: nextRot,
            surfaceId: nextSurfId,
            surfaceVersion: nextVer,
            surfaceWidth: srcSurf ? (isSwap ? srcSurf.height : srcSurf.width) : layer.surfaceWidth,
            surfaceHeight: srcSurf ? (isSwap ? srcSurf.width : srcSurf.height) : layer.surfaceHeight,
            thumbnailUrl: nextThumb,
            imageDataUrl: '',
            contentBounds: nextBounds,
            mask: nextMask,
            smartFiltersMask: nextFilterMask,
          });
          continue;
        }

        if (layer.svgDataUrl || (layer.type === 'smart_object' && layer.smartObjectData?.originalSvgDataUrl)) {
          const rect = transformRectForDocumentOp(layer.x, layer.y, lw, lh, origRot, oldW, oldH, op);
          nextLayers.push({
            ...layer,
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            rotation: rect.rotation,
            mask: nextMask,
            smartFiltersMask: nextFilterMask,
          });
          continue;
        }

        const hasExplicitBox = Boolean(layer.width && layer.height && (layer.width !== oldW || layer.height !== oldH));
        const nextBaseRect = hasExplicitBox
          ? transformRectForDocumentOp(layer.x, layer.y, lw, lh, 0, oldW, oldH, op)
          : { x: 0, y: 0, width: newW, height: newH, rotation: 0 };

        const mapVec = (obj: VectorObject) =>
          transformVectorObjectForDocumentOp(
            obj,
            layer.x,
            layer.y,
            Math.round(nextBaseRect.x),
            Math.round(nextBaseRect.y),
            oldW,
            oldH,
            op
          );

        nextLayers.push({
          ...layer,
          x: Math.round(nextBaseRect.x),
          y: Math.round(nextBaseRect.y),
          width: hasExplicitBox ? Math.round(nextBaseRect.width) : layer.width ? newW : undefined,
          height: hasExplicitBox ? Math.round(nextBaseRect.height) : layer.height ? newH : undefined,
          objects: layer.objects ? layer.objects.map(mapVec) : layer.objects,
          gradientData: layer.gradientData
            ? transformGradientDataForDocumentOp(layer.gradientData, oldW, oldH, op)
            : undefined,
          smartObjectData: layer.smartObjectData
            ? {
                ...layer.smartObjectData,
                originalObjects: layer.smartObjectData.originalObjects?.map(mapVec),
                originalGradientData: layer.smartObjectData.originalGradientData
                  ? transformGradientDataForDocumentOp(
                      layer.smartObjectData.originalGradientData,
                      oldW,
                      oldH,
                      op
                    )
                  : undefined,
              }
            : undefined,
          mask: nextMask,
          smartFiltersMask: nextFilterMask,
        });
      }

      const opLabels: Record<DocumentRotateOp, string> = {
        cw90: 'Rotar Imagen 90° Horario',
        ccw90: 'Rotar Imagen 90° Antihorario',
        '180': 'Rotar Imagen 180°',
        'flip-h': 'Voltear Imagen Horizontalmente',
        'flip-v': 'Voltear Imagen Verticalmente',
      };

      if (docRef.current !== currentDoc || layersRef.current !== sourceLayers) return;
      docRef.current = nextDoc;
      layersRef.current = nextLayers;
      setDoc(nextDoc);
      setLayers(nextLayers);
      setCropBox({ x: 0, y: 0, width: newW, height: newH, aspectRatio: cropBox.aspectRatio });
      setMirror(m => ({ ...m, axisX: Math.max(10, Math.min(newW - 10, Math.round(newW / 2))) }));
      const resetSel = surfaceStore.create(SELECTION_SURFACE_ID, newW, newH, [255, 255, 255, 0]);
      const nextSelState = syncSelectionFromSurface(resetSel);
      setFreeTransform(null);
      pushHistory(
        opLabels[op],
        nextLayers,
        nextDoc,
        undefined,
        createSelectionSnapshot(nextSelState)
      );
    },
    [
      createSelectionSnapshot,
      cropBox.aspectRatio,
      docRef,
      layersRef,
      pushHistory,
      setCropBox,
      setDoc,
      setFreeTransform,
      setLayers,
      setMirror,
      syncSelectionFromSurface,
    ]
  );

  const handleChangeDocumentColorSpace = useCallback(
    async (nextColorSpace: WorkingColorSpace) => {
      const currentDoc = docRef.current;
      const sourceLayers = layersRef.current;
      const currentWorking = currentDoc.workingProfile || currentDoc.colorSpace || 'srgb';
      if (currentDoc.colorSpace === nextColorSpace && currentWorking === nextColorSpace) return;

      const nextDoc: DocumentSettings = {
        ...currentDoc,
        colorSpace: nextColorSpace,
        workingProfile: nextColorSpace,
        workingProfileName: getProfileDisplayName(nextColorSpace),
        workingCustomIccBase64: undefined,
      };

      const nextLayers = await Promise.all(
        layersRef.current.map(async layer => {
          if (!isRasterBackedLayer(layer)) return layer;
          const source = layer.surfaceId && surfaceStore.get(layer.surfaceId);
          if (source && source.precision) {
            const surf = source.clone('surf_cs_' + crypto.randomUUID());
            changePrecision(surf, source.precision.depth, nextColorSpace, true);
            surfaceStore.set(surf);
            return {
              ...layer,
              surfaceId: surf.id,
              surfaceVersion: surf.version,
              thumbnailUrl: surfaceStore.renderThumbnailDataUrl(surf.id),
            };
          }
          const srcUrl =
            layer.imageDataUrl ||
            (layer.type === 'smart_object' && layer.smartObjectData?.originalType === 'raster'
              ? layer.smartObjectData.originalImageDataUrl
              : undefined);
          if (!srcUrl) return layer;

          const w = Math.max(
            1,
            Math.round(
              layer.surfaceWidth ||
                (layer.type === 'smart_object' ? layer.smartObjectData?.originalWidth : undefined) ||
                layer.width ||
                currentDoc.width
            )
          );
          const h = Math.max(
            1,
            Math.round(
              layer.surfaceHeight ||
                (layer.type === 'smart_object' ? layer.smartObjectData?.originalHeight : undefined) ||
                layer.height ||
                currentDoc.height
            )
          );
          try {
            const rgba = await imageWorkerClient.decodeDataUrlToRgba(
              srcUrl,
              w,
              h,
              nextColorSpace
            );
            const sid = `surf_cs_${layer.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
            const surf = surfaceStore.create(sid, w, h, [0, 0, 0, 0]);
            surf.loadFromFullRgba(rgba);
            surfaceStore.registerDecodedSource(sid, srcUrl, nextColorSpace);
            return {
              ...layer,
              surfaceId: sid,
              surfaceVersion: surf.version,
              surfaceWidth: w,
              surfaceHeight: h,
              thumbnailUrl: surfaceStore.renderThumbnailDataUrl(sid),
              contentBounds: surf.computeContentBounds(),
            };
          } catch {
            return layer;
          }
        })
      );

      if (docRef.current !== currentDoc || layersRef.current !== sourceLayers) return;
      docRef.current = nextDoc;
      layersRef.current = nextLayers;
      setDoc(nextDoc);
      setLayers(nextLayers);
      pushHistory(
        nextColorSpace === 'display-p3'
          ? 'Cambiar perfil a Display P3'
          : 'Cambiar perfil a sRGB',
        nextLayers,
        nextDoc
      );
    },
    [docRef, layersRef, pushHistory, setDoc, setLayers]
  );

  const handleAssignProfile = useCallback(
    (
      target: 'document' | 'layer',
      profileId: ColorProfileId,
      customRecord?: CustomIccProfileRecord
    ) => {
      const currentDoc = docRef.current;
      const inline = customRecord?.base64 ??
        (profileId === currentDoc.workingProfile ? currentDoc.workingCustomIccBase64 : undefined);
      const profileName = getProfileDisplayName(profileId, customRecord?.name);
      const canvasCs = toCanvasWorkingColorSpace(profileId);

      if (target === 'document') {
        const nextDoc: DocumentSettings = {
          ...currentDoc,
          colorSpace: canvasCs,
          workingProfile: profileId,
          workingProfileName: profileName,
          workingCustomIccBase64: inline,
        };
        const nextLayers = layersRef.current.map(layer => {
          if (!isRasterBackedLayer(layer)) return layer;
          const nextInfo: LayerColorProfileInfo = {
            assignedProfileId: profileId,
            profileName,
            embeddedProfileName: profileName,
            assignedIccBase64: inline,
            cameraExif: layer.colorProfileInfo?.cameraExif,
            detectedSpace: layer.colorProfileInfo?.detectedSpace || 'srgb',
            status: 'matched',
            sourceColorModel: layer.colorProfileInfo?.sourceColorModel || 'RGB',
            appliedTransformLabel: `Asignado: ${profileName}`,
          };
          return {
            ...layer,
            colorProfileInfo: nextInfo,
            smartObjectData:
              layer.type === 'smart_object' && layer.smartObjectData
                ? { ...layer.smartObjectData, detectedColorProfile: profileName }
                : layer.smartObjectData,
          };
        });
        docRef.current = nextDoc;
        layersRef.current = nextLayers;
        setDoc(nextDoc);
        setLayers(nextLayers);
        pushHistory(`Asignar perfil al documento: ${profileName}`, nextLayers, nextDoc);
        return;
      }

      const workingProfile = currentDoc.workingProfile || currentDoc.colorSpace || 'srgb';
      const nextLayers = layersRef.current.map(layer => {
        if (layer.id !== activeLayerId) return layer;
        const nextInfo: LayerColorProfileInfo = {
          assignedProfileId: profileId,
          profileName,
          embeddedProfileName: profileName,
          assignedIccBase64: inline,
          cameraExif: layer.colorProfileInfo?.cameraExif,
          detectedSpace: layer.colorProfileInfo?.detectedSpace || 'srgb',
          status: profileId === workingProfile ? 'matched' : 'preserved-embedded',
          sourceColorModel: layer.colorProfileInfo?.sourceColorModel || 'RGB',
          appliedTransformLabel: `Perfil asignado: ${profileName}`,
        };
        return {
          ...layer,
          colorProfileInfo: nextInfo,
          smartObjectData:
            layer.type === 'smart_object' && layer.smartObjectData
              ? { ...layer.smartObjectData, detectedColorProfile: profileName }
              : layer.smartObjectData,
        };
      });
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(`Asignar perfil de capa: ${profileName}`, nextLayers);
    },
    [activeLayerId, docRef, layersRef, pushHistory, setDoc, setLayers]
  );

  const handleConvertToProfile = useCallback(
    async (
      target: 'document' | 'layer',
      profileId: ColorProfileId,
      intent: RenderingIntent,
      blackPointCompensation: boolean,
      customRecord?: CustomIccProfileRecord
    ) => {
      const currentDoc = docRef.current;
      const sourceLayers = layersRef.current;
      const settings = colorSettingsRef?.current || DEFAULT_COLOR_MANAGEMENT_SETTINGS;
      const dstProfileName = getProfileDisplayName(profileId, customRecord?.name);
      const inline = customRecord?.base64 ??
        (profileId === currentDoc.workingProfile ? currentDoc.workingCustomIccBase64 : undefined);
      const dstIccBytes = resolveCustomProfileBytes(
        profileId,
        settings.customProfiles,
        inline
      );
      const canvasCs = toCanvasWorkingColorSpace(profileId);
      const docWorking = currentDoc.workingProfile || currentDoc.colorSpace || 'srgb';

      const convertRasterLayer = async (layer: Layer): Promise<Layer> => {
        if (!isRasterBackedLayer(layer)) return layer;
        const existingSurf = layer.surfaceId ? surfaceStore.get(layer.surfaceId) : undefined;
        const w = Math.max(
          1,
          Math.round(
            existingSurf?.width || layer.surfaceWidth ||
              (layer.type === 'smart_object' ? layer.smartObjectData?.originalWidth : undefined) ||
              layer.width ||
              currentDoc.width
          )
        );
        const h = Math.max(
          1,
          Math.round(
            existingSurf?.height || layer.surfaceHeight ||
              (layer.type === 'smart_object' ? layer.smartObjectData?.originalHeight : undefined) ||
              layer.height ||
              currentDoc.height
          )
        );

        let srcRgba: Uint8ClampedArray | null = null;
        if (existingSurf) {
          srcRgba = existingSurf.readRect(0, 0, existingSurf.width, existingSurf.height);
        } else {
          const fallbackUrl =
            layer.imageDataUrl ||
            (layer.type === 'smart_object' && layer.smartObjectData?.originalType === 'raster'
              ? layer.smartObjectData.originalImageDataUrl
              : undefined);
          if (fallbackUrl) {
            srcRgba = await imageWorkerClient.decodeDataUrlToRgba(fallbackUrl, w, h, {
              workingProfile: docWorking,
              skipColorConversion: true,
            });
          }
        }
        if (!srcRgba) return layer;

        const srcProfileId = layer.colorProfileInfo?.assignedProfileId || docWorking;
        const srcProfileName = getProfileDisplayName(
          srcProfileId,
          layer.colorProfileInfo?.profileName
        );
        const srcIccBytes = resolveLayerIccBytes(
          layer.colorProfileInfo, docWorking, settings.customProfiles, currentDoc.workingCustomIccBase64
        );

        const convertedRgba = await transformRgbaBuffer(
          srcRgba,
          w,
          h,
          { id: srcProfileId, name: srcProfileName, iccBytes: srcIccBytes },
          { id: profileId, name: dstProfileName, iccBytes: dstIccBytes },
          {
            intent,
            blackPointCompensation,
            cicpBt709Treatment: settings.cicpBt709Treatment,
          }
        );

        const sid = `surf_cvt_${layer.id}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
        let surf = surfaceStore.create(sid, w, h, [0, 0, 0, 0]);
        surf.loadFromFullRgba(convertedRgba);
        if (existingSurf?.precision && !srcIccBytes && !dstIccBytes) {
          const native = existingSurf.clone(sid);
          changePrecision(native, existingSurf.precision.depth, normalizeBuiltinProfileId(profileId), true);
          surfaceStore.set(native);
          surf = native;
        }
        const needEncodedSmartOrig =
          layer.type === 'smart_object' &&
          layer.smartObjectData &&
          layer.smartObjectData.originalType === 'raster';
        const encodedUrl = needEncodedSmartOrig
          ? await imageWorkerClient.encodeRgbaToDataUrl(
              convertedRgba,
              w,
              h,
              'image/png',
              undefined,
              canvasCs
            )
          : '';
        if (encodedUrl) {
          surfaceStore.registerDecodedSource(sid, encodedUrl, canvasCs);
        }

        const nextInfo: LayerColorProfileInfo = {
          assignedProfileId: profileId,
          profileName: dstProfileName,
          embeddedProfileName: dstProfileName,
          assignedIccBase64: inline,
          cameraExif: layer.colorProfileInfo?.cameraExif,
          detectedSpace: layer.colorProfileInfo?.detectedSpace || 'srgb',
          status: target === 'document' || profileId === docWorking ? 'matched' : 'converted',
          sourceColorModel: 'RGB',
          appliedTransformLabel: `${srcProfileName} → ${dstProfileName}`,
        };

        return {
          ...layer,
          surfaceId: sid,
          surfaceVersion: surf.version,
          surfaceWidth: w,
          surfaceHeight: h,
          imageDataUrl: layer.type === 'raster' ? '' : layer.imageDataUrl,
          thumbnailUrl: surfaceStore.renderThumbnailDataUrl(sid),
          contentBounds: surf.computeContentBounds(),
          colorProfileInfo: nextInfo,
          smartObjectData:
            needEncodedSmartOrig && layer.smartObjectData
              ? {
                  ...layer.smartObjectData,
                  originalImageDataUrl: encodedUrl,
                  detectedColorProfile: dstProfileName,
                }
              : layer.smartObjectData,
        };
      };

      if (target === 'document') {
        const nextDoc: DocumentSettings = {
          ...currentDoc,
          colorSpace: canvasCs,
          workingProfile: profileId,
          workingProfileName: dstProfileName,
          workingCustomIccBase64: inline,
        };
        const nextLayers = await Promise.all(
          layersRef.current.map(layer => convertRasterLayer(layer))
        );
        if (docRef.current !== currentDoc || layersRef.current !== sourceLayers) return;
        docRef.current = nextDoc;
        layersRef.current = nextLayers;
        setDoc(nextDoc);
        setLayers(nextLayers);
        pushHistory(`Convertir documento a ${dstProfileName}`, nextLayers, nextDoc);
        return;
      }

      const nextLayers = await Promise.all(
        layersRef.current.map(layer =>
          layer.id === activeLayerId ? convertRasterLayer(layer) : Promise.resolve(layer)
        )
      );
      if (docRef.current !== currentDoc || layersRef.current !== sourceLayers) return;
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(`Convertir capa a ${dstProfileName}`, nextLayers);
    },
    [activeLayerId, colorSettingsRef, docRef, layersRef, pushHistory, setDoc, setLayers]
  );

  return {
    handlePrecision,
    handleImageSize,
    handleCanvasSize,
    handleRotateDocument,
    handleChangeDocumentColorSpace,
    handleAssignProfile,
    handleConvertToProfile,
  };
}
