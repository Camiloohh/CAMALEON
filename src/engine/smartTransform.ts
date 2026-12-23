import type { FreeTransformState, Layer, LayerMask, SmartPlacement, TransformSource } from '../types/editor';
import { validQuad, geometryFromQuad, resizeCorners, rotateTransform, outlineAngle } from '../utils/freeTransformGeometry';
import { rotateMaskAroundPivot, scaleMaskWithLayerBox } from '../utils/maskEngine';
import { PROJECT_IMPORT_LIMITS } from '../utils/projectLimits';
import { stageFlip } from './freeTransformFlip';
import { projectedMasks, projectSurface } from './transformProjection';
import type { SurfaceStore } from './SurfaceStore';

function snapshot(layer: Layer): TransformSource {
  const { x, y, width, height, rotation, surfaceId, surfaceVersion, surfaceWidth, surfaceHeight,
    thumbnailUrl, contentBounds, imageDataUrl, mask, smartFiltersMask } = layer;
  return { x, y, width, height, rotation, surfaceId, surfaceVersion, surfaceWidth, surfaceHeight,
    thumbnailUrl, contentBounds, imageDataUrl, mask, smartFiltersMask };
}

export function originalLayer(layer: Layer): Layer {
  const source = layer.transformSource;
  if (!source) return layer;
  const restore = (current?: LayerMask, old?: LayerMask) =>
    current?.linked && old && current.id === old.id
      ? { ...old, enabled: current.enabled, density: current.density, feather: current.feather }
      : current;
  return {
    ...layer, ...source, transformSource: undefined,
    mask: restore(layer.mask, source.mask),
    smartFiltersMask: restore(layer.smartFiltersMask, source.smartFiltersMask),
  };
}

export function placementOf(ft: FreeTransformState): SmartPlacement {
  const { x, y, width, height, rotation, quadCorners, transformMode } = ft;
  return { x, y, width, height, rotation, quadCorners, transformMode, enabled: true,
    horizontal: ft.flip?.horizontal, vertical: ft.flip?.vertical };
}

export function editPlacement(layer: Layer, placement: SmartPlacement, store: SurfaceStore) {
  const base = originalLayer(layer);
  const { x, y, width, height, rotation, quadCorners, transformMode } = placement;
  if (quadCorners && (!Array.isArray(quadCorners) || quadCorners.length !== 4 ||
      !quadCorners.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y)) || !validQuad(quadCorners))) {
    throw new Error('Esquinas de transformación inválidas.');
  }
  const box = quadCorners ? geometryFromQuad(quadCorners) : { x, y, width, height, rotation };
  if (![box.x, box.y, box.width, box.height, box.rotation].every(Number.isFinite) ||
      Math.min(box.width, box.height) <= 0 ||
      Math.max(box.width, box.height) > PROJECT_IMPORT_LIMITS.maxImageDimension ||
      box.width * box.height > PROJECT_IMPORT_LIMITS.maxPixelsPerSurface) {
    throw new Error('Dimensiones de transformación inválidas.');
  }
  const ft: FreeTransformState = {
    ...box, active: true, targetType: 'layer', targetId: layer.id, transformMode,
    origX: base.x, origY: base.y, origW: base.width || base.surfaceWidth || 1,
    origH: base.height || base.surfaceHeight || 1, origRotation: base.rotation || 0,
  };
  if (placement.horizontal) ft.flip = stageFlip(ft, base, 'flip-h', store);
  if (placement.vertical) ft.flip = stageFlip(ft, base, 'flip-v', store);
  return ft;
}

// Only the source and placement are saved. The displayed pixels are a rebuildable cache.
export function applyPlacement(layer: Layer, placement: SmartPlacement | undefined, store: SurfaceStore,
  staged?: FreeTransformState): Layer {
  const base = originalLayer(layer);
  if (!placement?.enabled || layer.type !== 'smart_object') return { ...base, smartTransform: placement };
  const ft = staged ?? editPlacement(base, placement, store);
  const next: Layer = { ...base, ...ft.flip?.patch, smartTransform: placementOf(ft), transformSource: snapshot(base),
    x: ft.x, y: ft.y, width: Math.max(1, Math.round(ft.width)), height: Math.max(1, Math.round(ft.height)), rotation: ft.rotation };
  if (ft.quadCorners) {
    const source = store.get(next.surfaceId || '');
    const projected = source && projectSurface(ft, source, 'placement_' + crypto.randomUUID());
    if (!projected) throw new Error('No se pudo proyectar el objeto.');
    store.set(projected);
    return { ...next, ...projectedMasks(ft, next, store), surfaceId: projected.id,
      surfaceVersion: projected.version, surfaceWidth: projected.width, surfaceHeight: projected.height,
      imageDataUrl: '', thumbnailUrl: store.renderThumbnailDataUrl(projected.id),
      contentBounds: projected.computeContentBounds() };
  }
  const from = { x: ft.origX, y: ft.origY, width: ft.origW, height: ft.origH };
  const to = { x: next.x, y: next.y, width: next.width!, height: next.height! };
  for (const key of ['mask', 'smartFiltersMask'] as const) {
    const mask = next[key];
    if (!mask?.linked) continue;
    const scaled = scaleMaskWithLayerBox(mask, from, to, ft.origRotation);
    next[key] = rotateMaskAroundPivot(scaled, to.x + to.width / 2, to.y + to.height / 2, ft.rotation - ft.origRotation);
  }
  return next;
}

// Keep subsequent Move tool edits when the transform is reopened or saved.
export function updatePlacedLayer(layer: Layer, changes: Partial<Layer>): Layer {
  const next = { ...layer, ...changes };
  const p = layer.smartTransform;
  if (!p || !layer.width || !layer.height || !next.width || !next.height) return next;
  const dx = next.x - layer.x, dy = next.y - layer.y;
  const rotation = (next.rotation ?? 0) - (layer.rotation ?? 0);
  if (!dx && !dy && !rotation && next.width === layer.width && next.height === layer.height) return next;
  if (!p.enabled) {
    next.smartTransform = { ...p, x: p.x + dx, y: p.y + dy,
      quadCorners: p.quadCorners?.map(pt => ({ x: pt.x + dx, y: pt.y + dy })) as SmartPlacement['quadCorners'] };
    return next;
  }
  const box = { x: next.x, y: next.y, width: next.width, height: next.height };
  if (p.quadCorners) {
    const corners = resizeCorners(p.quadCorners, { ...layer, width: layer.width, height: layer.height }, box);
    const geometry = geometryFromQuad(corners);
    next.smartTransform = { ...p, ...(rotation ? rotateTransform(geometry, outlineAngle(geometry) + rotation) : geometry) };
  } else next.smartTransform = { ...p, ...box, rotation: next.rotation ?? 0 };
  return next;
}
