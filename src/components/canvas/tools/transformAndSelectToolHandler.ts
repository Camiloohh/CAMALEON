/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BezierPoint, FreeTransformState, Layer, VectorObject } from '../../../types/editor';
import { containsPoint, geometryFromQuad, resizeCorners, rotateTransform, transformCorners, validQuad } from '../../../utils/freeTransformGeometry';
import { computeRotatedScaledBox, rotatePoint, transformElementsWithJointBox } from '../../../utils/jointBoundingBox';
import {
  findTopmostUnlockedLayerHit,
  findUnlockedLayerHitsAtPoint,
  isLayerOrParentLocked,
  isPointInsideSelectionBox,
} from '../../../utils/layerHitTest';
import { rotateMaskAroundPivot, scaleMaskWithLayerBox, translateMask } from '../../../utils/maskEngine';
import {
  computeDistortCorners,
  computePerspectiveCorners,
  computeSkewCorners,
  getDefaultQuadCorners,
  isNonRectangularQuad,
  QuadCorners,
} from '../../../utils/perspectiveTransform';
import { computeRasterLayerUpdateForBoxScale, computeRasterLayerUpdateForRotation } from '../../../utils/rasterBounds';
import { computeCornerRadiusFromPointerDrag } from '../../../utils/shapeGeometry';
import { computeMoveSnap, computeScaleSnap, EqualSpacingBadge, SmartGuideLine } from '../../../utils/snapping';
import { computeTextBoundingBox } from '../../../utils/textLayout';
import { computeAdaptiveSnapTolerance } from '../../../utils/viewportTransform';
import { surfaceStore } from '../../../engine/SurfaceStore';
import { computeFreeTransformOverrideEntry } from '../freeTransformOverride';
import { TransformedElement } from '../types';
import { CanvasToolHandler } from './types';

export const transformAndSelectToolHandler: CanvasToolHandler = {
  id: 'transform-and-select',

  onDown(params, state, ev, e) {
    const {
      document,
      layers,
      activeLayer,
      selectedLayerIds,
      selectedVectorObjectId,
      activeTool,
      freeTransform,
      isEditingFilterMaskActive,
      isLayerOrParentHidden,
      effectiveLayerIds,
      selectionBox,
      getEffectiveRasterBounds,
      setSelectedPointIndex,
      collectLinkedMasksForSelection,
      collectLinkedFilterMasksForSelection,
      setEditingTextId,
      onSelectLayers,
      onSelectLayer,
      onSelectVectorObject,
    } = params;
    const { commitTransformDrag } = state;
    const { coords } = ev;

    if (activeTool !== 'select') return false;

    if (freeTransform && freeTransform.active) {
      const ftX = freeTransform.x;
      const ftY = freeTransform.y;
      const ftW = freeTransform.width;
      const ftH = freeTransform.height;
      if (containsPoint(freeTransform, coords)) {
        commitTransformDrag({
          targetType: 'freeTransform',
          id: freeTransform.targetId,
          handle: 'move',
          startX: coords.x,
          startY: coords.y,
          origX: ftX,
          origY: ftY,
          origW: ftW,
          origH: ftH,
          origRotation: freeTransform.rotation,
          origQuadCorners: transformCorners(freeTransform),
        });
      }
      // Never select or drag an unrelated layer behind the active transform.
      return true;
    }

    if (
      isEditingFilterMaskActive &&
      activeLayer?.smartFiltersMask &&
      !activeLayer.smartFiltersMask.linked &&
      !activeLayer.locked &&
      !isLayerOrParentHidden(activeLayer) &&
      effectiveLayerIds.length === 1 &&
      effectiveLayerIds[0] === activeLayer.id
    ) {
      const fm = activeLayer.smartFiltersMask;
      const mw = fm.width || document.width;
      const mh = fm.height || document.height;
      const mx = fm.x || 0;
      const my = fm.y || 0;
      const cx = mx + mw / 2;
      const cy = my + mh / 2;
      const unrot = fm.rotation ? rotatePoint(coords.x, coords.y, cx, cy, -fm.rotation) : coords;
      if (unrot.x >= mx && unrot.x <= mx + mw && unrot.y >= my && unrot.y <= my + mh) {
        const fmEl: TransformedElement = {
          id: fm.id,
          layerId: activeLayer.id,
          type: 'filter-mask',
          origX: mx,
          origY: my,
          origW: mw,
          origH: mh,
          origRotation: fm.rotation || 0,
          origLayerX: mx,
          origLayerY: my,
        };
        commitTransformDrag({
          targetType: 'joint',
          id: fm.id,
          handle: 'move',
          startX: coords.x,
          startY: coords.y,
          origX: mx,
          origY: my,
          origW: mw,
          origH: mh,
          elements: [fmEl],
          linkedMasks: [],
          linkedFilterMasks: [],
        });
        return true;
      }
    }

    const buildElementFromHit = (
      hit: NonNullable<ReturnType<typeof findTopmostUnlockedLayerHit>>
    ): { element: TransformedElement; id: string } => {
      if (hit.kind === 'vector') {
        const hitObj = hit.obj;
        return {
          id: hitObj.id,
          element: {
            id: hitObj.id,
            layerId: hit.layer.id,
            type: 'vector',
            origX: (hit.layer.x || 0) + hitObj.x,
            origY: (hit.layer.y || 0) + hitObj.y,
            origW: hitObj.width,
            origH: hitObj.height,
            origRotation: (hit.layer.rotation || 0) + (hitObj.rotation || 0),
            origFontSize: hitObj.fontSize,
            origLayerX: hit.layer.x || 0,
            origLayerY: hit.layer.y || 0,
            origPoints: hitObj.points ? JSON.parse(JSON.stringify(hitObj.points)) : undefined,
          },
        };
      }
      return {
        id: hit.layer.id,
        element: {
          id: hit.layer.id,
          layerId: hit.layer.id,
          type: 'raster',
          origX: hit.oriented.x,
          origY: hit.oriented.y,
          origW: hit.oriented.width,
          origH: hit.oriented.height,
          origRotation: hit.oriented.rotation,
          origLayerX: hit.layer.x || 0,
          origLayerY: hit.layer.y || 0,
          origFullW: hit.oriented.fullW,
          origFullH: hit.oriented.fullH,
        },
      };
    };

    // Ctrl/Cmd + Click cycles through overlapping layers at (docX, docY) from top to bottom
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey) {
      const hits = findUnlockedLayerHitsAtPoint({
        layers,
        docX: coords.x,
        docY: coords.y,
        docWidth: document.width,
        docHeight: document.height,
        getSurface: l => surfaceStore.get(l.surfaceId || `layer_${l.id}`),
        getMaskSurface: l => (l.mask?.surfaceId ? surfaceStore.get(l.mask.surfaceId) : null),
        getContentBounds: (l, surf) => getEffectiveRasterBounds(l, surf),
      });
      if (hits.length > 0) {
        const curIdx = hits.findIndex(
          h =>
            h.layer.id === params.activeLayerId ||
            Boolean(selectedLayerIds && selectedLayerIds.includes(h.layer.id))
        );
        const nextHit =
          hits.length === 1 || curIdx === -1 ? hits[0] : hits[(curIdx + 1) % hits.length];
        const { element: hitElement, id: dragId } = buildElementFromHit(nextHit);
        onSelectLayer?.(nextHit.layer.id, { fromCanvas: true, keepBboxFocus: true });
        onSelectVectorObject(nextHit.kind === 'vector' ? nextHit.obj.id : null);
        commitTransformDrag({
          targetType: 'joint',
          id: dragId,
          layerId: nextHit.layer.id,
          handle: 'move',
          startX: coords.x,
          startY: coords.y,
          origX: hitElement.origX,
          origY: hitElement.origY,
          origW: hitElement.origW,
          origH: hitElement.origH,
          origRotation: hitElement.origRotation || 0,
          elements: [hitElement],
          linkedMasks: nextHit.layer.mask?.linked
            ? [{ layerId: nextHit.layer.id, origMask: { ...nextHit.layer.mask } }]
            : [],
          linkedFilterMasks: nextHit.layer.smartFiltersMask?.linked
            ? [{ layerId: nextHit.layer.id, origMask: { ...nextHit.layer.smartFiltersMask } }]
            : [],
          duplicateOnMove: Boolean(e.altKey),
        });
        return true;
      }
    }

    // Sticky Bounding Box Focus: when user explicitly selected a lower layer (e.g. from LayersPanel or Ctrl+Click),
    // clicking/dragging inside its bounding box manipulates that focused layer even underneath opaque upper layers.
    if (
      selectionBox &&
      selectionBox.targetType !== 'freeTransform' &&
      !e.shiftKey &&
      !(e.ctrlKey || e.metaKey) &&
      (params.isBboxFocusStickyRef?.current ||
        selectionBox.elements.some(el => el.type === 'mask')) &&
      selectionBox.elements.length > 0 &&
      isPointInsideSelectionBox(coords.x, coords.y, selectionBox, 6)
    ) {
      const allEditable = selectionBox.elements.every(el => {
        const owner = layers.find(l => l.id === el.layerId);
        return owner && !isLayerOrParentHidden(owner) && !isLayerOrParentLocked(layers, owner);
      });
      if (allEditable) {
        const hasOnlyMasks = selectionBox.elements.every(
          el => el.type === 'mask' || el.type === 'filter-mask'
        );
        commitTransformDrag({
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
          elements: selectionBox.elements,
          linkedMasks: collectLinkedMasksForSelection(selectionBox.elements),
          linkedFilterMasks: collectLinkedFilterMasksForSelection(selectionBox.elements),
          duplicateOnMove: Boolean(e.altKey && !hasOnlyMasks),
        });
        return true;
      }
    }

    const topHit = findTopmostUnlockedLayerHit({
      layers,
      docX: coords.x,
      docY: coords.y,
      docWidth: document.width,
      docHeight: document.height,
      getSurface: l => surfaceStore.get(l.surfaceId || `layer_${l.id}`),
      getMaskSurface: l => (l.mask?.surfaceId ? surfaceStore.get(l.mask.surfaceId) : null),
      getContentBounds: (l, surf) => getEffectiveRasterBounds(l, surf),
    });

    if (topHit) {
      const layer = topHit.layer;
      if (e.shiftKey) {
        // Preserve Shift+click selection until motion passes the drag threshold.
        const joint = selectionBox?.targetType === 'joint' &&
          selectionBox.elements.some(el => el.layerId === layer.id) ? selectionBox : null;
        const hit = buildElementFromHit(topHit).element;
        const elements = joint?.elements ?? [hit];
        commitTransformDrag({
          targetType: 'joint', id: joint?.id ?? hit.id, layerId: layer.id,
          shiftClickLayerId: layer.id, handle: 'move', startX: coords.x, startY: coords.y,
          origX: joint?.x ?? hit.origX, origY: joint?.y ?? hit.origY,
          origW: joint?.width ?? hit.origW, origH: joint?.height ?? hit.origH,
          origRotation: joint?.rotation ?? hit.origRotation, elements,
          linkedMasks: collectLinkedMasksForSelection(elements),
          linkedFilterMasks: collectLinkedFilterMasksForSelection(elements),
        });
        return true;
      }

      if (topHit.kind === 'vector') {
        const hitObj = topHit.obj;
        const isAlreadyMulti =
          selectedLayerIds && selectedLayerIds.includes(layer.id) && selectedLayerIds.length > 1;
        const isAlreadySelectedSingle =
          !isAlreadyMulti &&
          effectiveLayerIds.length === 1 &&
          effectiveLayerIds[0] === layer.id &&
          selectedVectorObjectId === hitObj.id;

        const hitElement: TransformedElement = {
          id: hitObj.id,
          layerId: layer.id,
          type: 'vector',
          origX: (layer.x || 0) + hitObj.x,
          origY: (layer.y || 0) + hitObj.y,
          origW: hitObj.width,
          origH: hitObj.height,
          origRotation: (layer.rotation || 0) + (hitObj.rotation || 0),
          origFontSize: hitObj.fontSize,
          origLayerX: layer.x || 0,
          origLayerY: layer.y || 0,
          origPoints: hitObj.points ? JSON.parse(JSON.stringify(hitObj.points)) : undefined,
        };

        if (isAlreadyMulti && selectionBox) {
          const hasOnlyMasks =
            selectionBox.elements.length > 0 &&
            selectionBox.elements.every(el => el.type === 'mask' || el.type === 'filter-mask');
          commitTransformDrag({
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
            elements: selectionBox.elements,
            linkedMasks: collectLinkedMasksForSelection(selectionBox.elements),
            linkedFilterMasks: collectLinkedFilterMasksForSelection(selectionBox.elements),
            duplicateOnMove: Boolean(e.altKey && !hasOnlyMasks),
          });
        } else {
          if (!isAlreadySelectedSingle) {
            onSelectLayer?.(layer.id, { fromCanvas: true });
            onSelectVectorObject(hitObj.id);
          } else if (selectedVectorObjectId !== hitObj.id) {
            onSelectVectorObject(hitObj.id);
          }
          commitTransformDrag({
            targetType: 'joint',
            id: hitObj.id,
            layerId: layer.id,
            handle: 'move',
            startX: coords.x,
            startY: coords.y,
            origX: hitElement.origX,
            origY: hitElement.origY,
            origW: hitElement.origW,
            origH: hitElement.origH,
            origRotation: hitElement.origRotation || 0,
            elements: [hitElement],
            linkedMasks: layer.mask?.linked ? [{ layerId: layer.id, origMask: { ...layer.mask } }] : [],
            linkedFilterMasks: layer.smartFiltersMask?.linked
              ? [{ layerId: layer.id, origMask: { ...layer.smartFiltersMask } }]
              : [],
            duplicateOnMove: Boolean(e.altKey),
          });
        }
        return true;
      }

      const oriented = topHit.oriented;
      const isAlreadyMulti =
        selectedLayerIds && selectedLayerIds.includes(layer.id) && selectedLayerIds.length > 1;
      const isAlreadySelectedSingle =
        !isAlreadyMulti && effectiveLayerIds.length === 1 && effectiveLayerIds[0] === layer.id;

      const hitElement: TransformedElement = {
        id: layer.id,
        layerId: layer.id,
        type: 'raster',
        origX: oriented.x,
        origY: oriented.y,
        origW: oriented.width,
        origH: oriented.height,
        origRotation: oriented.rotation,
        origLayerX: layer.x || 0,
        origLayerY: layer.y || 0,
        origFullW: oriented.fullW,
        origFullH: oriented.fullH,
      };

      if (isAlreadyMulti && selectionBox) {
        const hasOnlyMasks =
          selectionBox.elements.length > 0 &&
          selectionBox.elements.every(el => el.type === 'mask' || el.type === 'filter-mask');
        commitTransformDrag({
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
          elements: selectionBox.elements,
          linkedMasks: collectLinkedMasksForSelection(selectionBox.elements),
          linkedFilterMasks: collectLinkedFilterMasksForSelection(selectionBox.elements),
          duplicateOnMove: Boolean(e.altKey && !hasOnlyMasks),
        });
      } else {
        if (!isAlreadySelectedSingle) {
          onSelectLayer?.(layer.id, { fromCanvas: true });
          onSelectVectorObject(null);
        }
        commitTransformDrag({
          targetType: 'joint',
          id: layer.id,
          layerId: layer.id,
          handle: 'move',
          startX: coords.x,
          startY: coords.y,
          origX: hitElement.origX,
          origY: hitElement.origY,
          origW: hitElement.origW,
          origH: hitElement.origH,
          origRotation: hitElement.origRotation || 0,
          elements: [hitElement],
          linkedMasks: layer.mask?.linked ? [{ layerId: layer.id, origMask: { ...layer.mask } }] : [],
          linkedFilterMasks: layer.smartFiltersMask?.linked
            ? [{ layerId: layer.id, origMask: { ...layer.smartFiltersMask } }]
            : [],
          duplicateOnMove: Boolean(e.altKey),
        });
      }
      return true;
    }

    if (!e.shiftKey) {
      onSelectVectorObject(null);
      setSelectedPointIndex(null);
      setEditingTextId(null);
      onSelectLayer?.(null);
      onSelectLayers?.([]);
    }
    return true;
  },

  onMove(params, state, ev, e) {
    const {
      document,
      activeLayerId,
      selectedLayerIds,
      selectedVectorObjectId,
      snapConfig,
      zoomRef,
      bboxDivRef,
      bboxDimTextRef,
      bboxRotTextRef,
      cornerHandlesWrapperRef,
      transformOverridesRef,
      pendingDragCommitRef,
      lastSnapSigRef,
      transformDragRef,
      rotateDragRef,
      setActiveSnapGuides,
      setActiveSpacingBadges,
      getSnapTargets,
      scheduleCompositorRender,
      onUpdateVectorObject,
      onUpdateFreeTransform,
    } = params;
    const {
      cornerRadiusDragRef,
      setCornerRadiusDrag,
      layersRef,
      freeTransformRef,
    } = state;
    const { coords } = ev;

    const activeCornerDrag = cornerRadiusDragRef.current;
    if (activeCornerDrag) {
      const targetLayer = layersRef.current.find(l => l.id === activeCornerDrag.layerId);
      const targetObj = targetLayer?.objects?.find(o => o.id === activeCornerDrag.objId);
      if (targetObj) {
        const nextR = computeCornerRadiusFromPointerDrag(activeCornerDrag.handle, coords.x, coords.y);
        const isSingleCorner = e.altKey;
        activeCornerDrag.currentRadius = nextR;
        activeCornerDrag.isSingleCorner = isSingleCorner;
        setCornerRadiusDrag({ ...activeCornerDrag });

        if (targetObj.shapeType === 'rect' && activeCornerDrag.handle.cornerKey) {
          if (isSingleCorner || activeCornerDrag.origCornerRadiiLinked === false) {
            onUpdateVectorObject(
              activeCornerDrag.layerId,
              activeCornerDrag.objId,
              {
                cornerRadiiLinked: false,
                cornerRadii: {
                  ...activeCornerDrag.origCornerRadii,
                  [activeCornerDrag.handle.cornerKey]: nextR,
                },
              },
              null
            );
          } else {
            onUpdateVectorObject(
              activeCornerDrag.layerId,
              activeCornerDrag.objId,
              {
                cornerRadius: nextR,
                cornerRadiiLinked: true,
                cornerRadii: { nw: nextR, ne: nextR, se: nextR, sw: nextR },
              },
              null
            );
          }
        } else if (targetObj.shapeType === 'star') {
          if (isSingleCorner) {
            const nextVerts = [...activeCornerDrag.origVertexRadii];
            if (activeCornerDrag.handle.vertexIndex < nextVerts.length) {
              nextVerts[activeCornerDrag.handle.vertexIndex] = nextR;
            }
            onUpdateVectorObject(
              activeCornerDrag.layerId,
              activeCornerDrag.objId,
              {
                cornerRadius: activeCornerDrag.origCornerRadius,
                innerCornerRadius: activeCornerDrag.origInnerCornerRadius,
                vertexRadii: nextVerts,
              },
              null
            );
          } else if (activeCornerDrag.handle.isInner) {
            const nextVerts = activeCornerDrag.origVertexRadii.map((v, idx) =>
              idx % 2 === 1 ? nextR : v
            );
            const hasCustomOuter = nextVerts.some(
              (v, idx) => idx % 2 === 0 && Math.abs(v - activeCornerDrag.origCornerRadius) > 0.05
            );
            onUpdateVectorObject(
              activeCornerDrag.layerId,
              activeCornerDrag.objId,
              {
                cornerRadius: activeCornerDrag.origCornerRadius,
                innerCornerRadius: nextR,
                vertexRadii: hasCustomOuter ? nextVerts : undefined,
              },
              null
            );
          } else {
            const nextVerts = activeCornerDrag.origVertexRadii.map((v, idx) =>
              idx % 2 === 0 ? nextR : v
            );
            const hasCustomInner = nextVerts.some(
              (v, idx) => idx % 2 === 1 && Math.abs(v - activeCornerDrag.origInnerCornerRadius) > 0.05
            );
            onUpdateVectorObject(
              activeCornerDrag.layerId,
              activeCornerDrag.objId,
              {
                cornerRadius: nextR,
                innerCornerRadius: activeCornerDrag.origInnerCornerRadius,
                vertexRadii: hasCustomInner ? nextVerts : undefined,
              },
              null
            );
          }
        } else {
          if (isSingleCorner) {
            const nextVerts = [...activeCornerDrag.origVertexRadii];
            if (activeCornerDrag.handle.vertexIndex < nextVerts.length) {
              nextVerts[activeCornerDrag.handle.vertexIndex] = nextR;
            }
            onUpdateVectorObject(
              activeCornerDrag.layerId,
              activeCornerDrag.objId,
              {
                cornerRadius: activeCornerDrag.origCornerRadius,
                vertexRadii: nextVerts,
              },
              null
            );
          } else {
            onUpdateVectorObject(
              activeCornerDrag.layerId,
              activeCornerDrag.objId,
              {
                cornerRadius: nextR,
                vertexRadii: undefined,
              },
              null
            );
          }
        }
      }
      return true;
    }

    const activeRotateDrag = rotateDragRef.current;
    if (activeRotateDrag) {
      const currentAngle =
        Math.atan2(coords.y - activeRotateDrag.centerY, coords.x - activeRotateDrag.centerX) * (180 / Math.PI);
      const angleDiff = currentAngle - activeRotateDrag.startAngle;
      let nextRot = Math.round((activeRotateDrag.startRotation + angleDiff + 360) % 360);
      if (e.shiftKey) nextRot = Math.round(nextRot / 15) * 15;

      if (bboxDivRef.current) {
        bboxDivRef.current.style.transform = `rotate(${nextRot}deg)`;
      }
      if (bboxRotTextRef.current) {
        bboxRotTextRef.current.textContent = `· ${Math.round(nextRot)}°`;
      }

      const curFT = freeTransformRef.current;
      const curLayers = layersRef.current;

      if (curFT && curFT.active) {
        const initial = activeRotateDrag.initialTransform ?? curFT;
        const rotated = rotateTransform(initial, nextRot);
        if (rotated.quadCorners) {
          if (bboxDivRef.current) bboxDivRef.current.style.transform = '';
          onUpdateFreeTransform?.(rotated);
        }
        pendingDragCommitRef.current = {
          vectorUpdates: [],
          layerUpdates: [],
          freeTransformUpdates: rotated,
        };
        transformOverridesRef.current.clear();
        const ftEntry = computeFreeTransformOverrideEntry(curFT, curLayers, rotated);
        if (ftEntry) {
          transformOverridesRef.current.set(ftEntry.layerId, ftEntry.override);
        }
        scheduleCompositorRender(document.width * document.height > 2_000_000 ? 0.75 : 1, 'interactive');
      } else if (activeRotateDrag.elements && activeRotateDrag.elements.length > 0) {
        const vectorUpdates: Array<{ layerId: string; objId: string; updates: Partial<VectorObject> }> = [];
        const layerUpdates: Array<{ layerId: string; updates: Partial<Layer> }> = [];
        const upsertLayerUpdate = (layerId: string, partial: Partial<Layer>) => {
          const ex = layerUpdates.find(u => u.layerId === layerId);
          if (ex) ex.updates = { ...ex.updates, ...partial };
          else layerUpdates.push({ layerId, updates: partial });
        };

        transformOverridesRef.current.clear();

        if (activeRotateDrag.elements.length === 1) {
          const el = activeRotateDrag.elements[0];
          let elemRot = Math.round(((el.origRot || 0) + angleDiff + 360) % 360);
          if (e.shiftKey) elemRot = Math.round(elemRot / 15) * 15;
          if (el.type === 'filter-mask') {
            const owner = curLayers.find(item => item.id === el.layerId);
            if (owner?.smartFiltersMask) {
              const nm = { ...owner.smartFiltersMask, rotation: elemRot };
              upsertLayerUpdate(el.layerId, { smartFiltersMask: nm });
              transformOverridesRef.current.set(el.layerId, { filterMask: nm });
            }
          } else if (el.type === 'mask') {
            const owner = curLayers.find(item => item.id === el.layerId);
            if (owner?.mask) {
              const nm = { ...owner.mask, rotation: elemRot };
              upsertLayerUpdate(el.layerId, { mask: nm });
              transformOverridesRef.current.set(el.layerId, { mask: nm });
            }
          } else if (el.type === 'vector') {
            vectorUpdates.push({ layerId: el.layerId, objId: el.id, updates: { rotation: elemRot } });
            const owner = curLayers.find(item => item.id === el.layerId);
            if (owner?.objects) {
              transformOverridesRef.current.set(el.layerId, {
                objects: owner.objects.map(o => (o.id === el.id ? { ...o, rotation: elemRot } : o)),
              });
            }
          } else {
            const owner = curLayers.find(item => item.id === el.layerId);
            const fullW = el.origFullW || owner?.width || document.width;
            const fullH = el.origFullH || owner?.height || document.height;
            const rotUpd = computeRasterLayerUpdateForRotation({
              origLayerX: el.origLayerX,
              origLayerY: el.origLayerY,
              fullW,
              fullH,
              origRot: el.origRot || 0,
              pivotX: activeRotateDrag.centerX,
              pivotY: activeRotateDrag.centerY,
              angleDiff,
              snap15: e.shiftKey,
            });
            upsertLayerUpdate(el.layerId, rotUpd);
            transformOverridesRef.current.set(el.layerId, rotUpd);
          }
        } else {
          for (const el of activeRotateDrag.elements) {
            let elemRot = Math.round(((el.origRot || 0) + angleDiff + 360) % 360);
            if (e.shiftKey) elemRot = Math.round(elemRot / 15) * 15;

            if (el.type === 'filter-mask') {
              const owner = curLayers.find(item => item.id === el.layerId);
              if (owner?.smartFiltersMask) {
                const newCenter = rotatePoint(
                  el.origCx,
                  el.origCy,
                  activeRotateDrag.centerX,
                  activeRotateDrag.centerY,
                  angleDiff
                );
                const nm = {
                  ...owner.smartFiltersMask,
                  x: Math.round(newCenter.x - el.origW / 2),
                  y: Math.round(newCenter.y - el.origH / 2),
                  rotation: elemRot,
                };
                upsertLayerUpdate(el.layerId, { smartFiltersMask: nm });
                transformOverridesRef.current.set(el.layerId, { filterMask: nm });
              }
            } else if (el.type === 'mask') {
              const owner = curLayers.find(item => item.id === el.layerId);
              if (owner?.mask) {
                const newCenter = rotatePoint(
                  el.origCx,
                  el.origCy,
                  activeRotateDrag.centerX,
                  activeRotateDrag.centerY,
                  angleDiff
                );
                const nm = {
                  ...owner.mask,
                  x: Math.round(newCenter.x - el.origW / 2),
                  y: Math.round(newCenter.y - el.origH / 2),
                  rotation: elemRot,
                };
                upsertLayerUpdate(el.layerId, { mask: nm });
                transformOverridesRef.current.set(el.layerId, { mask: nm });
              }
            } else if (el.type === 'vector') {
              const l = curLayers.find(item => item.id === el.layerId);
              const newCenter = rotatePoint(
                el.origCx,
                el.origCy,
                activeRotateDrag.centerX,
                activeRotateDrag.centerY,
                angleDiff
              );
              const nextObjX = Math.round(newCenter.x - el.origW / 2) - (l?.x || 0);
              const nextObjY = Math.round(newCenter.y - el.origH / 2) - (l?.y || 0);
              const vectorDeltaX = nextObjX - (el.origX - (l?.x || 0));
              const vectorDeltaY = nextObjY - (el.origY - (l?.y || 0));
              let updatedPoints: BezierPoint[] | undefined = undefined;
              if (el.origPoints && el.origPoints.length > 0) {
                updatedPoints = el.origPoints.map(p => ({
                  ...p,
                  x: Math.round((p.x + vectorDeltaX) * 10) / 10,
                  y: Math.round((p.y + vectorDeltaY) * 10) / 10,
                  handleIn: p.handleIn
                    ? {
                        x: Math.round((p.handleIn.x + vectorDeltaX) * 10) / 10,
                        y: Math.round((p.handleIn.y + vectorDeltaY) * 10) / 10,
                      }
                    : undefined,
                  handleOut: p.handleOut
                    ? {
                        x: Math.round((p.handleOut.x + vectorDeltaX) * 10) / 10,
                        y: Math.round((p.handleOut.y + vectorDeltaY) * 10) / 10,
                      }
                    : undefined,
                }));
              }
              vectorUpdates.push({
                layerId: el.layerId,
                objId: el.id,
                updates: {
                  x: nextObjX,
                  y: nextObjY,
                  rotation: elemRot,
                  ...(updatedPoints ? { points: updatedPoints } : {}),
                },
              });
            } else {
              const owner = curLayers.find(item => item.id === el.layerId);
              const fullW = el.origFullW || owner?.width || document.width;
              const fullH = el.origFullH || owner?.height || document.height;
              const rotUpd = computeRasterLayerUpdateForRotation({
                origLayerX: el.origLayerX,
                origLayerY: el.origLayerY,
                fullW,
                fullH,
                origRot: el.origRot || 0,
                pivotX: activeRotateDrag.centerX,
                pivotY: activeRotateDrag.centerY,
                angleDiff,
                snap15: e.shiftKey,
              });
              upsertLayerUpdate(el.layerId, rotUpd);
              transformOverridesRef.current.set(el.layerId, rotUpd);
            }
          }
          const vecByLayer = new Map<string, Array<{ objId: string; updates: Partial<VectorObject> }>>();
          for (const vu of vectorUpdates) {
            if (!vecByLayer.has(vu.layerId)) vecByLayer.set(vu.layerId, []);
            vecByLayer.get(vu.layerId)!.push({ objId: vu.objId, updates: vu.updates });
          }
          for (const [lid, list] of vecByLayer.entries()) {
            const owner = curLayers.find(item => item.id === lid);
            if (owner?.objects) {
              const nextObjs = owner.objects.map(o => {
                const match = list.find(m => m.objId === o.id);
                return match ? { ...o, ...match.updates } : o;
              });
              const curOv = transformOverridesRef.current.get(lid) || {};
              transformOverridesRef.current.set(lid, { ...curOv, objects: nextObjs });
            }
          }
        }

        if (activeRotateDrag.linkedMasks && activeRotateDrag.linkedMasks.length > 0) {
          const snappedDiff = e.shiftKey ? Math.round(angleDiff / 15) * 15 : angleDiff;
          for (const lm of activeRotateDrag.linkedMasks) {
            const nextMask = rotateMaskAroundPivot(lm.origMask, lm.pivotX, lm.pivotY, snappedDiff);
            upsertLayerUpdate(lm.layerId, { mask: nextMask });
            const curOv = transformOverridesRef.current.get(lm.layerId) || {};
            transformOverridesRef.current.set(lm.layerId, { ...curOv, mask: nextMask });
          }
        }

        if (activeRotateDrag.linkedFilterMasks && activeRotateDrag.linkedFilterMasks.length > 0) {
          const snappedDiff = e.shiftKey ? Math.round(angleDiff / 15) * 15 : angleDiff;
          for (const lm of activeRotateDrag.linkedFilterMasks) {
            const nextMask = rotateMaskAroundPivot(lm.origMask, lm.pivotX, lm.pivotY, snappedDiff);
            upsertLayerUpdate(lm.layerId, { smartFiltersMask: nextMask });
            const curOv = transformOverridesRef.current.get(lm.layerId) || {};
            transformOverridesRef.current.set(lm.layerId, { ...curOv, filterMask: nextMask });
          }
        }

        pendingDragCommitRef.current = { vectorUpdates, layerUpdates };
        if (cornerHandlesWrapperRef?.current) {
          if (activeRotateDrag.elements.length === 1 && activeRotateDrag.elements[0].type === 'vector') {
            const el = activeRotateDrag.elements[0];
            const cx = el.origX + el.origW / 2;
            const cy = el.origY + el.origH / 2;
            let elemRot = Math.round(((el.origRot || 0) + angleDiff + 360) % 360);
            if (e.shiftKey) elemRot = Math.round(elemRot / 15) * 15;
            const deltaRot = elemRot - (el.origRot || 0);
            cornerHandlesWrapperRef.current.style.opacity = '';
            cornerHandlesWrapperRef.current.style.transformOrigin = `${cx}px ${cy}px`;
            cornerHandlesWrapperRef.current.style.transform = `rotate(${deltaRot}deg)`;
          } else {
            cornerHandlesWrapperRef.current.style.opacity = '';
            cornerHandlesWrapperRef.current.style.transformOrigin = `${activeRotateDrag.centerX}px ${activeRotateDrag.centerY}px`;
            cornerHandlesWrapperRef.current.style.transform = `rotate(${angleDiff}deg)`;
          }
        }
        scheduleCompositorRender(document.width * document.height > 2_000_000 ? 0.75 : 1, 'interactive');
      }
      if (curFT && curFT.active && cornerHandlesWrapperRef?.current) {
        const deltaRot = nextRot - (activeRotateDrag.startRotation || 0);
        cornerHandlesWrapperRef.current.style.opacity = '';
        cornerHandlesWrapperRef.current.style.transformOrigin = `${activeRotateDrag.centerX}px ${activeRotateDrag.centerY}px`;
        cornerHandlesWrapperRef.current.style.transform = `rotate(${deltaRot}deg)`;
      }
      return true;
    }

    const activeTransformDrag = transformDragRef.current;
    if (activeTransformDrag) {
      let curLayers = layersRef.current;
      const curFT = freeTransformRef.current;
      const dx = coords.x - activeTransformDrag.startX;
      const dy = coords.y - activeTransformDrag.startY;
      const bypassSnap = e.ctrlKey || e.metaKey || !snapConfig?.enabled;

      if (
        activeTransformDrag.handle === 'move' &&
        activeTransformDrag.duplicateOnMove &&
        !activeTransformDrag.hasDuplicated &&
        Math.hypot(dx, dy) >= 2 &&
        activeTransformDrag.elements &&
        activeTransformDrag.elements.length > 0 &&
        params.onAltDuplicateElements
      ) {
        const dupRes = params.onAltDuplicateElements(activeTransformDrag.elements);
        if (dupRes) {
          activeTransformDrag.hasDuplicated = true;
          activeTransformDrag.duplicateOnMove = false;
          state.layersRef.current = dupRes.nextLayers;
          curLayers = dupRes.nextLayers;
          if (activeTransformDrag.layerId && dupRes.layerIdMap[activeTransformDrag.layerId]) {
            activeTransformDrag.layerId = dupRes.layerIdMap[activeTransformDrag.layerId];
          }
          if (dupRes.vectorIdMap[activeTransformDrag.id]) {
            activeTransformDrag.id = dupRes.vectorIdMap[activeTransformDrag.id];
          } else if (dupRes.layerIdMap[activeTransformDrag.id]) {
            activeTransformDrag.id = dupRes.layerIdMap[activeTransformDrag.id];
          }
          activeTransformDrag.elements = activeTransformDrag.elements.map(el => ({
            ...el,
            layerId: dupRes.layerIdMap[el.layerId] || el.layerId,
            id:
              el.type === 'vector'
                ? dupRes.vectorIdMap[el.id] || el.id
                : dupRes.layerIdMap[el.id] || el.id,
          }));
          if (activeTransformDrag.linkedMasks) {
            activeTransformDrag.linkedMasks = activeTransformDrag.linkedMasks.map(lm => {
              const newLid = dupRes.layerIdMap[lm.layerId] || lm.layerId;
              const clonedOwner = dupRes.nextLayers.find(l => l.id === newLid);
              return {
                layerId: newLid,
                origMask: clonedOwner?.mask ? { ...clonedOwner.mask } : lm.origMask,
              };
            });
          }
          if (activeTransformDrag.linkedFilterMasks) {
            activeTransformDrag.linkedFilterMasks = activeTransformDrag.linkedFilterMasks.map(lm => {
              const newLid = dupRes.layerIdMap[lm.layerId] || lm.layerId;
              const clonedOwner = dupRes.nextLayers.find(l => l.id === newLid);
              return {
                layerId: newLid,
                origMask: clonedOwner?.smartFiltersMask
                  ? { ...clonedOwner.smartFiltersMask }
                  : lm.origMask,
              };
            });
          }
        }
      }

      let effectiveDx = dx;
      let effectiveDy = dy;

      let newX = activeTransformDrag.origX;
      let newY = activeTransformDrag.origY;
      let newW = activeTransformDrag.origW;
      let newH = activeTransformDrag.origH;
      let nextGuides: SmartGuideLine[] = [];
      let nextBadges: EqualSpacingBadge[] = [];

      const effSnapConfig = snapConfig
        ? {
            ...snapConfig,
            tolerance: computeAdaptiveSnapTolerance(snapConfig.tolerance, zoomRef.current),
          }
        : undefined;

      let nextQuadCorners: QuadCorners | undefined = undefined;
      let isProjectiveUpdate = false;
      let nextRotation = activeTransformDrag.origRotation || 0;

      if (activeTransformDrag.handle === 'move') {
        if (activeTransformDrag.shiftClickLayerId && Math.hypot(dx, dy) * zoomRef.current < 3) return true;
        if (activeTransformDrag.shiftClickLayerId && !selectedLayerIds?.includes(activeTransformDrag.shiftClickLayerId)) {
          params.onSelectLayer?.(activeTransformDrag.shiftClickLayerId, { fromCanvas: true });
        }
        activeTransformDrag.shiftClickLayerId = undefined;
        const lockX = e.shiftKey && Math.abs(dy) > Math.abs(dx);
        const lockY = e.shiftKey && !lockX;
        if (lockX) effectiveDx = 0;
        if (lockY) effectiveDy = 0;
        const candidateX = activeTransformDrag.origX + effectiveDx;
        const candidateY = activeTransformDrag.origY + effectiveDy;

        if (!bypassSnap && effSnapConfig) {
          const excludedIds = [
            ...(activeTransformDrag.elements
              ? activeTransformDrag.elements.map(el => el.id)
              : [activeTransformDrag.id]),
            ...(activeTransformDrag.elements
              ? (activeTransformDrag.elements.map(el => el.layerId).filter(Boolean) as string[])
              : []),
            ...(selectedLayerIds || []),
            activeLayerId || '',
            selectedVectorObjectId || '',
          ];
          const otherTargets = getSnapTargets(excludedIds);
          const snapResult = computeMoveSnap(
            {
              x: candidateX,
              y: candidateY,
              width: activeTransformDrag.origW,
              height: activeTransformDrag.origH,
            },
            otherTargets,
            document.width,
            document.height,
            effSnapConfig,
            document.guides || []
          );
          if (!lockX) effectiveDx = snapResult.x - activeTransformDrag.origX;
          if (!lockY) effectiveDy = snapResult.y - activeTransformDrag.origY;
          nextGuides = snapResult.guides.filter(g => g.orientation === 'vertical' ? !lockX : !lockY);
          nextBadges = snapResult.spacingBadges.filter(b => b.orientation === 'horizontal' ? !lockX : !lockY);
        }
        newX = activeTransformDrag.origX + effectiveDx;
        newY = activeTransformDrag.origY + effectiveDy;
        if (activeTransformDrag.targetType === 'freeTransform' && activeTransformDrag.origQuadCorners) {
          nextQuadCorners = activeTransformDrag.origQuadCorners.map(pt => ({
            x: pt.x + effectiveDx,
            y: pt.y + effectiveDy,
          })) as QuadCorners;
          isProjectiveUpdate = isNonRectangularQuad(nextQuadCorners);
          if (!isProjectiveUpdate) nextQuadCorners = undefined;
        }
      } else {
        const subMode = curFT?.transformMode || 'free';
        const keepRatio = e.shiftKey || (activeTransformDrag.targetType === 'freeTransform' && !!curFT?.lockAspectRatio);
        const isEdge = ['n', 's', 'e', 'w'].includes(activeTransformDrag.handle);
        const hasCtrl = e.ctrlKey || e.metaKey;
        const effMode =
          activeTransformDrag.targetType === 'freeTransform'
            ? hasCtrl
              ? e.shiftKey && !isEdge
                ? 'perspective'
                : isEdge
                ? 'skew'
                : 'distort'
              : subMode
            : 'free';
        const existingProjective = Boolean(
          activeTransformDrag.targetType === 'freeTransform' &&
            activeTransformDrag.origQuadCorners &&
            isNonRectangularQuad(activeTransformDrag.origQuadCorners as QuadCorners)
        );

        if (activeTransformDrag.targetType === 'freeTransform' && effMode !== 'free') {
          const baseQuad =
            activeTransformDrag.origQuadCorners ||
            getDefaultQuadCorners(
              activeTransformDrag.origX,
              activeTransformDrag.origY,
              activeTransformDrag.origW,
              activeTransformDrag.origH,
              activeTransformDrag.origRotation || 0
            );
          nextQuadCorners =
            effMode === 'perspective'
              ? computePerspectiveCorners(baseQuad, activeTransformDrag.handle, { x: dx, y: dy })
              : effMode === 'skew'
              ? computeSkewCorners(baseQuad, activeTransformDrag.handle, { x: dx, y: dy })
              : computeDistortCorners(baseQuad, activeTransformDrag.handle, { x: dx, y: dy });
          if (!validQuad(nextQuadCorners)) return true;
          const qBox = geometryFromQuad(nextQuadCorners);
          nextRotation = qBox.rotation;
          nextQuadCorners = qBox.quadCorners;
          newX = qBox.x;
          newY = qBox.y;
          newW = qBox.width;
          newH = qBox.height;
          isProjectiveUpdate = true;
        } else {
          const dragRotation = activeTransformDrag.origRotation || 0;
          const isRotatedBox = Math.abs(dragRotation) > 0.01;
          const scaledBox = computeRotatedScaledBox({
            origX: activeTransformDrag.origX,
            origY: activeTransformDrag.origY,
            origW: activeTransformDrag.origW,
            origH: activeTransformDrag.origH,
            handle: activeTransformDrag.handle,
            dx,
            dy,
            isShift: keepRatio,
            isAlt: e.altKey,
            rotation: dragRotation,
          });

          if (!bypassSnap && effSnapConfig && !isRotatedBox) {
            const excludedIds = [
              ...(activeTransformDrag.elements
                ? activeTransformDrag.elements.map(el => el.id)
                : [activeTransformDrag.id]),
              ...(activeTransformDrag.elements
                ? (activeTransformDrag.elements.map(el => el.layerId).filter(Boolean) as string[])
                : []),
              ...(selectedLayerIds || []),
              activeLayerId || '',
              selectedVectorObjectId || '',
            ];
            const otherTargets = getSnapTargets(excludedIds);
            const explicitAspectRatio =
              activeTransformDrag.origW > 0 && activeTransformDrag.origH > 0
                ? activeTransformDrag.origW / activeTransformDrag.origH
                : undefined;
            const scaleSnap = computeScaleSnap(
              scaledBox,
              activeTransformDrag.handle,
              otherTargets,
              document.width,
              document.height,
              effSnapConfig,
              keepRatio,
              e.altKey,
              document.guides || [],
              explicitAspectRatio
            );
            newX = scaleSnap.x;
            newY = scaleSnap.y;
            newW = scaleSnap.width;
            newH = scaleSnap.height;
            nextGuides = scaleSnap.guides;
          } else {
            newX = scaledBox.x;
            newY = scaledBox.y;
            newW = scaledBox.width;
            newH = scaledBox.height;
          }

          if (activeTransformDrag.targetType === 'freeTransform') {
            if (existingProjective && activeTransformDrag.origQuadCorners) {
              nextQuadCorners = resizeCorners(activeTransformDrag.origQuadCorners,
                { x: activeTransformDrag.origX, y: activeTransformDrag.origY, width: activeTransformDrag.origW, height: activeTransformDrag.origH },
                { x: newX, y: newY, width: newW, height: newH });
              if (!validQuad(nextQuadCorners)) return true;
              isProjectiveUpdate = true;
            }
          }
        }
      }

      const snapSig =
        nextGuides.length === 0 && nextBadges.length === 0
          ? ''
          : `${nextGuides.map(g => `${g.orientation}:${g.position}`).join('|')}#${nextBadges.map(b => b.label).join('|')}`;
      if (snapSig !== lastSnapSigRef.current) {
        lastSnapSigRef.current = snapSig;
        setActiveSnapGuides(nextGuides);
        setActiveSpacingBadges(nextBadges);
      }

      if (bboxDivRef.current) {
        bboxDivRef.current.style.left = `${newX}px`;
        bboxDivRef.current.style.top = `${newY}px`;
        bboxDivRef.current.style.width = `${newW}px`;
        bboxDivRef.current.style.height = `${newH}px`;
      }
      if (bboxDimTextRef.current) {
        bboxDimTextRef.current.textContent = `${Math.round(newW)} × ${Math.round(newH)} px`;
      }

      if (activeTransformDrag.targetType === 'freeTransform' && curFT) {
        const ftUpd: Partial<FreeTransformState> = {
          x: newX,
          y: newY,
          width: newW,
          height: newH,
          rotation: nextRotation,
          quadCorners: nextQuadCorners,
        };
        pendingDragCommitRef.current = {
          vectorUpdates: [],
          layerUpdates: [],
          freeTransformUpdates: ftUpd,
        };
        transformOverridesRef.current.clear();
        const ftEntry = computeFreeTransformOverrideEntry(curFT, curLayers, ftUpd);
        if (ftEntry) {
          transformOverridesRef.current.set(ftEntry.layerId, ftEntry.override);
        }
        if (isProjectiveUpdate || curFT.quadCorners) {
          onUpdateFreeTransform?.(ftUpd);
        }
        scheduleCompositorRender(document.width * document.height > 2_000_000 ? 0.75 : 1, 'interactive');
      } else if (activeTransformDrag.elements && activeTransformDrag.elements.length > 0) {
        const dragSnapshot = {
          ...activeTransformDrag,
          elements: activeTransformDrag.elements,
        };
        const workingLayers = curLayers;
        const vectorUpdates: Array<{ layerId: string; objId: string; updates: Partial<VectorObject> }> = [];
        const layerUpdates: Array<{ layerId: string; updates: Partial<Layer> }> = [];
        const upsertLayerUpdate = (layerId: string, partial: Partial<Layer>) => {
          const ex = layerUpdates.find(u => u.layerId === layerId);
          if (ex) ex.updates = { ...ex.updates, ...partial };
          else layerUpdates.push({ layerId, updates: partial });
        };

        transformOverridesRef.current.clear();

        if (dragSnapshot.handle === 'move') {
          for (const el of dragSnapshot.elements) {
            if (el.type === 'filter-mask') {
              const owner = workingLayers.find(item => item.id === el.layerId);
              if (owner?.smartFiltersMask) {
                const nm = {
                  ...owner.smartFiltersMask,
                  x: Math.round(el.origLayerX + effectiveDx),
                  y: Math.round(el.origLayerY + effectiveDy),
                };
                upsertLayerUpdate(el.layerId, { smartFiltersMask: nm });
                transformOverridesRef.current.set(el.layerId, { filterMask: nm });
              }
            } else if (el.type === 'mask') {
              const owner = workingLayers.find(item => item.id === el.layerId);
              if (owner?.mask) {
                const nm = {
                  ...owner.mask,
                  x: Math.round(el.origLayerX + effectiveDx),
                  y: Math.round(el.origLayerY + effectiveDy),
                };
                upsertLayerUpdate(el.layerId, { mask: nm });
                transformOverridesRef.current.set(el.layerId, { mask: nm });
              }
            } else if (el.type === 'vector') {
              const l = workingLayers.find(item => item.id === el.layerId);
              const nextObjX = Math.round(el.origX + effectiveDx - (l?.x || 0));
              const nextObjY = Math.round(el.origY + effectiveDy - (l?.y || 0));
              const vectorDeltaX = nextObjX - (el.origX - (l?.x || 0));
              const vectorDeltaY = nextObjY - (el.origY - (l?.y || 0));

              let updatedPoints: BezierPoint[] | undefined = undefined;
              if (el.origPoints && el.origPoints.length > 0) {
                updatedPoints = el.origPoints.map(p => ({
                  ...p,
                  x: Math.round((p.x + vectorDeltaX) * 10) / 10,
                  y: Math.round((p.y + vectorDeltaY) * 10) / 10,
                  handleIn: p.handleIn
                    ? {
                        x: Math.round((p.handleIn.x + vectorDeltaX) * 10) / 10,
                        y: Math.round((p.handleIn.y + vectorDeltaY) * 10) / 10,
                      }
                    : undefined,
                  handleOut: p.handleOut
                    ? {
                        x: Math.round((p.handleOut.x + vectorDeltaX) * 10) / 10,
                        y: Math.round((p.handleOut.y + vectorDeltaY) * 10) / 10,
                      }
                    : undefined,
                }));
              }

              vectorUpdates.push({
                layerId: el.layerId,
                objId: el.id,
                updates: { x: nextObjX, y: nextObjY, ...(updatedPoints ? { points: updatedPoints } : {}) },
              });
            } else {
              const nx = Math.round(el.origLayerX + effectiveDx);
              const ny = Math.round(el.origLayerY + effectiveDy);
              upsertLayerUpdate(el.layerId, { x: nx, y: ny });
              transformOverridesRef.current.set(el.layerId, { x: nx, y: ny });
            }
          }

          if (dragSnapshot.linkedMasks && dragSnapshot.linkedMasks.length > 0) {
            for (const lm of dragSnapshot.linkedMasks) {
              const nextMask = translateMask(lm.origMask, effectiveDx, effectiveDy);
              upsertLayerUpdate(lm.layerId, { mask: nextMask });
              const curOv = transformOverridesRef.current.get(lm.layerId) || {};
              transformOverridesRef.current.set(lm.layerId, { ...curOv, mask: nextMask });
            }
          }
          if (dragSnapshot.linkedFilterMasks && dragSnapshot.linkedFilterMasks.length > 0) {
            for (const lm of dragSnapshot.linkedFilterMasks) {
              const nextMask = translateMask(lm.origMask, effectiveDx, effectiveDy);
              upsertLayerUpdate(lm.layerId, { smartFiltersMask: nextMask });
              const curOv = transformOverridesRef.current.get(lm.layerId) || {};
              transformOverridesRef.current.set(lm.layerId, { ...curOv, filterMask: nextMask });
            }
          }
        } else {
          const isCorner = ['nw', 'ne', 'se', 'sw'].includes(dragSnapshot.handle);
          const updatedElements = transformElementsWithJointBox(
            dragSnapshot.elements.map(elem => ({
              id: elem.id,
              layerId: elem.layerId,
              type: elem.type === 'mask' || elem.type === 'filter-mask' ? 'raster' : elem.type,
              x: elem.origX,
              y: elem.origY,
              width: elem.origW,
              height: elem.origH,
              fontSize: elem.origFontSize,
            })),
            {
              x: dragSnapshot.origX,
              y: dragSnapshot.origY,
              width: dragSnapshot.origW,
              height: dragSnapshot.origH,
            },
            { x: newX, y: newY, width: newW, height: newH },
            isCorner
          );

          for (const upd of updatedElements) {
            const el = dragSnapshot.elements.find(item => item.id === upd.id);
            if (!el) continue;
            if (el.type === 'filter-mask') {
              const owner = workingLayers.find(item => item.id === el.layerId);
              if (owner?.smartFiltersMask) {
                const nm = {
                  ...owner.smartFiltersMask,
                  x: Math.round(upd.x),
                  y: Math.round(upd.y),
                  width: Math.max(4, Math.round(upd.width)),
                  height: Math.max(4, Math.round(upd.height)),
                };
                upsertLayerUpdate(el.layerId, { smartFiltersMask: nm });
                transformOverridesRef.current.set(el.layerId, { filterMask: nm });
              }
            } else if (el.type === 'mask') {
              const owner = workingLayers.find(item => item.id === el.layerId);
              if (owner?.mask) {
                const nm = {
                  ...owner.mask,
                  x: Math.round(upd.x),
                  y: Math.round(upd.y),
                  width: Math.max(4, Math.round(upd.width)),
                  height: Math.max(4, Math.round(upd.height)),
                };
                upsertLayerUpdate(el.layerId, { mask: nm });
                transformOverridesRef.current.set(el.layerId, { mask: nm });
              }
            } else if (el.type === 'vector') {
              const l = workingLayers.find(item => item.id === el.layerId);
              const nextObjX = Math.round(upd.x - (l?.x || 0));
              const nextObjY = Math.round(upd.y - (l?.y || 0));

              let updatedPoints: BezierPoint[] | undefined = undefined;
              if (el.origPoints && el.origPoints.length > 0 && el.origW > 0 && el.origH > 0) {
                const scaleX = upd.width / el.origW;
                const scaleY = upd.height / el.origH;
                const origLocalX = el.origX - (l?.x || 0);
                const origLocalY = el.origY - (l?.y || 0);
                updatedPoints = el.origPoints.map(p => ({
                  ...p,
                  x: Math.round((nextObjX + (p.x - origLocalX) * scaleX) * 10) / 10,
                  y: Math.round((nextObjY + (p.y - origLocalY) * scaleY) * 10) / 10,
                  handleIn: p.handleIn
                    ? {
                        x: Math.round((nextObjX + (p.handleIn.x - origLocalX) * scaleX) * 10) / 10,
                        y: Math.round((nextObjY + (p.handleIn.y - origLocalY) * scaleY) * 10) / 10,
                      }
                    : undefined,
                  handleOut: p.handleOut
                    ? {
                        x: Math.round((nextObjX + (p.handleOut.x - origLocalX) * scaleX) * 10) / 10,
                        y: Math.round((nextObjY + (p.handleOut.y - origLocalY) * scaleY) * 10) / 10,
                      }
                    : undefined,
                }));
              }

              const ownerObj = l?.objects?.find(o => o.id === el.id);
              const isSingleText = ownerObj?.type === 'text' && !ownerObj.textPathData;
              const isHorizontalResize =
                dragSnapshot.handle === 'e' || dragSnapshot.handle === 'w';
              let resolvedWidth = upd.width;
              let resolvedHeight = upd.height;
              let resolvedTextMode = ownerObj?.textMode;
              let resolvedFontSize = upd.fontSize;

              if (isSingleText) {
                if (isHorizontalResize) {
                  resolvedTextMode = 'box';
                  resolvedFontSize = ownerObj.fontSize;
                  const fitted = computeTextBoundingBox(
                    {
                      ...ownerObj,
                      x: nextObjX,
                      y: nextObjY,
                      width: upd.width,
                      textMode: 'box',
                    },
                    { constrainWidth: true }
                  );
                  resolvedWidth = fitted.width;
                  resolvedHeight = fitted.height;
                } else if (isCorner) {
                  const fitted = computeTextBoundingBox(
                    {
                      ...ownerObj,
                      x: nextObjX,
                      y: nextObjY,
                      width: upd.width,
                      fontSize: upd.fontSize,
                      textMode: ownerObj.textMode,
                    },
                    { constrainWidth: ownerObj.textMode === 'box' }
                  );
                  resolvedWidth = fitted.width;
                  resolvedHeight = fitted.height;
                } else {
                  const minH = computeTextBoundingBox(
                    { ...ownerObj, width: upd.width, textMode: ownerObj.textMode },
                    { constrainWidth: ownerObj.textMode === 'box' }
                  ).height;
                  resolvedHeight = Math.max(upd.height, minH);
                  resolvedFontSize = ownerObj.fontSize;
                }

                if (
                  dragSnapshot.elements.length === 1 &&
                  (resolvedWidth !== newW || resolvedHeight !== newH)
                ) {
                  if (bboxDivRef.current) {
                    bboxDivRef.current.style.width = `${resolvedWidth}px`;
                    bboxDivRef.current.style.height = `${resolvedHeight}px`;
                  }
                  if (bboxDimTextRef.current) {
                    bboxDimTextRef.current.textContent = `${Math.round(resolvedWidth)} × ${Math.round(resolvedHeight)} px`;
                  }
                }
              }

              vectorUpdates.push({
                layerId: el.layerId,
                objId: el.id,
                updates: {
                  x: nextObjX,
                  y: nextObjY,
                  width: resolvedWidth,
                  height: resolvedHeight,
                  fontSize: resolvedFontSize,
                  ...(isSingleText && resolvedTextMode !== ownerObj?.textMode
                    ? { textMode: resolvedTextMode }
                    : {}),
                  ...(updatedPoints ? { points: updatedPoints } : {}),
                },
              });
            } else {
              const owner = workingLayers.find(item => item.id === el.layerId);
              const origFullW = el.origFullW || owner?.width || document.width;
              const origFullH = el.origFullH || owner?.height || document.height;
              const scaledLayer = computeRasterLayerUpdateForBoxScale({
                origLayerX: el.origLayerX,
                origLayerY: el.origLayerY,
                origFullW,
                origFullH,
                origJointBox: {
                  x: dragSnapshot.origX,
                  y: dragSnapshot.origY,
                  width: dragSnapshot.origW,
                  height: dragSnapshot.origH,
                },
                nextJointBox: { x: newX, y: newY, width: newW, height: newH },
                rotation: dragSnapshot.origRotation || 0,
              });
              upsertLayerUpdate(el.layerId, scaledLayer);
              transformOverridesRef.current.set(el.layerId, scaledLayer);
            }
          }

          if (dragSnapshot.linkedMasks && dragSnapshot.linkedMasks.length > 0) {
            const origBox = {
              x: dragSnapshot.origX,
              y: dragSnapshot.origY,
              width: dragSnapshot.origW,
              height: dragSnapshot.origH,
            };
            const nextBox = { x: newX, y: newY, width: newW, height: newH };
            for (const lm of dragSnapshot.linkedMasks) {
              const nextMask = scaleMaskWithLayerBox(
                lm.origMask,
                origBox,
                nextBox,
                dragSnapshot.origRotation || 0
              );
              upsertLayerUpdate(lm.layerId, { mask: nextMask });
              const curOv = transformOverridesRef.current.get(lm.layerId) || {};
              transformOverridesRef.current.set(lm.layerId, { ...curOv, mask: nextMask });
            }
          }
          if (dragSnapshot.linkedFilterMasks && dragSnapshot.linkedFilterMasks.length > 0) {
            const origBox = {
              x: dragSnapshot.origX,
              y: dragSnapshot.origY,
              width: dragSnapshot.origW,
              height: dragSnapshot.origH,
            };
            const nextBox = { x: newX, y: newY, width: newW, height: newH };
            for (const lm of dragSnapshot.linkedFilterMasks) {
              const nextMask = scaleMaskWithLayerBox(
                lm.origMask,
                origBox,
                nextBox,
                dragSnapshot.origRotation || 0
              );
              upsertLayerUpdate(lm.layerId, { smartFiltersMask: nextMask });
              const curOv = transformOverridesRef.current.get(lm.layerId) || {};
              transformOverridesRef.current.set(lm.layerId, { ...curOv, filterMask: nextMask });
            }
          }
        }

        if (vectorUpdates.length > 0) {
          const vecByLayer = new Map<string, Array<{ objId: string; updates: Partial<VectorObject> }>>();
          for (const vu of vectorUpdates) {
            if (!vecByLayer.has(vu.layerId)) vecByLayer.set(vu.layerId, []);
            vecByLayer.get(vu.layerId)!.push({ objId: vu.objId, updates: vu.updates });
          }
          for (const [lid, list] of vecByLayer.entries()) {
            const owner = workingLayers.find(item => item.id === lid);
            if (owner?.objects) {
              const nextObjs = owner.objects.map(o => {
                const match = list.find(m => m.objId === o.id);
                return match ? { ...o, ...match.updates } : o;
              });
              const curOv = transformOverridesRef.current.get(lid) || {};
              transformOverridesRef.current.set(lid, { ...curOv, objects: nextObjs });
            }
          }
        }

        if (cornerHandlesWrapperRef?.current) {
          if (dragSnapshot.handle === 'move') {
            const cornerTarget =
              dragSnapshot.elements.find(el => el.type === 'vector' && el.id === selectedVectorObjectId) ||
              (dragSnapshot.elements.length === 1 && dragSnapshot.elements[0].type === 'vector'
                ? dragSnapshot.elements[0]
                : undefined);
            if (cornerTarget) {
              const vu = vectorUpdates.find(v => v.objId === cornerTarget.id);
              const l = workingLayers.find(item => item.id === cornerTarget.layerId);
              const origLocalX = cornerTarget.origX - (l?.x || 0);
              const origLocalY = cornerTarget.origY - (l?.y || 0);
              const tx = vu?.updates.x !== undefined ? vu.updates.x - origLocalX : effectiveDx;
              const ty = vu?.updates.y !== undefined ? vu.updates.y - origLocalY : effectiveDy;
              cornerHandlesWrapperRef.current.style.opacity = '';
              cornerHandlesWrapperRef.current.style.transformOrigin = 'top left';
              cornerHandlesWrapperRef.current.style.transform = `translate(${tx}px, ${ty}px)`;
            }
          } else {
            cornerHandlesWrapperRef.current.style.opacity = '0';
          }
        }

        pendingDragCommitRef.current = { vectorUpdates, layerUpdates };
        scheduleCompositorRender(document.width * document.height > 2_000_000 ? 0.75 : 1, 'interactive');
      }
      if (activeTransformDrag.targetType === 'freeTransform' && curFT && cornerHandlesWrapperRef?.current) {
        if (activeTransformDrag.handle === 'move') {
          cornerHandlesWrapperRef.current.style.opacity = '';
          cornerHandlesWrapperRef.current.style.transformOrigin = 'top left';
          cornerHandlesWrapperRef.current.style.transform = `translate(${effectiveDx}px, ${effectiveDy}px)`;
        } else {
          cornerHandlesWrapperRef.current.style.opacity = '0';
        }
      }
      return true;
    }

    return false;
  },

  onUp(params, state) {
    const {
      transformOverridesRef,
      pendingDragCommitRef,
      transformDragRef,
      rotateDragRef,
      scheduleCompositorRender,
      onBatchUpdateElements,
      onUpdateFreeTransform,
      onCommitHistory,
    } = params;
    const {
      cornerRadiusDragRef,
      setCornerRadiusDrag,
      commitTransformDrag,
      commitRotateDrag,
      resetCornerHandlesWrapperDom,
    } = state;

    const activeRotateDrag = rotateDragRef.current;
    if (activeRotateDrag) {
      const pending = pendingDragCommitRef.current;
      pendingDragCommitRef.current = null;
      transformOverridesRef.current.clear();
      if (pending?.freeTransformUpdates) {
        onUpdateFreeTransform?.(pending.freeTransformUpdates);
      } else if (pending && (pending.vectorUpdates.length > 0 || pending.layerUpdates.length > 0)) {
        onBatchUpdateElements?.(pending.vectorUpdates, pending.layerUpdates, 'Rotar Objeto');
      }
      resetCornerHandlesWrapperDom();
      commitRotateDrag(null);
      scheduleCompositorRender(1, 'settled');
    }

    const activeTransformDrag = transformDragRef.current;
    if (activeTransformDrag) {
      const pending = pendingDragCommitRef.current;
      pendingDragCommitRef.current = null;
      transformOverridesRef.current.clear();
      if (activeTransformDrag.shiftClickLayerId) {
        params.onSelectLayer?.(activeTransformDrag.shiftClickLayerId, { shiftKey: true, fromCanvas: true });
      }
      const isMove = activeTransformDrag.handle === 'move';
      const isMaskOnly =
        activeTransformDrag.elements?.length === 1 && activeTransformDrag.elements[0].type === 'mask';
      const isFilterMaskOnly =
        activeTransformDrag.elements?.length === 1 &&
        activeTransformDrag.elements[0].type === 'filter-mask';
      const isMulti =
        (activeTransformDrag.elements && activeTransformDrag.elements.length > 1) ||
        activeTransformDrag.targetType === 'joint';

      let actionName = isMove ? 'Mover Objeto' : 'Escalar Objeto';
      if (isFilterMaskOnly) {
        actionName = isMove ? 'Mover Máscara de Filtros' : 'Escalar Máscara de Filtros';
      } else if (isMaskOnly) {
        actionName = isMove ? 'Mover Máscara' : 'Escalar Máscara';
      } else if (isMulti && activeTransformDrag.elements && activeTransformDrag.elements.length > 1) {
        actionName = isMove ? 'Mover Selección Múltiple' : 'Escalar Selección Múltiple';
      } else if (activeTransformDrag.targetType === 'layer') {
        actionName = isMove ? 'Mover Capa' : 'Escalar Capa';
      }

      if (activeTransformDrag.hasDuplicated) {
        actionName = 'Duplicar capa al arrastrar';
      }

      if (pending?.freeTransformUpdates) {
        onUpdateFreeTransform?.(pending.freeTransformUpdates);
      } else if (
        activeTransformDrag.hasDuplicated ||
        (pending && (pending.vectorUpdates.length > 0 || pending.layerUpdates.length > 0))
      ) {
        onBatchUpdateElements?.(
          pending?.vectorUpdates || [],
          pending?.layerUpdates || [],
          actionName
        );
      }
      resetCornerHandlesWrapperDom();
      commitTransformDrag(null);
      scheduleCompositorRender(1, 'settled');
    }

    if (cornerRadiusDragRef.current) {
      cornerRadiusDragRef.current = null;
      setCornerRadiusDrag(null);
      onCommitHistory?.('Redondear Bordes');
    }

    return false;
  },

  onDoubleClick(params, state, e) {
    const {
      document,
      layers,
      activeTool,
      freeTransform,
      getDocCoords,
      transformOverridesRef,
      pendingDragCommitRef,
      setEditingTextId,
      setEditingContent,
      onSelectTool,
      onSelectLayer,
      onSelectVectorObject,
    } = params;
    const { commitTransformDrag } = state;

    if (activeTool === 'select' && e && !freeTransform?.active) {
      const coords = getDocCoords(e);
      const textHit = findTopmostUnlockedLayerHit({
        layers,
        docX: coords.x,
        docY: coords.y,
        docWidth: document.width,
        docHeight: document.height,
        getSurface: l => surfaceStore.get(l.surfaceId || `layer_${l.id}`),
        getMaskSurface: l => (l.mask?.surfaceId ? surfaceStore.get(l.mask.surfaceId) : null),
        vectorFilter: obj => obj.type === 'text',
      });

      if (textHit && textHit.kind === 'vector') {
        transformOverridesRef.current.clear();
        pendingDragCommitRef.current = null;
        commitTransformDrag(null);
        onSelectLayer?.(textHit.layer.id, { fromCanvas: true });
        onSelectVectorObject(textHit.obj.id);
        setEditingTextId(textHit.obj.id);
        setEditingContent(textHit.obj.text || '');
        onSelectTool?.('text');
        return true;
      }
    }

    return false;
  },
};
