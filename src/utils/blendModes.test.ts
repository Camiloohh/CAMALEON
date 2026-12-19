import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_BLEND_MODES,
  BLEND_MODE_INDEX,
  blendChannelSeparable01,
  blendRgb01,
  dissolveHash,
  mapBlendModeToCanvas2D,
  w3cLum,
  w3cSat,
} from './blendModes';

test('ALL_BLEND_MODES contains 22 unique modes with sequential GPU indices 0..21', () => {
  assert.equal(ALL_BLEND_MODES.length, 22);
  const seen = new Set<number>();
  for (const mode of ALL_BLEND_MODES) {
    const idx = BLEND_MODE_INDEX[mode];
    assert.equal(typeof idx, 'number');
    assert.ok(idx >= 0 && idx <= 21);
    assert.ok(!seen.has(idx), `Duplicate GPU index for ${mode}`);
    seen.add(idx);
  }
});

test('separable extended blend modes match W3C / Photoshop equations', () => {
  assert.ok(Math.abs(blendChannelSeparable01(0.4, 0.8, 'linear-dodge') - 1.0) < 1e-6);
  assert.ok(Math.abs(blendChannelSeparable01(0.2, 0.3, 'linear-dodge') - 0.5) < 1e-6);
  assert.ok(Math.abs(blendChannelSeparable01(0.6, 0.7, 'linear-burn') - 0.3) < 1e-6);
  assert.ok(Math.abs(blendChannelSeparable01(0.2, 0.2, 'linear-burn') - 0.0) < 1e-6);
  assert.ok(Math.abs(blendChannelSeparable01(0.5, 0.75, 'linear-light') - 1.0) < 1e-6);
  assert.ok(Math.abs(blendChannelSeparable01(0.5, 0.25, 'linear-light') - 0.0) < 1e-6);
  assert.ok(Math.abs(blendChannelSeparable01(0.8, 0.2, 'pin-light') - 0.4) < 1e-6);
  assert.ok(Math.abs(blendChannelSeparable01(0.2, 0.8, 'pin-light') - 0.6) < 1e-6);
  assert.ok(blendChannelSeparable01(0.5, 0.8, 'vivid-light') > 0.7);
  assert.ok(blendChannelSeparable01(0.5, 0.2, 'vivid-light') < 0.3);
});

test('non-separable HSL modes preserve base/source luminance and saturation invariants', () => {
  const base: [number, number, number] = [0.2, 0.4, 0.6];
  const src: [number, number, number] = [0.9, 0.2, 0.1];

  const colorRes = blendRgb01(base, src, 'color');
  assert.ok(Math.abs(w3cLum(colorRes) - w3cLum(base)) < 1e-3);

  const lumRes = blendRgb01(base, src, 'luminosity');
  assert.ok(Math.abs(w3cLum(lumRes) - w3cLum(src)) < 1e-3);

  const hueRes = blendRgb01(base, src, 'hue');
  assert.ok(Math.abs(w3cLum(hueRes) - w3cLum(base)) < 1e-3);

  const satRes = blendRgb01(base, src, 'saturation');
  assert.ok(Math.abs(w3cLum(satRes) - w3cLum(base)) < 1e-3);
  assert.ok(w3cSat(satRes) >= w3cSat(base) - 1e-3);
});

test('dissolveHash is deterministic in [0, 1) and Canvas2D mapping covers all modes', () => {
  const a = dissolveHash(12, 34);
  const b = dissolveHash(12, 34);
  const c = dissolveHash(13, 34);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.ok(a >= 0 && a < 1);
  for (const mode of ALL_BLEND_MODES) {
    assert.equal(typeof mapBlendModeToCanvas2D(mode), 'string');
  }
  assert.equal(mapBlendModeToCanvas2D('linear-dodge'), 'lighter');
  assert.equal(mapBlendModeToCanvas2D('luminosity'), 'luminosity');
});
