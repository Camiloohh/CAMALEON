import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFboByteSize,
  float16ToFloat32,
  float32ToFloat16,
  linearToSrgb,
  resolveActiveFboPrecision,
  srgbToLinear,
} from './precisionPipeline';

test('float32ToFloat16 and float16ToFloat32 round-trip common HDR/LDR values accurately', () => {
  const samples = [0, 0.18, 0.5, 1.0, 2.5, 16.0, -3.25, 65000];
  for (const s of samples) {
    const h = float32ToFloat16(s);
    const back = float16ToFloat32(h);
    const tol = Math.max(1e-3, Math.abs(s) * 1e-3);
    assert.ok(Math.abs(back - s) <= tol, `Mismatch for ${s}: got ${back}`);
  }
  assert.equal(float16ToFloat32(float32ToFloat16(Infinity)), Infinity);
  assert.equal(float16ToFloat32(float32ToFloat16(-Infinity)), -Infinity);
  assert.ok(Number.isNaN(float16ToFloat32(float32ToFloat16(NaN))));
});

test('srgbToLinear and linearToSrgb are accurate inverses', () => {
  for (const v of [0, 0.01, 0.04045, 0.2, 0.5, 0.8, 1]) {
    const roundTrip = linearToSrgb(srgbToLinear(v));
    assert.ok(Math.abs(roundTrip - v) < 1e-5, `Failed at ${v}: ${roundTrip}`);
  }
});

test('resolveActiveFboPrecision and computeFboByteSize handle 8u vs 16f correctly', () => {
  const support16 = {
    supportsRGBA16F: true,
    supportsRGBA32F: true,
    supportsHalfFloatLinear: true,
    preferredPrecision: '16f' as const,
  };
  const support8 = {
    supportsRGBA16F: false,
    supportsRGBA32F: false,
    supportsHalfFloatLinear: false,
    preferredPrecision: '8u' as const,
  };

  assert.equal(resolveActiveFboPrecision(support16, true), '16f');
  assert.equal(resolveActiveFboPrecision(support16, false), '8u');
  assert.equal(resolveActiveFboPrecision(support8, true), '8u');
  assert.equal(computeFboByteSize(100, 100, 4, '8u'), 40000);
  assert.equal(computeFboByteSize(100, 100, 4, '16f'), 80000);
});
