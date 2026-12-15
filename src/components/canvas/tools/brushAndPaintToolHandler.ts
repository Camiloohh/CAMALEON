/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Point } from '../../../types/editor';
import { hexToRgba } from '../../../utils/color';
import {
  resolveEffectiveBrushPaintColor,
  rgbToGrayscaleValue,
} from '../../../utils/maskEngine';
import {
  expandSurfaceToCoverDocAndPoint,
  LayerSpatialRect,
  mapDocToSurfaceCoords,
  prepareScaledSurfaceForPaint,
} from '../../../engine/rasterSurfaceExpand';
import { surfaceStore } from '../../../engine/SurfaceStore';
import { TiledBrushSession, tiledFloodFillAsync } from '../../../engine/tiledBrushRunner';
import { TiledRetouchSession } from '../../../engine/retouchEngine';
import {
  extractCoalescedClientSamples,
  mergeClearAndStrokeSelectionDeltas,
  resolveEffectivePointerPressure,
} from '../canvasHelpers';
import { extractAdaptiveMarchingAntsPolylines } from '../../../engine/marchingAnts';
import { isLayerOrParentLocked } from '../../../utils/layerHitTest';
import { CanvasToolHandler } from './types';

function buildLockedPaintMessage(
  layerName: string,
  isEditingMaskActive: boolean,
  isEditingFilterMaskActive: boolean
): string {
  if (isEditingFilterMaskActive) {
    return 'La máscara de filtros está bloqueada. Desbloquea la capa para poder editarla.';
  }
  if (isEditingMaskActive) {
    return 'La máscara de capa está bloqueada. Desbloquea la capa para poder editarla.';
  }
  return `La capa "${layerName}" está bloqueada. Desbloquéala para poder pintar.`;
}

function isTempEyedropperActive(
  params: Parameters<CanvasToolHandler['onDown']>[0],
  altKey: boolean
): boolean {
  const isTemp =
    params.activeTool === 'brush' &&
    (altKey || params.isAltPressedRef.current) &&
    !params.isDrawingRef.current &&
    !params.isPanningRef.current;
  return params.activeTool === 'eyedropper' || isTemp;
}

export const brushAndPaintToolHandler: CanvasToolHandler = {
  id: 'brush-and-paint',

  onDown(params, state, ev, e) {
    const {
      document,
      activeLayer,
      activeTool,
      toolSettings,
      isEditingMaskActive,
      isEditingFilterMaskActive,
      maskForegroundColor,
      maskBackgroundColor,
      isAltPressedRef,
      isDrawingRef,
      setIsDrawing,
      strokeTargetTypeRef,
      brushSessionRef,
      retouchSessionRef,
      retouchAlignedOffsetRef,
      strokeLayerRef,
      strokeLayerRectRef,
      pendingExpandedRectRef,
      expandCounterRef,
      strokeModeRef,
      stabilizedPtRef,
      curveMidPtRef,
      lastRawPtRef,
      carryDistRef,
      dabCountRef,
      pendingStrokeDocPtsRef,
      buildRetouchSourceSnapshot,
      stampInitialDabOnSession,
      stampInitialRetouchDab,
      isEyedropperSamplingRef,
      setIsEyedropperSampling,
      liveSampledColorRef,
      sampleColorAtDocCoords,
      sampleColorDetailAtDocCoords,
      updatePointerOverlaysDom,
      rasterBoundsMapRef,
      setRasterBoundsVersion,
      getRasterBoundsCacheKey,
      transformOverridesRef,
      renderCompositorNow,
      scheduleCompositorRender,
      onCommitRasterChange,
      onSampleColor,
      onRequestRasterizeConfirm,
      onCommitMaskChange,
      onCommitFilterMaskChange,
      cloneSourceAnchor,
      onChangeCloneSourceAnchor,
      onNotifyRetouch,
    } = params;
    const {
      layersRef,
      tryCapturePointer,
      resolveTargetSurface,
      buildActiveSelectionClip,
    } = state;
    const { coords, pointerPressure } = ev;

    if (isTempEyedropperActive(params, e.altKey)) {
      tryCapturePointer(e);
      isEyedropperSamplingRef.current = true;
      setIsEyedropperSampling(true);
      const detail = sampleColorDetailAtDocCoords?.(coords) ?? undefined;
      const sampled = detail?.hex ?? sampleColorAtDocCoords(coords);
      if (sampled) {
        liveSampledColorRef.current = sampled;
        onSampleColor(sampled, detail);
        updatePointerOverlaysDom();
      }
      return true;
    }

    if (
      ((isEditingMaskActive && activeLayer?.mask) ||
        (isEditingFilterMaskActive && activeLayer?.smartFiltersMask)) &&
      (activeTool === 'brush' || activeTool === 'eraser' || activeTool === 'fill')
    ) {
      if (!activeLayer) return true;
      const isFilterMask = isEditingFilterMaskActive && Boolean(activeLayer.smartFiltersMask);
      if (isLayerOrParentLocked(layersRef.current, activeLayer)) {
        onNotifyRetouch?.({
          type: 'error',
          message: buildLockedPaintMessage(activeLayer.name, !isFilterMask, isFilterMask),
        });
        return true;
      }
      if (!activeLayer.visible) return true;
      const mask = isFilterMask ? activeLayer.smartFiltersMask! : activeLayer.mask!;
      let surf = resolveTargetSurface(activeLayer, isFilterMask ? 'filter-mask' : 'mask');
      let effMaskRect: LayerSpatialRect = {
        x: mask.x || 0,
        y: mask.y || 0,
        width: mask.width || surf.width,
        height: mask.height || surf.height,
        rotation: mask.rotation || 0,
      };
      let expandedMaskRect: { x: number; y: number; width: number; height: number } | null = null;
      expandCounterRef.current += 1;
      const maskExpId = `${isFilterMask ? 'fmask' : 'mask'}_${activeLayer.id}_exp_${Date.now()}_${expandCounterRef.current}`;
      const expanded =
        prepareScaledSurfaceForPaint({
          surface: surf,
          newSurfaceId: maskExpId,
          docWidth: document.width,
          docHeight: document.height,
          pointerDocPt: coords,
          pointerMarginPx: Math.max(64, Math.ceil(toolSettings.brushSize)),
          layerRect: effMaskRect,
        }) ||
        expandSurfaceToCoverDocAndPoint({
          surface: surf,
          newSurfaceId: maskExpId,
          docWidth: document.width,
          docHeight: document.height,
          pointerDocPt: coords,
          pointerMarginPx: Math.max(64, Math.ceil(toolSettings.brushSize)),
          layerRect: effMaskRect,
        });
      if (expanded) {
        surfaceStore.set(expanded.surface);
        surf = expanded.surface;
        expandedMaskRect = expanded.nextRect;
        effMaskRect = {
          ...expanded.nextRect,
          rotation: effMaskRect.rotation,
        };
        const updatedMaskObj = {
          ...mask,
          x: expanded.nextRect.x,
          y: expanded.nextRect.y,
          width: expanded.nextRect.width,
          height: expanded.nextRect.height,
          surfaceId: surf.id,
        };
        transformOverridesRef.current.set(
          activeLayer.id,
          isFilterMask ? { filterMask: updatedMaskObj } : { mask: updatedMaskObj }
        );
      }

      const paintHex = resolveEffectiveBrushPaintColor(
        'mask',
        activeTool,
        maskForegroundColor,
        maskBackgroundColor,
        toolSettings.brushColor
      );
      const rgbaPaint = hexToRgba(paintHex, 255);
      const targetLum = rgbToGrayscaleValue(rgbaPaint.r, rgbaPaint.g, rgbaPaint.b);

      const maskCoords = mapDocToSurfaceCoords(
        coords,
        effMaskRect.x,
        effMaskRect.y,
        effMaskRect.width,
        effMaskRect.height,
        surf.width,
        surf.height,
        effMaskRect.rotation
      );
      const maskSelClip = buildActiveSelectionClip(surf.width, surf.height, effMaskRect);

      if (activeTool === 'fill') {
        void tiledFloodFillAsync(
          surf,
          Math.round(maskCoords.x),
          Math.round(maskCoords.y),
          { r: targetLum, g: targetLum, b: targetLum, a: 255 },
          toolSettings.fillTolerance,
          maskSelClip
        ).then(delta => {
          if (!expandedMaskRect || !delta) {
            transformOverridesRef.current.delete(activeLayer.id);
          }
          if (delta) {
            const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
            renderCompositorNow(1);
            if (isFilterMask) {
              onCommitFilterMaskChange?.(activeLayer.id, {
                surfaceId: surf.id,
                surfaceVersion: surf.version,
                thumbnailUrl: thumb,
                delta,
                maskRectUpdates: expandedMaskRect || undefined,
                actionName: 'Relleno en Máscara de Filtros',
              });
            } else {
              onCommitMaskChange?.(activeLayer.id, {
                surfaceId: surf.id,
                surfaceVersion: surf.version,
                thumbnailUrl: thumb,
                delta,
                maskRectUpdates: expandedMaskRect || undefined,
                actionName: 'Relleno en Máscara',
              });
            }
          }
        });
        return true;
      }

      const session = new TiledBrushSession(
        surf,
        'mask',
        [targetLum, targetLum, targetLum],
        targetLum,
        toolSettings.brushOpacity,
        maskSelClip
      );
      brushSessionRef.current = session;
      strokeModeRef.current = activeTool === 'eraser' ? 'eraser' : 'brush';
      strokeTargetTypeRef.current = isFilterMask ? 'filter-mask' : 'mask';
      strokeLayerRef.current = activeLayer;
      strokeLayerRectRef.current = effMaskRect;
      pendingExpandedRectRef.current = expandedMaskRect;

      tryCapturePointer(e);
      const maskCoordsWithPressure: Point = { ...maskCoords, pressure: pointerPressure };
      const docPtWithPressure: Point = { ...coords, pressure: pointerPressure };
      isDrawingRef.current = true;
      setIsDrawing(true);
      stabilizedPtRef.current = maskCoordsWithPressure;
      curveMidPtRef.current = maskCoordsWithPressure;
      lastRawPtRef.current = maskCoordsWithPressure;
      carryDistRef.current = 0;
      dabCountRef.current = 0;
      pendingStrokeDocPtsRef.current = [];

      stampInitialDabOnSession(
        session,
        maskCoordsWithPressure,
        docPtWithPressure,
        effMaskRect.x,
        effMaskRect.y,
        effMaskRect.width,
        effMaskRect.height,
        effMaskRect.rotation
      );
      scheduleCompositorRender(1, 'settled');
      return true;
    }

    if (activeTool === 'brush' || activeTool === 'eraser' || activeTool === 'fill') {
      if (!activeLayer) return true;
      if (isLayerOrParentLocked(layersRef.current, activeLayer)) {
        onNotifyRetouch?.({
          type: 'error',
          message: buildLockedPaintMessage(
            activeLayer.name,
            isEditingMaskActive,
            isEditingFilterMaskActive
          ),
        });
        return true;
      }
      if (!activeLayer.visible) return true;

      if (activeLayer.type !== 'raster' && activeLayer.type !== 'empty') {
        onRequestRasterizeConfirm?.(activeLayer.id, activeLayer.name, activeLayer.type);
        return true;
      }

      let surf = resolveTargetSurface(activeLayer, 'layer');
      let effLayerRect: LayerSpatialRect = {
        x: activeLayer.x || 0,
        y: activeLayer.y || 0,
        width: activeLayer.width || surf.width,
        height: activeLayer.height || surf.height,
        rotation: activeLayer.rotation || 0,
      };
      let expandedLayerRect: { x: number; y: number; width: number; height: number } | null = null;
      expandCounterRef.current += 1;
      const layerExpId = `layer_${activeLayer.id}_exp_${Date.now()}_${expandCounterRef.current}`;
      const expanded =
        // Keep the native sampling grid for technical maps, even on scaled layers.
        (!activeLayer.technicalMapMeta && prepareScaledSurfaceForPaint({
          surface: surf,
          newSurfaceId: layerExpId,
          docWidth: document.width,
          docHeight: document.height,
          pointerDocPt: coords,
          pointerMarginPx: Math.max(64, Math.ceil(toolSettings.brushSize)),
          layerRect: effLayerRect,
        })) ||
        expandSurfaceToCoverDocAndPoint({
          surface: surf,
          newSurfaceId: layerExpId,
          docWidth: document.width,
          docHeight: document.height,
          pointerDocPt: coords,
          pointerMarginPx: Math.max(64, Math.ceil(toolSettings.brushSize)),
          layerRect: effLayerRect,
        });
      if (expanded) {
        surfaceStore.set(expanded.surface);
        surf = expanded.surface;
        expandedLayerRect = expanded.nextRect;
        effLayerRect = {
          ...expanded.nextRect,
          rotation: effLayerRect.rotation,
        };
        transformOverridesRef.current.set(activeLayer.id, {
          surfaceId: surf.id,
          x: expanded.nextRect.x,
          y: expanded.nextRect.y,
          width: expanded.nextRect.width,
          height: expanded.nextRect.height,
        });
      }

      const rgba = hexToRgba(toolSettings.brushColor, 255);
      const layerCoords = mapDocToSurfaceCoords(
        coords,
        effLayerRect.x,
        effLayerRect.y,
        effLayerRect.width,
        effLayerRect.height,
        surf.width,
        surf.height,
        effLayerRect.rotation
      );
      const layerSelClip = buildActiveSelectionClip(surf.width, surf.height, effLayerRect);

      if (activeTool === 'fill') {
        void tiledFloodFillAsync(
          surf,
          Math.round(layerCoords.x),
          Math.round(layerCoords.y),
          { r: rgba.r, g: rgba.g, b: rgba.b, a: 255 },
          toolSettings.fillTolerance,
          layerSelClip
        ).then(delta => {
          if (!expandedLayerRect || !delta) {
            transformOverridesRef.current.delete(activeLayer.id);
          }
          if (delta) {
            const bounds = surf.computeContentBounds();
            rasterBoundsMapRef.current.set(
              getRasterBoundsCacheKey({ ...activeLayer, surfaceId: surf.id }, surf),
              bounds
            );
            setRasterBoundsVersion(v => v + 1);
            const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
            renderCompositorNow(1);
            onCommitRasterChange(activeLayer.id, {
              surfaceId: surf.id,
              surfaceVersion: surf.version,
              thumbnailUrl: thumb,
              delta,
              bounds,
              layerRectUpdates: expandedLayerRect || undefined,
              actionName: 'Relleno de color',
            });
          }
        });
        return true;
      }

      const session = new TiledBrushSession(
        surf,
        activeTool === 'eraser' ? 'eraser' : 'brush',
        [rgba.r, rgba.g, rgba.b],
        0,
        toolSettings.brushOpacity,
        layerSelClip
      );
      brushSessionRef.current = session;
      strokeModeRef.current = activeTool === 'eraser' ? 'eraser' : 'brush';
      strokeTargetTypeRef.current = 'layer';
      strokeLayerRef.current = activeLayer;
      strokeLayerRectRef.current = effLayerRect;
      pendingExpandedRectRef.current = expandedLayerRect;

      tryCapturePointer(e);
      const layerCoordsWithPressure: Point = { ...layerCoords, pressure: pointerPressure };
      const docPtWithPressure: Point = { ...coords, pressure: pointerPressure };
      isDrawingRef.current = true;
      setIsDrawing(true);
      stabilizedPtRef.current = layerCoordsWithPressure;
      curveMidPtRef.current = layerCoordsWithPressure;
      lastRawPtRef.current = layerCoordsWithPressure;
      carryDistRef.current = 0;
      dabCountRef.current = 0;
      pendingStrokeDocPtsRef.current = [];

      stampInitialDabOnSession(
        session,
        layerCoordsWithPressure,
        docPtWithPressure,
        effLayerRect.x,
        effLayerRect.y,
        effLayerRect.width,
        effLayerRect.height,
        effLayerRect.rotation
      );
      scheduleCompositorRender(1, 'settled');
      return true;
    }

    if (activeTool === 'clone-stamp' || activeTool === 'healing-brush') {
      if (!activeLayer) return true;
      if (isLayerOrParentLocked(layersRef.current, activeLayer)) {
        onNotifyRetouch?.({
          type: 'error',
          message: buildLockedPaintMessage(
            activeLayer.name,
            isEditingMaskActive,
            isEditingFilterMaskActive
          ),
        });
        return true;
      }
      if (!activeLayer.visible) return true;
      if (isEditingMaskActive || isEditingFilterMaskActive) {
        onNotifyRetouch?.({
          type: 'info',
          message: 'Sal de la edición de máscara para usar herramientas de retoque sobre la capa.',
        });
        return true;
      }

      if (e.altKey || isAltPressedRef.current) {
        onChangeCloneSourceAnchor?.({
          docX: Math.round(coords.x),
          docY: Math.round(coords.y),
        });
        retouchAlignedOffsetRef.current = null;
        return true;
      }

      if (activeLayer.type !== 'raster' && activeLayer.type !== 'empty') {
        onRequestRasterizeConfirm?.(activeLayer.id, activeLayer.name, activeLayer.type);
        return true;
      }

      if (activeTool === 'clone-stamp' && !cloneSourceAnchor) {
        onNotifyRetouch?.({
          type: 'info',
          message: 'Mantén Alt + Clic sobre la imagen para definir el origen del Tampón de Clonar.',
        });
        return true;
      }

      const healingMode =
        (toolSettings.healingMode ?? 'spot') === 'sampled' && cloneSourceAnchor
          ? 'sampled'
          : 'spot';
      const cloneAligned = toolSettings.cloneAligned ?? true;
      let sourceOffset: Point = { x: 0, y: 0 };
      if (cloneSourceAnchor) {
        if (cloneAligned) {
          if (!retouchAlignedOffsetRef.current) {
            retouchAlignedOffsetRef.current = {
              x: cloneSourceAnchor.docX - coords.x,
              y: cloneSourceAnchor.docY - coords.y,
            };
          }
          sourceOffset = retouchAlignedOffsetRef.current;
        } else {
          sourceOffset = {
            x: cloneSourceAnchor.docX - coords.x,
            y: cloneSourceAnchor.docY - coords.y,
          };
        }
      }

      let surf = resolveTargetSurface(activeLayer, 'layer');
      let effLayerRect: LayerSpatialRect = {
        x: activeLayer.x || 0,
        y: activeLayer.y || 0,
        width: activeLayer.width || surf.width,
        height: activeLayer.height || surf.height,
        rotation: activeLayer.rotation || 0,
      };
      let expandedLayerRect: { x: number; y: number; width: number; height: number } | null = null;
      expandCounterRef.current += 1;
      const layerExpId = `layer_${activeLayer.id}_exp_${Date.now()}_${expandCounterRef.current}`;
      const expanded =
        // Keep the native sampling grid for technical maps, even on scaled layers.
        (!activeLayer.technicalMapMeta && prepareScaledSurfaceForPaint({
          surface: surf,
          newSurfaceId: layerExpId,
          docWidth: document.width,
          docHeight: document.height,
          pointerDocPt: coords,
          pointerMarginPx: Math.max(64, Math.ceil(toolSettings.brushSize)),
          layerRect: effLayerRect,
        })) ||
        expandSurfaceToCoverDocAndPoint({
          surface: surf,
          newSurfaceId: layerExpId,
          docWidth: document.width,
          docHeight: document.height,
          pointerDocPt: coords,
          pointerMarginPx: Math.max(64, Math.ceil(toolSettings.brushSize)),
          layerRect: effLayerRect,
        });
      if (expanded) {
        surfaceStore.set(expanded.surface);
        surf = expanded.surface;
        expandedLayerRect = expanded.nextRect;
        effLayerRect = {
          ...expanded.nextRect,
          rotation: effLayerRect.rotation,
        };
        transformOverridesRef.current.set(activeLayer.id, {
          surfaceId: surf.id,
          x: expanded.nextRect.x,
          y: expanded.nextRect.y,
          width: expanded.nextRect.width,
          height: expanded.nextRect.height,
        });
      }

      const layerCoords = mapDocToSurfaceCoords(
        coords,
        effLayerRect.x,
        effLayerRect.y,
        effLayerRect.width,
        effLayerRect.height,
        surf.width,
        surf.height,
        effLayerRect.rotation
      );
      const layerSelClip = buildActiveSelectionClip(surf.width, surf.height, effLayerRect);
      const { sourceSnapshot, baseLayerSnapshot } = buildRetouchSourceSnapshot(
        layersRef.current,
        document,
        activeLayer,
        toolSettings.cloneSampleAllLayers ?? false
      );

      const retouchSession = new TiledRetouchSession({
        surface: surf,
        tool: activeTool,
        healingMode,
        sourceSnapshot,
        baseLayerSnapshot,
        sourceOffset,
        opacityPct: toolSettings.brushOpacity,
        layerX: effLayerRect.x,
        layerY: effLayerRect.y,
        layerW: effLayerRect.width,
        layerH: effLayerRect.height,
        layerRotationDeg: effLayerRect.rotation,
        selectionClip: layerSelClip,
      });

      retouchSessionRef.current = retouchSession;
      strokeModeRef.current = 'brush';
      strokeTargetTypeRef.current = 'layer';
      strokeLayerRef.current = activeLayer;
      strokeLayerRectRef.current = effLayerRect;
      pendingExpandedRectRef.current = expandedLayerRect;

      tryCapturePointer(e);
      const layerCoordsWithPressure: Point = { ...layerCoords, pressure: pointerPressure };
      isDrawingRef.current = true;
      setIsDrawing(true);
      stabilizedPtRef.current = layerCoordsWithPressure;
      curveMidPtRef.current = layerCoordsWithPressure;
      lastRawPtRef.current = layerCoordsWithPressure;
      carryDistRef.current = 0;
      dabCountRef.current = 0;
      pendingStrokeDocPtsRef.current = [];

      stampInitialRetouchDab(retouchSession, layerCoordsWithPressure);
      renderCompositorNow(1, 'settled');
      return true;
    }

    return false;
  },

  onMove(params, _state, ev, e) {
    const {
      getDocCoordsFromClient,
      mouseScreenPosRef,
      isDrawingRef,
      brushSessionRef,
      retouchSessionRef,
      pendingStrokeDocPtsRef,
      scheduleStrokeFlush,
      isEyedropperSamplingRef,
      liveSampledColorRef,
      sampleColorAtDocCoords,
      sampleColorDetailAtDocCoords,
      updatePointerOverlaysDom,
      onSampleColor,
    } = params;
    const { coords, nativeEv, rect } = ev;

    if (isEyedropperSamplingRef.current) {
      const detail = sampleColorDetailAtDocCoords?.(coords) ?? undefined;
      const sampled = detail?.hex ?? sampleColorAtDocCoords(coords);
      if (sampled) {
        liveSampledColorRef.current = sampled;
        onSampleColor(sampled, detail);
        updatePointerOverlaysDom();
      }
      return true;
    }

    if (isDrawingRef.current && (brushSessionRef.current || retouchSessionRef.current)) {
      const samples = extractCoalescedClientSamples(
        nativeEv,
        e.clientX,
        e.clientY,
        'pressure' in e && typeof e.pressure === 'number' ? e.pressure : 0.5,
        'pointerType' in e && e.pointerType ? e.pointerType : 'mouse'
      );
      for (const s of samples) {
        const pt = getDocCoordsFromClient(s.clientX, s.clientY);
        pendingStrokeDocPtsRef.current.push({
          x: pt.x,
          y: pt.y,
          pressure: resolveEffectivePointerPressure(s.pointerType, s.pressure),
        });
      }
      const lastSample = samples[samples.length - 1];
      if (rect && lastSample) {
        mouseScreenPosRef.current = { x: lastSample.clientX - rect.left, y: lastSample.clientY - rect.top };
      }
      scheduleStrokeFlush();
      return true;
    }

    return false;
  },

  onUp(params, state, e) {
    const {
      isDrawingRef,
      setIsDrawing,
      strokeTargetTypeRef,
      brushSessionRef,
      retouchSessionRef,
      strokeSelectionBrushModeRef,
      pendingSelectionClearDeltaRef,
      strokeLayerRef,
      strokeLayerRectRef,
      pendingExpandedRectRef,
      strokeModeRef,
      stabilizedPtRef,
      curveMidPtRef,
      lastRawPtRef,
      pendingStrokeDocPtsRef,
      strokeRafRef,
      processStrokePoints,
      processRetouchStrokePoints,
      isEyedropperSamplingRef,
      setIsEyedropperSampling,
      liveSampledColorRef,
      getDocCoordsFromClient,
      sampleColorAtDocCoords,
      sampleColorDetailAtDocCoords,
      onSampleColor,
      updatePointerOverlaysDom,
      cachedAntsPolylinesRef,
      drawMarchingAntsNow,
      setLiveSelectionBrushActive,
      rasterBoundsMapRef,
      setRasterBoundsVersion,
      getRasterBoundsCacheKey,
      transformOverridesRef,
      renderCompositorNow,
      onCommitRasterChange,
      onCommitMaskChange,
      onCommitFilterMaskChange,
      onCommitSelectionChange,
    } = params;
    const { mirrorRef } = state;

    let handled = false;
    if (isEyedropperSamplingRef.current) {
      if (e?.type !== 'pointercancel') {
        let releaseDetail = undefined;
        let releaseHex: string | null = null;
        if (e && 'clientX' in e) {
          const releaseCoords = getDocCoordsFromClient(e.clientX, e.clientY);
          releaseDetail = sampleColorDetailAtDocCoords?.(releaseCoords) ?? undefined;
          releaseHex = releaseDetail?.hex ?? sampleColorAtDocCoords(releaseCoords);
        }
        const finalHex = releaseHex ?? liveSampledColorRef.current;
        if (finalHex) {
          onSampleColor(finalHex, releaseDetail, { commitRecent: true });
        }
      }
      isEyedropperSamplingRef.current = false;
      setIsEyedropperSampling(false);
      liveSampledColorRef.current = null;
      updatePointerOverlaysDom();
      handled = true;
    }

    if (isDrawingRef.current && brushSessionRef.current) {
      if (strokeRafRef.current !== null) {
        cancelAnimationFrame(strokeRafRef.current);
        strokeRafRef.current = null;
      }
      const remainingPts = pendingStrokeDocPtsRef.current;
      pendingStrokeDocPtsRef.current = [];
      processStrokePoints(remainingPts, true);

      const session = brushSessionRef.current;
      const targetLayer = strokeLayerRef.current;
      const expandedRect = pendingExpandedRectRef.current;
      const strokeType = strokeTargetTypeRef.current;
      const isMaskStroke = strokeType === 'mask';
      const isFilterMaskStroke = strokeType === 'filter-mask';
      const isSelectionStroke = strokeType === 'selection';
      const clearDelta = pendingSelectionClearDeltaRef.current;
      const mode = strokeModeRef.current;
      const { delta } = session.commit();

      isDrawingRef.current = false;
      setIsDrawing(false);
      setLiveSelectionBrushActive(false);
      brushSessionRef.current = null;
      pendingSelectionClearDeltaRef.current = null;
      stabilizedPtRef.current = null;
      curveMidPtRef.current = null;
      lastRawPtRef.current = null;
      strokeLayerRef.current = null;
      strokeLayerRectRef.current = null;
      pendingExpandedRectRef.current = null;
      strokeTargetTypeRef.current = 'layer';

      if (isSelectionStroke) {
        const finalDelta = clearDelta
          ? mergeClearAndStrokeSelectionDeltas(clearDelta, delta)
          : delta;
        cachedAntsPolylinesRef.current = extractAdaptiveMarchingAntsPolylines(session.surface, 128).polylines;
        drawMarchingAntsNow();
        onCommitSelectionChange?.({
          delta: finalDelta,
          actionName:
            strokeSelectionBrushModeRef.current === 'subtract'
              ? 'Restar con Pincel de Selección'
              : 'Pincel de Selección',
        });
      } else if (targetLayer) {
        if (!expandedRect) {
          transformOverridesRef.current.delete(targetLayer.id);
        }
        const surf = session.surface;
        const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
        renderCompositorNow(1, 'settled');

        if (isFilterMaskStroke) {
          onCommitFilterMaskChange?.(targetLayer.id, {
            surfaceId: surf.id,
            surfaceVersion: surf.version,
            thumbnailUrl: thumb,
            delta,
            maskRectUpdates: expandedRect || undefined,
            actionName: mirrorRef.current?.enabled
              ? 'Pincel en Máscara de Filtros (Espejo)'
              : mode === 'eraser'
              ? 'Borrador en Máscara de Filtros'
              : 'Pincel en Máscara de Filtros',
          });
        } else if (isMaskStroke) {
          onCommitMaskChange?.(targetLayer.id, {
            surfaceId: surf.id,
            surfaceVersion: surf.version,
            thumbnailUrl: thumb,
            delta,
            maskRectUpdates: expandedRect || undefined,
            actionName: mirrorRef.current?.enabled
              ? 'Pincel en Máscara (Espejo)'
              : mode === 'eraser'
              ? 'Borrador en Máscara'
              : 'Pincel en Máscara',
          });
        } else {
          const bounds = surf.computeContentBounds();
          rasterBoundsMapRef.current.set(
            getRasterBoundsCacheKey({ ...targetLayer, surfaceId: surf.id }, surf),
            bounds
          );
          setRasterBoundsVersion(v => v + 1);
          onCommitRasterChange(targetLayer.id, {
            surfaceId: surf.id,
            surfaceVersion: surf.version,
            thumbnailUrl: thumb,
            delta,
            bounds,
            layerRectUpdates: expandedRect || undefined,
            actionName: mirrorRef.current?.enabled
              ? 'Pincel con Simetría Espejo'
              : mode === 'eraser'
              ? 'Borrador'
              : 'Pincel',
          });
        }
      }
      return true;
    }

    if (isDrawingRef.current && retouchSessionRef.current) {
      if (strokeRafRef.current !== null) {
        cancelAnimationFrame(strokeRafRef.current);
        strokeRafRef.current = null;
      }
      const remainingPts = pendingStrokeDocPtsRef.current;
      pendingStrokeDocPtsRef.current = [];
      processRetouchStrokePoints(remainingPts, true);

      const session = retouchSessionRef.current;
      const targetLayer = strokeLayerRef.current;
      const expandedRect = pendingExpandedRectRef.current;
      const { delta } = session.commit();

      isDrawingRef.current = false;
      setIsDrawing(false);
      retouchSessionRef.current = null;
      stabilizedPtRef.current = null;
      curveMidPtRef.current = null;
      lastRawPtRef.current = null;
      strokeLayerRef.current = null;
      strokeLayerRectRef.current = null;
      pendingExpandedRectRef.current = null;
      strokeTargetTypeRef.current = 'layer';

      if (targetLayer) {
        if (!expandedRect) {
          transformOverridesRef.current.delete(targetLayer.id);
        }
        const surf = session.surface;
        const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
        renderCompositorNow(1, 'settled');
        const bounds = surf.computeContentBounds();
        rasterBoundsMapRef.current.set(
          getRasterBoundsCacheKey({ ...targetLayer, surfaceId: surf.id }, surf),
          bounds
        );
        setRasterBoundsVersion(v => v + 1);
        onCommitRasterChange(targetLayer.id, {
          surfaceId: surf.id,
          surfaceVersion: surf.version,
          thumbnailUrl: thumb,
          delta,
          bounds,
          layerRectUpdates: expandedRect || undefined,
          actionName: session.tool === 'clone-stamp' ? 'Tampón de Clonar' : 'Pincel Corrector',
        });
      }
      return true;
    }

    return handled;
  },
};
