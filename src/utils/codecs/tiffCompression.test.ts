import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTiff, encodeTiff } from './tiffCodec';
import { undoPredictor, unpackBlock } from './tiffCompression';

// LibTIFF 4, big-endian RGB16, LZW, horizontal prediction, separate channels, two strips per plane.
const fixture =
  'TU0AKgAAAPCAAAAG0+QQ1nw3wVCGk6GtSHMqGo2HBOKsKG5eHJCGRiHFCHUSGEuHM+GNeH2CsSAggBWFBvEhuKh4NhsThyBhXPh1QhtQhzAh3IkBgB5ShsXhsQhuYhqQhtEhxLhrPhrXhpPhsYgtNBmMhyShwFhkbhyRhiPhyQh3QhdhYEgIgDQfh7PhtPhwPhcQhqOh6Ehsah0NhWThuVkBgDzFBtUhrahuNhqThxBhsPhqQkQOoEMpEUw8Nz8MZ8OZ8MqEOL0ORkMCUNisNjcPhsgIgBaaBvQhdIhpQh7UhybhtPhVHh0PhuIh2akBAAwBAAADAAAAAQALAAABAQADAAAAAQADAAABAgADAAAAAwAAAYYBAwADAAAAAQAFAAABBgADAAAAAQACAAABEQAEAAAABgAAAZgBFQADAAAAAQADAAABFgADAAAAAQACAAABFwADAAAABgAAAYwBHAADAAAAAQACAAABPQADAAAAAQACAAABUwADAAAAAwAAAbAAAAAAABAAEAAQADEAGwAzABsAMwAbAAAACAAAADkAAABUAAAAhwAAAKIAAADVAAEAAQAB';
test('TIFF compression 5 decodes all strips and predictors independently', () => {
  const file = Buffer.from(fixture, 'base64');
  const t = decodeTiff(file);
  assert.equal(t.width, 11);
  assert.equal(t.height, 3);
  for (let i = 0; i < 99; i++) {
    const value = (Math.imul(i, 2654435761) ^ (i * 37)) & 65535;
    assert.equal(t.rgba16![Math.floor(i / 3) * 4 + (i % 3)], value);
  }
});

test('LZW early-change boundaries, clear and repeated prefix', () => {
  const bits = (code: number, width = 9) => code.toString(2).padStart(width, '0');
  let stream = bits(256);
  const data = Uint8Array.from({ length: 3500 }, (_, i) => i % 256);
  data.forEach((v, i) => {
    stream += bits(v, i < 254 ? 9 : i < 766 ? 10 : i < 1790 ? 11 : 12);
  });
  stream += bits(256, 12) + bits(65) + bits(258) + bits(257);
  const input = Uint8Array.from((stream + '0000000').match(/.{8}/g)!, (v) => parseInt(v, 2));
  assert.deepEqual(unpackBlock(input, 5, data.length + 3), Uint8Array.from([...data, 65, 65, 65]));
  assert.throws(() => unpackBlock(input.slice(0, -5), 5, data.length + 3));
  assert.throws(() => unpackBlock(input, 5, 1));
  assert.throws(() => unpackBlock(new Uint8Array([255]), 32773, 2));
});

test('TIFF ZIP round trips signed float RGB, fractional alpha and predictor 3', () => {
  const src = new Float32Array([4.125, -0.1, 0.001, 0.25]);
  const file = encodeTiff(new Uint8Array(), 1, 1, { bitDepth: 32, linearRgba: src, compression: 'deflate' });
  assert.deepEqual(decodeTiff(file).linearRgba, src);
  const bytes = new Uint8Array([0x3f, 0x01, 0x40, 0x80, 0, 0, 0, 0]);
  const row = undoPredictor(bytes, 3, 1, 4, true);
  assert.equal(row.getFloat32(0, true), 1);
  assert.equal(row.getFloat32(4, true), 2);
});
