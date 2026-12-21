import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTiff, encodeTiff, isTiffBuffer } from './tiffCodec';
import { decodeExr, encodeExr, isExrBuffer } from './exrCodec';
import { decodeRawBaseline, demosaicRggbBayer, extractEmbeddedJpegPreview, isRawFilename } from './rawDecoder';

test('TIFF 8-bit encode -> decode round-trips RGBA pixels, DPI, and ICC profile', () => {
  const w = 2;
  const h = 2;
  const src = new Uint8ClampedArray([
    255, 0, 0, 255,
    0, 255, 0, 200,
    0, 0, 255, 128,
    255, 255, 0, 255,
  ]);
  const dummyIcc = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const tiffBytes = encodeTiff(src, w, h, { bitDepth: 8, dpi: 300, iccProfileBytes: dummyIcc });
  assert.equal(isTiffBuffer(tiffBytes), true);

  const decoded = decodeTiff(tiffBytes);
  assert.equal(decoded.width, w);
  assert.equal(decoded.height, h);
  assert.equal(decoded.bitDepth, 8);
  assert.equal(decoded.dpiX, 300);
  assert.deepEqual(decoded.rgba8, src);
  assert.deepEqual(decoded.iccProfileBytes, dummyIcc);
});

test('TIFF 16-bit encode -> decode preserves full 16-bit precision', () => {
  const w = 2;
  const h = 1;
  const src16 = new Uint16Array([
    12345, 54321, 0, 65535,
    32768, 1000, 60000, 40000,
  ]);
  const src8 = new Uint8ClampedArray(w * h * 4);
  const tiffBytes = encodeTiff(src8, w, h, { bitDepth: 16, dpi: 150 }, src16);
  const decoded = decodeTiff(tiffBytes);

  assert.equal(decoded.bitDepth, 16);
  assert.deepEqual(decoded.rgba16, src16);
  assert.equal(decoded.rgba8[0], Math.round(12345 / 257));
});

test('OpenEXR HALF and FLOAT encode -> decode round-trips linear HDR values', () => {
  const w = 2;
  const h = 2;
  const linear = new Float32Array([
    2.0, 0.5, 0.1, 1.0,
    0.0, 1.0, 0.25, 0.5,
    0.5, 0.5, 0.5, 1.0,
    4.0, 0.2, 0.0, 1.0,
  ]);

  const halfBytes = encodeExr(new Uint8ClampedArray(w * h * 4), w, h, { pixelType: 'half' }, linear);
  assert.equal(isExrBuffer(halfBytes), true);
  const halfDec = decodeExr(halfBytes);
  assert.equal(halfDec.pixelType, 'half');
  assert.ok(Math.abs(halfDec.linearRgba[0] - 2.0) < 0.01);
  assert.ok(Math.abs(halfDec.linearRgba[7] - 0.5) < 0.01);
  assert.ok(halfDec.rgba8[0] > 180); // tone-mapped highlight

  const floatBytes = encodeExr(new Uint8ClampedArray(w * h * 4), w, h, { pixelType: 'float' }, linear);
  const floatDec = decodeExr(floatBytes);
  assert.equal(floatDec.pixelType, 'float');
  assert.ok(Math.abs(floatDec.linearRgba[12] - 4.0) < 1e-5);
});

test('RAW/DNG helper detects extensions, demosaics RGGB Bayer, and extracts embedded JPEG preview', () => {
  assert.equal(isRawFilename('photo.DNG'), true);
  assert.equal(isRawFilename('photo.png'), false);

  // Uniform mid-gray RGGB 4x4 mosaic
  const bayer = new Uint16Array(4 * 4).fill(16384);
  const rgb = demosaicRggbBayer(bayer, 4, 4, 65535);
  assert.equal(rgb.length, 4 * 4 * 4);
  assert.equal(rgb[0], rgb[1]);
  assert.equal(rgb[1], rgb[2]);
  assert.equal(rgb[3], 255);

  // Construct synthetic container with embedded JPEG marker FF D8 FF ... FF D9
  const fakeRaw = new Uint8Array(2048);
  fakeRaw[100] = 0xff;
  fakeRaw[101] = 0xd8;
  fakeRaw[102] = 0xff;
  fakeRaw[1500] = 0xff;
  fakeRaw[1501] = 0xd9;
  const preview = extractEmbeddedJpegPreview(fakeRaw);
  assert.ok(preview && preview.byteLength === 1402);

  const res = decodeRawBaseline(fakeRaw);
  assert.equal(res.source, 'embedded-jpeg');
  assert.equal(res.embeddedJpegBytes?.byteLength, 1402);
});

test('OpenEXR ZIP reads the short final block and preserves negative and overrange HALF', () => {
  // Generated with OpenEXR 3.1 ImfOutputWritePixels, 19 rows (16 + 3).
  const file = Buffer.from(
    'di8xAQIAAABjaGFubmVscwBjaGxpc3QASQAAAEEAAQAAAAAAAAABAAAAAQAAAEIAAQAAAAAAAAABAAAAAQAAAEcAAQAAAAAAAAABAAAAAQAAAFIAAQAAAAAAAAABAAAAAQAAAABjb21wcmVzc2lvbgBjb21wcmVzc2lvbgABAAAAA2RhdGFXaW5kb3cAYm94MmkAEAAAAAAAAAAAAAAACwAAABIAAABkaXNwbGF5V2luZG93AGJveDJpABAAAAAAAAAAAAAAAAsAAAASAAAAbGluZU9yZGVyAGxpbmVPcmRlcgABAAAAAHBpeGVsQXNwZWN0UmF0aW8AZmxvYXQABAAAAAAAgD9zY3JlZW5XaW5kb3dDZW50ZXIAdjJmAAgAAAAAAAAAAAAAAHNjcmVlbldpbmRvd1dpZHRoAGZsb2F0AAQAAAAAAIA/AFsBAAAAAAAA1AEAAAAAAAAAAAAAcQAAAHhe7dIpEoMAEETRiIicN/u+7wlwEu6IwDzTDkMVXz3RampG5+674BNOXfERp274gFN3vMepB97h1BNvceqFNzj1xmuc+uAVTn3xEqd+eIFTfzzHqQLPcKrEU5yqcI39jTGeYO8/7NuGfVsf9w0oOO/jEAAAAC8AAAB4XmNoIAwmILELkNi4wEQkdj4SGxeYhMRehcSuQWKzILE5kNgVSGxaqAcAHISMxQ==',
    'base64'
  );
  const { linearRgba, height, width } = decodeExr(file);
  assert.equal(height, 19);
  assert.equal(width, 12);
  for (let i = 0; i < width * height; i++) {
    assert.deepEqual([...linearRgba.slice(i * 4, i * 4 + 4)], [4 + Math.floor(i / width) / 256, -1, 0.5, 1]);
  }
  assert.throws(() => decodeExr(file.slice(0, -2)));
});
