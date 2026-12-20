import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveComputeBackendOrder,
  selectAvailableComputeBackend,
} from '../computeBackend';
import {
  WEBGPU_SHADER_REGISTRY,
  WebGpuComputeEngine,
  buildGaussianKernel,
  runGaussianBlurCpu,
  runLiquifyWarpCpu,
  runMaskMorphologyCpu,
  runTileCompositeOverCpu,
} from './webgpuComputeEngine';

test('computeBackend resolves WebGPU -> WebGL2 -> Canvas2D fallback order properly', () => {
  assert.deepEqual(resolveComputeBackendOrder('auto'), ['webgpu', 'webgl2', 'canvas2d']);
  assert.deepEqual(resolveComputeBackendOrder('webgl2'), ['webgl2', 'canvas2d']);
  assert.equal(
    selectAvailableComputeBackend({ hasWebGpu: true, hasWebGl2: true, hasCanvas2D: true }, 'auto'),
    'webgpu'
  );
  assert.equal(
    selectAvailableComputeBackend({ hasWebGpu: false, hasWebGl2: true, hasCanvas2D: true }, 'auto'),
    'webgl2'
  );
  assert.equal(
    selectAvailableComputeBackend({ hasWebGpu: false, hasWebGl2: false, hasCanvas2D: true }, 'auto'),
    'canvas2d'
  );
});

test('all four WGSL compute shaders are present and declare compute entrypoints', () => {
  for (const key of ['gaussian-blur', 'mask-morphology', 'liquify-warp', 'tile-composite'] as const) {
    const wgsl = WEBGPU_SHADER_REGISTRY[key];
    assert.ok(wgsl.includes('@compute'), `Missing @compute in ${key}`);
    assert.ok(wgsl.includes('fn main('), `Missing fn main in ${key}`);
  }
});

test('Gaussian blur kernel sums to 1 and blurs a single impulse smoothly', () => {
  const k = buildGaussianKernel(3);
  const sum = k.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-5);

  const img = new Uint8ClampedArray(5 * 5 * 4);
  const centerIdx = (2 * 5 + 2) * 4;
  img[centerIdx] = 255;
  img[centerIdx + 3] = 255;

  const blurred = runGaussianBlurCpu(img, 5, 5, 1);
  assert.ok(blurred[centerIdx] < 255 && blurred[centerIdx] > 40);
  assert.ok(blurred[(2 * 5 + 1) * 4] > 0);
});

test('Mask morphology dilates and erodes circular kernels accurately', () => {
  const mask = new Uint8Array(5 * 5);
  mask[2 * 5 + 2] = 255;

  const dilated = runMaskMorphologyCpu(mask, 5, 5, 1, 'dilate');
  assert.equal(dilated[2 * 5 + 1], 255);
  assert.equal(dilated[1 * 5 + 2], 255);
  assert.equal(dilated[0], 0);

  const eroded = runMaskMorphologyCpu(dilated, 5, 5, 1, 'erode');
  assert.equal(eroded[2 * 5 + 2], 255);
  assert.equal(eroded[2 * 5 + 1], 0);
});

test('Liquify warp and tile composite produce exact premultiplied results', async () => {
  const src = new Uint8ClampedArray(4 * 1 * 4);
  src[0] = 255; src[3] = 255; // red at x=0
  src[4] = 0; src[5] = 255; src[7] = 255; // green at x=1
  const field = new Float32Array(4 * 2);
  // Shift sample at x=1 by +1px -> samples x=0 (red)
  field[1 * 2] = 1;
  const warped = runLiquifyWarpCpu(src, 4, 1, field, 1, 1);
  assert.equal(warped[4], 255);
  assert.equal(warped[5], 0);

  const dst = new Uint8ClampedArray([0, 0, 255, 255]);
  const over = new Uint8ClampedArray([255, 0, 0, 255]);
  const comp = runTileCompositeOverCpu(dst, over, 0.5);
  assert.equal(comp[0], 128);
  assert.equal(comp[2], 128);
  assert.equal(comp[3], 255);

  const engine = new WebGpuComputeEngine();
  const res = await engine.compositeTilesOver(dst, over, 1);
  assert.equal(res.data[0], 255);
  assert.equal(res.data[2], 0);
});
