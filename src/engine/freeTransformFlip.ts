import type { FreeTransformState, Layer, LayerMask } from '../types/editor';
import { flipSurface, type FlipAxis } from './layerFlip';
import type { SurfaceStore } from './SurfaceStore';

// Build each preview from the unchanged source. Cancel and double flips just drop
// the temporary IDs, and applying a combined flip + transform takes one undo.
export function stageFlip(ft: FreeTransformState, layer: Layer, axis: FlipAxis, store: SurfaceStore) {
  const horizontal = !!ft.flip?.horizontal !== (axis === 'flip-h');
  const vertical = !!ft.flip?.vertical !== (axis === 'flip-v');
  if (!horizontal && !vertical) return undefined;
  const patch: Partial<Layer> = {};
  const mirror = (id: string) => {
    const src = store.get(id);
    if (!src) throw new Error('Superficie no disponible');
    const copy = src.clone('ft_flip_' + crypto.randomUUID());
    if (horizontal) flipSurface(copy, 'flip-h');
    if (vertical) flipSurface(copy, 'flip-v');
    store.set(copy);
    return copy;
  };
  const mirrorMask = (mask: LayerMask, prefix: string) => {
    const copy = mirror(mask.surfaceId || prefix + layer.id);
    const next = { ...mask, surfaceId: copy.id, surfaceVersion: copy.version, imageDataUrl: '',
      thumbnailUrl: store.renderThumbnailDataUrl(copy.id) };
    if (ft.targetType !== 'layer') return next;
    // Reflect the mask center in the owner's local axes, even for offset masks.
    const rad = ft.origRotation * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    const cx = ft.origX + (ft.origW - (mask.width || ft.origW)) / 2;
    const cy = ft.origY + (ft.origH - (mask.height || ft.origH)) / 2;
    const dx = mask.x - cx, dy = mask.y - cy;
    const x = (dx*c + dy*s) * (horizontal ? -1 : 1);
    const y = (dy*c - dx*s) * (vertical ? -1 : 1);
    return { ...next, x: cx + x*c - y*s, y: cy + x*s + y*c,
      rotation: horizontal !== vertical ? 2*ft.origRotation - (mask.rotation || 0) : mask.rotation };
  };
  if (ft.targetType === 'selection-content') {
    return { horizontal, vertical, patch, cutoutId: mirror(ft.cutoutSurfaceId!).id };
  }
  if (ft.targetType === 'layer') {
    const copy = mirror(layer.surfaceId || 'layer_' + layer.id);
    patch.surfaceId = copy.id;
    patch.surfaceVersion = copy.version;
    patch.imageDataUrl = '';
    patch.contentBounds = copy.computeContentBounds();
    patch.thumbnailUrl = store.renderThumbnailDataUrl(copy.id);
  }
  if (layer.mask && (ft.targetType === 'mask' || (ft.targetType === 'layer' && layer.mask.linked))) {
    patch.mask = mirrorMask(layer.mask, 'mask_');
  }
  const filter = layer.smartFiltersMask;
  if (filter && (ft.targetType === 'filter-mask' || (ft.targetType === 'layer' && filter.linked))) {
    patch.smartFiltersMask = mirrorMask(filter, 'fmask_');
  }
  return { horizontal, vertical, patch };
}
