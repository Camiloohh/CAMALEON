import type { Layer, VectorObject } from '../types/editor';
import { transformGradientDataForDocumentOp } from '../utils/gradientEngine';
import { rotateOrFlipRgbaBuffer } from '../utils/smartFilterEngine';
import { mirrorSvgDataUrl } from '../utils/svgSecurity';
import { markTileBufferShared, TiledSurface, type TileSurfaceDelta } from './TiledSurface';

export type FlipAxis = 'flip-h' | 'flip-v';

// Reflect allocated blocks into a fresh sparse surface, including partial edge tiles.
export function flipSurface(surface: TiledSurface, axis: FlipAxis): TileSurfaceDelta {
  const { width, height, channels } = surface;
  const next = new TiledSurface(surface.id, width, height, [...surface.defaultFill], channels);
  for (const [key, tile] of surface.tiles) {
    const { x, y, width: w, height: h } = surface.getTileCoordsByKey(key);
    const rgba = channels === 4 ? tile : surface.readRect(x, y, w, h);
    const pixels = rotateOrFlipRgbaBuffer(rgba, w, h, axis).data;
    next.writeRect(axis === 'flip-h' ? width - x - w : x,
      axis === 'flip-v' ? height - y - h : y, w, h, pixels);
  }
  const delta = surface.beginDelta();
  for (const key of new Set([...surface.tiles.keys(), ...next.tiles.keys()])) {
    const before = surface.tiles.get(key) ?? null;
    markTileBufferShared(before);
    delta.beforeTiles.push([key, before]);
    const after = next.tiles.get(key);
    if (after) surface.tiles.set(key, after);
    else surface.tiles.delete(key);
    surface.markTileDirty(key);
  }
  return surface.commitDelta(delta);
}

export function flipNativeSamples(
  src: Uint16Array, width: number, height: number, channels: 1 | 4, axis: FlipAxis
): Uint16Array {
  const out = new Uint16Array(src.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const to = axis === 'flip-h' ? y * width + width - 1 - x : (height - 1 - y) * width + x;
      for (let c = 0; c < channels; c++) out[to * channels + c] = src[(y * width + x) * channels + c];
    }
  }
  return out;
}

function reflectObjects(objects: VectorObject[], selectedId: string | null, axis: FlipAxis) {
  const selected = selectedId ? objects.find(o => o.id === selectedId) : undefined;
  const targets = selected ? [selected] : objects;
  const horizontal = axis === 'flip-h';
  let min = Infinity, max = -Infinity;
  for (const obj of targets) {
    const start = horizontal ? obj.x : obj.y;
    min = Math.min(min, start);
    max = Math.max(max, start + (horizontal ? obj.width : obj.height));
  }
  return objects.map(obj => {
    if (selected && obj !== selected) return obj;
    const x = horizontal ? min + max - obj.x - obj.width : obj.x;
    const y = horizontal ? obj.y : min + max - obj.y - obj.height;
    const rotation = (360 - (obj.rotation || 0) % 360) % 360;
    // Editable Bezier nodes and handles must stay aligned with the drawn path.
    if (obj.type === 'path' && obj.points?.length && !obj.d && !obj.svgMarkup) {
      const reflect = <T extends { x: number; y: number }>(pt: T) => ({
        ...pt, x: horizontal ? min + max - pt.x : pt.x, y: horizontal ? pt.y : min + max - pt.y,
      });
      return { ...obj, x, y, rotation, points: obj.points.map(pt => ({
        ...reflect(pt), handleIn: pt.handleIn && reflect(pt.handleIn),
        handleOut: pt.handleOut && reflect(pt.handleOut),
      })) };
    }
    return { ...obj, x, y, rotation, ...(horizontal ? { mirrorX: !obj.mirrorX } : { mirrorY: !obj.mirrorY }) };
  });
}

export function flipEditableLayer(
  layer: Layer, selectedId: string | null, axis: FlipAxis, width: number, height: number
): Layer | null {
  const smart = layer.smartObjectData;
  const gradient = layer.gradientData ?? smart?.originalGradientData;
  if (gradient) {
    const gradientData = transformGradientDataForDocumentOp(gradient, width, height, axis);
    return { ...layer, gradientData, smartObjectData: smart && { ...smart, originalGradientData: gradientData } };
  }
  const source = layer.objects?.length ? layer.objects : smart?.originalObjects;
  if (!source?.length) {
    const svg = layer.svgDataUrl || smart?.originalSvgDataUrl;
    if (!svg) return null;
    const svgDataUrl = mirrorSvgDataUrl(svg, axis === 'flip-h');
    return { ...layer, svgDataUrl, rotation: -(layer.rotation || 0),
      smartObjectData: smart && { ...smart, originalSvgDataUrl: svgDataUrl } };
  }
  const objects = reflectObjects(source, selectedId, axis);
  return { ...layer, objects, smartObjectData: smart && { ...smart, originalObjects: objects } };
}
