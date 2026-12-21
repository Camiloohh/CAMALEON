import type { Layer, VectorObject } from '../types/editor';
import { transformGradientDataForDocumentOp } from '../utils/gradientEngine';
import { PrecisionPlane, type Samples } from './highPrecision';
import { rotateOrFlipRgbaBuffer, transformRectForDocumentOp, type DocumentRotateOp } from '../utils/smartFilterEngine';
import { mirrorSvgDataUrl } from '../utils/svgSecurity';
import { markTileBufferShared, TiledSurface, type TileSurfaceDelta } from './TiledSurface';

export type FlipAxis = 'flip-h' | 'flip-v';

// Repartition tiles at partial edges without flattening the source.
export function transformNativeTiles(source:TiledSurface,target:TiledSurface,op:DocumentRotateOp) {
  const p=source.precision!;
  const dest=new PrecisionPlane(p.depth,p.profile);
  const blocks=new Map<number,Samples>();
  for(const [key,bytes] of source.tiles){
    const {x,y,width:w,height:h}=source.getTileCoordsByKey(key);
    const rect=transformRectForDocumentOp(x,y,w,h,0,source.width,source.height,op);
    const {data}=rotateOrFlipRgbaBuffer(p.resolve(source,key,bytes),w,h,op);
    for(const hit of target.getTilesInRect(rect.x,rect.y,rect.width,rect.height)){
      let block=blocks.get(hit.key);
      if(!block){
        block=dest.allocate(hit.width*hit.height*4);
        if(target.defaultFill.some(Boolean)){
          const fill=dest.resolve(target,hit.key,new Uint8ClampedArray(target.defaultFill));
          for(let i=0;i<block.length;i+=4)block.set(fill,i);
        }
        blocks.set(hit.key,block);
      }
      for(let row=0;row<hit.localH;row++){
        const start=((hit.docY+row-rect.y)*rect.width+hit.docX-rect.x)*4;
        block.set(data.subarray(start,start+hit.localW*4),((hit.localY+row)*hit.width+hit.localX)*4);
      }
    }
  }
  for(const [key,block] of blocks)dest.install(target,key,block);
  target.precision=dest;
}

// Reflect allocated blocks into a fresh sparse surface, including partial edge tiles.
export function flipSurface(surface: TiledSurface, axis: FlipAxis): TileSurfaceDelta {
  const { width, height, channels } = surface;
  const next = new TiledSurface(surface.id, width, height, [...surface.defaultFill], channels);
  if(surface.precision)transformNativeTiles(surface,next,axis);
  else for (const [key, tile] of surface.tiles) {
    const { x, y, width: w, height: h } = surface.getTileCoordsByKey(key);
    const rgba = channels === 4 ? tile : surface.readRect(x, y, w, h);
    const pixels = rotateOrFlipRgbaBuffer(rgba, w, h, axis).data;
    next.writeRect(axis === 'flip-h' ? width - x - w : x,
      axis === 'flip-v' ? height - y - h : y, w, h, pixels);
  }
  const delta = surface.beginDelta();
  for (const key of new Set([...surface.tiles.keys(), ...next.tiles.keys()])) {
    if (surface.precision && next.precision) {
      const before = surface.precision.tiles.get(key);
      const after = next.precision.tiles.get(key);
      (delta.nativeChanges ??= []).push({ key, before, after });
      surface.precision.set(key, after);
    }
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
