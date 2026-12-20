import test from 'node:test';
import assert from 'node:assert/strict';
import { hdrEntries, sampleDirectory, sampleHdrDcp } from '../../tests/helpers/adobeProfiles';
import { buildDcpProfile, decodeRange, encodeRange } from './dcp';
import { illuminantWeights, readLight, d50, d65 } from './dcpIlluminants';
import { profileIfd } from '../utils/codecs/profileIfd';
import { linearProfileTransform, cameraTransform, readCameraProfile } from './rawAssets';
import { rawSettings } from './cameraRaw';
import { rawColor } from './rawColor';
import { exportProfileExr } from './rawHdrExport';
import { decodeExr } from '../utils/codecs/exrCodec';

test('DNG range encoding is reversible through diffuse white, 16 and overrange', () => {
  for (const x of [0, 1e-9, 0.18, 1, 8, 16, 64, 65536]) {
    assert.ok(Math.abs(decodeRange(encodeRange(x)) - x) < 1e-10);
  }
  assert.equal(encodeRange(16), 1);
  assert.equal(encodeRange(1), 257 / 512);
});

test('float profiles persist in either byte order and recover highlights before SDR clipping', () => {
  const p = buildDcpProfile(sampleHdrDcp(), 'HDR', 'srgb');
  assert.deepEqual(p, buildDcpProfile(sampleHdrDcp(false), 'HDR', 'srgb'));
  assert.deepEqual(p.weights, [0, 0, 1]);
  assert.equal(p.hdr?.hint, 8);
  assert.deepEqual(readCameraProfile(JSON.parse(JSON.stringify(p))), p);
  assert.equal(readCameraProfile({ ...p, weights: [1, 1, 1] }), undefined);
  assert.equal(readCameraProfile({ ...p, data: p.data.slice(0, 100) }), undefined);
  assert.ok(Math.abs(linearProfileTransform(p)(255, 255, 255)[0] - 8) < 0.001);
  const d = rawSettings({ cameraProfile: p, exposure: -4 });
  assert.ok(Math.abs(rawColor(d)(255, 255, 255)[0] - 188) <= 1);
  assert.ok(cameraTransform(p)(160, 160, 160)[0] < 255);
  const source = {
    width: 2,
    height: 2,
    readRect: (_x: number, y: number) => new Uint8ClampedArray([255, 255, 255, 127, 0, y * 255, 0, 255]),
  };
  const out = decodeExr(exportProfileExr(source, { ...d, exposure: -1 }));
  assert.equal(out.pixelType, 'float');
  assert.ok(Math.abs(out.linearRgba[0] - 4) < 0.001);
  assert.ok(Math.abs(out.linearRgba[3] - 127 / 255) < 1e-6);
  assert.equal(out.linearRgba[5], 0);
  assert.ok(out.linearRgba[13] > 3.9);
});

test('triple weights use the capture neutral for DNG and the working white for rendered images', () => {
  const input = { neutral: [d50[0], d50[1], 1 - d50[0] - d50[1]] as [number, number, number], model: '' };
  const raw = buildDcpProfile(sampleHdrDcp(), 'test', 'srgb', input);
  assert.deepEqual(raw.weights, [0, 1, 0]);
  assert.equal(raw.dcp, 'sensor');
  const p = buildDcpProfile(sampleHdrDcp(), 'test', 'prophoto-rgb');
  assert.deepEqual(p.weights, [0, 1, 0]);
  assert.ok(linearProfileTransform(p)(255, 0, 0)[1] > 3.9);
  const w = illuminantWeights([0.35, 0.34], [[0.44757, 0.40745], d50, d65]);
  assert.ok(w[1] > 0 && w[2] > 0 && Math.abs(w[0] + w[1] + w[2] - 1) < 1e-8);
});

test('custom white points support xy and spectral data in IlluminantData3', () => {
  for (const spectrum of [false, true]) {
    const block = Buffer.alloc(spectrum ? 38 : 18);
    block.writeUInt16LE(Number(spectrum));
    if (spectrum) block.writeUInt32LE(2, 2);
    (spectrum ? [360, 470, 1, 1] : [1, 1]).forEach((v, i) => {
      const start = (spectrum ? 6 : 2) + 8 * i;
      block.writeUInt32LE(v, start);
      block.writeUInt32LE(spectrum ? 1 : 3, start + 4);
    });
    const bytes = sampleDirectory([
      [52529, 3, [255]],
      [52535, 7, [...block]],
    ]);
    const white = readLight(profileIfd(bytes, 0x4352), 2);
    assert.ok(white?.every((v) => Math.abs(v - 1 / 3) < 1e-6));
  }
});

test('explicit SDR is valid, incomplete calibrations and invalid range records are rejected', () => {
  const entries = hdrEntries();
  entries[0][2] = [1, 0, 0, 0, 0, 0, 0, 0];
  entries.pop();
  const load = () => buildDcpProfile(sampleDirectory(entries), 'test', 'srgb');
  assert.equal(load().hdr, undefined);
  for (const tag of [52531, 52537, 50779, 52529]) {
    assert.throws(() => buildDcpProfile(sampleDirectory(entries.filter(([id]) => id !== tag)), 'bad', 'srgb'));
  }
  for (const data of [
    [1, 0, 1, 0],
    [2, 0, 0, 0, 0, 0, 0, 0],
    [1, 0, 3, 0, 0, 0, 0, 0],
    [1, 0, 1, 0, 0, 0, 128, 127],
  ]) {
    entries[0][2] = data;
    assert.throws(load);
  }
});

test('HDR curves and 3D look tables operate in the DNG encoded domain without a white clip', () => {
  const entries = hdrEntries().filter(([tag]) => tag !== 50940);
  const atWhite = () => {
    const profile = buildDcpProfile(sampleDirectory(entries), 'HDR', 'prophoto-rgb');
    return linearProfileTransform(profile)(255, 255, 255)[0];
  };
  entries.push([50940, 11, [0, 0, 1, 0.75]]);
  const expected = decodeRange(0.75 * encodeRange(8));
  assert.ok(Math.abs(atWhite() - expected) < 1e-4);
  entries.pop();
  entries.push([50981, 4, [1, 2, 2]], [50982, 11, Array(4).fill([0, 1, 0.75]).flat()]);
  assert.ok(Math.abs(atWhite() - expected) < 1e-4);
});

test('the third forward matrix is active only for a native capture at its illuminant', () => {
  const entries = hdrEntries();
  const matrix = [0.5, 0.3, 0.1642, 0.25, 0.7, 0.05, 0.02, 0.1, 0.7052];
  entries.push([50964, 10, matrix], [50965, 10, matrix]);
  const input = { model: '', neutral: [d65[0], d65[1], 1 - d65[0] - d65[1]] as [number, number, number] };
  const load = () => buildDcpProfile(sampleDirectory(entries), 'test', 'srgb', input);
  assert.throws(load);
  entries.push([52532, 10, matrix]);
  const before = linearProfileTransform(load())(255, 0, 0);
  const swap = matrix.map((_, i) => matrix[i % 3 === 0 ? i + 1 : i % 3 === 1 ? i - 1 : i]);
  entries.pop();
  entries.push([52532, 10, swap]);
  const after = linearProfileTransform(load())(255, 0, 0);
  assert.ok(after[1] > before[1] + 1);
});
