import test from 'node:test';
import assert from 'node:assert/strict';
import {
  embedPngDpi,
  readPngDpi,
  embedJpegDpi,
  readJpegDpi,
} from './imageMetadata';

test('embedPngDpi writes valid pHYs chunk with exact DPI and replaces existing pHYs', () => {
  // Minimal valid PNG header + IHDR (1x1) + IEND
  const minimalPng = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // IHDR len=13
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00,
    0x1f, 0x15, 0xc4, 0x89, // IHDR CRC
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, // IEND
    0xae, 0x42, 0x60, 0x82,
  ]);

  assert.equal(readPngDpi(minimalPng), null);

  const at300 = embedPngDpi(minimalPng, 300);
  assert.equal(readPngDpi(at300), 300);

  // Overwriting existing pHYs should not duplicate pHYs chunks
  const at150 = embedPngDpi(at300, 150);
  assert.equal(readPngDpi(at150), 150);
  assert.equal(at150.length, at300.length);
});

test('embedJpegDpi writes DPI into existing JFIF APP0 header or inserts APP0 if missing', () => {
  // 1) JPEG with JFIF APP0 at 72 DPI
  const jpegWithJfif = new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe0, 0x00, 0x10, // APP0 len 16
    0x4a, 0x46, 0x49, 0x46, 0x00, // JFIF\0
    0x01, 0x01, // v1.1
    0x01, // units = DPI
    0x00, 0x48, // X = 72
    0x00, 0x48, // Y = 72
    0x00, 0x00,
    0xff, 0xd9, // EOI
  ]);
  assert.equal(readJpegDpi(jpegWithJfif), 72);
  const j300 = embedJpegDpi(jpegWithJfif, 300);
  assert.equal(readJpegDpi(j300), 300);
  assert.equal(j300.length, jpegWithJfif.length);

  // 2) JPEG without JFIF APP0 (e.g. EXIF only / minimal SOI+EOI)
  const jpegNoJfif = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  assert.equal(readJpegDpi(jpegNoJfif), null);
  const jInserted = embedJpegDpi(jpegNoJfif, 600);
  assert.equal(readJpegDpi(jInserted), 600);
});
