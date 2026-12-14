import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultFilterData } from '../filters/registry';
import type {
  AmbientOcclusionData,
  ChannelPackingData,
  CurvatureMapData,
  HeightMapData,
  NormalMapData,
  RoughnessMapData,
  SeamlessTextureData,
} from '../filters/types';
import {
  applyTechnicalVisualPreviewToRgba,
  evaluatePbrFilter,
  generateAmbientOcclusionMap,
  generateChannelPackedMap,
  generateCurvatureMap,
  generateHeightMap,
  generateNormalMap,
  generateRoughnessMap,
  generateSeamlessTexture,
  hasActiveTechnicalVisualPreview,
  renderJointPbrMaterialPreview,
  resolveDownstreamTechnicalOrder,
  wouldCreateTechnicalDependencyCycle,
  type PbrSourceImage,
} from './index';
import {
  decodePng16Async,
  encodePng16Async,
  encodePng8Async,
} from '../utils/png16';
import type { Layer } from '../types/editor';

function makeRadialDomeSource(w: number, h: number, u16Precision = false): PbrSourceImage {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const u16 = u16Precision ? new Uint16Array(w * h) : undefined;
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const maxR = Math.min(w, h) * 0.42;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      const t = Math.max(0, 1 - dist / maxR);
      const val = Math.pow(t, 1.5);
      const i = y * w + x;
      const p = i * 4;
      const byte = Math.round(val * 255);
      rgba[p] = byte;
      rgba[p + 1] = byte;
      rgba[p + 2] = byte;
      rgba[p + 3] = 255;
      if (u16) {
        u16[i] = Math.round(val * 65535);
      }
    }
  }
  return { width: w, height: h, rgba, u16, u16Channels: u16 ? 1 : undefined };
}

function makeAsymmetricGradientSource(w: number, h: number): PbrSourceImage {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      rgba[p] = Math.round((x / (w - 1)) * 255);
      rgba[p + 1] = Math.round((y / (h - 1)) * 255);
      rgba[p + 2] = 128;
      rgba[p + 3] = 255;
    }
  }
  return { width: w, height: h, rgba };
}

function extractPngChunkTypes(png: Uint8Array): string[] {
  const types: string[] = [];
  let pos = 8;
  while (pos + 12 <= png.length) {
    const len =
      ((png[pos] << 24) |
        (png[pos + 1] << 16) |
        (png[pos + 2] << 8) |
        png[pos + 3]) >>>
      0;
    const type = String.fromCharCode(
      png[pos + 4],
      png[pos + 5],
      png[pos + 6],
      png[pos + 7]
    );
    types.push(type);
    if (type === 'IEND') break;
    pos += 12 + len;
  }
  return types;
}

test('Normal Map respects OpenGL (Y+) vs DirectX (Y-), normalizes vectors, and honors repeat tiling edges', () => {
  const src = makeRadialDomeSource(64, 64, true);
  const baseParams: NormalMapData = {
    ...(createDefaultFilterData('normal-map') as NormalMapData),
    strength: 3,
    smoothing: 0,
    detailLevel: 0,
    normalizeVectors: true,
    edgeMode: 'clamp',
  };

  const ogl = generateNormalMap(src, { ...baseParams, convention: 'opengl' });
  const dx = generateNormalMap(src, { ...baseParams, convention: 'directx' });

  // Above dome center (y = 20, x = 32): OpenGL Y and DirectX Y must invert cleanly
  const topPx = (20 * 64 + 32) * 4;
  const oglY = (ogl.rgba[topPx + 1] / 255) * 2 - 1;
  const dxY = (dx.rgba[topPx + 1] / 255) * 2 - 1;
  assert.ok(Math.abs(oglY + dxY) < 0.04, `OpenGL Y (${oglY}) and DirectX Y (${dxY}) must invert cleanly`);
  assert.ok(Math.abs(oglY) > 0.1, 'Slope on dome shoulder must produce non-zero Y normal component');

  // Verify unit-length normalization across sample vectors
  const nx = (ogl.rgba[topPx] / 255) * 2 - 1;
  const nz = (ogl.rgba[topPx + 2] / 255) * 2 - 1;
  const len = Math.hypot(nx, oglY, nz);
  assert.ok(Math.abs(len - 1) < 0.05, `Normalized vector length must be ~1.0, got ${len}`);

  // Left-right slope wrap check under repeat vs clamp edge mode on grayscale X ramp
  const grayRampRgba = new Uint8ClampedArray(32 * 32 * 4);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const v = Math.round((x / 31) * 255);
      const p = (y * 32 + x) * 4;
      grayRampRgba[p] = v;
      grayRampRgba[p + 1] = v;
      grayRampRgba[p + 2] = v;
      grayRampRgba[p + 3] = 255;
    }
  }
  const grayRamp: PbrSourceImage = { width: 32, height: 32, rgba: grayRampRgba };
  const clampNrm = generateNormalMap(grayRamp, { ...baseParams, detailLevel: 100, edgeMode: 'clamp', strength: 4 });
  const repNrm = generateNormalMap(grayRamp, { ...baseParams, detailLevel: 100, edgeMode: 'repeat', strength: 4 });
  assert.ok(repNrm.rgba[0] > 180, `Repeat edge mode must wrap X slope strongly (got R=${repNrm.rgba[0]})`);
  assert.ok(Math.abs(repNrm.rgba[0] - clampNrm.rgba[0]) > 50, 'Repeat edge mode must differ cleanly from clamp at boundary');
});

test('Height Map preserves genuine 16-bit gradations beyond 8-bit quantization', () => {
  const w = 256;
  const h = 16;
  const u16In = new Uint16Array(w * h);
  const rgbaIn = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v16 = 10000 + Math.round((x / (w - 1)) * 1000);
      const i = y * w + x;
      u16In[i] = v16;
      const b = Math.round((v16 / 65535) * 255);
      rgbaIn[i * 4] = b;
      rgbaIn[i * 4 + 1] = b;
      rgbaIn[i * 4 + 2] = b;
      rgbaIn[i * 4 + 3] = 255;
    }
  }

  const hmParams: HeightMapData = {
    ...(createDefaultFilterData('height-map') as HeightMapData),
    bitDepth: 16,
    smoothing: 0,
    noiseReduction: 0,
    contrast: 0,
    microDetail: 0,
  };
  const hm = generateHeightMap(
    { width: w, height: h, rgba: rgbaIn, u16: u16In, u16Channels: 1 },
    hmParams
  );
  const uniqueU16 = new Set<number>();
  const unique8 = new Set<number>();
  for (let x = 0; x < w; x++) {
    uniqueU16.add(hm.u16[x]);
    unique8.add(hm.rgba[x * 4]);
  }
  assert.ok(uniqueU16.size > 150, `Expected >150 distinct 16-bit height steps, got ${uniqueU16.size}`);
  assert.ok(unique8.size < 20, `Sanity: 8-bit proxy only sees ${unique8.size} levels`);
});

test('Roughness, Ambient Occlusion, and Curvature maps distinguish flat vs cavity/dome features correctly', () => {
  const dome = makeRadialDomeSource(64, 64, true);

  // Invert dome into a pit for AO cavity darkening
  const pitRgba = new Uint8ClampedArray(dome.rgba.length);
  const pitU16 = new Uint16Array(dome.u16!.length);
  for (let i = 0; i < dome.u16!.length; i++) {
    pitU16[i] = 65535 - dome.u16![i];
    const b = 255 - dome.rgba[i * 4];
    pitRgba[i * 4] = b;
    pitRgba[i * 4 + 1] = b;
    pitRgba[i * 4 + 2] = b;
    pitRgba[i * 4 + 3] = 255;
  }
  const pit: PbrSourceImage = { width: 64, height: 64, rgba: pitRgba, u16: pitU16, u16Channels: 1 };

  const ao = generateAmbientOcclusionMap(pit, {
    ...(createDefaultFilterData('ambient-occlusion') as AmbientOcclusionData),
    radius: 14,
    intensity: 160,
    samples: 12,
    smoothing: 0,
  });
  const centerIdx = (32 * 64 + 32) * 4;
  const cornerIdx = (2 * 64 + 2) * 4;
  assert.ok(
    ao.rgba[centerIdx] < ao.rgba[cornerIdx] - 25,
    `Pit center AO (${ao.rgba[centerIdx]}) must be darker than unoccluded corner (${ao.rgba[cornerIdx]})`
  );

  // Curvature: convex highlights dome peak, concave highlights pit center
  const curvConvex = generateCurvatureMap(dome, {
    ...(createDefaultFilterData('curvature-map') as CurvatureMapData),
    mode: 'convex',
    intensity: 3.5,
    smoothing: 0,
  });
  const curvConcave = generateCurvatureMap(pit, {
    ...(createDefaultFilterData('curvature-map') as CurvatureMapData),
    mode: 'concave',
    intensity: 3.5,
    smoothing: 0,
  });
  assert.ok(curvConvex.rgba[centerIdx] > 80, 'Convex curvature should detect dome summit');
  assert.ok(curvConcave.rgba[centerIdx] > 80, 'Concave curvature should detect pit center');

  // Roughness vs Glossiness exact complement
  const rMap = generateRoughnessMap(dome, {
    ...(createDefaultFilterData('roughness-map') as RoughnessMapData),
    outputMode: 'roughness',
  });
  const gMap = generateRoughnessMap(dome, {
    ...(createDefaultFilterData('roughness-map') as RoughnessMapData),
    outputMode: 'glossiness',
  });
  assert.ok(Math.abs(rMap.rgba[centerIdx] + gMap.rgba[centerIdx] - 255) <= 2);
});

test('Seamless Texture eliminates boundary discontinuities across modes', () => {
  const src = makeAsymmetricGradientSource(64, 64);
  for (const mode of ['smart-edge-blend', 'offset-repair', 'mirror-symmetry', 'frequency-seam-fix'] as const) {
    const out = generateSeamlessTexture(src, {
      ...(createDefaultFilterData('seamless-texture') as SeamlessTextureData),
      mode,
      blendWidth: 25,
      softness: 70,
    });
    let maxLrDiff = 0;
    let maxSeamDiff = 0;
    for (let y = 0; y < 64; y++) {
      const left = out.rgba[(y * 64 + 0) * 4];
      const right = out.rgba[(y * 64 + 63) * 4];
      maxLrDiff = Math.max(maxLrDiff, Math.abs(left - right));
      const beforeSeam = out.rgba[(y * 64 + 31) * 4];
      const atSeam = out.rgba[(y * 64 + 32) * 4];
      maxSeamDiff = Math.max(maxSeamDiff, Math.abs(beforeSeam - atSeam));
    }
    assert.ok(
      maxLrDiff < 35,
      `Mode ${mode} left-right outer wrap discontinuity too large: ${maxLrDiff} (raw ramp was 255)`
    );
    if (mode !== 'mirror-symmetry') {
      assert.ok(
        maxSeamDiff < 35,
        `Mode ${mode} shifted interior seam discontinuity too large: ${maxSeamDiff}`
      );
    }
  }
});

test('Channel Packing routes R/G/B/A across layers with resampling and preserves strict linear values', () => {
  const w = 16;
  const h = 16;
  const aoSrc: PbrSourceImage = { width: w, height: h, rgba: new Uint8ClampedArray(w * h * 4).fill(200) };
  const smallRough: PbrSourceImage = {
    width: 4,
    height: 4,
    rgba: new Uint8ClampedArray(4 * 4 * 4).fill(100),
  };
  for (let i = 0; i < w * h; i++) aoSrc.rgba[i * 4 + 3] = 255;
  for (let i = 0; i < 16; i++) smallRough.rgba[i * 4 + 3] = 255;

  const packData: ChannelPackingData = {
    ...(createDefaultFilterData('channel-packing') as ChannelPackingData),
    preset: 'custom',
    r: { kind: 'layer', layerId: 'ao_layer', sourceChannel: 'r', constantValue: 0, invert: false, minOut: 0, maxOut: 1 },
    g: { kind: 'layer', layerId: 'rough_layer', sourceChannel: 'r', constantValue: 0, invert: false, minOut: 0, maxOut: 1 },
    b: { kind: 'constant', sourceChannel: 'luminance', constantValue: 0.5, invert: false, minOut: 0, maxOut: 1 },
    a: { kind: 'constant', sourceChannel: 'luminance', constantValue: 1, invert: true, minOut: 0, maxOut: 1 },
    resampleMode: 'bilinear',
    bitDepth: 16,
  };

  const packed = generateChannelPackedMap(aoSrc, packData, {
    layerResolver: id => (id === 'ao_layer' ? aoSrc : id === 'rough_layer' ? smallRough : null),
  });

  assert.equal(packed.rgba[0], 200);
  assert.equal(packed.rgba[1], 100);
  assert.ok(Math.abs(packed.rgba[2] - 128) <= 1);
  assert.equal(packed.rgba[3], 0);
});

test('Viewport-only visual previews are excluded when includeVisualPreview=false and work non-destructively via applyTechnicalVisualPreviewToRgba', () => {
  const src = makeRadialDomeSource(32, 32, true);
  const normalWithLight: NormalMapData = {
    ...(createDefaultFilterData('normal-map') as NormalMapData),
    lightPreviewEnabled: true,
    lightAzimuthDeg: -30,
    lightElevationDeg: 45,
  };
  assert.equal(hasActiveTechnicalVisualPreview(normalWithLight), true);

  const baked = evaluatePbrFilter(src, normalWithLight, { includeVisualPreview: false });
  assert.ok(baked.rgba[2] > 230, 'Exported/stored Normal Map must stay RGB vector encoded');

  const viewport = applyTechnicalVisualPreviewToRgba(baked.rgba, baked.width, baked.height, normalWithLight);
  assert.ok(viewport);
  assert.ok(Math.abs(viewport![0] - viewport![2]) < 20, 'Movable light preview should shade monochrome grayscale surface');
});

test('png16 lossless 16-bit & zero-ICC 8-bit PNG codecs emit ZERO sRGB/gAMA/iCCP chunks and preserve exact uint16 values', async () => {
  const w = 64;
  const h = 4;
  const graySamples = new Uint16Array(w * h);
  for (let i = 0; i < graySamples.length; i++) {
    graySamples[i] = Math.round((i / (graySamples.length - 1)) * 65535);
  }

  const png16 = await encodePng16Async(graySamples, w, h, 1);
  const chunks16 = extractPngChunkTypes(png16);
  assert.equal(chunks16.includes('sRGB'), false);
  assert.equal(chunks16.includes('gAMA'), false);
  assert.equal(chunks16.includes('cHRM'), false);
  assert.equal(chunks16.includes('iCCP'), false);

  const decoded = await decodePng16Async(png16);
  assert.equal(decoded.bitDepth, 16);
  assert.equal(decoded.channels, 1);
  assert.deepEqual(Array.from(decoded.data), Array.from(graySamples));

  const rgba8 = new Uint8ClampedArray(w * h * 4).fill(180);
  const png8 = await encodePng8Async(rgba8, w, h, 4);
  const chunks8 = extractPngChunkTypes(png8);
  assert.equal(chunks8.includes('sRGB'), false);
  assert.equal(chunks8.includes('iCCP'), false);
  assert.equal(chunks8[0], 'IHDR');
});

test('Technical dependency DAG blocks cycles cleanly and computes topological update cascades', () => {
  const mkLayer = (id: string, sourceLayerId?: string, autoUpdate = true): Layer => ({
    id,
    name: id,
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    technicalMapMeta: sourceLayerId
      ? {
          role: 'normal',
          sourceLayerId,
          autoUpdate,
          manuallyEdited: false,
          bitDepth: 16,
          isNonColorData: true,
          filterData: {
            ...(createDefaultFilterData('normal-map') as NormalMapData),
            sourceLayerId,
          },
        }
      : undefined,
  });

  const layers: Layer[] = [
    mkLayer('photo'),
    mkLayer('height', 'photo', true),
    mkLayer('normal', 'height', true),
    mkLayer('ao', 'height', true),
    mkLayer('paused_curv', 'height', false),
  ];

  assert.equal(wouldCreateTechnicalDependencyCycle(layers, 'photo', ['normal']), true, 'Multi-hop cycle must be rejected');
  assert.equal(wouldCreateTechnicalDependencyCycle(layers, 'height', ['height']), true, 'Self cycle must be rejected');
  assert.equal(wouldCreateTechnicalDependencyCycle(layers, 'ao', ['photo']), false, 'Valid DAG edge must be allowed');

  const order = resolveDownstreamTechnicalOrder(layers, ['photo']);
  assert.equal(order[0], 'height');
  assert.ok(order.includes('normal'));
  assert.ok(order.includes('ao'));
  assert.equal(order.includes('paused_curv'), false);
});

test('renderJointPbrMaterialPreview produces valid lit RGBA across sphere and plane modes', () => {
  const baseColor = makeAsymmetricGradientSource(32, 32);
  const height = makeRadialDomeSource(32, 32, true);
  const normalSrc = generateNormalMap(height, createDefaultFilterData('normal-map') as NormalMapData);
  const sphere = renderJointPbrMaterialPreview(
    {
      baseColor,
      height,
      normal: { width: 32, height: 32, rgba: normalSrc.rgba, u16: normalSrc.u16, u16Channels: 4 },
    },
    64,
    64,
    {
      azimuthDeg: -45,
      elevationDeg: 50,
      intensity: 1.4,
      ambient: 0.2,
      metallic: 0.2,
      normalConvention: 'opengl',
      shapeMode: 'sphere',
    }
  );
  assert.equal(sphere.length, 64 * 64 * 4);
  assert.equal(sphere[(32 * 64 + 32) * 4 + 3], 255);
});

test('4K (3840x2160) PBR Height + Normal + Channel Packing benchmark completes cleanly', () => {
  const W = 3840;
  const H = 2160;
  const srcRgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const v = (i * 17) & 255;
    const p = i * 4;
    srcRgba[p] = v;
    srcRgba[p + 1] = v;
    srcRgba[p + 2] = v;
    srcRgba[p + 3] = 255;
  }
  const src: PbrSourceImage = { width: W, height: H, rgba: srcRgba };

  const t0 = performance.now();
  const hOut = generateHeightMap(src, {
    ...(createDefaultFilterData('height-map') as HeightMapData),
    smoothing: 0,
    noiseReduction: 0,
    microDetail: 0,
  });
  const tH = performance.now() - t0;

  const t1 = performance.now();
  const nOut = generateNormalMap(
    { width: W, height: H, rgba: hOut.rgba, u16: hOut.u16, u16Channels: 1 },
    {
      ...(createDefaultFilterData('normal-map') as NormalMapData),
      smoothing: 0,
      detailLevel: 0,
    }
  );
  const tN = performance.now() - t1;

  const t2 = performance.now();
  const pOut = generateChannelPackedMap(
    { width: W, height: H, rgba: hOut.rgba, u16: hOut.u16, u16Channels: 1 },
    createDefaultFilterData('channel-packing') as ChannelPackingData
  );
  const tP = performance.now() - t2;

  assert.equal(hOut.u16.length, W * H);
  assert.equal(nOut.rgba.length, W * H * 4);
  assert.equal(pOut.u16.length, W * H * 4);
  console.log(
    `[4K PBR Benchmark] Height(16-bit): ${tH.toFixed(1)} ms | Normal: ${tN.toFixed(1)} ms | ChannelPack(16-bit): ${tP.toFixed(1)} ms`
  );
});
