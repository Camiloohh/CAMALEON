import test from 'node:test';
import assert from 'node:assert/strict';
import { rawMask, rawSettings, rawSteps } from './cameraRaw';
import { buildRawCube, maskWeight, rawColor, rawCubeKey } from './rawColor';
import { rawCoordinates, rawFrame } from './rawFrame';
import { applyProfessionalFilterCpu as render } from './cpuFilters';
import { normalizeFilterData } from './registry';

test('Camera Raw preserves every channel, alpha and source bytes on reset', () => {
  const src = new Uint8ClampedArray([22, 124, 4, 0, 100, 198, 174, 152, 214, 0, 255, 255]);
  const copy = src.slice();
  assert.deepEqual(render(src, 3, 1, rawSettings()), copy);
  const adjusted = render(src, 3, 1, rawSettings({ exposure: 1, clarity: 50 }));
  assert.deepEqual(adjusted.slice(0, 4), src.slice(0, 4));
  assert.equal(adjusted[7], 152);
  assert.deepEqual(src, copy);
});

test('one stop doubles linear light globally and at the center of a local mask', () => {
  const src = new Uint8ClampedArray([128, 138, 48, 255]);
  const d = rawSettings({ exposure: 1 });
  const local = rawSettings({ masks: [{ exposure: 1 }] });
  assert.deepEqual([...render(src, 1, 1, d)], [176, 189, 69, 255]);
  assert.deepEqual(render(src, 1, 1, local), render(src, 1, 1, d));
  assert.equal(rawCubeKey(local), '');
  assert.equal(rawCubeKey({ ...d, grain: 40, masks: local.masks }), rawCubeKey(d));
  const strip = buildRawCube(d);
  assert.equal(strip.length, 256 * 4);
  assert.equal(strip[128 * 4], 176);
});

test('HSL mixer isolates reds and the curve editor can invert a single channel', () => {
  const desaturate = rawColor(rawSettings({ mixer: [{ saturation: -100 }] }));
  assert.deepEqual(desaturate(255, 0, 0), [128, 128, 128]);
  assert.deepEqual(desaturate(0, 255, 0), [0, 255, 0]);
  const curves = { blue: [{ x: 0, y: 255 }, { x: 255, y: 0 }] };
  assert.deepEqual(rawColor(rawSettings({ curves }))(23, 80, 30), [23, 80, 225]);
});

test('Camera Raw sanitizes presets and bounds malformed .cami payloads', () => {
  const settings = normalizeFilterData({
    type: 'camera-raw', exposure: 90, grain: NaN, mixer: null,
    curves: { red: [null, null] }, masks: Array(7).fill({ kind: 'bad', feather: -1 }),
  });
  assert.ok(settings?.type === 'camera-raw');
  assert.equal(settings.exposure, 5);
  assert.equal(settings.grain, 0);
  assert.equal(settings.mixer.length, 8);
  assert.equal(settings.masks.length, 4);
  assert.deepEqual(settings.masks[0], rawMask({ feather: 1 }));
  assert.deepEqual(settings.curves, rawSettings().curves);
});

test('local masks stay aligned across export bands on an offset photograph', () => {
  const layer = { x: 52, y: 28, width: 8, height: 6, type: 'raster' as const };
  const coord = { docWidth: 256, docHeight: 256, offsetX: layer.x, offsetY: layer.y };
  const d = rawSettings({ masks: [{ kind: 'linear', angle: 90, exposure: 1, size: 60 }] });
  const src = new Uint8ClampedArray(8 * 6 * 4).fill(128);
  const whole = render(src, 8, 6, d, rawCoordinates(layer, coord));
  assert.notEqual(whole[0], whole.at(-4));
  const band = render(src.slice(96), 8, 3, d, rawCoordinates(layer, { ...coord, offsetY: 31 }));
  assert.deepEqual(whole.slice(96), band);
  const frame = rawFrame({ ...layer, rotation: 90 }, layer);
  assert.equal(Math.round(frame.width), 6);
  assert.equal(Math.round(frame.height), 8);
  assert.equal(maskWeight(rawMask({ kind: 'luminance' }), 0, 0, .5), 1);
  assert.equal(maskWeight(rawMask({ kind: 'luminance', invert: true }), 1, 1, .5), 0);
});

test('Camera Raw composes the existing filters once, in order, and skips inactive stages', () => {
  const d = rawSettings({ redFringe: 1, colorNoise: 10, sharpen: 25, blur: 2, glow: 12, vignette: -20, grain: 8 });
  const { before, after } = rawSteps(d);
  assert.deepEqual(before.map(f => f.type), ['chromatic-aberration', 'reduce-noise']);
  assert.deepEqual(after.map(f => f.type), ['smart-sharpen', 'tilt-shift', 'bloom', 'vignette', 'add-noise']);
  const src = Uint8ClampedArray.from({ length: 16 * 16 * 4 }, (_, i) => i % 4 === 3 ? 255 : i % 256);
  const expected = [...before, ...after].reduce<Uint8ClampedArray>((v, f) => render(v, 16, 16, f), src);
  assert.notDeepEqual(expected, src);
  assert.deepEqual(render(src, 16, 16, d), expected);
  assert.deepEqual(rawSteps(rawSettings()), { before: [], after: [] });
});
