import type { Layer } from '../types/editor';
import { hasActiveLayerStyles } from '../utils/layerStyles';

export function passesBackdrop(layer: Layer) {
  return layer.type === 'group' && layer.passThrough && layer.blendMode === 'normal' &&
    !layer.clippingMask && !hasActiveLayerStyles(layer.layerStyles);
}

// Interpolate the two complete, premultiplied composites once, then unpremultiply.
// Canvas stores straight bytes in ImageData, the HDR compositor uses straight floats.
export function mixGroup(
  before: Float32Array | Uint8ClampedArray,
  after: Float32Array | Uint8ClampedArray,
  opacity: number,
  mask?: Uint8ClampedArray | null
) {
  for (let i = 0; i < before.length; i += 4) {
    const t = opacity * (mask ? mask[i / 4] / 255 : 1);
    const a = before[i+3] * (1-t), b = after[i+3] * t;
    const alpha = a + b;
    for (let c = i; c < i+3; c++) before[c] = alpha ? (before[c]*a + after[c]*b) / alpha : 0;
    before[i+3] = alpha;
  }
}
