import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, inflateSync } from 'node:zlib';
import {
  gamutMapDisplayP3ByteToSrgb,
  inspectEncodedImageColorMetadata,
  inspectIccProfile,
  mapDisplayP3BufferToSrgbPerceptual,
} from './imageColorManagement';
import { normalizeFolderColor } from '../constants/folderColors';

function writeU32BE(arr: Uint8Array, off: number, val: number) {
  arr[off] = (val >>> 24) & 0xff;
  arr[off + 1] = (val >>> 16) & 0xff;
  arr[off + 2] = (val >>> 8) & 0xff;
  arr[off + 3] = val & 0xff;
}

function writeS15Fixed16BE(arr: Uint8Array, off: number, val: number) {
  const fixed = Math.round(val * 65536);
  writeU32BE(arr, off, fixed >>> 0);
}

function buildMinimalIccProfile(opts: {
  colorSpace?: string;
  description?: string;
  rXyz?: [number, number, number];
}): Uint8Array {
  const cs = (opts.colorSpace || 'RGB ').padEnd(4, ' ').slice(0, 4);
  const descText = opts.description || '';
  const descPayloadLen = 12 + descText.length + 1;
  const tagCount = (descText ? 1 : 0) + (opts.rXyz ? 1 : 0);
  const headerAndTableLen = 132 + tagCount * 12;
  const rXyzOffset = headerAndTableLen + (descText ? descPayloadLen : 0);
  const totalLen = rXyzOffset + (opts.rXyz ? 20 : 0);

  const icc = new Uint8Array(totalLen);
  writeU32BE(icc, 0, totalLen);
  for (let i = 0; i < 4; i++) {
    icc[16 + i] = cs.charCodeAt(i);
    icc[20 + i] = 'XYZ '.charCodeAt(i);
  }
  writeU32BE(icc, 128, tagCount);

  let tableIdx = 0;
  if (descText) {
    const tOff = 132 + tableIdx * 12;
    'desc'.split('').forEach((c, idx) => (icc[tOff + idx] = c.charCodeAt(0)));
    writeU32BE(icc, tOff + 4, headerAndTableLen);
    writeU32BE(icc, tOff + 8, descPayloadLen);

    'desc'.split('').forEach((c, idx) => (icc[headerAndTableLen + idx] = c.charCodeAt(0)));
    writeU32BE(icc, headerAndTableLen + 8, descText.length + 1);
    for (let i = 0; i < descText.length; i++) {
      icc[headerAndTableLen + 12 + i] = descText.charCodeAt(i);
    }
    tableIdx++;
  }

  if (opts.rXyz) {
    const tOff = 132 + tableIdx * 12;
    'rXYZ'.split('').forEach((c, idx) => (icc[tOff + idx] = c.charCodeAt(0)));
    writeU32BE(icc, tOff + 4, rXyzOffset);
    writeU32BE(icc, tOff + 8, 20);

    'XYZ '.split('').forEach((c, idx) => (icc[rXyzOffset + idx] = c.charCodeAt(0)));
    writeS15Fixed16BE(icc, rXyzOffset + 8, opts.rXyz[0]);
    writeS15Fixed16BE(icc, rXyzOffset + 12, opts.rXyz[1]);
    writeS15Fixed16BE(icc, rXyzOffset + 16, opts.rXyz[2]);
  }

  return icc;
}

function buildPngWithChunks(chunks: Array<{ type: string; data: Uint8Array }>): Uint8Array {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const totalSize =
    sig.length + chunks.reduce((acc, c) => acc + 12 + c.data.length, 0);
  const out = new Uint8Array(totalSize);
  out.set(sig, 0);
  let pos = sig.length;
  for (const ch of chunks) {
    writeU32BE(out, pos, ch.data.length);
    for (let i = 0; i < 4; i++) out[pos + 4 + i] = ch.type.charCodeAt(i);
    out.set(ch.data, pos + 8);
    // dummy CRC (not checked by metadata parser)
    pos += 12 + ch.data.length;
  }
  return out;
}

test('inspectIccProfile classifies generic-named Display P3 and Adobe RGB profiles by rXYZ primary', () => {
  const p3Icc = buildMinimalIccProfile({
    description: 'ICC Profile',
    rXyz: [0.5151, 0.2412, -0.0011],
  });
  const p3Summary = inspectIccProfile(p3Icc);
  assert.equal(p3Summary?.detectedSpace, 'display-p3');

  const adobeIcc = buildMinimalIccProfile({
    description: 'Custom Profile',
    rXyz: [0.6097, 0.3111, 0.0195],
  });
  const adobeSummary = inspectIccProfile(adobeIcc);
  assert.equal(adobeSummary?.detectedSpace, 'adobe-rgb');
});

test('inspectEncodedImageColorMetadata parses PNG iCCP zlib profile and cICP chunk', () => {
  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, 100);
  writeU32BE(ihdr, 4, 100);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  const p3Icc = buildMinimalIccProfile({
    description: 'Display P3',
    rXyz: [0.5151, 0.2412, -0.0011],
  });
  const compressed = new Uint8Array(deflateSync(p3Icc));
  const iccpName = 'ICC Profile\0';
  const iccpData = new Uint8Array(iccpName.length + 1 + compressed.length);
  for (let i = 0; i < iccpName.length; i++) iccpData[i] = iccpName.charCodeAt(i);
  iccpData[iccpName.length] = 0; // deflate method
  iccpData.set(compressed, iccpName.length + 1);

  const pngBytes = buildPngWithChunks([
    { type: 'IHDR', data: ihdr },
    { type: 'iCCP', data: iccpData },
    { type: 'IEND', data: new Uint8Array(0) },
  ]);

  const meta = inspectEncodedImageColorMetadata(pngBytes, z => new Uint8Array(inflateSync(z)));
  assert.equal(meta.format, 'png');
  assert.equal(meta.hasEmbeddedIcc, true);
  assert.equal(meta.detectedSpace, 'display-p3');
  assert.equal(meta.isWideGamut, true);
  assert.equal(meta.profileName, 'Display P3');

  // Test PNG with cICP Display P3
  const cicpPng = buildPngWithChunks([
    { type: 'IHDR', data: ihdr },
    { type: 'cICP', data: new Uint8Array([12, 13, 0, 1]) },
    { type: 'IEND', data: new Uint8Array(0) },
  ]);
  const cicpMeta = inspectEncodedImageColorMetadata(cicpPng);
  assert.equal(cicpMeta.detectedSpace, 'display-p3');
  assert.equal(cicpMeta.isWideGamut, true);
});

test('inspectEncodedImageColorMetadata parses JPEG CMYK SOF + multi-chunk APP2 ICC', () => {
  const adobeIcc = buildMinimalIccProfile({
    description: 'Adobe RGB (1998)',
    rXyz: [0.6097, 0.3111, 0.0195],
  });
  const half = Math.floor(adobeIcc.length / 2);
  const part1 = adobeIcc.subarray(0, half);
  const part2 = adobeIcc.subarray(half);

  const makeApp2 = (seq: number, total: number, chunk: Uint8Array) => {
    const seg = new Uint8Array(2 + 2 + 14 + chunk.length);
    seg[0] = 0xff;
    seg[1] = 0xe2;
    const len = 2 + 14 + chunk.length;
    seg[2] = (len >> 8) & 0xff;
    seg[3] = len & 0xff;
    'ICC_PROFILE\0'.split('').forEach((c, i) => (seg[4 + i] = c.charCodeAt(0)));
    seg[16] = seq;
    seg[17] = total;
    seg.set(chunk, 18);
    return seg;
  };

  const sof0Cmyk = new Uint8Array([0xff, 0xc0, 0x00, 0x08, 8, 0, 10, 0, 10, 4]);
  const app2A = makeApp2(1, 2, part1);
  const app2B = makeApp2(2, 2, part2);
  const jpeg = new Uint8Array(2 + app2A.length + app2B.length + sof0Cmyk.length + 2);
  jpeg[0] = 0xff;
  jpeg[1] = 0xd8;
  let off = 2;
  jpeg.set(app2A, off);
  off += app2A.length;
  jpeg.set(app2B, off);
  off += app2B.length;
  jpeg.set(sof0Cmyk, off);
  off += sof0Cmyk.length;
  jpeg[off] = 0xff;
  jpeg[off + 1] = 0xd9;

  const meta = inspectEncodedImageColorMetadata(jpeg);
  assert.equal(meta.format, 'jpeg');
  assert.equal(meta.hasEmbeddedIcc, true);
  assert.equal(meta.detectedSpace, 'adobe-rgb');
  assert.equal(meta.isWideGamut, true);
  assert.equal(meta.numComponents, 4);
});

test('gamutMapDisplayP3ByteToSrgb preserves neutrals and maps wide-gamut colors without clipping hue', () => {
  assert.deepEqual(gamutMapDisplayP3ByteToSrgb(128, 128, 128), [128, 128, 128]);
  assert.deepEqual(gamutMapDisplayP3ByteToSrgb(0, 0, 0), [0, 0, 0]);
  assert.deepEqual(gamutMapDisplayP3ByteToSrgb(255, 255, 255), [255, 255, 255]);

  // Saturated Display P3 pure red (out of sRGB gamut)
  const [r, g, b] = gamutMapDisplayP3ByteToSrgb(255, 0, 0);
  assert.ok(r > 230 && g < 70 && b < 70, `Expected vivid red inside sRGB, got [${r},${g},${b}]`);

  const buf = new Uint8ClampedArray([255, 0, 0, 180, 10, 20, 30, 0]);
  const mapped = mapDisplayP3BufferToSrgbPerceptual(buf);
  assert.equal(mapped[3], 180);
  assert.deepEqual(Array.from(mapped.slice(4, 8)), [10, 20, 30, 0]);
});

test('normalizeFolderColor validates hex colors and rejects invalid values', () => {
  assert.equal(normalizeFolderColor('#EF4444'), '#ef4444');
  assert.equal(normalizeFolderColor('  #90de4d  '), '#90de4d');
  assert.equal(normalizeFolderColor('red'), undefined);
  assert.equal(normalizeFolderColor('#123'), undefined);
  assert.equal(normalizeFolderColor(null), undefined);
});
