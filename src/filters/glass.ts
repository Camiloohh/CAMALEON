import type { GlassData } from './types';

export const DEFAULT_GLASS: GlassData = {
  type: 'glass', version: 1, distortion: 19, smoothness: 5, scale: 100,
  angle: 0, twist: 0, invert: true, texture: null,
};

export function validGlassTexture(value: unknown): value is NonNullable<GlassData['texture']> {
  if (!value || typeof value !== 'object') return false;
  const { width, height, pixels } = value as NonNullable<GlassData['texture']>;
  return [width, height].every(n => Number.isInteger(n) && n > 0 && n <= 1024)
    && typeof pixels === 'string' && pixels.length === Math.ceil(width * height / 3) * 4
    && /^[A-Za-z0-9+/]+={0,2}$/.test(pixels)
    && pixels.length / 4 * 3 - (pixels.endsWith('==') ? 2 : pixels.endsWith('=') ? 1 : 0) === width * height;
}

// Periodic box filter. Wrap the edges so adjacent copies share the same transition.
function blur(src: Uint8Array, w: number, h: number, radius: number, vertical: boolean) {
  const n = vertical ? h : w;
  const step = vertical ? w : 1;
  if (!radius || n === 1) return src;
  const dst = new Uint8Array(src.length);
  for (let line = 0; line < src.length / n; line++) {
    const base = vertical ? line : line * w;
    const at = (i: number) => src[base + ((i + n * radius) % n) * step];
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += at(i);
    for (let i = 0; i < n; i++) {
      dst[base + i * step] = Math.round(sum / (2 * radius + 1));
      sum += at(i + radius + 1) - at(i - radius);
    }
  }
  return dst;
}

export function glassMap(f: GlassData, docWidth: number, docHeight: number) {
  const width = f.texture?.width ?? 256;
  const height = f.texture?.height ?? 1;
  const raw = f.texture
    ? Uint8Array.from(atob(f.texture.pixels), c => c.charCodeAt(0))
    : Uint8Array.from({ length: 256 }, (_, i) => i);
  const r = Math.round(f.smoothness * (f.texture ? 0.8 : 4));
  const pixels = blur(blur(raw, width, height, r, false), width, height, r, true);
  const tile = (f.texture ? docWidth : 28) * f.scale / 100;
  return { width, height, pixels, tileX: tile, tileY: tile * height / width,
    cx: docWidth / 2, cy: docHeight / 2, angle: f.angle * Math.PI / 180,
    twist: f.twist * Math.PI / 180, radius: Math.hypot(docWidth, docHeight) / 2,
    strength: f.distortion * 4 * (f.invert ? -1 : 1) };
}
