// node --import tsx scripts/benchmark-brush.ts [width height [raw RGBA file]]
// Measures CPU work and WebGL upload volume, without driver latency or display timing.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { TiledSurface } from '../src/engine/TiledSurface';
import { TiledBrushSession } from '../src/engine/tiledBrushRunner';
import { WebGL2SurfaceTextureManager } from '../src/engine/webgl/surfaceTextureManager';
import { computeDabSpacingPx, sampleQuadraticDabs, sampleQuadraticPolyline } from '../src/utils/brushEngine';

const width = Number(process.argv[2] || 2048);
const height = Number(process.argv[3] || 1147);
if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 10000)) {
  throw new Error('Expected integer dimensions between 1 and 10000');
}
const file = process.argv[4];
const rgba = file ? new Uint8ClampedArray(readFileSync(file)) : new Uint8ClampedArray(width * height * 4).fill(255);
if (rgba.length !== width * height * 4) throw new Error('Expected raw RGBA8 matching width × height');
const surface = new TiledSurface('bench', width, height, [0, 0, 0, 0]);
surface.loadFromFullRgba(rgba);
const textures = new WebGL2SurfaceTextureManager();
let bytes = 0;
const gl = {
  createTexture: () => ({}),
  deleteTexture() {}, bindTexture() {}, texParameteri() {}, pixelStorei() {}, texImage3D() {},
  texSubImage3D(...args: unknown[]) { bytes += (args[10] as Uint8Array).byteLength; },
} as unknown as WebGL2RenderingContext;
const sync = () => textures.syncSurfaceGpuArrayTiles(surface, gl, 256);
const point = (i: number) => ({ x: width / 2 + (i - 16) * 46, y: height / 2 + 198 * Math.sin(i / 5) });

function run(size: number, hardness: number, mode: 'brush' | 'eraser') {
  sync();
  bytes = 0;
  const stroke = new TiledBrushSession(surface, mode, [48, 167, 225], 0, 100);
  let paint = 0, pack = 0, carry = 0;
  for (let i = 0; i < 32; i++) {
    const a = point(i), b = point(i + 0.5), c = point(i + 1);
    const start = performance.now();
    stroke.beginFrameBatch();
    if (hardness === 100) {
      stroke.stampCapsulePolyline(sampleQuadraticPolyline(a, b, c, 3.5), size, hardness, 0, 1);
    } else {
      const step = computeDabSpacingPx(size, 0.08, hardness);
      const segment = sampleQuadraticDabs(a, b, c, step, carry);
      carry = segment.carryDist;
      for (const dab of segment.dabs) stroke.stampAnalyticDab(dab.x, dab.y, size, hardness, 0, 1, 100, 0.08);
    }
    stroke.flushFrameComposites();
    const packedAt = performance.now();
    paint += packedAt - start;
    sync();
    pack += performance.now() - packedAt;
  }
  const { delta } = stroke.commit();
  const hash = createHash('sha256');
  for (const [, tile] of delta.afterTiles) if (tile) hash.update(tile);
  surface.applyDeltaBackward(delta);
  return { paint, pack, bytes, pixels: hash.digest('hex').slice(0, 16) };
}

for (const [size, hardness, mode] of [[24, 0, 'brush'], [160, 0, 'brush'], [320, 100, 'brush'], [500, 100, 'eraser']] as const) {
  run(size, hardness, mode);
  const results = Array.from({ length: 5 }, () => run(size, hardness, mode));
  const median = (key: 'paint' | 'pack') => +results.map(r => r[key]).sort((a, b) => a - b)[2].toFixed(2);
  console.log(JSON.stringify({ width, height, mode, size, hardness, paintMs: median('paint'), packMs: median('pack'),
    uploadBytes: results[0].bytes, pixels: results[0].pixels }));
}
