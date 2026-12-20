import { sampleExif } from '../../tests/helpers/sampleExif';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraTransform, packRawAsset, PROFILE_SIZE, unpackRawAsset } from './rawAssets';
import { calibrateLens, lensMapping, lensPadding, type LensEntry } from './rawLens';
import { rawSettings } from './cameraRaw';
import { rawCubeKey } from './rawColor';
import { applyProfessionalFilterCpu as render } from './cpuFilters';
import { readCameraExif } from '../utils/cameraExif';

test('AI masks keep partial coverage, inversion and alpha when serialized or rendered in bands', () => {
  const subject = {
    label: 'Gato',
    width: 2,
    height: 2,
    rect: [0, 0, 1, 1],
    data: packRawAsset(Uint8Array.of(255, 0, 0, 128)),
  };
  const saved = JSON.stringify({ masks: [{ kind: 'ai', subject, exposure: 1 }] });
  const d = rawSettings(JSON.parse(saved));
  const src = new Uint8ClampedArray(16).fill(128);
  const pixels = render(src, 2, 2, d);
  assert.deepEqual(
    [...pixels],
    [176, 176, 176, 128, 128, 128, 128, 128, 128, 128, 128, 128, 152, 152, 152, 128]
  );
  assert.deepEqual(render(src.slice(8), 2, 1, d, { docWidth: 2, docHeight: 2, offsetY: 1 }), pixels.slice(8));
  d.masks[0].invert = true;
  assert.deepEqual([...render(src, 2, 2, d).slice(0, 8)], [128, 128, 128, 128, 176, 176, 176, 128]);
  assert.equal(rawCubeKey(d), '');
  assert.equal(unpackRawAsset(subject.data, 3), undefined);
  assert.equal(
    rawSettings({ masks: [{ kind: 'ai', subject: { ...subject, data: 'invalid' } }] }).masks.length,
    0
  );
});

test('RGB profile table uses red-fastest ordering, strength and safe defaults', () => {
  const bytes = new Uint8Array(PROFILE_SIZE ** 3 * 4);
  for (let i = 0; i < bytes.length; i += 4)
    bytes[i] = Math.round((((i / 4) % PROFILE_SIZE) * 255) / (PROFILE_SIZE - 1));
  const cameraProfile = { name: 'test', amount: 50, data: packRawAsset(bytes) };
  assert.deepEqual(cameraTransform(cameraProfile)(255, 100, 200), [255, 50, 100]);
  const d = rawSettings({ cameraProfile });
  assert.ok(rawCubeKey(d));
  assert.deepEqual([...render(new Uint8ClampedArray([255, 100, 200, 84]), 1, 1, d)], [255, 50, 100, 84]);
  assert.equal(rawSettings({ cameraProfile: { ...cameraProfile, data: '!' } }).cameraProfile, undefined);
  assert.equal(rawCubeKey(rawSettings({ cameraProfile: { ...cameraProfile, amount: 0 } })), '');
});

test('lens distortion interpolates between calibration points and preserves the optical center', () => {
  const lens: LensEntry = [
    'Test',
    1,
    1.5,
    [
      [18, 0, -0.05, 0],
      [36, 0, -0.01, 0],
    ],
  ];
  const p = calibrateLens(lens, 27);
  assert.ok(Math.abs(p.b + 0.03) < 1e-8);
  assert.equal(calibrateLens(lens, 90).focal, 36);
  const map = lensMapping(p, 301, 201);
  assert.deepEqual(map.source(0.5, 0.5), { x: 0.5, y: 0.5 });
  assert.ok(map.source(0, 0).x > 0);
  const pt = map.source(0.15, 0.26);
  const pin = map.project(pt.x, pt.y);
  assert.ok(Math.abs(pin.x - 0.15) < 1e-6 && Math.abs(pin.y - 0.26) < 1e-6);
  assert.ok(lensMapping({ ...p, cameraCrop: 1.6 }, 301, 201).source(0, 0).x < map.source(0, 0).x);
  const d = rawSettings({ lensProfile: p });
  const src = Uint8ClampedArray.from({ length: 301 * 201 * 4 }, (_, i) =>
    i % 4 === 3 ? 255 : Math.floor(i / 4 / 301)
  );
  const full = render(src, 301, 201, d);
  const pad = lensPadding([{ data: d }], 301, 201);
  const band = render(src.slice(0, (40 + pad) * 301 * 4), 301, 40 + pad, d, { docWidth: 301, docHeight: 201 });
  assert.deepEqual(band.slice(0, 40 * 301 * 4), full.slice(0, 40 * 301 * 4));
  assert.notEqual(src[0], full[0]);
  assert.equal(full[100 * 301 * 4 + 150 * 4], 100);
});

test('EXIF extracts camera, lens and focal length from TIFF/JPEG and ignores broken offsets', () => {
  const t = sampleExif();
  const expected = { camera: 'Canon EOS 6D', lens: 'EF50mm f/1.8 STM', focal: 50 };
  assert.deepEqual(readCameraExif(t), expected);
  const jpeg = Buffer.concat([Buffer.from([255, 216, 255, 225, 0, 136, 69, 120, 105, 102, 0, 0]), t]);
  assert.deepEqual(readCameraExif(jpeg), expected);
  for (let i = 0; i < jpeg.length; i++) assert.doesNotThrow(() => readCameraExif(jpeg.subarray(0, i)));
  t.writeUInt32LE(0xffffffff, 30);
  assert.deepEqual(readCameraExif(t), { camera: 'Canon EOS 6D' });
});
