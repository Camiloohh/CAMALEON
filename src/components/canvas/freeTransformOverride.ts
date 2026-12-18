import { FreeTransformState, Layer, Point } from '../../types/editor';
import { LiveLayerTransformOverride } from '../../engine/WebGL2Compositor';
import { rotateMaskAroundPivot, scaleMaskWithLayerBox } from '../../utils/maskEngine';
import { transformGradientDataForBox } from '../../utils/gradientEngine';
import { isNonRectangularQuad, QuadCorners } from '../../utils/perspectiveTransform';

export interface FreeTransformGeometryPatch {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  quadCorners?: [Point, Point, Point, Point];
}

/**
 * Computes the live compositor override entry for an active Free Transform session,
 * optionally applying an in-flight drag geometry patch (move, scale, or rotation).
 * Supports layer, mask, vector object, and selection-content targets consistently,
 * including linked masks.
 */
export function computeFreeTransformOverrideEntry(
  ft: FreeTransformState,
  layers: Layer[],
  patch?: FreeTransformGeometryPatch
): { layerId: string; override: LiveLayerTransformOverride } | null {
  const x = patch?.x ?? ft.x;
  const y = patch?.y ?? ft.y;
  const width = patch?.width ?? ft.width;
  const height = patch?.height ?? ft.height;
  const rotation = patch?.rotation ?? ft.rotation ?? 0;
  const quadCorners = patch && 'quadCorners' in patch ? patch.quadCorners : ft.quadCorners;

  if (ft.targetType === 'layer') {
    const owner = layers.find(item => item.id === ft.targetId);
    if (!owner) return null;
    const ov: LiveLayerTransformOverride = { x, y, width, height, rotation, quadCorners };
    if (owner.type === 'gradient' && owner.gradientData && !quadCorners) {
      ov.gradientData = transformGradientDataForBox(owner.gradientData,
        { x: ft.origX, y: ft.origY, width: ft.origW, height: ft.origH, rotation: ft.origRotation },
        { x, y, width, height, rotation });
    }
    if (owner.mask?.linked) {
      let nextMask = scaleMaskWithLayerBox(
        owner.mask,
        { x: ft.origX, y: ft.origY, width: ft.origW, height: ft.origH },
        { x, y, width, height },
        ft.origRotation || 0
      );
      const angleDiff = rotation - (ft.origRotation || 0);
      if (Math.abs(angleDiff) > 0.01) {
        nextMask = rotateMaskAroundPivot(
          nextMask,
          x + width / 2,
          y + height / 2,
          angleDiff
        );
      }
      ov.mask = nextMask;
    }
    if (owner.smartFiltersMask?.linked) {
      let nextFm = scaleMaskWithLayerBox(
        owner.smartFiltersMask,
        { x: ft.origX, y: ft.origY, width: ft.origW, height: ft.origH },
        { x, y, width, height },
        ft.origRotation || 0
      );
      const angleDiff = rotation - (ft.origRotation || 0);
      if (Math.abs(angleDiff) > 0.01) {
        nextFm = rotateMaskAroundPivot(
          nextFm,
          x + width / 2,
          y + height / 2,
          angleDiff
        );
      }
      ov.filterMask = nextFm;
    }
    return { layerId: owner.id, override: ov };
  }

  if (ft.targetType === 'mask') {
    const owner = layers.find(item => item.id === ft.targetId);
    if (!owner?.mask) return null;
    return {
      layerId: owner.id,
      override: {
        mask: {
          ...owner.mask,
          x,
          y,
          width: Math.max(1, width),
          height: Math.max(1, height),
          rotation,
        },
      },
    };
  }

  if (ft.targetType === 'filter-mask') {
    const owner = layers.find(item => item.id === ft.targetId);
    if (!owner?.smartFiltersMask) return null;
    return {
      layerId: owner.id,
      override: {
        filterMask: {
          ...owner.smartFiltersMask,
          x,
          y,
          width: Math.max(1, width),
          height: Math.max(1, height),
          rotation,
        },
      },
    };
  }

  if (ft.targetType === 'vector') {
    const owner = layers.find(item => item.objects?.some(o => o.id === ft.targetId));
    if (!owner?.objects) return null;
    if (quadCorners && isNonRectangularQuad(quadCorners as QuadCorners)) {
      const shiftX = ft.origX - (owner.x || 0);
      const shiftY = ft.origY - (owner.y || 0);
      const shiftedObjs = owner.objects
        .filter(o => o.id === ft.targetId)
        .map(o => ({
          ...o,
          x: o.x - shiftX,
          y: o.y - shiftY,
          rotation: 0,
          ...(o.points
            ? {
                points: o.points.map(p => ({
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
        }));
      return {
        layerId: owner.id,
        override: {
          x: ft.origX,
          y: ft.origY,
          width: Math.max(1, ft.origW),
          height: Math.max(1, ft.origH),
          rotation: 0,
          quadCorners,
          objects: shiftedObjs,
        },
      };
    }
    const nextObjs = owner.objects.map(o =>
      o.id === ft.targetId
        ? {
            ...o,
            x: x - (owner.x || 0),
            y: y - (owner.y || 0),
            width,
            height,
            rotation,
          }
        : o
    );
    const ov: LiveLayerTransformOverride = { objects: nextObjs };
    if (owner.mask?.linked) {
      let nextMask = scaleMaskWithLayerBox(
        owner.mask,
        { x: ft.origX, y: ft.origY, width: ft.origW, height: ft.origH },
        { x, y, width, height },
        ft.origRotation || 0
      );
      const angleDiff = rotation - (ft.origRotation || 0);
      if (Math.abs(angleDiff) > 0.01) {
        nextMask = rotateMaskAroundPivot(
          nextMask,
          x + width / 2,
          y + height / 2,
          angleDiff
        );
      }
      ov.mask = nextMask;
    }
    if (owner.smartFiltersMask?.linked) {
      let nextFm = scaleMaskWithLayerBox(
        owner.smartFiltersMask,
        { x: ft.origX, y: ft.origY, width: ft.origW, height: ft.origH },
        { x, y, width, height },
        ft.origRotation || 0
      );
      const angleDiff = rotation - (ft.origRotation || 0);
      if (Math.abs(angleDiff) > 0.01) {
        nextFm = rotateMaskAroundPivot(
          nextFm,
          x + width / 2,
          y + height / 2,
          angleDiff
        );
      }
      ov.filterMask = nextFm;
    }
    return { layerId: owner.id, override: ov };
  }

  if (ft.targetType === 'selection-content' && ft.cutoutSurfaceId && ft.baseSurfaceId) {
    return {
      layerId: ft.targetId,
      override: {
        surfaceId: ft.baseSurfaceId,
        cutoutOverlay: {
          surfaceId: ft.flip?.cutoutId ?? ft.cutoutSurfaceId,
          x,
          y,
          width: Math.max(1, width),
          height: Math.max(1, height),
          rotation,
        },
      },
    };
  }

  return null;
}
