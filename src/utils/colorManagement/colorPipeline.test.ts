import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import {
  inspectEncodedImageColorMetadata,
} from '../imageColorManagement';
import {
  embedPngIccProfileSync,
  embedJpegIccProfile,
  embedWebpIccProfile,
  packZlibStored,
} from '../imageMetadata';
import {
  applyColorManagementPolicyToRawRgba,
} from '../decodeColorManagedRgba';
import {
  buildStandardIccProfileBytes,
} from './iccProfiles';
import {
  getLcmsInstance,
  inspectIccBytesWithLcms,
  transformRgbaBuffer,
  buildDisplayProof3DLut,
  estimateBufferOutOfGamutPct,
} from './lcmsService';
import {
  srgbByteToLab,
  deltaE2000,
  analyzeColorDrift,
} from './colorMetrics';
import { exportCamaleonProject, importCamaleonProject } from '../projectFile';
import type { DocumentSettings, Layer } from '../../types/editor';

function buildMinimalPng(): Uint8Array {
  // Minimal valid 1x1 PNG bytes (just header + IHDR + IEND for metadata chunk roundtrips)
  const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function buildMinimalJpeg(): Uint8Array {
  // SOI + APP0 (JFIF) + SOF0 (3-component RGB/YCbCr 8-bit) + EOI
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x48, 0x00, 0x48, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x01, 0x00, 0x01, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
    0xff, 0xd9,
  ]);
}

function buildMinimalWebp(): Uint8Array {
  // Minimal RIFF WEBP VP8L container header
  const chunkPayload = new Uint8Array([0x2f, 0x00, 0x00, 0x00, 0x00]); // 1x1 lossless signature
  const totalBody = 4 + 8 + chunkPayload.length + (chunkPayload.length & 1);
  const out = new Uint8Array(8 + totalBody);
  out.set(Buffer.from('RIFF'), 0);
  out[4] = totalBody & 0xff;
  out[5] = (totalBody >> 8) & 0xff;
  out[6] = (totalBody >> 16) & 0xff;
  out[7] = (totalBody >> 24) & 0xff;
  out.set(Buffer.from('WEBP'), 8);
  out.set(Buffer.from('VP8L'), 12);
  out[16] = chunkPayload.length;
  out.set(chunkPayload, 20);
  return out;
}

function buildPngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const len = data.length;
  chunk[0] = (len >>> 24) & 0xff;
  chunk[1] = (len >>> 16) & 0xff;
  chunk[2] = (len >>> 8) & 0xff;
  chunk[3] = len & 0xff;
  for (let i = 0; i < 4; i++) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < 8 + len; i++) {
    crc ^= chunk[i];
    for (let b = 0; b < 8; b++) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const crcOff = 8 + len;
  chunk[crcOff] = (crc >>> 24) & 0xff;
  chunk[crcOff + 1] = (crc >>> 16) & 0xff;
  chunk[crcOff + 2] = (crc >>> 8) & 0xff;
  chunk[crcOff + 3] = crc & 0xff;
  return chunk;
}

function buildSyntheticCicpGammaPng(): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  // 1x1 16-bit RGB IHDR
  const ihdr = buildPngChunk(
    'IHDR',
    new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 16, 2, 0, 0, 0])
  );
  // cICP: BT.709 primaries (1), BT.709 transfer (1), identity matrix (0), full range (1)
  const cicp = buildPngChunk('cICP', new Uint8Array([1, 1, 0, 1]));
  // gAMA: 45455 (standard 1/2.2 gamma)
  const gama = buildPngChunk('gAMA', new Uint8Array([0x00, 0x00, 0xb1, 0x8f]));
  const iend = buildPngChunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(sig.length + ihdr.length + cicp.length + gama.length + iend.length);
  let offset = 0;
  for (const part of [sig, ihdr, cicp, gama, iend]) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

test('Empirical reference files V01 & V02: cICP BT.709 vs untagged sRGB detection and zero shadow-crush policy', async () => {
  const v01Bytes = buildSyntheticCicpGammaPng();
  const v02Bytes = buildMinimalPng();

  const v01Meta = inspectEncodedImageColorMetadata(v01Bytes, z => new Uint8Array(inflateSync(z)));
  const v02Meta = inspectEncodedImageColorMetadata(v02Bytes, z => new Uint8Array(inflateSync(z)));

  // Root cause assertion: V01 carries cICP [1, 1, 0, 1] + gAMA; V02 is untagged
  assert.equal(v01Meta.format, 'png');
  assert.equal(v01Meta.cicp?.colorPrimaries, 1);
  assert.equal(v01Meta.cicp?.transferCharacteristics, 1);
  assert.equal(v01Meta.hasLegacyGamma, true);
  assert.equal(v02Meta.format, 'png');
  assert.equal(v02Meta.hasEmbeddedIcc, false);
  assert.equal(v02Meta.cicp, null);
  assert.equal(v02Meta.detectedSpace, 'untagged');

  // Representative swatch bank matching V01/V02 shadow tones ([76,52,25]), midtones, skin & highlights
  const rawSwatches = new Uint8ClampedArray([
    76, 52, 25, 255,   // Deep warm wood shadow (key sample from V01 vs V02)
    18, 14, 11, 255,   // Near-black shadow toe
    142, 108, 88, 255, // Skin/warm midtone
    190, 195, 200, 255,// Neutral cool highlight
    245, 240, 232, 255 // Specular paper white
  ]);

  const v01Result = await applyColorManagementPolicyToRawRgba(rawSwatches, 5, 1, v01Meta, {
    workingProfile: 'srgb',
    rgbImportPolicy: 'convert-to-working',
    missingProfilePolicy: 'treat-as-srgb',
    cicpBt709Treatment: 'srgb-compatible',
  });
  const v02Result = await applyColorManagementPolicyToRawRgba(rawSwatches, 5, 1, v02Meta, {
    workingProfile: 'srgb',
    rgbImportPolicy: 'convert-to-working',
    missingProfilePolicy: 'treat-as-srgb',
    cicpBt709Treatment: 'srgb-compatible',
  });

  // Under srgb-compatible policy, V01 and V02 render identically with ΔE2000 === 0
  const driftV01 = analyzeColorDrift(rawSwatches, v01Result.rgba);
  const driftV02 = analyzeColorDrift(rawSwatches, v02Result.rgba);
  assert.equal(driftV01.meanDeltaE2000, 0);
  assert.equal(driftV01.identicalPixelPct, 100);
  assert.equal(driftV02.meanDeltaE2000, 0);
  assert.equal(driftV02.identicalPixelPct, 100);
  assert.equal(v02Result.isMissingProfile, true);

  // Demonstrate root-cause shadow crush observed under Chromium strict BT.709 / [76,52,25] -> [66,41,12]
  const chromiumCrushed = new Uint8ClampedArray([
    66, 41, 12, 255,
    10, 7, 5, 255,
    129, 95, 76, 255,
    183, 188, 194, 255,
    244, 239, 230, 255,
  ]);
  const crushDe = deltaE2000(srgbByteToLab(76, 52, 25), srgbByteToLab(66, 41, 12));
  assert.ok(crushDe > 3.0, `Expected visible shadow crush ΔE2000 > 3, got ${crushDe}`);
  const crushReport = analyzeColorDrift(rawSwatches, chromiumCrushed);
  assert.ok(crushReport.meanDeltaL < -1.2);
  assert.ok(crushReport.midtoneGammaRatio > 1.05);
  assert.match(crushReport.diagnosedCause, /gamma|sombras|perfil/i);
});

test('LittleCMS WASM initializes and transforms Adobe RGB -> sRGB & Display P3 accurately', async () => {
  const lcms = await getLcmsInstance();
  assert.ok(lcms, 'LittleCMS WASM instance should initialize in Node test environment');

  const adobeIcc = buildStandardIccProfileBytes('adobe-rgb');
  const p3Icc = buildStandardIccProfileBytes('display-p3');
  const adobeInfo = await inspectIccBytesWithLcms(adobeIcc);
  const p3Info = await inspectIccBytesWithLcms(p3Icc);

  assert.equal(adobeInfo?.colorSpace, 'RGB');
  assert.equal(p3Info?.colorSpace, 'RGB');
  assert.equal(adobeInfo?.isSupportedByCamaleon, true);

  // Adobe RGB cyan-green [0, 220, 0] is wider than sRGB green -> maps near max sRGB green
  const adobePatch = new Uint8ClampedArray([
    0, 220, 0, 255,
    128, 128, 128, 255,
    0, 0, 0, 255,
    255, 255, 255, 255,
  ]);

  const toSrgb = await transformRgbaBuffer(
    adobePatch,
    4,
    1,
    { id: 'adobe-rgb', iccBytes: adobeIcc },
    { id: 'srgb' },
    { intent: 'relative-colorimetric', blackPointCompensation: true }
  );

  // Pure neutral gray / black / white must remain neutral
  assert.ok(Math.abs(toSrgb[4] - toSrgb[5]) <= 2 && Math.abs(toSrgb[5] - toSrgb[6]) <= 2);
  assert.equal(toSrgb[8], 0);
  assert.equal(toSrgb[12], 255);
  // Vivid green stays vivid green in sRGB
  assert.ok(toSrgb[1] >= 220 && toSrgb[0] <= 10);

  // Transform Adobe RGB -> Display P3 preserves more chromaticity headroom
  const toP3 = await transformRgbaBuffer(
    adobePatch,
    4,
    1,
    { id: 'adobe-rgb', iccBytes: adobeIcc },
    { id: 'display-p3', iccBytes: p3Icc },
    { intent: 'relative-colorimetric', blackPointCompensation: true }
  );
  assert.ok(toP3[1] >= 210);
});

test('Partial alpha transparency is preserved bitwise across ICC color transformations', async () => {
  const alphas = [0, 64, 128, 255];
  const src = new Uint8ClampedArray([
    240, 40, 20, alphas[0],
    240, 40, 20, alphas[1],
    30, 210, 60, alphas[2],
    180, 120, 90, alphas[3],
  ]);

  const outAdobe = await transformRgbaBuffer(
    src,
    4,
    1,
    { id: 'adobe-rgb', iccBytes: buildStandardIccProfileBytes('adobe-rgb') },
    { id: 'srgb' },
    { intent: 'perceptual' }
  );
  const outP3 = await transformRgbaBuffer(
    src,
    4,
    1,
    { id: 'display-p3', iccBytes: buildStandardIccProfileBytes('display-p3') },
    { id: 'srgb' },
    { intent: 'perceptual' }
  );

  for (let i = 0; i < alphas.length; i++) {
    assert.equal(outAdobe[i * 4 + 3], alphas[i], `Adobe->sRGB altered alpha at index ${i}`);
    assert.equal(outP3[i * 4 + 3], alphas[i], `P3->sRGB altered alpha at index ${i}`);
  }
});

test('Neutral grayscale ramp and dark shadow ramp remain monotonic without black crushing', async () => {
  const ramp = new Uint8ClampedArray(256 * 4);
  for (let v = 0; v < 256; v++) {
    ramp[v * 4] = v;
    ramp[v * 4 + 1] = v;
    ramp[v * 4 + 2] = v;
    ramp[v * 4 + 3] = 255;
  }

  const converted = await transformRgbaBuffer(
    ramp,
    256,
    1,
    { id: 'srgb' },
    { id: 'display-p3', iccBytes: buildStandardIccProfileBytes('display-p3') },
    { intent: 'relative-colorimetric', blackPointCompensation: true }
  );
  const roundtrip = await transformRgbaBuffer(
    converted,
    256,
    1,
    { id: 'display-p3', iccBytes: buildStandardIccProfileBytes('display-p3') },
    { id: 'srgb' },
    { intent: 'relative-colorimetric', blackPointCompensation: true }
  );

  let prev = -1;
  for (let v = 0; v < 256; v++) {
    const r = roundtrip[v * 4];
    const g = roundtrip[v * 4 + 1];
    const b = roundtrip[v * 4 + 2];
    assert.ok(Math.abs(r - g) <= 2 && Math.abs(g - b) <= 2, `Grayscale neutrality lost at v=${v}: [${r},${g},${b}]`);
    assert.ok(r >= prev, `Grayscale monotonicity broken at v=${v}: ${r} < ${prev}`);
    prev = r;
  }

  // Dark low-contrast shadow ramp (5..40) must remain distinct and uncrushed
  assert.ok(roundtrip[20 * 4] >= 16 && roundtrip[20 * 4] <= 24);
  assert.ok(roundtrip[40 * 4] > roundtrip[20 * 4]);
});

test('3D LUT soft-proof and gamut warning detect out-of-gamut P3 primaries inside sRGB', async () => {
  const p3Icc = buildStandardIccProfileBytes('display-p3');
  const lut = await buildDisplayProof3DLut({
    size: 9,
    workingSpec: { id: 'display-p3', iccBytes: p3Icc },
    displaySpec: { id: 'srgb' },
    proofSpec: { id: 'srgb' },
    intent: 'relative-colorimetric',
    blackPointCompensation: true,
    computeGamutCheck: true,
  });

  assert.equal(lut.size, 9);
  assert.equal(lut.data.length, 9 * 9 * 9 * 4);
  assert.equal(lut.usedLittleCms, true);
  assert.ok(lut.outOfGamutPct > 1, `Expected Display P3 cube to contain out-of-sRGB-gamut entries, got ${lut.outOfGamutPct}%`);

  const vividP3Buffer = new Uint8ClampedArray([
    255, 0, 0, 255,   // P3 red (out of sRGB)
    0, 255, 0, 255,   // P3 green (out of sRGB)
    128, 128, 128, 255, // Neutral gray (in gamut)
  ]);
  const oogPct = await estimateBufferOutOfGamutPct(
    vividP3Buffer,
    3,
    1,
    { id: 'display-p3', iccBytes: p3Icc },
    { id: 'srgb' }
  );
  assert.ok(oogPct >= 30 && oogPct <= 90, `Expected 33-67% OOG on [P3-Red, P3-Green, Gray], got ${oogPct}%`);
});

test('All 4 rendering intents execute cleanly on ColorChecker-like swatches', async () => {
  const patches = new Uint8ClampedArray([
    115, 82, 68, 255,   // Dark skin
    194, 150, 130, 255, // Light skin
    98, 122, 157, 255,  // Blue sky
    87, 108, 67, 255,   // Foliage
    133, 128, 177, 255, // Blue flower
    103, 189, 170, 255, // Bluish green
    214, 126, 44, 255,  // Orange
    255, 0, 0, 255,     // Saturated P3 primary
  ]);

  const intents = ['perceptual', 'relative-colorimetric', 'saturation', 'absolute-colorimetric'] as const;
  for (const intent of intents) {
    const out = await transformRgbaBuffer(
      patches,
      8,
      1,
      { id: 'display-p3', iccBytes: buildStandardIccProfileBytes('display-p3') },
      { id: 'srgb' },
      { intent, blackPointCompensation: true }
    );
    assert.equal(out.length, patches.length);
    for (let i = 0; i < out.length; i++) {
      assert.ok(Number.isFinite(out[i]) && out[i] >= 0 && out[i] <= 255);
    }
  }
});

test('PNG, JPEG, and WebP ICC metadata embedding roundtrips cleanly', async () => {
  const p3Icc = buildStandardIccProfileBytes('display-p3');

  // PNG
  const pngWithIcc = embedPngIccProfileSync(
    buildMinimalPng(),
    p3Icc,
    'Display P3',
    packZlibStored(p3Icc)
  );
  const pngMeta = inspectEncodedImageColorMetadata(pngWithIcc, z => new Uint8Array(inflateSync(z)));
  assert.equal(pngMeta.format, 'png');
  assert.equal(pngMeta.hasEmbeddedIcc, true);
  assert.equal(pngMeta.detectedSpace, 'display-p3');

  // JPEG
  const jpegWithIcc = embedJpegIccProfile(buildMinimalJpeg(), p3Icc);
  const jpegMeta = inspectEncodedImageColorMetadata(jpegWithIcc);
  assert.equal(jpegMeta.format, 'jpeg');
  assert.equal(jpegMeta.hasEmbeddedIcc, true);
  assert.equal(jpegMeta.detectedSpace, 'display-p3');

  // WebP
  const webpWithIcc = embedWebpIccProfile(buildMinimalWebp(), p3Icc);
  const webpMeta = inspectEncodedImageColorMetadata(webpWithIcc);
  assert.equal(webpMeta.format, 'webp');
  assert.equal(webpMeta.hasEmbeddedIcc, true);
  assert.equal(webpMeta.detectedSpace, 'display-p3');
});

test('.cami project manifest preserves workingProfile, blendColorPolicy, and layer colorProfileInfo', async () => {
  const doc: DocumentSettings = {
    id: 'doc_cm_roundtrip',
    name: 'Color Managed Project',
    mode: 'hybrid',
    width: 640,
    height: 480,
    unit: 'px',
    dpi: 300,
    backgroundColor: '#ffffff',
    colorSpace: 'display-p3',
    workingProfile: 'display-p3',
    workingProfileName: 'Display P3',
    blendColorPolicy: 'linear-rgb',
  };

  const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const layers: Layer[] = [
    {
      id: 'l_cm',
      name: 'Capa P3',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      imageDataUrl: samplePng,
      colorProfileInfo: {
        assignedProfileId: 'display-p3',
        profileName: 'Display P3',
        detectedSpace: 'display-p3',
        status: 'matched',
        sourceColorModel: 'RGB',
        appliedTransformLabel: 'Sin conversión (Display P3)',
      },
    },
  ];

  const blob = await exportCamaleonProject(doc, layers);
  const loaded = await importCamaleonProject(blob);

  assert.equal(loaded.document.colorSpace, 'display-p3');
  assert.equal(loaded.document.workingProfile, 'display-p3');
  assert.equal(loaded.document.workingProfileName, 'Display P3');
  assert.equal(loaded.document.blendColorPolicy, 'linear-rgb');
  assert.equal(loaded.layers[0].colorProfileInfo?.assignedProfileId, 'display-p3');
  assert.equal(loaded.layers[0].colorProfileInfo?.status, 'matched');
});
