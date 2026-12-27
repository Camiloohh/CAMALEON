import type { LayerStylesConfig } from './layerStyles';
import { blendRgb01 } from './blendModes';

type RGB = [number, number, number];
const sat = (t: number) => Math.min(1, Math.max(0, t));
const peak = (t: number) => Math.exp(-t * t);
const radians = (degrees: number) => degrees * Math.PI / 180;

// Horizontal nearest-background scan followed by lower envelopes of squared
// distances down each column. Keep the seed position for directional lighting.
function nearestEdge(pixels: Uint8ClampedArray, w: number, h: number) {
  const seeds = new Int32Array(w * h).fill(-1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let last = -1;
    for (let x = 0; x < w; x++) {
      if (pixels[(row + x) * 4 + 3] < 128) last = x;
      seeds[row + x] = last;
    }
    last = -1;
    for (let x = w - 1; x >= 0; x--) {
      const left = seeds[row + x];
      if (left === x) last = x;
      if (last >= 0 && (left < 0 || last - x < x - left)) seeds[row + x] = last;
    }
  }
  const rows = new Int32Array(h), cols = new Int32Array(h);
  const cost = new Float64Array(h), start = new Float64Array(h);
  for (let x = 0; x < w; x++) {
    let n = 0;
    for (let y = 0; y < h; y++) {
      const col = seeds[y * w + x];
      if (col < 0) continue;
      const c = (col - x) ** 2 + y * y;
      let cross = -Infinity;
      while (n > 0) {
        cross = (c - cost[n - 1]) / (2 * (y - rows[n - 1]));
        if (cross > start[n - 1]) break;
        n--;
      }
      rows[n] = y;
      cols[n] = col;
      cost[n] = c;
      start[n++] = cross;
    }
    if (!n) continue;
    for (let y = 0, i = 0; y < h; y++) {
      while (i + 1 < n && start[i + 1] < y) i++;
      seeds[y * w + x] = rows[i] * w + cols[i];
    }
  }
  return seeds;
}

export function shadeSurface(pixels: Uint8ClampedArray, w: number, h: number, styles: LayerStylesConfig,
  scale: number, offsetX: number, offsetY: number, rgb: (color: string) => RGB) {
  const { gradientOverlay: g, innerShadow: s, satin: t, bevel: b } = styles;
  const edge = s.enabled || t.enabled || b.enabled ? nearestEdge(pixels, w, h) : null;
  const start = rgb(g.color), end = rgb(g.endColor);
  const shadow = rgb(s.color), satin = rgb(t.color), light = rgb(b.color);
  const axis = (angle: number) => [Math.cos(radians(angle)), -Math.sin(radians(angle))];
  const [gx, gy] = axis(g.angle), [sx, sy] = axis(s.angle), [tx, ty] = axis(t.angle), [bx, by] = axis(b.angle);
  const distance = (x: number, y: number) => {
    x = Math.min(w - 1, Math.max(0, x));
    y = Math.min(h - 1, Math.max(0, y));
    const seed = edge?.[y * w + x] ?? -1;
    return seed < 0 ? 65536 : Math.max(0, Math.hypot(seed % w - x, Math.floor(seed / w) - y) - 0.5);
  };
  const shifted = (x: number, y: number) => {
    const a = Math.floor(x), c = Math.floor(y), u = x - a, v = y - c;
    return ((distance(a, c) * (1-u) + distance(a+1, c) * u) * (1-v)
      + (distance(a, c+1) * (1-u) + distance(a+1, c+1) * u) * v) / scale;
  };
  const r = Math.min(5, Math.max(1, Math.round(b.size * scale / 8)));
  const paint = (base: RGB, color: RGB, effect: typeof g, strength: number) => {
    const a = sat(strength) * effect.opacity / 100;
    if (a <= 0) return;
    const mixed = blendRgb01(base, color, effect.blendMode);
    for (let i = 0; i < 3; i++) base[i] += (mixed[i] - base[i]) * a;
  };
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    if (!pixels[i + 3]) continue;
    const x = p % w, y = Math.floor(p / w);
    const base: RGB = [pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255];
    if (g.enabled) {
      const phase = (gx * (offsetX + (x + 0.5) / scale) + gy * (offsetY + (y + 0.5) / scale) + g.distance) / g.size;
      const f = (0.5 + 0.5 * Math.cos(2 * Math.PI * phase)) ** 2;
      paint(base, [start[0] + f * (end[0] - start[0]), start[1] + f * (end[1] - start[1]),
        start[2] + f * (end[2] - start[2])], g, 1);
    }
    if (s.enabled) {
      const d = shifted(x + sx * s.distance * scale, y + sy * s.distance * scale);
      paint(base, shadow, s, (1 - d / s.size) / Math.max(0.001, 1 - s.choke / 100));
    }
    if (t.enabled) {
      const dx = tx * t.distance * scale, dy = ty * t.distance * scale;
      const wave = (v: number) => Math.cos(Math.PI * (t.double ? 4 : 2) * sat(v / t.size));
      paint(base, satin, t, Math.abs(wave(shifted(x+dx,y+dy)) - wave(shifted(x-dx,y-dy))) * 0.5);
    }
    if (b.enabled) {
      const d = distance(x, y);
      if (d < b.size * scale + 2) {
        const left = distance(x-r,y), right = distance(x+r,y);
        const up = distance(x,y-r), down = distance(x,y+r);
        const nx = left-right, ny = up-down;
        const q = (4*d + left + right + up + down) / (8 * b.size * scale);
        const l = (bx * nx + by * ny) / Math.max(r, Math.hypot(nx, ny)) * 0.5 + 0.5;
        const fade = sat((1-q) / 0.12);
        const amount = Math.min(1, b.depth / 1000);
        const reflection = 0.18 + 0.92 * Math.sqrt(Math.max(...base));
        const shine = peak((q - 0.18) / 0.145) * (0.25 + l)
          + (b.double ? peak((q - 0.78) / 0.12) * (1.25 - l) : 0);
        paint(base, [0, 0, 0], b, amount * peak((q - 0.5) / 0.21) * 0.8);
        paint(base, light, b, amount * shine * reflection * fade * fade * (3 - 2 * fade));
      }
    }
    for (let k = 0; k < 3; k++) pixels[i + k] = base[k] * 255;
  }
}
