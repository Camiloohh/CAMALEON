import type { FreeTransformState, Layer, LayerMask } from '../types/editor';
import { getDefaultQuadCorners, inverseQuad, applyHomography, solveHomography, invertMat3, type QuadCorners } from '../utils/perspectiveTransform';
import { samplePremultBilinear } from './selectionOps';
import { TILE_SIZE, TiledSurface } from './TiledSurface';
import type { SurfaceStore } from './SurfaceStore';

export const TRANSFORM_PREVIEWS = {
  selection: 'ft_preview_selection', mask: 'ft_preview_mask', smartFiltersMask: 'ft_preview_smartFiltersMask',
} as const;

function grayAt(src: TiledSurface, x: number, y: number, fill: number) {
  if (x < 0 || y < 0 || x >= src.width || y >= src.height) return fill;
  const tx = Math.floor(x / TILE_SIZE), ty = Math.floor(y / TILE_SIZE);
  const tile = src.getTile(src.getTileKey(tx, ty));
  if (!tile) return src.defaultFill[0];
  const stride = Math.min(TILE_SIZE, src.width - tx * TILE_SIZE);
  return tile[((y - ty * TILE_SIZE) * stride + x - tx * TILE_SIZE) * src.channels];
}

function sampleMask(src: TiledSurface, x: number, y: number, fill: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  return (grayAt(src, ix, iy, fill) * (1 - fx) + grayAt(src, ix + 1, iy, fill) * fx) * (1 - fy) +
    (grayAt(src, ix, iy + 1, fill) * (1 - fx) + grayAt(src, ix + 1, iy + 1, fill) * fx) * fy;
}

// A linked mask can have its own offset, angle and dimensions. Map the layer's
// original corners into mask UV space before applying the same deformation.
function maskCoordinates(ft: FreeTransformState, mask: LayerMask): QuadCorners {
  const angle = -(mask.rotation || 0) * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const w = mask.width || ft.origW, h = mask.height || ft.origH;
  return getDefaultQuadCorners(ft.origX, ft.origY, ft.origW, ft.origH, ft.origRotation).map(p => {
    const dx = p.x - mask.x - w / 2, dy = p.y - mask.y - h / 2;
    return { x: 0.5 + (dx * c - dy * s) / w, y: 0.5 + (dx * s + dy * c) / h };
  }) as QuadCorners;
}

export function projectSurface(ft: FreeTransformState, src: TiledSurface, id: string, mask?: LayerMask, cap = Infinity) {
  if (!ft.quadCorners) return;
  const linked = mask && (ft.targetType === 'layer' || ft.targetType === 'vector');
  const forward = linked && solveHomography(maskCoordinates(ft, mask), ft.quadCorners);
  const inverse = forward ? invertMat3(forward) : inverseQuad(ft.quadCorners);
  if (!inverse) return;
  const scale = Math.min(1, cap / Math.max(ft.width, ft.height));
  const w = Math.max(1, Math.round(ft.width * scale)), h = Math.max(1, Math.round(ft.height * scale));
  const fill = mask ? mask.backgroundValue ?? 255 : 0;
  const out = new TiledSurface(id, w, h, [fill, fill, fill, mask ? 255 : 0], mask ? 1 : 4);
  for (let ty = 0; ty < out.rows; ty++) {
    for (let tx = 0; tx < out.cols; tx++) {
      const tile = out.getTileCoords(tx, ty);
      const buf = out.getOrCreateTile(tile.key);
      for (let y = 0; y < tile.height; y++) {
        const py = ft.y + (tile.y + y + 0.5) * ft.height / h;
        for (let x = 0; x < tile.width; x++) {
          const px = ft.x + (tile.x + x + 0.5) * ft.width / w;
          const uv = applyHomography(inverse, px, py);
          if (uv.x < 0 || uv.y < 0 || uv.x >= 1 || uv.y >= 1) continue;
          const sx = uv.x * src.width - 0.5, sy = uv.y * src.height - 0.5;
          const index = y * tile.width + x;
          if (mask) buf[index] = sampleMask(src, sx, sy, fill);
          else buf.set(samplePremultBilinear(src, sx, sy), index * 4);
        }
      }
      out.pruneIfUniform(tile.key);
      out.markTileDirty(tile.key);
    }
  }
  return out;
}

export function projectedMasks(ft: FreeTransformState, layer: Layer, store: SurfaceStore, preview = false) {
  const changes: Partial<Pick<Layer,'mask' | 'smartFiltersMask'>> = {};
  if (!ft.quadCorners) return changes;
  for (const field of ['mask','smartFiltersMask'] as const) {
    const mask = layer[field];
    const target = field === 'mask' ? 'mask' : 'filter-mask';
    if (!mask || (ft.targetType !== target && !(mask.linked && (ft.targetType === 'layer' || ft.targetType === 'vector')))) continue;
    const prefix = field === 'mask' ? 'mask_' : 'fmask_';
    const src = store.get(mask.surfaceId || prefix + layer.id);
    if (!src) continue;
    const id = preview ? TRANSFORM_PREVIEWS[field] : prefix + layer.id + '_warp_' + Date.now();
    const surf = projectSurface(ft, src, id, mask, preview ? 640 : Infinity);
    if (!surf) continue;
    if (preview) refreshPreview(store, surf);
    else store.set(surf);
    changes[field] = {
      ...mask, imageDataUrl: '', surfaceId: id, surfaceVersion: surf.version,
      thumbnailUrl: preview ? mask.thumbnailUrl : store.renderThumbnailDataUrl(id),
      x: ft.x, y: ft.y, width: ft.width, height: ft.height, rotation: 0,
    };
  }
  return changes;
}

export function refreshPreview(store: SurfaceStore, next: TiledSurface) {
  const previous = store.get(next.id);
  next.version = (previous?.version ?? 0) + 1;
  next.resetEpoch = (previous?.resetEpoch ?? 0) + 1;
  store.set(next);
}
