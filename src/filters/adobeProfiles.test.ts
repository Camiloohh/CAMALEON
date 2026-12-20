import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleDcp, sampleDirectory, sampleDng } from '../../tests/helpers/adobeProfiles';
import { buildDcpProfile } from './dcp';
import { cameraTransform } from './rawAssets';
import { rawSettings } from './cameraRaw';
import { decodeRawBaseline } from '../utils/codecs/rawDecoder';
import { BUILTIN_COLOR_PROFILES } from '../utils/colorManagement/iccProfiles';
import { lensMapping, readLensProfile, lensPadding } from './rawLens';
import { applyProfessionalFilterCpu } from './cpuFilters';

test('DCP reads both byte orders, applies the curve and HSV table, then reuses the persisted cube', () => {
  const profile = buildDcpProfile(sampleDcp(), 'test', 'srgb');
  assert.deepEqual(profile, buildDcpProfile(sampleDcp(false), 'test', 'srgb'));
  assert.equal(profile.name, 'Estudio');
  assert.equal(profile.dcp, 'rgb');
  const saved = rawSettings(JSON.parse(JSON.stringify({ cameraProfile: profile }))).cameraProfile!;
  const apply = cameraTransform(saved);
  const [r, g, b] = apply(138, 48, 48);
  assert.ok(r > 138 && g > 75 && b > 75);
  assert.deepEqual(apply(0, 0, 0), [0, 0, 0]);
  assert.deepEqual(apply(255, 255, 255), [255, 255, 255]);
  assert.deepEqual(cameraTransform({ ...profile, amount: 0 })(138, 48, 48), [138, 48, 48]);
});

test('DNG native RGB and RGGB accept sensor matrices, rendered RGB never receives one', () => {
  const dcp = sampleDirectory([
    [50708, 2, [...Buffer.from('Studio\0')]],
    [50964, 10, [...BUILTIN_COLOR_PROFILES.srgb.rgbToXyzD50]],
  ]);
  assert.throws(() => buildDcpProfile(dcp, 'test', 'srgb'), /sensor/);
  for (const mosaic of [false, true]) {
    const raw = decodeRawBaseline(sampleDng(mosaic));
    assert.equal(raw.cameraInput?.model, 'Studio');
    assert.equal(raw.rgba8![0], 137);
    const color = buildDcpProfile(dcp, 'test', 'srgb', raw.cameraInput);
    assert.equal(color.dcp, 'sensor');
    assert.deepEqual(cameraTransform(color)(137, 98, 72), [137, 98, 72]);
    assert.throws(
      () => buildDcpProfile(dcp, 'test', 'srgb', { ...raw.cameraInput!, model: 'Other' }),
      /otra cámara/
    );
  }
});

test('DCP rejects truncated payloads, unsafe offsets, invalid curves and excessive tables', () => {
  const buf = sampleDcp();
  for (let i = 0; i < buf.length; i++) assert.throws(() => buildDcpProfile(buf.subarray(0, i), 'test', 'srgb'));
  buf.writeUInt32LE(0xffffffff, 18);
  assert.throws(() => buildDcpProfile(buf, 'test', 'srgb'));
  for (const bytes of [
    sampleDirectory([[50940, 11, [0, 0, 0.7, 0.5, 0.1, 0.4, 1, 1]]]),
    sampleDirectory([[50937, 4, [65535, 65535, 4]]]),
    sampleDirectory([[50940, 11, [0, 0, 0.5, NaN, 1, 1]]]),
  ]) {
    assert.throws(() => buildDcpProfile(bytes, 'test', 'srgb'));
  }
});

test('LCP corrects spatial distortion, separate channels and vignetting across export bands', () => {
  const frame = [0.6, 0.6, 0.5, 0.5];
  const row = [
    18,
    ...frame,
    -0.2,
    0,
    0,
    0,
    0,
    ...frame,
    -0.4,
    0,
    0,
    ...frame,
    ...frame,
    0,
    0,
    0,
    0,
    0,
    1.01,
    ...frame,
    0,
    0,
    0,
    0,
    0,
    0.99,
    1,
  ];
  const profile = {
    amount: 100,
    a: 0,
    b: 0,
    c: 0,
    crop: 1,
    cameraCrop: 1,
    aspect: 1.5,
    focal: 18,
    name: 'Test',
    camera: '',
    lcp: { fisheye: false, rows: [row], vignette: 100, chromatic: 100 },
  };
  const lens = readLensProfile(profile)!;
  assert.ok(lens);
  const map = lensMapping(lens, 101, 81);
  assert.deepEqual(map.source(0.5, 0.5), { x: 0.5, y: 0.5 });
  assert.ok(map.source(0.05, 0.2).x > 0.05);
  assert.ok(map.gain(0.05, 0.2) > 1);
  assert.ok(map.lcp!.shift(0.1, 0.2, 0).x < 0.1);
  assert.ok(map.lcp!.shift(0.1, 0.2, 2).x > 0.1);
  const source = Uint8ClampedArray.from({ length: 101 * 81 * 4 }, (_, i) =>
    i % 4 === 3 ? 128 : Math.floor(i / 4 / 101) + 60
  );
  const d = rawSettings({ lensProfile: lens });
  const out = applyProfessionalFilterCpu(source, 101, 81, d);
  const pad = lensPadding([{ data: d }], 101, 81);
  const band = applyProfessionalFilterCpu(source.slice(0, 101 * (20 + pad) * 4), 101, 20 + pad, d, {
    docWidth: 101,
    docHeight: 81,
  });
  assert.deepEqual(out.slice(0, 101 * 20 * 4), band.slice(0, 101 * 20 * 4));
  assert.equal(out[3], 128);
  assert.ok(out[0] > source[0]);
  assert.equal(readLensProfile({ ...profile, lcp: { ...profile.lcp, rows: [row.slice(1)] } }), undefined);
});
