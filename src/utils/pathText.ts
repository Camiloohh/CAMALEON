import type { VectorObject } from '../types/editor';

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
const wrap = (n: number, length: number) => ((n % length) + length) % length;

export function glyphPositions(advances: number[], length: number, obj: Partial<VectorObject>, closed: boolean) {
  const total = advances.reduce((a, b) => a + b, 0);
  if (!(total > 0 && length > 0)) return [];
  const scale = obj.textPathFit ? length / total : 1;
  const align = obj.textAlign === 'right' ? 1 : obj.textAlign === 'center' ? 0.5 : 0;
  let cursor = length * (obj.textPathOffset ?? 0) / 100 + align * (length - scale * total);
  return advances.map(advance => {
    const middle = cursor + advance * scale / 2;
    cursor += advance * scale;
    const d = obj.textPathReverse ? length - middle : middle;
    return { scale, distance: closed ? wrap(d, length) : d };
  });
}

// Perspective of a tilted plane, normalized so the ring keeps its bounding box.
export function projectPoint(x: number, y: number, depth: number) {
  const k = clamp(depth, 80) / 100;
  return { x: x * Math.sqrt(1 - k * k) / (1 - k * y), y: (y - k) / (1 - k * y) };
}

function drawRun(ctx: CanvasRenderingContext2D, obj: VectorObject) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', obj.textPathData!);
  const length = path.getTotalLength();
  if (!length) return;
  const box = obj.textPathBox ?? { x: 0, y: 0, width: 300, height: 80 };
  const sx = obj.width / Math.max(1, box.width);
  const sy = obj.height / Math.max(1, box.height);
  if (!(sx > 0 && sy > 0)) return;
  const closed = /z\s*$/i.test(obj.textPathData!);
  const run = (obj.text || '').replace(/[\r\n]+/g, ' ');
  const letters = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(run), s => s.segment);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  const advances = letters.map(s => Math.max(1, ctx.measureText(s).width + (obj.letterSpacing || 0)
    + (s === ' ' ? obj.wordSpacing || 0 : 0)) / sx);
  const positions = glyphPositions(advances, length, obj, closed);
  const point = (d: number) => path.getPointAtLength(closed ? wrap(d, length) : clamp(d, length));
  const project = (x: number, y: number) => {
    const p = projectPoint(2 * (x - box.x) / box.width - 1, 2 * (y - box.y) / box.height - 1, obj.textPathPerspective || 0);
    return { x: (1 + p.x) * obj.width / 2, y: (1 + p.y) * obj.height / 2 };
  };
  positions.forEach(({ scale, distance }, i) => {
    if (distance < 0 || distance > length || letters[i] === ' ') return;
    const p = point(distance);
    const a = point(distance - 0.5), b = point(distance + 0.5);
    const angle = Math.atan2(b.y - a.y, b.x - a.x) + (obj.textPathReverse ? Math.PI : 0);
    const c = Math.cos(angle) / sx, s = Math.sin(angle) / sx;
    const origin = project(p.x, p.y);
    const u = project(p.x + c, p.y + s);
    const v = project(p.x - s, p.y + c);
    ctx.save();
    ctx.transform((u.x - origin.x) * scale, (u.y - origin.y) * scale,
      v.x - origin.x, v.y - origin.y, origin.x, origin.y);
    if (obj.stroke !== 'none' && obj.strokeWidth > 0) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = obj.strokeWidth * Math.max(1, 1 - (origin.y / obj.height - 0.5) * (obj.textPathPerspective || 0) * 0.073);
      ctx.strokeText(letters[i], 0, 0);
    }
    if (obj.fill !== 'none') ctx.fillText(letters[i], 0, 0);
    ctx.restore();
  });
}

// Accumulate ink down each column. Two decay rates keep the near glow sharp
// and let the longer exposure fade gradually. Stable grain across export bands.
function trail(ctx: CanvasRenderingContext2D, distance: number, pitch: number, size: number) {
  const { width, height } = ctx.canvas;
  const image = ctx.getImageData(0, 0, width, height);
  const pixels = image.data;
  const fast = Math.exp(-15 / distance), slow = Math.exp(-2 / distance);
  let seed = 137;
  for (let x = 0; x < width; x++) {
    const stripe = pitch > 0 ? 0.82 + 0.18 * Math.cos(2 * Math.PI * x / pitch) : 1;
    let near = 0, far = 0, last = -distance;
    for (let y = 0; y < height; y++) {
      const i = (y * width + x) * 4;
      const ink = pixels[i + 3] / 255;
      if (ink) last = y;
      near = near * fast + ink;
      far = far * slow + ink;
      const fade = clamp((distance - y + last) * 4 / distance, 1);
      if (!fade) continue;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = 0.92 + 0.16 * seed / 4294967296;
      const light = clamp(0.23 + 0.92 * (y - size * 1.5) / (size * 1.9), 1) * (near * 4.4 + far * 2.25) / size;
      pixels[i + 3] = 255 * fade * stripe * noise * (1 - Math.exp(-light));
    }
  }
  ctx.putImageData(image, 0, 0);
}

export function drawPathText(ctx: CanvasRenderingContext2D, obj: VectorObject) {
  ctx.translate(obj.x, obj.y);
  const distance = clamp(obj.textPathTrail || 0, 4000);
  if (distance) {
    const pad = Math.ceil((obj.fontSize || 24) * 1.5);
    const w = Math.ceil(obj.width + pad * 2), h = Math.ceil(obj.height + pad * 2 + distance);
    const scale = Math.min(1, 8192 / w, 8192 / h, Math.sqrt(12000000 / (w * h)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w * scale);
    canvas.height = Math.ceil(h * scale);
    const off = canvas.getContext('2d');
    if (off) {
      off.scale(scale, scale);
      off.translate(pad, pad);
      off.font = ctx.font;
      off.fillStyle = '#fff';
      drawRun(off, { ...obj, stroke: 'none' });
      trail(off, distance * scale, (obj.textPathLines || 0) * scale, (obj.fontSize || 24) * scale);
      off.globalCompositeOperation = 'source-in';
      off.fillStyle = ctx.fillStyle;
      off.fillRect(-pad, -pad, w, h);
      ctx.drawImage(canvas, -pad, -pad, canvas.width / scale, canvas.height / scale);
    }
  }
  drawRun(ctx, obj);
}

// Coarse search followed by local refinement, only on the initial click.
export function nearestPathOffset(d: string, x: number, y: number) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength();
  let best = 0, error = Infinity;
  const check = (fraction: number) => {
    const p = path.getPointAtLength(length * fraction);
    const dist = (x - p.x) ** 2 + (y - p.y) ** 2;
    if (dist < error) {
      best = fraction;
      error = dist;
    }
  };
  for (let i = 0; i <= 64; i++) check(i / 64);
  for (let step = 1 / 128; step > 0.0001; step /= 2) {
    const center = best;
    check(clamp(center - step, 1));
    check(clamp(center + step, 1));
  }
  return Math.round(best * 1000) / 10;
}
