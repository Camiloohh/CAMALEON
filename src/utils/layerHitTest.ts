import { Layer, Point, VectorObject } from '../types/editor';
import { TiledSurface } from '../engine/TiledSurface';
import { computeRasterElementOrientedBox, isRasterBackedLayer, BoundingRect } from './rasterBounds';
import { rotatePoint } from './jointBoundingBox';
import { getShapeVertices } from './shapeGeometry';
import { getClippingBaseLayer } from './clippingMasks';

/**
 * Returns true if `layer` itself or any ancestor group has `locked === true`.
 */
export function isLayerOrParentLocked(layers: Layer[], layer?: Layer | null): boolean {
  if (!layer) return false;
  const byId = new Map<string, Layer>();
  for (const l of layers) byId.set(l.id, l);
  const visited = new Set<string>();
  let cur: Layer | undefined | null = layer;
  while (cur && !visited.has(cur.id)) {
    if (cur.locked) return true;
    visited.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : null;
  }
  return false;
}

/**
 * Returns true if `layer` itself or any ancestor group has `visible === false`.
 */
export function isLayerOrParentHiddenDeep(layers: Layer[], layer?: Layer | null): boolean {
  if (!layer) return true;
  const byId = new Map<string, Layer>();
  for (const l of layers) byId.set(l.id, l);
  const visited = new Set<string>();
  let cur: Layer | undefined | null = layer;
  while (cur && !visited.has(cur.id)) {
    if (!cur.visible || (cur.clippingMask && getClippingBaseLayer(layers, cur.id)?.visible === false)) return true;
    visited.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : null;
  }
  return false;
}

/**
 * Returns all layers ordered visually from topmost rendered layer down to bottommost,
 * matching WebGL2Compositor stacking (rootLayers top-to-bottom + recursive children top-to-bottom),
 * regardless of whether parent folders are collapsed or expanded.
 */
export function getVisualLayersTopToBottom(layers: Layer[]): Layer[] {
  const byId = new Map<string, Layer>();
  const childrenByParent = new Map<string, Layer[]>();
  const roots: Layer[] = [];

  for (const l of layers) {
    byId.set(l.id, l);
  }
  for (const l of layers) {
    if (!l.parentId || !byId.has(l.parentId)) {
      roots.push(l);
    } else {
      let arr = childrenByParent.get(l.parentId);
      if (!arr) {
        arr = [];
        childrenByParent.set(l.parentId, arr);
      }
      arr.push(l);
    }
  }

  const out: Layer[] = [];
  const visited = new Set<string>();

  const visitTopToBottom = (node: Layer) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    if (node.type === 'group') {
      const children = childrenByParent.get(node.id) || [];
      for (let i = children.length - 1; i >= 0; i--) {
        visitTopToBottom(children[i]);
      }
    }
    out.push(node);
  };

  for (let i = roots.length - 1; i >= 0; i--) {
    visitTopToBottom(roots[i]);
  }
  return out;
}

function pointToSegmentDistSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-9) {
    return wx * wx + wy * wy;
  }
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const dx = ax + t * vx - px;
  const dy = ay + t * vy - py;
  return dx * dx + dy * dy;
}

function isPointInPolygon(px: number, py: number, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function isPointNearPolygonEdge(px: number, py: number, poly: Point[], maxDist: number): boolean {
  const maxSq = maxDist * maxDist;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (pointToSegmentDistSq(px, py, a.x, a.y, b.x, b.y) <= maxSq) {
      return true;
    }
  }
  return false;
}

/**
 * Hit-tests a single VectorObject in layer-local coordinates (accounting for object rotation).
 */
export function hitTestVectorObject(
  obj: VectorObject,
  localX: number,
  localY: number,
  pad = 0
): boolean {
  let testX = localX;
  let testY = localY;
  if (obj.rotation) {
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    const unrot = rotatePoint(localX, localY, cx, cy, -obj.rotation);
    testX = unrot.x;
    testY = unrot.y;
  }

  if (obj.type === 'text') {
    // The guide is a baseline. Ascenders can sit outside its bounds.
    if (obj.textPathData) pad += (obj.fontSize || 24);
    const hitH = Math.max(obj.height, (obj.fontSize || 32) * (obj.lineHeight || 1.25) * 1.1);
    return (
      testX >= obj.x - pad &&
      testX <= obj.x + Math.max(12, obj.width) + pad &&
      testY >= obj.y - pad &&
      testY <= obj.y + hitH + pad
    );
  }

  if (obj.type === 'shape') {
    if (obj.shapeType === 'line') {
      const y1 = obj.lineFlipped ? obj.y + obj.height : obj.y;
      const y2 = obj.lineFlipped ? obj.y : obj.y + obj.height;
      const tol = Math.max(6, (obj.strokeWidth || 2) / 2 + 4) + pad;
      return pointToSegmentDistSq(testX, testY, obj.x, y1, obj.x + obj.width, y2) <= tol * tol;
    }

    if (obj.shapeType === 'ellipse') {
      const rx = Math.max(1, obj.width / 2 + pad);
      const ry = Math.max(1, obj.height / 2 + pad);
      const cx = obj.x + obj.width / 2;
      const cy = obj.y + obj.height / 2;
      const nx = (testX - cx) / rx;
      const ny = (testY - cy) / ry;
      return nx * nx + ny * ny <= 1;
    }

    if (
      obj.shapeType === 'triangle' ||
      obj.shapeType === 'polygon' ||
      obj.shapeType === 'star'
    ) {
      const poly = getShapeVertices(obj.shapeType, obj.x, obj.y, obj.width, obj.height, obj.sides);
      if (poly.length >= 3) {
        const edgeTol = Math.max(3, (obj.strokeWidth || 0) / 2 + 2) + pad;
        if (isPointNearPolygonEdge(testX, testY, poly, edgeTol)) {
          return true;
        }
        return obj.fill !== 'none' && isPointInPolygon(testX, testY, poly);
      }
    }
  }

  const wPad = obj.width < 4 ? Math.max(4, pad) : pad;
  const hPad = obj.height < 4 ? Math.max(4, pad) : pad;
  return (
    testX >= obj.x - wPad &&
    testX <= obj.x + obj.width + wPad &&
    testY >= obj.y - hPad &&
    testY <= obj.y + obj.height + hPad
  );
}

/**
 * Checks whether any pixel in a small radius on `surf` at `(surfX, surfY)` has alpha > threshold.
 */
export function hasOpaqueSurfacePixelAt(
  surf: TiledSurface,
  surfX: number,
  surfY: number,
  radius = 2,
  alphaThreshold = 2
): boolean {
  const minX = Math.max(0, Math.floor(surfX) - radius);
  const maxX = Math.min(surf.width - 1, Math.floor(surfX) + radius);
  const minY = Math.max(0, Math.floor(surfY) - radius);
  const maxY = Math.min(surf.height - 1, Math.floor(surfY) + radius);
  if (minX > maxX || minY > maxY) return false;

  const tileSize = 256;
  for (let y = minY; y <= maxY; y++) {
    const ty = Math.floor(y / tileSize);
    for (let x = minX; x <= maxX; x++) {
      const tx = Math.floor(x / tileSize);
      const key = surf.getTileKey(tx, ty);
      const tile = surf.getTile(key);
      if (!tile) {
        if (surf.channels === 4 && surf.defaultFill[3] > alphaThreshold) {
          return true;
        }
        continue;
      }
      const coords = surf.getTileCoords(tx, ty);
      const lx = x - coords.x;
      const ly = y - coords.y;
      if (lx < 0 || ly < 0 || lx >= coords.width || ly >= coords.height) continue;
      if (surf.channels === 1) {
        if (tile[ly * coords.width + lx] > alphaThreshold) return true;
      } else {
        const alpha = tile[(ly * coords.width + lx) * 4 + 3];
        if (alpha > alphaThreshold) return true;
      }
    }
  }
  return false;
}

export type TopmostLayerHit =
  | {
      kind: 'vector';
      layer: Layer;
      obj: VectorObject;
    }
  | {
      kind: 'raster';
      layer: Layer;
      oriented: {
        x: number;
        y: number;
        width: number;
        height: number;
        rotation: number;
        fullW: number;
        fullH: number;
      };
    };

export interface LayerHitTestParams {
  layers: Layer[];
  docX: number;
  docY: number;
  docWidth: number;
  docHeight: number;
  getSurface?: (layer: Layer) => TiledSurface | null | undefined;
  getMaskSurface?: (layer: Layer) => TiledSurface | null | undefined;
  getContentBounds?: (layer: Layer, surf?: TiledSurface | null) => BoundingRect | null | undefined;
  vectorFilter?: (obj: VectorObject) => boolean;
  pad?: number;
  ignoreOpacityZero?: boolean;
}

function isPointInsideLayerMask(
  layer: Layer,
  docX: number,
  docY: number,
  docWidth: number,
  docHeight: number,
  getMaskSurface?: (layer: Layer) => TiledSurface | null | undefined
): boolean {
  if (!layer.mask || layer.mask.enabled === false || !getMaskSurface) return true;
  const maskSurf = getMaskSurface(layer);
  if (!maskSurf) return true;
  const fullW = Math.max(1, layer.mask.width || layer.width || docWidth);
  const fullH = Math.max(1, layer.mask.height || layer.height || docHeight);
  const surfX = ((docX - (layer.mask.x || 0)) / fullW) * maskSurf.width;
  const surfY = ((docY - (layer.mask.y || 0)) / fullH) * maskSurf.height;
  return hasOpaqueSurfacePixelAt(maskSurf, surfX, surfY, 2, 2);
}

function hitTestLayerVisibleSilhouette(
  layers: Layer[],
  layer: Layer,
  params: LayerHitTestParams,
  visitedIds = new Set<string>()
): boolean {
  if (visitedIds.has(layer.id)) return false;
  visitedIds.add(layer.id);
  const { docX, docY, docWidth, docHeight, getSurface, getMaskSurface, getContentBounds, pad = 0 } = params;
  if (isLayerOrParentHiddenDeep(layers, layer)) return false;
  if ((layer.opacity ?? 1) <= 0) return false;
  if (!isPointInsideLayerMask(layer, docX, docY, docWidth, docHeight, getMaskSurface)) return false;

  if (layer.type === 'group') {
    const children = layers.filter(c => c.parentId === layer.id && !c.clippingMask);
    return children.some(child => hitTestLayerVisibleSilhouette(layers, child, params, visitedIds));
  }

  if (layer.type === 'gradient' || layer.type === 'adjustment') {
    return docX >= 0 && docX <= docWidth && docY >= 0 && docY <= docHeight;
  }

  if (layer.objects && layer.objects.length > 0) {
    const localX = docX - (layer.x || 0);
    const localY = docY - (layer.y || 0);
    return layer.objects.some(obj => hitTestVectorObject(obj, localX, localY, pad));
  }

  if (isRasterBackedLayer(layer)) {
    const surf = getSurface ? getSurface(layer) : undefined;
    const bounds = getContentBounds ? getContentBounds(layer, surf) : layer.contentBounds;
    const fullW = Math.max(1, layer.width || docWidth);
    const fullH = Math.max(1, layer.height || docHeight);
    const surfW = surf?.width || fullW;
    const surfH = surf?.height || fullH;
    const oriented = computeRasterElementOrientedBox({
      layerX: layer.x || 0,
      layerY: layer.y || 0,
      layerW: fullW,
      layerH: fullH,
      rotation: layer.rotation || 0,
      surfW,
      surfH,
      contentBounds: bounds,
    });
    if (!oriented) return false;

    const cx = oriented.x + oriented.width / 2;
    const cy = oriented.y + oriented.height / 2;
    const unrot = oriented.rotation
      ? rotatePoint(docX, docY, cx, cy, -oriented.rotation)
      : { x: docX, y: docY };

    if (
      unrot.x < oriented.x ||
      unrot.x > oriented.x + oriented.width ||
      unrot.y < oriented.y ||
      unrot.y > oriented.y + oriented.height
    ) {
      return false;
    }

    if (surf) {
      const fullCx = (layer.x || 0) + fullW / 2;
      const fullCy = (layer.y || 0) + fullH / 2;
      const unrotFull = layer.rotation
        ? rotatePoint(docX, docY, fullCx, fullCy, -layer.rotation)
        : { x: docX, y: docY };
      const surfX = ((unrotFull.x - (layer.x || 0)) / fullW) * surfW;
      const surfY = ((unrotFull.y - (layer.y || 0)) / fullH) * surfH;
      return hasOpaqueSurfacePixelAt(surf, surfX, surfY, 2, 2);
    }
    return true;
  }

  if (
    layer.svgDataUrl ||
    (layer.type === 'smart_object' && layer.smartObjectData?.originalSvgDataUrl)
  ) {
    const fullW = Math.max(1, layer.width || docWidth);
    const fullH = Math.max(1, layer.height || docHeight);
    const lx = layer.x || 0;
    const ly = layer.y || 0;
    const cx = lx + fullW / 2;
    const cy = ly + fullH / 2;
    const unrot = layer.rotation
      ? rotatePoint(docX, docY, cx, cy, -layer.rotation)
      : { x: docX, y: docY };
    return unrot.x >= lx && unrot.x <= lx + fullW && unrot.y >= ly && unrot.y <= ly + fullH;
  }

  return false;
}

function isClippedHitInsideVisibleBase(
  layers: Layer[],
  layer: Layer,
  params: LayerHitTestParams
): boolean {
  if (!layer.clippingMask) return true;
  const base = getClippingBaseLayer(layers, layer.id);
  if (!base) return true;
  return hitTestLayerVisibleSilhouette(layers, base, params);
}

function collectUnlockedLayerHitsAtPoint(
  params: LayerHitTestParams,
  stopAfterFirst: boolean
): TopmostLayerHit[] {
  const {
    layers,
    docX,
    docY,
    docWidth,
    docHeight,
    getSurface,
    getMaskSurface,
    getContentBounds,
    vectorFilter,
    pad = 0,
    ignoreOpacityZero = true,
  } = params;

  const ordered = getVisualLayersTopToBottom(layers);
  const hits: TopmostLayerHit[] = [];

  for (const layer of ordered) {
    if (layer.type === 'group' || layer.type === 'empty') continue;
    if (isLayerOrParentHiddenDeep(layers, layer)) continue;
    if (isLayerOrParentLocked(layers, layer)) continue;
    if (ignoreOpacityZero && (layer.opacity ?? 1) <= 0) continue;
    if (!isPointInsideLayerMask(layer, docX, docY, docWidth, docHeight, getMaskSurface)) continue;

    if (layer.objects && layer.objects.length > 0) {
      const localX = docX - (layer.x || 0);
      const localY = docY - (layer.y || 0);
      for (let i = layer.objects.length - 1; i >= 0; i--) {
        const obj = layer.objects[i];
        if (vectorFilter && !vectorFilter(obj)) continue;
        if (hitTestVectorObject(obj, localX, localY, pad)) {
          if (!isClippedHitInsideVisibleBase(layers, layer, params)) {
            break;
          }
          hits.push({ kind: 'vector', layer, obj });
          if (stopAfterFirst) return hits;
          break;
        }
      }
      continue;
    }

    if (vectorFilter) {
      // Caller specifically requested vector objects (e.g. text / direct-select)
      continue;
    }

    if (isRasterBackedLayer(layer)) {
      const surf = getSurface ? getSurface(layer) : undefined;
      const bounds = getContentBounds ? getContentBounds(layer, surf) : layer.contentBounds;
      const fullW = Math.max(1, layer.width || docWidth);
      const fullH = Math.max(1, layer.height || docHeight);
      const surfW = surf?.width || fullW;
      const surfH = surf?.height || fullH;
      const oriented = computeRasterElementOrientedBox({
        layerX: layer.x || 0,
        layerY: layer.y || 0,
        layerW: fullW,
        layerH: fullH,
        rotation: layer.rotation || 0,
        surfW,
        surfH,
        contentBounds: bounds,
      });
      if (!oriented) continue;

      const cx = oriented.x + oriented.width / 2;
      const cy = oriented.y + oriented.height / 2;
      const unrot = oriented.rotation
        ? rotatePoint(docX, docY, cx, cy, -oriented.rotation)
        : { x: docX, y: docY };

      if (
        unrot.x >= oriented.x &&
        unrot.x <= oriented.x + oriented.width &&
        unrot.y >= oriented.y &&
        unrot.y <= oriented.y + oriented.height
      ) {
        if (surf) {
          const fullCx = (layer.x || 0) + fullW / 2;
          const fullCy = (layer.y || 0) + fullH / 2;
          const unrotFull = layer.rotation
            ? rotatePoint(docX, docY, fullCx, fullCy, -layer.rotation)
            : { x: docX, y: docY };
          const surfX = ((unrotFull.x - (layer.x || 0)) / fullW) * surfW;
          const surfY = ((unrotFull.y - (layer.y || 0)) / fullH) * surfH;
          if (!hasOpaqueSurfacePixelAt(surf, surfX, surfY, 2, 2)) {
            continue;
          }
        }
        if (!isClippedHitInsideVisibleBase(layers, layer, params)) {
          continue;
        }
        hits.push({ kind: 'raster', layer, oriented });
        if (stopAfterFirst) return hits;
      }
    } else if (
      layer.svgDataUrl ||
      (layer.type === 'smart_object' && layer.smartObjectData?.originalSvgDataUrl)
    ) {
      const fullW = Math.max(1, layer.width || docWidth);
      const fullH = Math.max(1, layer.height || docHeight);
      const lx = layer.x || 0;
      const ly = layer.y || 0;
      const cx = lx + fullW / 2;
      const cy = ly + fullH / 2;
      const unrot = layer.rotation
        ? rotatePoint(docX, docY, cx, cy, -layer.rotation)
        : { x: docX, y: docY };
      if (unrot.x >= lx && unrot.x <= lx + fullW && unrot.y >= ly && unrot.y <= ly + fullH) {
        if (!isClippedHitInsideVisibleBase(layers, layer, params)) {
          continue;
        }
        hits.push({
          kind: 'raster',
          layer,
          oriented: {
            x: lx,
            y: ly,
            width: fullW,
            height: fullH,
            rotation: layer.rotation || 0,
            fullW,
            fullH,
          },
        });
        if (stopAfterFirst) return hits;
      }
    }
  }

  return hits;
}

/**
 * Finds all visible, unlocked layers under `(docX, docY)` ordered from visually topmost to bottommost.
 */
export function findUnlockedLayerHitsAtPoint(params: LayerHitTestParams): TopmostLayerHit[] {
  return collectUnlockedLayerHitsAtPoint(params, false);
}

/**
 * Returns true if `(docX, docY)` falls inside the given axis-aligned or rotated selection box.
 */
export function isPointInsideSelectionBox(
  docX: number,
  docY: number,
  box: { x: number; y: number; width: number; height: number; rotation?: number },
  pad = 0
): boolean {
  if (!box || box.width <= 0 || box.height <= 0) return false;
  let px = docX;
  let py = docY;
  if (box.rotation) {
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const unrot = rotatePoint(docX, docY, cx, cy, -box.rotation);
    px = unrot.x;
    py = unrot.y;
  }
  return (
    px >= box.x - pad &&
    px <= box.x + box.width + pad &&
    py >= box.y - pad &&
    py <= box.y + box.height + pad
  );
}

/**
 * Finds the visually topmost visible, unlocked layer under `(docX, docY)`.
 * Locked layers (or layers inside locked folders), hidden layers/folders, 0-opacity layers,
 * and transparent pixels of raster layers are skipped so clicks pass through to the topmost
 * unlocked layer underneath.
 */
export function findTopmostUnlockedLayerHit(params: LayerHitTestParams): TopmostLayerHit | null {
  const hits = collectUnlockedLayerHitsAtPoint(params, true);
  return hits.length > 0 ? hits[0] : null;
}
