import { BezierPoint, Layer, LayerMask, VectorObject } from '../types/editor';
import { translateMask } from '../utils/maskEngine';
import { LiveLayerTransformOverride } from '../engine/WebGL2Compositor';

export interface NudgeElementDescriptor {
  id: string;
  layerId: string;
  type: 'vector' | 'raster' | 'mask' | 'filter-mask';
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  origRotation?: number;
  origFontSize?: number;
  origLayerX: number;
  origLayerY: number;
  origPoints?: BezierPoint[];
}

export function getArrowNudgeDelta(
  key: string,
  shiftKey: boolean
): { dx: number; dy: number } | null {
  const step = shiftKey ? 10 : 1;
  switch (key) {
    case 'ArrowUp':
      return { dx: 0, dy: -step };
    case 'ArrowDown':
      return { dx: 0, dy: step };
    case 'ArrowLeft':
      return { dx: -step, dy: 0 };
    case 'ArrowRight':
      return { dx: step, dy: 0 };
    default:
      return null;
  }
}

export interface ComputedNudgeResult {
  vectorUpdates: Array<{ layerId: string; objId: string; updates: Partial<VectorObject> }>;
  layerUpdates: Array<{ layerId: string; updates: Partial<Layer> }>;
  overrides: Map<string, LiveLayerTransformOverride>;
}

export function computeNudgeUpdates(
  elements: NudgeElementDescriptor[],
  layers: Layer[],
  dx: number,
  dy: number
): ComputedNudgeResult {
  const vectorUpdates: Array<{ layerId: string; objId: string; updates: Partial<VectorObject> }> = [];
  const layerUpdatesMap = new Map<string, Partial<Layer>>();
  const overrides = new Map<string, LiveLayerTransformOverride>();

  const upsertLayerUpdate = (layerId: string, upd: Partial<Layer>) => {
    const prev = layerUpdatesMap.get(layerId) || {};
    layerUpdatesMap.set(layerId, { ...prev, ...upd });
  };

  for (const el of elements) {
    if (el.type === 'filter-mask') {
      const owner = layers.find(item => item.id === el.layerId);
      if (owner?.smartFiltersMask) {
        const nm = translateMask(owner.smartFiltersMask, dx, dy);
        upsertLayerUpdate(el.layerId, { smartFiltersMask: nm });
        overrides.set(el.layerId, { ...(overrides.get(el.layerId) || {}), filterMask: nm });
      }
    } else if (el.type === 'mask') {
      const owner = layers.find(item => item.id === el.layerId);
      if (owner?.mask) {
        const nm = translateMask(owner.mask, dx, dy);
        upsertLayerUpdate(el.layerId, { mask: nm });
        overrides.set(el.layerId, { ...(overrides.get(el.layerId) || {}), mask: nm });
      }
    } else if (el.type === 'vector') {
      const owner = layers.find(item => item.id === el.layerId);
      const layerX = owner?.x || 0;
      const layerY = owner?.y || 0;
      const obj = owner?.objects?.find(o => o.id === el.id);
      const curLocalX = obj ? obj.x : el.origX - layerX;
      const curLocalY = obj ? obj.y : el.origY - layerY;
      const nextObjX = Math.round(curLocalX + dx);
      const nextObjY = Math.round(curLocalY + dy);
      const actualDx = nextObjX - curLocalX;
      const actualDy = nextObjY - curLocalY;

      let updatedPoints: BezierPoint[] | undefined = undefined;
      const pts = obj?.points ?? el.origPoints;
      if (pts && pts.length > 0) {
        updatedPoints = pts.map(p => ({
          ...p,
          x: Math.round((p.x + actualDx) * 10) / 10,
          y: Math.round((p.y + actualDy) * 10) / 10,
          handleIn: p.handleIn
            ? {
                x: Math.round((p.handleIn.x + actualDx) * 10) / 10,
                y: Math.round((p.handleIn.y + actualDy) * 10) / 10,
              }
            : undefined,
          handleOut: p.handleOut
            ? {
                x: Math.round((p.handleOut.x + actualDx) * 10) / 10,
                y: Math.round((p.handleOut.y + actualDy) * 10) / 10,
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
          ...(updatedPoints ? { points: updatedPoints } : {}),
        },
      });
    } else {
      const owner = layers.find(item => item.id === el.layerId);
      const nx = Math.round((owner?.x ?? el.origLayerX) + dx);
      const ny = Math.round((owner?.y ?? el.origLayerY) + dy);
      upsertLayerUpdate(el.layerId, { x: nx, y: ny });
      overrides.set(el.layerId, { ...(overrides.get(el.layerId) || {}), x: nx, y: ny });
    }
  }

  // Translate linked masks (layer mask + shared filter mask) for moved layers/objects
  const movedMaskLayerIds = new Set<string>();
  const movedFilterMaskLayerIds = new Set<string>();
  for (const el of elements) {
    if (el.type === 'mask' || el.type === 'filter-mask') continue;
    const owner = layers.find(l => l.id === el.layerId);
    if (owner?.mask && owner.mask.linked && !movedMaskLayerIds.has(owner.id)) {
      movedMaskLayerIds.add(owner.id);
      const nextMask: LayerMask = translateMask(owner.mask, dx, dy);
      upsertLayerUpdate(owner.id, { mask: nextMask });
      overrides.set(owner.id, { ...(overrides.get(owner.id) || {}), mask: nextMask });
    }
    if (
      owner?.smartFiltersMask &&
      owner.smartFiltersMask.linked &&
      !movedFilterMaskLayerIds.has(owner.id)
    ) {
      movedFilterMaskLayerIds.add(owner.id);
      const nextFilterMask: LayerMask = translateMask(owner.smartFiltersMask, dx, dy);
      upsertLayerUpdate(owner.id, { smartFiltersMask: nextFilterMask });
      overrides.set(owner.id, { ...(overrides.get(owner.id) || {}), filterMask: nextFilterMask });
    }
  }

  return {
    vectorUpdates,
    layerUpdates: Array.from(layerUpdatesMap.entries()).map(([layerId, updates]) => ({
      layerId,
      updates,
    })),
    overrides,
  };
}
