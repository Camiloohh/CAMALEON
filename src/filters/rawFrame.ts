import type { DocumentSettings, Layer } from '../types/editor';
import type { FilterCoordContext } from './types';

type Size = { width: number; height: number };
export type RawGeometry = Partial<Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'type' | 'smartObjectData' | 'surfaceId'>>;
type View = { x: number; y: number; w: number; h: number };

// A photograph can be much smaller than its document. Align vignette, local
// masks and optical centers to the visible axes of the transformed photograph.
export function rawFrame(layer: RawGeometry, doc: Size) {
  if (!(layer.surfaceId || layer.type === 'raster' || layer.smartObjectData?.originalType === 'raster')) {
    return { x: 0, y: 0, width: doc.width, height: doc.height };
  }
  const w = layer.width || doc.width, h = layer.height || doc.height;
  const a = (layer.rotation || 0) * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const width = w * c + h * s, height = w * s + h * c;
  return { x: (layer.x ?? 0) + (w - width) / 2, y: (layer.y ?? 0) + (h - height) / 2, width, height };
}

export function filterView(type: string, layer: RawGeometry, doc: DocumentSettings, vis: View, override?: Pick<RawGeometry, 'x' | 'y' | 'width' | 'height' | 'rotation'>): [DocumentSettings, View] {
  if (type !== 'camera-raw') return [doc, vis];
  const { x, y, width, height } = rawFrame(override ? {
    ...layer, x: override.x ?? layer.x, y: override.y ?? layer.y,
    width: override.width ?? layer.width, height: override.height ?? layer.height,
    rotation: override.rotation ?? layer.rotation,
  } : layer, doc);
  return [{ ...doc, width, height }, { ...vis, x: vis.x - x, y: vis.y - y }];
}

export function rawCoordinates(layer: RawGeometry, coord: FilterCoordContext) {
  const frame = rawFrame(layer, { width: coord.docWidth, height: coord.docHeight });
  return { ...coord, docWidth: frame.width, docHeight: frame.height, offsetX: (coord.offsetX ?? 0) - frame.x, offsetY: (coord.offsetY ?? 0) - frame.y };
}
