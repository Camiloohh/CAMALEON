import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCurveLut,
  buildBrightnessContrastLut,
  buildLevelsLut,
  buildPosterizeLut,
  normalizeGradientStops,
  rgbToHsl,
  hslToRgb,
  computeHistogram,
  hexToRgb,
  applyAdjustmentLayer,
} from './adjustmentEngine';
import { createCurveLookupTable } from './filters';
import {
  createDefaultAdjustmentData,
  DEFAULT_INVERT,
  DEFAULT_COLOR_BALANCE,
  DEFAULT_THRESHOLD,
  DEFAULT_BLACK_WHITE,
  DEFAULT_PHOTO_FILTER,
  DEFAULT_HUE_SATURATION,
} from '../types/adjustments';

function createMockImageData(width: number, height: number, fillR = 128, fillG = 128, fillB = 128, fillA = 255): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fillR;
    data[i + 1] = fillG;
    data[i + 2] = fillB;
    data[i + 3] = fillA;
  }
  return {
    width,
    height,
    data,
    colorSpace: 'srgb',
  } as ImageData;
}

test('buildCurveLut produces exact 256-entry identity LUT with linear diagonal points', () => {
  const lut = buildCurveLut([
    { x: 0, y: 0 },
    { x: 255, y: 255 },
  ]);
  for (let i = 0; i < 256; i++) {
    assert.equal(lut[i], i, `Expected lut[${i}] === ${i}, got ${lut[i]}`);
  }
});

test('buildCurveLut produces exact inverted diagonal and collinear 3-point identity', () => {
  const inverted = buildCurveLut([
    { x: 0, y: 255 },
    { x: 255, y: 0 },
  ]);
  for (let i = 0; i < 256; i++) {
    assert.equal(inverted[i], 255 - i);
  }

  const collinear = buildCurveLut([
    { x: 0, y: 0 },
    { x: 128, y: 128 },
    { x: 255, y: 255 },
  ]);
  for (let i = 0; i < 256; i++) {
    assert.equal(collinear[i], i);
  }
});

test('buildCurveLut PCHIP S-curve is monotonic without overshoot and matches createCurveLookupTable', () => {
  const sCurve = [
    { x: 0, y: 0 },
    { x: 64, y: 48 },
    { x: 192, y: 208 },
    { x: 255, y: 255 },
  ];
  const lut = buildCurveLut(sCurve);
  const filterLut = createCurveLookupTable(sCurve);

  assert.equal(lut[0], 0);
  assert.equal(lut[64], 48);
  assert.equal(lut[192], 208);
  assert.equal(lut[255], 255);
  assert.deepEqual(lut, filterLut);

  for (let i = 1; i < 256; i++) {
    assert.ok(lut[i] >= lut[i - 1], `Expected monotonic increase at ${i}`);
  }
});

test('neutral adjustment defaults preserve multi-color pixels identically', () => {
  const neutralTypes = [
    'brightness-contrast',
    'levels',
    'curves',
    'hue-saturation',
    'color-balance',
  ] as const;

  const sampleColors: Array<[number, number, number, number]> = [
    [0, 0, 0, 255],
    [255, 255, 255, 255],
    [215, 70, 40, 255],
    [35, 165, 110, 200],
    [60, 95, 230, 128],
    [128, 128, 128, 255],
  ];

  for (const adjType of neutralTypes) {
    const img = createMockImageData(sampleColors.length, 1);
    sampleColors.forEach(([r, g, b, a], idx) => {
      img.data[idx * 4] = r;
      img.data[idx * 4 + 1] = g;
      img.data[idx * 4 + 2] = b;
      img.data[idx * 4 + 3] = a;
    });
    const before = new Uint8ClampedArray(img.data);
    applyAdjustmentLayer(img, createDefaultAdjustmentData(adjType));
    assert.deepEqual(img.data, before, `Neutral default for ${adjType} altered pixels`);
  }
});

test('buildBrightnessContrastLut increases brightness when positive', () => {
  const lutNeutral = buildBrightnessContrastLut({
    type: 'brightness-contrast',
    brightness: 0,
    contrast: 0,
  });
  assert.equal(lutNeutral[128], 128);

  const lutBright = buildBrightnessContrastLut({
    type: 'brightness-contrast',
    brightness: 25,
    contrast: 0,
  });
  assert.ok(lutBright[128] > 128);

  const lutDark = buildBrightnessContrastLut({
    type: 'brightness-contrast',
    brightness: -25,
    contrast: 0,
  });
  assert.ok(lutDark[128] < 128);
});

test('buildLevelsLut clips blacks and whites according to input endpoints', () => {
  const lut = buildLevelsLut({
    type: 'levels',
    inBlack: 50,
    inWhite: 200,
    gamma: 1.0,
    outBlack: 0,
    outWhite: 255,
  });
  assert.equal(lut[0], 0);
  assert.equal(lut[40], 0); // below inBlack is clipped to 0
  assert.equal(lut[220], 255); // above inWhite is clipped to 255
});

test('buildPosterizeLut creates discrete steps', () => {
  const lut = buildPosterizeLut({
    type: 'posterize',
    levels: 2,
  });
  assert.equal(lut[0], 0);
  assert.equal(lut[255], 255);
  // For 2 levels, values should only be 0 or 255
  for (let i = 0; i < 256; i++) {
    assert.ok(lut[i] === 0 || lut[i] === 255);
  }
});

test('applyAdjustmentLayer Hue/Saturation handles specific range lightness and colorize mode', () => {
  // Specific green lightness adjustment with master neutral
  const greenImg = createMockImageData(1, 1, 20, 180, 20, 255);
  const hsGreen = JSON.parse(JSON.stringify(DEFAULT_HUE_SATURATION));
  hsGreen.ranges.greens.lightness = 40;
  applyAdjustmentLayer(greenImg, hsGreen);
  assert.ok(greenImg.data[1] > 180, 'Expected green channel lightness to increase');

  // Colorize mode tints grayscale according to colorizeHue
  const grayImg = createMockImageData(1, 1, 128, 128, 128, 255);
  applyAdjustmentLayer(grayImg, {
    ...JSON.parse(JSON.stringify(DEFAULT_HUE_SATURATION)),
    colorize: true,
    colorizeHue: 0,
    colorizeSaturation: 80,
    colorizeLightness: 0,
  });
  assert.ok(grayImg.data[0] > grayImg.data[1]);
  assert.ok(grayImg.data[0] > grayImg.data[2]);
});

test('normalizeGradientStops flips positions when reverse is true, sorts ascending, and preserves opacity', () => {
  const stops = normalizeGradientStops(
    [
      { id: '1', color: '#ffffff', position: 0, opacity: 0 },
      { id: '2', color: '#ff0000', position: 20, opacity: 0.5 },
      { id: '3', color: '#000000', position: 100, opacity: 0.8 },
    ],
    true
  );

  assert.equal(stops.length, 3);
  assert.equal(stops[0].position, 0);
  assert.equal(stops[0].color, '#000000');
  assert.equal(stops[0].opacity, 0.8);
  assert.equal(stops[1].position, 80);
  assert.equal(stops[1].color, '#ff0000');
  assert.equal(stops[1].opacity, 0.5);
  assert.equal(stops[2].position, 100);
  assert.equal(stops[2].color, '#ffffff');
  assert.equal(stops[2].opacity, 0);
});

test('rgbToHsl and hslToRgb roundtrip conversion works for pure colors', () => {
  const [hR, sR, lR] = rgbToHsl(255, 0, 0);
  assert.equal(Math.round(hR), 0);
  assert.equal(Math.round(sR * 100), 100);
  assert.equal(Math.round(lR * 100), 50);

  const [backR, backG, backB] = hslToRgb(hR, sR, lR);
  assert.equal(backR, 255);
  assert.equal(backG, 0);
  assert.equal(backB, 0);
});

test('hexToRgb parses standard hex colors correctly', () => {
  assert.deepEqual(hexToRgb('#ff0000'), [255, 0, 0]);
  assert.deepEqual(hexToRgb('#00ff00'), [0, 255, 0]);
  assert.deepEqual(hexToRgb('#0000ff'), [0, 0, 255]);
  assert.deepEqual(hexToRgb('#ffffff'), [255, 255, 255]);
});

test('computeHistogram returns non-zero bins for sample image', () => {
  const img = createMockImageData(10, 10, 200, 100, 50, 255);
  const hist = computeHistogram(img);
  assert.equal(hist.red[200], 100);
  assert.equal(hist.green[100], 100);
  assert.equal(hist.blue[50], 100);
});

test('applyAdjustmentLayer Invert flips colors to negative', () => {
  const img = createMockImageData(2, 2, 255, 100, 0, 255);
  applyAdjustmentLayer(img, DEFAULT_INVERT);
  assert.equal(img.data[0], 0); // 255 -> 0
  assert.equal(img.data[1], 155); // 100 -> 155
  assert.equal(img.data[2], 255); // 0 -> 255
});

test('applyAdjustmentLayer Threshold binarizes image into pure black or white', () => {
  const img = createMockImageData(2, 2, 100, 100, 100, 255);
  applyAdjustmentLayer(img, { ...DEFAULT_THRESHOLD, threshold: 128 });
  assert.equal(img.data[0], 0);
  assert.equal(img.data[1], 0);
  assert.equal(img.data[2], 0);

  const imgBright = createMockImageData(2, 2, 200, 200, 200, 255);
  applyAdjustmentLayer(imgBright, { ...DEFAULT_THRESHOLD, threshold: 128 });
  assert.equal(imgBright.data[0], 255);
  assert.equal(imgBright.data[1], 255);
  assert.equal(imgBright.data[2], 255);
});

test('applyAdjustmentLayer Black & White converts color into neutral monochrome', () => {
  const img = createMockImageData(2, 2, 200, 50, 120, 255);
  applyAdjustmentLayer(img, DEFAULT_BLACK_WHITE);
  // Monochrome means R == G == B
  assert.equal(img.data[0], img.data[1]);
  assert.equal(img.data[1], img.data[2]);
});

test('applyAdjustmentLayer Photo Filter alters RGB channels', () => {
  const img = createMockImageData(2, 2, 150, 150, 150, 255);
  applyAdjustmentLayer(img, {
    ...DEFAULT_PHOTO_FILTER,
    color: '#ff0000',
    density: 50,
    preserveLuminosity: false,
  });
  // Filter is red, so R should increase relative to G and B
  assert.ok(img.data[0] > img.data[1]);
  assert.ok(img.data[0] > img.data[2]);
});

// ImageMagick 7.1.1-43 Q16 reference samples, with no intermediate 8-bit rounding.
// A minus sign on the CLI selects the forward curve, a plus sign its inverse.
test('brightness and contrast agree with normalized ImageMagick sigmoid samples', () => {
  const samples = [0, 16, 32, 64, 100, 128, 160, 192, 224, 240, 255];
  for (const [brightness, contrast, reference] of [
    [100, 0, [0, 33, 65, 123, 173, 202, 225, 240, 249, 253, 255]], // -sigmoidal-contrast 4x0%
    [-100, 0, [0, 8, 16, 31, 51, 67, 89, 117, 159, 193, 255]],
    [0, 100, [0, 6, 14, 38, 83, 128, 179, 218, 242, 250, 255]], // -sigmoidal-contrast 6x50%
    [0, -100, [0, 36, 57, 86, 111, 128, 147, 170, 199, 221, 255]],
    [100, -100, [0, 58, 87, 125, 156, 177, 200, 220, 239, 247, 255]],
  ] as const) {
    const lut = buildBrightnessContrastLut({ type: 'brightness-contrast', brightness, contrast });
    assert.deepEqual(samples.map(i => lut[i]), [...reference]);
  }
});

test('tone curves keep endpoints, ordering and color at the extremes, with legacy opt-in', () => {
  for (const brightness of [-100, -1, 0, 1, 100]) {
    for (const contrast of [-100, -1, 0, 1, 100]) {
      const lut = buildBrightnessContrastLut({ type: 'brightness-contrast', brightness, contrast });
      assert.equal(lut[0], 0);
      assert.equal(lut[255], 255);
      assert.ok(lut.every((v, i) => i === 0 || v >= lut[i - 1]));
      assert.ok(lut[32] < lut[128] && lut[128] < lut[224]);
    }
  }
  const img = createMockImageData(1, 1, 32, 128, 224, 127);
  const adj = { type: 'brightness-contrast', brightness: 0, contrast: -100 } as const;
  applyAdjustmentLayer(img, adj);
  assert.deepEqual([...img.data], [57, 128, 199, 127]);
  applyAdjustmentLayer(img, { ...adj, useLegacy: true });
  assert.deepEqual([...img.data], [128, 128, 128, 127]);
});

test('saturation preserves neutral grays and ranges refer to the original hue', () => {
  const hs = structuredClone(DEFAULT_HUE_SATURATION);
  hs.ranges.master.saturation = 100;
  hs.ranges.reds.lightness = 50;
  for (let i = 0; i < 256; i++) {
    const gray = createMockImageData(1, 1, i, i, i);
    applyAdjustmentLayer(gray, hs);
    assert.deepEqual([...gray.data], [i, i, i, 255]);
  }
  hs.ranges.master = { hue: 120, saturation: 0, lightness: 0 };
  hs.ranges.reds = { hue: 0, saturation: -100, lightness: 0 };
  const red = createMockImageData(1, 1, 200, 40, 40);
  applyAdjustmentLayer(red, hs);
  assert.deepEqual([...red.data], [120, 120, 120, 255]);
});

test('preserve luminosity handles clipped channels and filters that remove all light', () => {
  const balance = structuredClone(DEFAULT_COLOR_BALANCE);
  balance.highlights = { cyanRed: 100, magentaGreen: -100, yellowBlue: -100 };
  for (const adj of [balance, ...['#ff0000', '#000000'].map(color => ({
    ...DEFAULT_PHOTO_FILTER, density: 100, color, preserveLuminosity: true,
  }))]) {
    for (const [r, g, b] of [[255, 255, 255], [240, 200, 190], [0, 220, 0], [0, 0, 0]]) {
      const img = createMockImageData(1, 1, r, g, b, 128);
      applyAdjustmentLayer(img, adj);
      const [rr, gg, bb, alpha] = img.data;
      assert.ok(Math.abs(0.299 * (rr - r) + 0.587 * (gg - g) + 0.114 * (bb - b)) <= 0.501);
      assert.equal(alpha, 128);
    }
  }
});

test('threshold includes an exact gray at all 255 cutoffs', () => {
  for (let threshold = 1; threshold <= 255; threshold++) {
    const img = createMockImageData(2, 1, threshold, threshold, threshold);
    img.data.fill(threshold - 1, 0, 3);
    applyAdjustmentLayer(img, { type: 'threshold', threshold });
    assert.deepEqual([...img.data], [0, 0, 0, 255, 255, 255, 255, 255]);
  }
});
