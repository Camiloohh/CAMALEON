/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { VectorObject } from '../../../types/editor';
import type { GradientLayerData } from '../../../types/gradient';
import { gradientAspectAt, gradientEnd, gradientStarRatioAt, gradientVector, rotateGradient } from '../../../utils/gradientEditing';
import { cloneGradientData, createDefaultGradientData } from '../../../utils/gradientEngine';
import { isGuideInsideRange } from '../../../utils/guides';
import {
  findTopmostUnlockedLayerHit,
  isLayerOrParentLocked,
  isLayerOrParentHiddenDeep,
} from '../../../utils/layerHitTest';
import { textGuide } from '../../../utils/vector';
import { nearestPathOffset } from '../../../utils/pathText';
import { getVisualLayersTopToBottom } from '../../../utils/layerHitTest';
import { computeTextBoundingBox } from '../../../utils/textLayout';
import { computeSnappedCropBoxUpdate } from '../canvasHelpers';
import { surfaceStore } from '../../../engine/SurfaceStore';
import { GuideDragState } from '../types';
import { CanvasToolHandler } from './types';

export const cropGradientShapeToolHandler: CanvasToolHandler = {
  id: 'crop-gradient-shape',

  onDown(params, state, ev, e) {
    const {
      document,
      layers,
      activeLayerId,
      activeLayer,
      activeTool,
      isEditingMaskActive,
      isEditingFilterMaskActive,
      startRotateViewGesture,
      handleZoomClick,
      panRef,
      startPanRef,
      setIsPanning,
      isSpacePressedRef,
      editingTextId,
      editingTextIdRef,
      setEditingTextId,
      setEditingContent,
      onCommitInlineTextEdit,
      onSelectLayer,
      onSelectVectorObject,
      onCommitHistory,
      onRequestRasterizeConfirm,
      onNotifyRetouch,
    } = params;
    const {
      setShapeStart,
      setShapeCurrent,
      commitGradientDrag,
      textBoxDragRef,
      setTextBoxDrag,
      gradientSettingsRef,
      tryCapturePointer,
      snapGradientPoint,
    } = state;
    const { coords } = ev;

    if (e.button === 1 || activeTool === 'hand' || isSpacePressedRef.current) {
      tryCapturePointer(e);
      startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
      setIsPanning(true);
      return true;
    }

    if (activeTool === 'rotate-view') {
      tryCapturePointer(e);
      startRotateViewGesture(e);
      return true;
    }

    if (activeTool === 'zoom') {
      handleZoomClick(e);
      return true;
    }

    if (activeTool === 'text') {
      if (editingTextIdRef?.current || editingTextId) {
        if (onCommitInlineTextEdit) {
          onCommitInlineTextEdit();
        } else {
          setEditingTextId(null);
          onCommitHistory?.('Editar Texto');
        }
        return true;
      }
      const textHit = findTopmostUnlockedLayerHit({
        layers,
        docX: coords.x,
        docY: coords.y,
        docWidth: document.width,
        docHeight: document.height,
        getSurface: l => surfaceStore.get(l.surfaceId || `layer_${l.id}`),
        getMaskSurface: l => (l.mask?.surfaceId ? surfaceStore.get(l.mask.surfaceId) : null),
        vectorFilter: o => o.type === 'text',
      });

      if (!e.shiftKey && textHit && textHit.kind === 'vector') {
        if (onSelectLayer && textHit.layer.id !== activeLayerId) {
          onSelectLayer(textHit.layer.id, { fromCanvas: true });
        }
        onSelectVectorObject(textHit.obj.id);
        setEditingTextId(textHit.obj.id);
        setEditingContent(textHit.obj.text || '');
        return true;
      }

      tryCapturePointer(e);
      const nextDrag = {
        startX: coords.x,
        startY: coords.y,
        curX: coords.x,
        curY: coords.y,
      };
      textBoxDragRef.current = nextDrag;
      setTextBoxDrag(nextDrag);
      return true;
    }

    if (activeTool === 'shape') {
      tryCapturePointer(e);
      setShapeStart(coords);
      setShapeCurrent(coords);
      return true;
    }

    if (activeTool === 'gradient') {
      const gs = gradientSettingsRef.current;
      const isSurfaceApplyMode =
        isEditingMaskActive || isEditingFilterMaskActive || gs?.targetMode === 'raster';

      if (
        !isSurfaceApplyMode &&
        activeLayer?.type === 'gradient' &&
        activeLayer.gradientData
      ) {
        if (isLayerOrParentLocked(layers, activeLayer) || isLayerOrParentHiddenDeep(layers, activeLayer)) {
          onNotifyRetouch?.({ type: 'error', message: 'Para editar el degradado, muestra y desbloquea la capa y su grupo.' });
          return true;
        }
        const origData = cloneGradientData(activeLayer.gradientData);
        const startPt = snapGradientPoint(coords, e.ctrlKey || e.metaKey);
        const previewData: GradientLayerData = {
          ...cloneGradientData(origData),
          centerX: startPt.x,
          centerY: startPt.y,
          endX: startPt.x,
          endY: startPt.y,
        };
        commitGradientDrag({
          kind: 'edit-vector',
          layerId: activeLayer.id,
          startX: startPt.x,
          startY: startPt.y,
          currentX: startPt.x,
          currentY: startPt.y,
          origData,
          previewData,
        });
        return true;
      }

      if (isSurfaceApplyMode) {
        if (!activeLayer) return true;
        if (isLayerOrParentLocked(layers, activeLayer)) {
          onNotifyRetouch?.({
            type: 'error',
            message: isEditingFilterMaskActive
              ? 'La máscara de filtros está bloqueada. Desbloquea la capa para poder editarla.'
              : isEditingMaskActive
                ? 'La máscara de capa está bloqueada. Desbloquea la capa para poder editarla.'
                : `La capa "${activeLayer.name}" está bloqueada. Desbloquéala para poder editarla.`,
          });
          return true;
        }
        if (isLayerOrParentHiddenDeep(layers, activeLayer)) return true;
        if (
          !isEditingMaskActive &&
          !isEditingFilterMaskActive &&
          activeLayer.type !== 'raster' &&
          activeLayer.type !== 'empty'
        ) {
          onRequestRasterizeConfirm?.(activeLayer.id, activeLayer.name, activeLayer.type);
          return true;
        }
      }

      const baseData = cloneGradientData(
        gs?.data || createDefaultGradientData(document.width, document.height)
      );
      const startPt = snapGradientPoint(coords, e.ctrlKey || e.metaKey);
      const previewData: GradientLayerData = {
        ...baseData,
        centerX: startPt.x,
        centerY: startPt.y,
        endX: startPt.x,
        endY: startPt.y,
      };
      commitGradientDrag({
        kind: 'create-or-apply',
        startX: startPt.x,
        startY: startPt.y,
        currentX: startPt.x,
        currentY: startPt.y,
        origData: baseData,
        previewData,
      });
      return true;
    }

    return false;
  },

  onMove(params, state, ev, e) {
    const {
      document,
      activeTool,
      cropBox,
      snapConfig,
      zoomRef,
      isPanningRef,
      transformOverridesRef,
      lastSnapSigRef,
      cropDrag,
      setActiveSnapGuides,
      getSnapTargets,
      scheduleCompositorRender,
      onUpdateCropBox,
      onUpdateMirror,
    } = params;
    const {
      shapeStart,
      setShapeCurrent,
      isDraggingMirrorAxis,
      gradientDragRef,
      setGradientDrag,
      guideDragRef,
      setGuideDrag,
      textBoxDragRef,
      setTextBoxDrag,
      snapGradientAngle15,
      snapGradientPoint,
    } = state;
    const { coords, rect } = ev;

    if (guideDragRef.current) {
      const cur = guideDragRef.current;
      const rawPos = Math.round((cur.orientation === 'horizontal' ? coords.y : coords.x) * 10) / 10;
      const inRulerStrip = rect
        ? cur.orientation === 'horizontal'
          ? e.clientY - rect.top < 20
          : e.clientX - rect.left < 20
        : false;
      const isOutsideDelete =
        inRulerStrip ||
        !isGuideInsideRange(cur.orientation, rawPos, document.width, document.height, 0);
      const next: GuideDragState = {
        ...cur,
        position: rawPos,
        isOutsideDelete,
      };
      guideDragRef.current = next;
      setGuideDrag(next);
      return true;
    }

    if (textBoxDragRef.current) {
      const next = {
        ...textBoxDragRef.current,
        curX: coords.x,
        curY: coords.y,
      };
      textBoxDragRef.current = next;
      setTextBoxDrag(next);
      return true;
    }

    if (isPanningRef.current) return true;

    if (cropDrag && onUpdateCropBox) {
      const bypassSnap = e.ctrlKey || e.metaKey;
      const otherTargets = snapConfig?.snapToObjects ? getSnapTargets([]) : [];
      const { updates, guides } = computeSnappedCropBoxUpdate(
        cropDrag,
        coords,
        cropBox?.aspectRatio,
        {
          canvasWidth: document.width,
          canvasHeight: document.height,
          snapConfig,
          otherTargets,
          userGuides: document.guides || [],
          bypassSnap,
          zoom: zoomRef.current,
        }
      );
      onUpdateCropBox(updates);
      const sig = guides.map(g => `${g.id}:${g.position}`).join('|');
      if (sig !== lastSnapSigRef.current) {
        lastSnapSigRef.current = sig;
        setActiveSnapGuides(guides);
      }
      return true;
    }

    if (isDraggingMirrorAxis) {
      onUpdateMirror({ axisX: Math.max(10, Math.min(document.width - 10, Math.round(coords.x))) });
      return true;
    }

    const activeGradDrag = gradientDragRef.current;
    if (activeGradDrag) {
      const bypassSnap = e.ctrlKey || e.metaKey;
      let nextPreview = cloneGradientData(activeGradDrag.previewData);

      if (activeGradDrag.kind === 'create-or-apply' || activeGradDrag.kind === 'edit-vector') {
        const rawEnd = e.shiftKey
          ? snapGradientAngle15(activeGradDrag.startX, activeGradDrag.startY, coords.x, coords.y)
          : snapGradientPoint(coords, bypassSnap);
        nextPreview = gradientVector(activeGradDrag.origData, activeGradDrag.startX, activeGradDrag.startY, rawEnd.x, rawEnd.y);
        activeGradDrag.currentX = rawEnd.x;
        activeGradDrag.currentY = rawEnd.y;
      } else if (activeGradDrag.kind === 'handle') {
        const orig = activeGradDrag.origData;
        if (activeGradDrag.handle === 'center') {
          const dx = coords.x - activeGradDrag.startX;
          const dy = coords.y - activeGradDrag.startY;
          const snappedCenter = snapGradientPoint(
            { x: orig.centerX + dx, y: orig.centerY + dy },
            bypassSnap
          );
          const adjDx = snappedCenter.x - orig.centerX;
          const adjDy = snappedCenter.y - orig.centerY;
          const end = gradientEnd(orig);
          nextPreview = gradientVector(orig, snappedCenter.x, snappedCenter.y,
            end.x + (e.altKey ? 0 : adjDx), end.y + (e.altKey ? 0 : adjDy));
        } else if (activeGradDrag.handle === 'end') {
          const endPt = e.shiftKey
            ? snapGradientAngle15(orig.centerX, orig.centerY, coords.x, coords.y)
            : snapGradientPoint(coords, bypassSnap);
          nextPreview = gradientVector(orig, orig.centerX, orig.centerY, endPt.x, endPt.y);
        } else if (activeGradDrag.handle === 'rotate') {
          let deg = (Math.atan2(coords.y - orig.centerY, coords.x - orig.centerX) * 180) / Math.PI;
          if (e.shiftKey) deg = Math.round(deg / 15) * 15;
          nextPreview = rotateGradient(orig, Math.round(deg * 10) / 10);
        } else if (activeGradDrag.handle === 'aspect') {
          nextPreview.aspectRatio = gradientAspectAt(orig, coords.x, coords.y);
        } else if (activeGradDrag.handle === 'star-inner') {
          nextPreview.starInnerRatio = gradientStarRatioAt(orig, coords.x, coords.y);
        }
        activeGradDrag.currentX = coords.x;
        activeGradDrag.currentY = coords.y;
      }

      activeGradDrag.previewData = nextPreview;
      setGradientDrag({ ...activeGradDrag });

      if (
        (activeGradDrag.kind === 'handle' || activeGradDrag.kind === 'edit-vector') &&
        activeGradDrag.layerId &&
        Math.hypot(nextPreview.endX - nextPreview.centerX, nextPreview.endY - nextPreview.centerY) * nextPreview.scale / 100 >= 4
      ) {
        transformOverridesRef.current.set(activeGradDrag.layerId, {
          gradientData: nextPreview,
        });
        scheduleCompositorRender(
          document.width * document.height > 2_000_000 ? 0.75 : 1,
          'interactive'
        );
      }
      return true;
    }

    if (shapeStart && activeTool === 'shape') {
      let cur = coords;
      if (e.shiftKey) {
        const dx = coords.x - shapeStart.x;
        const dy = coords.y - shapeStart.y;
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        cur = {
          x: shapeStart.x + (dx >= 0 ? side : -side),
          y: shapeStart.y + (dy >= 0 ? side : -side),
        };
      }
      setShapeCurrent(cur);
      return true;
    }

    return false;
  },

  onUp(params, state, e) {
    const {
      document,
      layers,
      activeLayerId,
      activeLayer,
      activeTool,
      activeShape,
      toolSettings,
      snapConfig,
      isEditingMaskActive,
      isEditingFilterMaskActive,
      panRef,
      setPan,
      setIsPanning,
      isPanningRef,
      transformOverridesRef,
      cropDrag,
      setCropDrag,
      setEditingTextId,
      setEditingContent,
      scheduleCompositorRender,
      onAddVectorObject,
      onSelectVectorObject,
      onUpdateGradientSettings,
      onAddGradientLayer,
      onUpdateGradientLayer,
      onApplyGradientToTargetSurface,
      onAddGuide,
      onUpdateGuide,
      onRemoveGuide,
    } = params;
    const {
      shapeStart,
      setShapeStart,
      shapeCurrent,
      setShapeCurrent,
      isDraggingMirrorAxis,
      setIsDraggingMirrorAxis,
      gradientDragRef,
      commitGradientDrag,
      guideDragRef,
      setGuideDrag,
      textBoxDragRef,
      setTextBoxDrag,
      gradientSettingsRef,
    } = state;

    if (guideDragRef.current) {
      const gDrag = guideDragRef.current;
      guideDragRef.current = null;
      setGuideDrag(null);
      if (
        !gDrag.isOutsideDelete &&
        isGuideInsideRange(gDrag.orientation, gDrag.position, document.width, document.height, 0)
      ) {
        if (gDrag.mode === 'create') {
          onAddGuide?.(gDrag.orientation, gDrag.position, snapConfig?.rulerGuideColor);
        } else if (gDrag.mode === 'move' && gDrag.guideId) {
          onUpdateGuide?.(gDrag.guideId, gDrag.position);
        }
      } else if (gDrag.mode === 'move' && gDrag.guideId) {
        onRemoveGuide?.(gDrag.guideId);
      }
      return true;
    }

    if (textBoxDragRef.current) {
      const tDrag = textBoxDragRef.current;
      textBoxDragRef.current = null;
      setTextBoxDrag(null);
      const dragW = Math.abs(tDrag.curX - tDrag.startX);
      const dragH = Math.abs(tDrag.curY - tDrag.startY);
      const isBoxDrag = dragW >= 8 || dragH >= 8;
      const defaultText = 'Texto';
      const fSize = toolSettings.fontSize || 32;
      const lineH = toolSettings.lineHeight ?? 1.25;
      const resolvedMode: 'point' | 'box' = isBoxDrag ? 'box' : 'point';
      const targetLayer = activeLayer || layers.find(l => l.visible && !l.locked) || layers[0];
      const targetLId = targetLayer ? targetLayer.id : activeLayerId;
      const layerOffsetX = targetLayer ? targetLayer.x : 0;
      const layerOffsetY = targetLayer ? targetLayer.y : 0;

      const baseTextObj: VectorObject = {
        id: `text_${Date.now()}`,
        type: 'text',
        text: defaultText,
        textMode: resolvedMode,
        x: Math.round((isBoxDrag ? Math.min(tDrag.startX, tDrag.curX) : tDrag.startX) - layerOffsetX),
        y: Math.round((isBoxDrag ? Math.min(tDrag.startY, tDrag.curY) : tDrag.startY) - layerOffsetY),
        width: isBoxDrag ? Math.max(80, Math.round(dragW)) : 120,
        height: Math.max(24, Math.round(fSize * lineH)),
        rotation: 0,
        fill: toolSettings.textColor || '#0f172a',
        stroke: 'none',
        strokeWidth: 0,
        opacity: 1,
        fontSize: fSize,
        fontFamily: toolSettings.fontFamily || 'Inter, sans-serif',
        fontWeight: toolSettings.fontWeight || '400',
        textAlign: toolSettings.textAlign || 'left',
        letterSpacing: toolSettings.letterSpacing ?? 0,
        lineHeight: lineH,
        wordSpacing: toolSettings.wordSpacing ?? 0,
      };
      // Only a click near the contour attaches text. Keep the source layer intact.
      if (!isBoxDrag && !e?.shiftKey) {
        const probe = window.document.createElement('canvas').getContext('2d');
        for (const layer of getVisualLayersTopToBottom(layers)) {
          if (!probe || !layer.objects || isLayerOrParentHiddenDeep(layers, layer) ||
              isLayerOrParentLocked(layers, layer)) continue;
          for (const shape of [...layer.objects].reverse()) {
            if (shape.type !== 'shape' && shape.type !== 'path') continue;
            const d = textGuide(shape);
            if (!d) continue;
            const cx = shape.x + shape.width / 2, cy = shape.y + shape.height / 2;
            const dx = tDrag.startX - layer.x - cx, dy = tDrag.startY - layer.y - cy;
            const angle = -shape.rotation * Math.PI / 180;
            const x = cx + (shape.mirrorX ? -1 : 1) * (dx * Math.cos(angle) - dy * Math.sin(angle));
            const y = cy + (shape.mirrorY ? -1 : 1) * (dx * Math.sin(angle) + dy * Math.cos(angle));
            probe.lineWidth = shape.strokeWidth + 12 / Math.max(0.01, params.zoomRef.current);
            if (!probe.isPointInStroke(new Path2D(d), x, y)) continue;
            const box = { x: shape.x, y: shape.y, width: Math.max(1, shape.width), height: Math.max(1, shape.height) };
            onAddVectorObject(layer.id, {
              ...baseTextObj, ...box, x: layer.x + box.x, y: layer.y + box.y,
              rotation: shape.rotation, mirrorX: shape.mirrorX, mirrorY: shape.mirrorY,
              textPathBox: box, textPathData: d, textPathFit: false,
              textPathOffset: nearestPathOffset(d, x, y), textAlign: 'left',
            });
            onSelectVectorObject(baseTextObj.id);
            setEditingTextId(baseTextObj.id);
            setEditingContent(defaultText);
            return true;
          }
        }
      }
      const fitted = computeTextBoundingBox(baseTextObj, { constrainWidth: isBoxDrag });
      const newTextObj: VectorObject = {
        ...baseTextObj,
        x: fitted.x,
        width: fitted.width,
        height: isBoxDrag ? Math.max(Math.round(dragH), fitted.height) : fitted.height,
      };

      onAddVectorObject(targetLId, newTextObj);
      onSelectVectorObject(newTextObj.id);
      setEditingTextId(newTextObj.id);
      setEditingContent(defaultText);
      return true;
    }

    if (isPanningRef.current) {
      isPanningRef.current = false;
      setIsPanning(false);
      setPan(panRef.current);
      scheduleCompositorRender(1, 'settled');
    }
    if (isDraggingMirrorAxis) setIsDraggingMirrorAxis(false);
    if (cropDrag) setCropDrag(null);

    const activeGradDrag = gradientDragRef.current;
    if (activeGradDrag) {
      const span = Math.hypot(
        activeGradDrag.previewData.endX - activeGradDrag.previewData.centerX,
        activeGradDrag.previewData.endY - activeGradDrag.previewData.centerY
      ) * activeGradDrag.previewData.scale / 100;
      const dragDist = Math.hypot(
        activeGradDrag.currentX - activeGradDrag.startX,
        activeGradDrag.currentY - activeGradDrag.startY
      );

      if (activeGradDrag.layerId) {
        transformOverridesRef.current.delete(activeGradDrag.layerId);
      }

      if (activeGradDrag.kind === 'handle' && activeGradDrag.layerId && dragDist > 0 && span >= 1) {
        onUpdateGradientLayer?.(activeGradDrag.layerId, activeGradDrag.previewData, {
          actionName: 'Ajustar Degradado',
        });
        onUpdateGradientSettings?.(prev => ({
          ...prev,
          data: cloneGradientData(activeGradDrag.previewData),
        }));
      } else if (activeGradDrag.kind === 'edit-vector' && activeGradDrag.layerId) {
        if (dragDist >= 4 && span >= 4) {
          onUpdateGradientLayer?.(activeGradDrag.layerId, activeGradDrag.previewData, {
            actionName: 'Redefinir vector de degradado',
          });
          onUpdateGradientSettings?.(prev => ({
            ...prev,
            data: cloneGradientData(activeGradDrag.previewData),
          }));
        }
      } else if (activeGradDrag.kind === 'create-or-apply') {
        if (dragDist >= 4 && span >= 4) {
          const gs = gradientSettingsRef.current;
          const committed = cloneGradientData(activeGradDrag.previewData);
          onUpdateGradientSettings?.(prev => ({
            ...prev,
            data: cloneGradientData(committed),
          }));
          const isSurfaceApply =
            isEditingMaskActive || isEditingFilterMaskActive || gs?.targetMode === 'raster';
          if (isSurfaceApply) {
            void onApplyGradientToTargetSurface?.(committed, {
              globalOpacity: (gs?.globalOpacity ?? 100) / 100,
              blendMode: gs?.blendMode || 'normal',
            });
          } else {
            onAddGradientLayer?.(committed, {
              opacity: (gs?.globalOpacity ?? 100) / 100,
              blendMode: gs?.blendMode || 'normal',
            });
          }
        }
      }

      commitGradientDrag(null);
      scheduleCompositorRender(1, 'settled');
      return true;
    }

    if (shapeStart && shapeCurrent && activeTool === 'shape') {
      const targetLayer = activeLayer || layers.find(l => l.id === activeLayerId);
      const layerOffsetX = targetLayer ? targetLayer.x : 0;
      const layerOffsetY = targetLayer ? targetLayer.y : 0;

      const rawDx = shapeCurrent.x - shapeStart.x;
      const rawDy = shapeCurrent.y - shapeStart.y;
      const dx = Math.abs(rawDx);
      const dy = Math.abs(rawDy);
      let x = Math.min(shapeStart.x, shapeCurrent.x) - layerOffsetX;
      let y = Math.min(shapeStart.y, shapeCurrent.y) - layerOffsetY;
      let width = dx;
      let height = dy;
      let lineFlipped = false;

      if (Math.hypot(dx, dy) < 6) {
        width = activeShape === 'rect' ? 160 : 140;
        height = activeShape === 'rect' ? 110 : activeShape === 'line' ? 0 : 140;
        if (activeShape === 'line') height = 2;
        x = shapeStart.x - layerOffsetX - width / 2;
        y = shapeStart.y - layerOffsetY - height / 2;
      } else if (activeShape === 'line') {
        width = Math.max(1, dx);
        height = Math.max(1, dy);
        lineFlipped = rawDx * rawDy < 0;
      } else {
        const minimum = e?.ctrlKey || e?.metaKey ? 1 : 8;
        width = Math.max(minimum, width);
        height = Math.max(minimum, height);
      }

      const newShape: VectorObject = {
        id: `shape_${Date.now()}`,
        type: 'shape',
        shapeType: activeShape,
        x: Math.round(x),
        y: Math.round(y),
        width: Math.round(width),
        height: Math.round(height),
        rotation: 0,
        fill: activeShape === 'line' ? 'none' : toolSettings.shapeFill,
        stroke: toolSettings.shapeStroke,
        strokeWidth:
          activeShape === 'line'
            ? Math.max(1, toolSettings.shapeStrokeWidth || 2)
            : toolSettings.shapeStrokeWidth,
        ...(activeShape === 'line'
          ? {
              strokeLinecap: toolSettings.shapeLineCap || 'round',
              ...(lineFlipped ? { lineFlipped: true } : {}),
            }
          : {}),
        opacity: 1,
        sides: toolSettings.shapeSides,
      };

      onAddVectorObject(activeLayerId, newShape);
      onSelectVectorObject(newShape.id);
      setShapeStart(null);
      setShapeCurrent(null);
    }

    return false;
  },

  onDoubleClick(params) {
    if (params.activeTool === 'rotate-view') {
      params.onViewRotationChange?.(0);
      return true;
    }
    return false;
  },
};
