import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FILTER_MENU_CATEGORIES,
  FILTER_REGISTRY,
  createDefaultFilterData,
  isSpecialEffectLayerFilterType,
  isStage15CreativeFilterType,
  normalizeFilterData,
} from './registry';
import { STAGE1_5_CREATIVE_FILTER_TYPES } from './types';
import { applyCreativeFilterCpu, findBrightestDocPoint } from './creativeCpuFilters';
import { applyProfessionalFilterCpu } from './cpuFilters';

function makeColoredSquare(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inSquare =
        x >= Math.floor(w * 0.25) &&
        x < Math.floor(w * 0.75) &&
        y >= Math.floor(h * 0.25) &&
        y < Math.floor(h * 0.75);
      if (inSquare) {
        buf[i] = Math.round((x / w) * 255);
        buf[i + 1] = Math.round((y / h) * 255);
        buf[i + 2] = 235;
        buf[i + 3] = 255;
      }
    }
  }
  return buf;
}

function makeOpaqueGradient(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      buf[i] = Math.round((x / Math.max(1, w - 1)) * 255);
      buf[i + 1] = Math.round((y / Math.max(1, h - 1)) * 255);
      buf[i + 2] = Math.round(((x + y) / Math.max(1, w + h - 2)) * 255);
      buf[i + 3] = 255;
    }
  }
  return buf;
}

function makePointLight(w: number, h: number, cx: number, cy: number, radius = 2): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const d = Math.hypot(x - cx, y - cy);
      if (d <= radius) {
        buf[i] = 255;
        buf[i + 1] = 240;
        buf[i + 2] = 200;
      } else {
        buf[i] = 12;
        buf[i + 1] = 14;
        buf[i + 2] = 22;
      }
      buf[i + 3] = 255;
    }
  }
  return buf;
}

test('Stage 1.5 menu categories & registry integrate all 12 creative filters cleanly without duplicates', () => {
  assert.equal(STAGE1_5_CREATIVE_FILTER_TYPES.length, 12);

  const blurCat = FILTER_MENU_CATEGORIES.find(c => c.category === 'blur')!;
  const sharpCat = FILTER_MENU_CATEGORIES.find(c => c.category === 'sharpen-noise')!;
  const effectsCat = FILTER_MENU_CATEGORIES.find(c => c.category === 'effects')!;
  const distortCat = FILTER_MENU_CATEGORIES.find(c => c.category === 'distort')!;

  assert.ok(blurCat.items.includes('bokeh-blur') && blurCat.items.includes('tilt-shift'));
  assert.ok(sharpCat.items.includes('add-noise'));
  for (const eff of [
    'chromatic-aberration',
    'lens-flare',
    'glassmorphism',
    'neon-glow',
    'vignette',
    'duotone-tritone',
  ] as const) {
    assert.ok(effectsCat.items.includes(eff), `Missing ${eff} in Efectos`);
  }
  assert.ok(distortCat.items.includes('rgb-glitch') && distortCat.items.includes('prism-dispersion'));

  // Ensure zero duplicates across categories
  const allItems = FILTER_MENU_CATEGORIES.flatMap(c => c.items);
  assert.equal(new Set(allItems).size, allItems.length);

  // Special Layer capability strictly matches lens-flare & glassmorphism
  assert.equal(isSpecialEffectLayerFilterType('lens-flare'), true);
  assert.equal(isSpecialEffectLayerFilterType('glassmorphism'), true);
  assert.equal(isSpecialEffectLayerFilterType('bloom'), false);

  // Stylized noise presets explicitly labeled as creative recreations
  const noisePresets = FILTER_REGISTRY['add-noise'].builtInPresets;
  assert.ok(noisePresets.length >= 8);
  for (const preset of noisePresets) {
    assert.equal(
      (preset.data as { stylizedPresetLabel?: string }).stylizedPresetLabel,
      'Preset estilizado (recreación creativa)'
    );
  }

  // Clamping checks via normalizeFilterData
  const normBokeh = normalizeFilterData({
    type: 'bokeh-blur',
    radius: 500,
    apertureShape: 'star',
    highlightBoost: 999,
    depthSource: 'layer',
    sourceLayerId: 'depth_map_1',
  });
  assert.ok(normBokeh && normBokeh.type === 'bokeh-blur');
  assert.equal(normBokeh.radius, 60);
  assert.equal(normBokeh.highlightBoost, 300);
  assert.equal(normBokeh.apertureShape, 'star');
  assert.equal(normBokeh.sourceLayerId, 'depth_map_1');

  for (const t of STAGE1_5_CREATIVE_FILTER_TYPES) {
    assert.equal(isStage15CreativeFilterType(t), true);
    assert.equal(createDefaultFilterData(t).type, t);
  }
});

test('Add Noise and RGB Glitch are strictly deterministic in document-space across tile sub-bands', () => {
  const W = 80;
  const H = 64;
  const fullSrc = makeOpaqueGradient(W, H);

  const noiseFilter = {
    ...(createDefaultFilterData('add-noise') as Extract<ReturnType<typeof createDefaultFilterData>, { type: 'add-noise' }>),
    mode: 'film-grain' as const,
    amount: 42,
    grainSize: 1.5,
    seed: 9123,
  };
  const fullNoise = applyCreativeFilterCpu(fullSrc, W, H, noiseFilter, {
    docWidth: W,
    docHeight: H,
    offsetX: 0,
    offsetY: 0,
  });

  const bandY = 20;
  const bandH = 24;
  const bandSrc = fullSrc.slice(bandY * W * 4, (bandY + bandH) * W * 4);
  const bandNoise = applyCreativeFilterCpu(bandSrc, W, bandH, noiseFilter, {
    docWidth: W,
    docHeight: H,
    offsetX: 0,
    offsetY: bandY,
  });

  let maxNoiseDiff = 0;
  for (let i = 0; i < bandNoise.length; i++) {
    maxNoiseDiff = Math.max(maxNoiseDiff, Math.abs(bandNoise[i] - fullNoise[bandY * W * 4 + i]));
  }
  assert.equal(maxNoiseDiff, 0, 'Document-space grain seed must produce zero seams across tile bands');

  // RGB Glitch with padding for horizontal/vertical sampling
  const glitchFilter = {
    ...(createDefaultFilterData('rgb-glitch') as Extract<ReturnType<typeof createDefaultFilterData>, { type: 'rgb-glitch' }>),
    amount: 75,
    blockSize: 16,
    sliceDisplacement: 12,
    rgbTear: 8,
    verticalGlitch: 0,
    seed: 5511,
  };
  const fullGlitch = applyCreativeFilterCpu(fullSrc, W, H, glitchFilter, {
    docWidth: W,
    docHeight: H,
    offsetX: 0,
    offsetY: 0,
  });
  const padBand = applyCreativeFilterCpu(bandSrc, W, bandH, glitchFilter, {
    docWidth: W,
    docHeight: H,
    offsetX: 0,
    offsetY: bandY,
  });
  // Middle row inside band (well away from vertical edge clamping) must match fullGlitch row identically
  const midRowOffset = 12 * W * 4;
  for (let x = 24; x < W - 24; x++) {
    const p = midRowOffset + x * 4;
    const fp = (bandY + 12) * W * 4 + x * 4;
    assert.equal(padBand[p], fullGlitch[fp]);
    assert.equal(padBand[p + 1], fullGlitch[fp + 1]);
    assert.equal(padBand[p + 2], fullGlitch[fp + 2]);
  }
});

test('Chromatic Aberration, Neon Glow, and Vignette preserve transparency cleanly with zero black halos', () => {
  const W = 64;
  const H = 64;
  const src = makeColoredSquare(W, H);
  const coord = { docWidth: W, docHeight: H };

  // Chromatic aberration
  const ca = applyCreativeFilterCpu(
    src,
    W,
    H,
    {
      ...(createDefaultFilterData('chromatic-aberration') as any),
      mode: 'linear',
      intensity: 100,
      shiftR: 6,
      shiftB: -6,
    },
    coord
  );
  // Corner (0,0) far from square must stay completely transparent
  assert.equal(ca[3], 0);
  // Pixel inside shifted edge should retain clean non-black colors
  const midIdx = (32 * W + 32) * 4;
  assert.equal(ca[midIdx + 3], 255);
  assert.ok(ca[midIdx + 2] > 180);

  // Neon Glow (outer glow into transparent exterior + knockoutCore)
  const ng = applyCreativeFilterCpu(
    src,
    W,
    H,
    {
      ...(createDefaultFilterData('neon-glow') as any),
      sourceMode: 'silhouette',
      outerRadius: 10,
      innerRadius: 4,
      intensity: 160,
      color: '#00e5ff',
      secondaryColor: '#ffffff',
      knockoutCore: false,
    },
    coord
  );
  // 2px outside square edge at (14, 32) should have cyan neon glow alpha > 0
  const outsideIdx = (32 * W + 14) * 4;
  assert.ok(ng[outsideIdx + 3] > 10, 'Outer neon glow should expand cleanly into transparent alpha');
  assert.ok(ng[outsideIdx + 2] > ng[outsideIdx], 'Cyan glow should carry blue/cyan hue cleanly');

  const ngKo = applyCreativeFilterCpu(
    src,
    W,
    H,
    {
      ...(createDefaultFilterData('neon-glow') as any),
      sourceMode: 'silhouette',
      outerRadius: 10,
      innerRadius: 4,
      intensity: 160,
      color: '#ff00aa',
      knockoutCore: true,
    },
    coord
  );
  // Interior center of square should have significantly knocked-out alpha compared to solid 255
  assert.ok(ngKo[midIdx + 3] < 200, 'knockoutCore should punch out solid interior');

  // Vignette must never turn transparent corners opaque
  const vig = applyCreativeFilterCpu(
    src,
    W,
    H,
    {
      ...(createDefaultFilterData('vignette') as any),
      intensity: 90,
      radius: 40,
      softness: 40,
    },
    coord
  );
  assert.equal(vig[3], 0);
  assert.ok(vig[midIdx + 3] === 255);
});

test('Bokeh / Lens Blur renders true aperture geometry (star != circle), highlightBoost, and depth layer DoF', () => {
  const W = 64;
  const H = 64;
  const src = makePointLight(W, H, 32, 32, 1.5);
  const coord = { docWidth: W, docHeight: H };

  const circleOut = applyCreativeFilterCpu(
    src,
    W,
    H,
    {
      ...(createDefaultFilterData('bokeh-blur') as any),
      apertureShape: 'circle',
      radius: 14,
      highlightBoost: 180,
      highlightThreshold: 40,
      quality: 'high',
    },
    coord
  );

  const starOut = applyCreativeFilterCpu(
    src,
    W,
    H,
    {
      ...(createDefaultFilterData('bokeh-blur') as any),
      apertureShape: 'star',
      radius: 14,
      bladeCurvature: 0,
      highlightBoost: 180,
      highlightThreshold: 40,
      quality: 'high',
    },
    coord
  );

  let diffSum = 0;
  for (let i = 0; i < circleOut.length; i += 4) {
    diffSum += Math.abs(circleOut[i] - starOut[i]);
  }
  assert.ok(diffSum > 500, `Star and circle bokeh kernels must produce clearly distinct shapes (diff=${diffSum})`);

  // Highlight boost comparison
  const noBoostOut = applyCreativeFilterCpu(
    src,
    W,
    H,
    {
      ...(createDefaultFilterData('bokeh-blur') as any),
      apertureShape: 'hexagon',
      radius: 10,
      highlightBoost: 0,
      highlightThreshold: 50,
      quality: 'balanced',
    },
    coord
  );
  const highBoostOut = applyCreativeFilterCpu(
    src,
    W,
    H,
    {
      ...(createDefaultFilterData('bokeh-blur') as any),
      apertureShape: 'hexagon',
      radius: 10,
      highlightBoost: 250,
      highlightThreshold: 50,
      quality: 'balanced',
    },
    coord
  );
  // Ring pixel near point source (32, 26) should be brighter with highlightBoost=250
  const ringIdx = (26 * W + 32) * 4;
  assert.ok(
    highBoostOut[ringIdx] > noBoostOut[ringIdx],
    'Specular highlightBoost must amplify bokeh disc luminance'
  );

  // Depth-map layer DoF modulation: left half black (0 -> near), right half mid-gray (128 -> matches focalDistance=50)
  const depthMap = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      const v = x < W / 2 ? 0 : 128;
      depthMap[p] = v;
      depthMap[p + 1] = v;
      depthMap[p + 2] = v;
      depthMap[p + 3] = 255;
    }
  }
  // Sharp checkerboard pattern so focused vs blurred regions differ clearly
  const pattern = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      const val = (x + y) % 2 === 0 ? 240 : 20;
      pattern[p] = val;
      pattern[p + 1] = val;
      pattern[p + 2] = val;
      pattern[p + 3] = 255;
    }
  }
  const dofOut = applyCreativeFilterCpu(
    pattern,
    W,
    H,
    {
      ...(createDefaultFilterData('bokeh-blur') as any),
      depthSource: 'layer',
      sourceLayerId: 'depth_1',
      focalDistance: 50,
      focalRange: 20,
      radius: 10,
      quality: 'balanced',
    },
    coord,
    {
      layerResolver: id => (id === 'depth_1' ? { rgba: depthMap, width: W, height: H } : null),
    }
  );
  // Right half (x=48) is in focus -> preserves alternating checkerboard values
  const rightA = dofOut[(32 * W + 48) * 4];
  const rightB = dofOut[(32 * W + 49) * 4];
  assert.ok(Math.abs(rightA - rightB) > 150, 'In-focus region from depth layer must remain sharp');
  // Left half (x=16) is out of focus -> checkerboard averaged around ~130
  const leftA = dofOut[(32 * W + 16) * 4];
  const leftB = dofOut[(32 * W + 17) * 4];
  assert.ok(Math.abs(leftA - leftB) < 40, 'Out-of-focus region from depth layer must be blurred');
});

test('Duotone/Tritone (OKLab vs RGB), Lens Flare procedural transparent render, Tilt-Shift & Prism Dispersion', () => {
  const W = 64;
  const H = 64;

  // Duotone/Tritone: midtone stop accuracy + OKLab vs RGB divergence
  const grayRamp = new Uint8ClampedArray(W * H * 4);
  for (let x = 0; x < W; x++) {
    const v = Math.round((x / (W - 1)) * 255);
    for (let y = 0; y < H; y++) {
      const p = (y * W + x) * 4;
      grayRamp[p] = v;
      grayRamp[p + 1] = v;
      grayRamp[p + 2] = v;
      grayRamp[p + 3] = 255;
    }
  }
  const dtOklab = applyCreativeFilterCpu(grayRamp, W, H, {
    ...(createDefaultFilterData('duotone-tritone') as any),
    mode: 'tritone',
    shadowColor: '#000000',
    midtoneColor: '#00ff44',
    highlightColor: '#ffffff',
    midtonePosition: 0.5,
    contrast: 0,
    curveBias: 0,
    interpolation: 'oklab',
    mix: 100,
  });
  const dtRgb = applyCreativeFilterCpu(grayRamp, W, H, {
    ...(createDefaultFilterData('duotone-tritone') as any),
    mode: 'tritone',
    shadowColor: '#000000',
    midtoneColor: '#00ff44',
    highlightColor: '#ffffff',
    midtonePosition: 0.5,
    contrast: 0,
    curveBias: 0,
    interpolation: 'rgb',
    mix: 100,
  });
  // Midtone column x=32 should be strongly green in both
  const midP = (32 * W + 32) * 4;
  assert.ok(dtOklab[midP + 1] > 200 && dtOklab[midP] < 40);
  // Quarter-tone x=16 should differ between perceptual OKLab and linear RGB lerp
  const qP = (32 * W + 16) * 4;
  assert.ok(
    Math.abs(dtOklab[qP + 1] - dtRgb[qP + 1]) > 5 || Math.abs(dtOklab[qP + 2] - dtRgb[qP + 2]) > 3,
    'OKLab interpolation should differ perceptually from naive sRGB lerp'
  );

  // Lens Flare highlight detection + fully transparent canvas generation
  const pt = makePointLight(W, H, 16, 48, 2);
  const brightest = findBrightestDocPoint(pt, W, H, { docWidth: W, docHeight: H });
  assert.ok(Math.abs(brightest.centerX - 16 / W) < 0.05);
  assert.ok(Math.abs(brightest.centerY - 48 / H) < 0.05);

  const emptyCanvas = new Uint8ClampedArray(W * H * 4);
  const flareOnEmpty = applyCreativeFilterCpu(
    emptyCanvas,
    W,
    H,
    {
      ...(createDefaultFilterData('lens-flare') as any),
      centerX: 0.5,
      centerY: 0.5,
      intensity: 140,
      opacity: 100,
    },
    { docWidth: W, docHeight: H }
  );
  const flareCenterP = (32 * W + 32) * 4;
  assert.ok(flareOnEmpty[flareCenterP + 3] > 200, 'Lens Flare must generate procedural pixels on an empty layer');
  assert.ok(
    flareOnEmpty[3] < flareOnEmpty[flareCenterP + 3] * 0.35 && flareOnEmpty[3] < 80,
    `Corners far from flare core should fade cleanly (cornerAlpha=${flareOnEmpty[3]})`
  );

  // Tilt-Shift keeps focal band sharp while blurring edges
  const tsChecker = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      const v = (x + y) % 2 === 0 ? 250 : 10;
      tsChecker[p] = v;
      tsChecker[p + 1] = v;
      tsChecker[p + 2] = v;
      tsChecker[p + 3] = 255;
    }
  }
  const tsOut = applyCreativeFilterCpu(
    tsChecker,
    W,
    H,
    {
      ...(createDefaultFilterData('tilt-shift') as any),
      mode: 'linear',
      angle: 0,
      centerY: 0.5,
      focusWidth: 20,
      transitionSoftness: 15,
      blurRadius: 12,
      saturationBoost: 0,
      contrastBoost: 0,
    },
    { docWidth: W, docHeight: H }
  );
  // Center focal band row y=32 sharp vs top row y=2 blurred
  assert.ok(Math.abs(tsOut[(32 * W + 30) * 4] - tsOut[(32 * W + 31) * 4]) > 150);
  assert.ok(Math.abs(tsOut[(2 * W + 30) * 4] - tsOut[(2 * W + 31) * 4]) < 35);

  // Prism Dispersion shifts R/G/B differently across facets
  const edgeSrc = makeColoredSquare(W, H);
  const prismOut = applyCreativeFilterCpu(
    edgeSrc,
    W,
    H,
    {
      ...(createDefaultFilterData('prism-dispersion') as any),
      mode: 'radial-crystal',
      strength: 55,
      dispersion: 90,
      facetCount: 6,
    },
    { docWidth: W, docHeight: H }
  );
  assert.equal(prismOut.length, edgeSrc.length);
  let colorSpreadFound = false;
  for (let i = 0; i < prismOut.length; i += 4) {
    if (prismOut[i + 3] > 20 && Math.abs(prismOut[i] - prismOut[i + 2]) > 25) {
      colorSpreadFound = true;
      break;
    }
  }
  assert.equal(colorSpreadFound, true);
});

test('Glassmorphism samples and blurs true backdrop pixels behind opaque card and casts clean shadow outside', () => {
  const W = 64;
  const H = 64;
  const cardMask = makeColoredSquare(W, H); // opaque white/colored card from x=[16..48), y=[16..48)
  // Backdrop behind card: bright red left half, bright cyan right half
  const backdrop = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      if (x < W / 2) {
        backdrop[p] = 240;
        backdrop[p + 1] = 40;
        backdrop[p + 2] = 40;
      } else {
        backdrop[p] = 30;
        backdrop[p + 1] = 220;
        backdrop[p + 2] = 245;
      }
      backdrop[p + 3] = 255;
    }
  }

  const glassOut = applyCreativeFilterCpu(
    cardMask,
    W,
    H,
    {
      ...(createDefaultFilterData('glassmorphism') as any),
      blurRadius: 10,
      refraction: 30,
      tintColor: '#ffffff',
      tintOpacity: 15,
      rimIntensity: 60,
      shadowEnabled: true,
      shadowOpacity: 40,
      shadowBlur: 8,
      shadowOffsetY: 4,
    },
    { docWidth: W, docHeight: H },
    { backdropRgba: backdrop }
  );

  // Inside left side of glass card (x=22, y=32) should show warm reddish backdrop tint
  const leftCardP = (32 * W + 22) * 4;
  assert.ok(glassOut[leftCardP] > glassOut[leftCardP + 2] + 40, 'Left glass region must sample red backdrop');

  // Inside right side of glass card (x=42, y=32) should show cool cyan backdrop tint
  const rightCardP = (32 * W + 42) * 4;
  assert.ok(glassOut[rightCardP + 2] > glassOut[rightCardP] + 40, 'Right glass region must sample cyan backdrop');

  // Below card (x=32, y=50) should show drop shadow alpha > 0, black RGB
  const shadowP = (50 * W + 32) * 4;
  assert.ok(glassOut[shadowP + 3] > 5, 'Glassmorphism shadow should extend below card');
  assert.equal(glassOut[shadowP], 0);
  // Top-left corner (0,0) far away must stay transparent
  assert.equal(glassOut[3], 0);

  // Over an empty transparent backdrop, card must remain luminous frosted translucent (never dark black/charcoal)
  const emptyGlassOut = applyCreativeFilterCpu(
    cardMask,
    W,
    H,
    createDefaultFilterData('glassmorphism'),
    { docWidth: W, docHeight: H }
  );
  const centerP = (32 * W + 32) * 4;
  assert.ok(emptyGlassOut[centerP] > 180 && emptyGlassOut[centerP + 2] > 200, 'Empty backdrop glass must stay bright frosted tint');
  assert.ok(emptyGlassOut[centerP + 3] > 50 && emptyGlassOut[centerP + 3] < 160, 'Empty backdrop glass must remain semi-translucent');
});

test('4K (3840x2160) Stage 1.5 CPU creative filter throughput benchmark completes cleanly', () => {
  const W = 3840;
  const H = 2160;
  const src = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < src.length; i += 4) {
    src[i] = 140;
    src[i + 1] = 175;
    src[i + 2] = 210;
    src[i + 3] = 255;
  }
  const coord = { docWidth: W, docHeight: H };

  const t0 = performance.now();
  const dtOut = applyProfessionalFilterCpu(src, W, H, createDefaultFilterData('duotone-tritone'), coord);
  const dtMs = performance.now() - t0;

  const t1 = performance.now();
  const vigOut = applyProfessionalFilterCpu(src, W, H, createDefaultFilterData('vignette'), coord);
  const vigMs = performance.now() - t1;

  const t2 = performance.now();
  const noiseOut = applyProfessionalFilterCpu(src, W, H, createDefaultFilterData('add-noise'), coord);
  const noiseMs = performance.now() - t2;

  const t3 = performance.now();
  const caOut = applyProfessionalFilterCpu(src, W, H, createDefaultFilterData('chromatic-aberration'), coord);
  const caMs = performance.now() - t3;

  const t4 = performance.now();
  const bokehOut = applyProfessionalFilterCpu(
    src,
    W,
    H,
    { ...(createDefaultFilterData('bokeh-blur') as any), radius: 18, quality: 'fast' },
    coord
  );
  const bokehMs = performance.now() - t4;

  assert.equal(dtOut.length, src.length);
  assert.equal(vigOut.length, src.length);
  assert.equal(noiseOut.length, src.length);
  assert.equal(caOut.length, src.length);
  assert.equal(bokehOut.length, src.length);

  console.log(
    `[4K Stage 1.5 CPU Benchmark] DuotoneLUT: ${dtMs.toFixed(1)}ms | Vignette: ${vigMs.toFixed(
      1
    )}ms | AddNoise: ${noiseMs.toFixed(1)}ms | ChromaticAb: ${caMs.toFixed(
      1
    )}ms | Bokeh(r=18,fast): ${bokehMs.toFixed(1)}ms`
  );
});

test('Vidrio preserves a custom map, clamps malformed settings and repeats across export bands', () => {
  const texture = { width: 3, height: 2, pixels: btoa('\x00\x80\xff\x20\xe0\x80') };
  const glass = normalizeFilterData({ type: 'glass', texture, distortion: 42, smoothness: 0, angle: 12, twist: 45 });
  assert.ok(glass?.type === 'glass');
  assert.deepEqual(glass.texture, texture);
  assert.equal(glass.distortion, 20);
  const invalid = normalizeFilterData({ ...glass, texture: { ...texture, pixels: '!!!' } });
  assert.ok(invalid?.type === 'glass' && invalid.texture === null);
  const w = 200, h = 256;
  const src = makeOpaqueGradient(w, h);
  const render = (data: typeof glass) => applyCreativeFilterCpu(src, w, h, data);
  assert.deepEqual(render({ ...glass, distortion: 0 }), src);
  const full = render(glass);
  assert.notDeepEqual(full, src);
  assert.notDeepEqual(render({ ...glass, invert: !glass.invert }), full);
  const band = applyCreativeFilterCpu(src.slice(16 * w * 4, 240 * w * 4), w, 224, glass, {
    docWidth: w, docHeight: h, offsetY: 16,
  });
  assert.deepEqual(band.slice(80 * w * 4, 144 * w * 4), full.slice(96 * w * 4, 160 * w * 4));
});
