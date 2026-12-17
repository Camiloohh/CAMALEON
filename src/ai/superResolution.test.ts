import test from 'node:test';
import assert from 'node:assert/strict';
import { upscaleTiles } from './superResolution';

for (const scale of [2, 3] as const) {
  test(`×${scale} conserva color, alfa y bordes entre bloques de dimensiones impares`, async () => {
    const width = 217, height = 9;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let p = 0; p < width * height; p++) {
      rgba.set([p % 256, 77, 130, p % width < 100 ? 0 : 255], p * 4);
    }
    const progress: number[] = [];
    const result = await upscaleTiles({ rgba, width, height, scale }, async (input, size) => {
      const channels = scale === 2 ? 3 : 1;
      assert.equal(input.length, channels * size * size);
      const n = size * scale;
      const out = new Float32Array(n * n * channels);
      for (let k = 0; k < out.length; k++) {
        const row = Math.floor(k / n / scale);
        out[k] = input[row * size + Math.floor(k % n / scale)];
      }
      return out;
    }, value => progress.push(value));
    assert.equal(result.length, rgba.length * scale * scale);
    assert.ok(progress.length > 1);
    assert.equal(progress.at(-1), 100);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        const q = ((y * scale + 1) * width * scale + x * scale + 1) * 4;
        assert.deepEqual(result.slice(q, q + 3), rgba.slice(p, p + 3));
        if (x !== 99) assert.equal(result[q + 3], rgba[p + 3]);
      }
    }
  });
}

test('rechaza una salida fuera del límite antes de ejecutar el modelo', async () => {
  await assert.rejects(upscaleTiles({
    rgba: new Uint8ClampedArray(4000 * 4), width: 4000, height: 1, scale: 3,
  }, async () => assert.fail('no debe inferir'), () => {}), /Dimensiones/);
});
