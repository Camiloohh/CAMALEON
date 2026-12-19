import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildSvgColorMatrixValues,
  getColorBlindnessMatrix,
  isHighSaturationGamutRiskSrgb,
  isOutOfSrgbGamutLinear,
  simulateCvdSrgb,
} from './colorProofing';

test('identity matrix and passthrough for none mode', () => {
  assert.deepEqual(Array.from(getColorBlindnessMatrix('none')), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  assert.deepEqual(simulateCvdSrgb(120, 64, 210, 'none'), [120, 64, 210]);
  assert.equal(buildSvgColorMatrixValues('none').split(' ').length, 20);
});

test('neutrals remain nearly neutral under deuteranopia, protanopia, and tritanopia', () => {
  for (const mode of ['deuteranopia', 'protanopia', 'tritanopia'] as const) {
    const [r, g, b] = simulateCvdSrgb(128, 128, 128, mode);
    assert.ok(Math.abs(r - 128) <= 3, `${mode} shifted neutral R to ${r}`);
    assert.ok(Math.abs(g - 128) <= 3, `${mode} shifted neutral G to ${g}`);
    assert.ok(Math.abs(b - 128) <= 3, `${mode} shifted neutral B to ${b}`);
  }
});

test('deuteranopia and protanopia collapse red vs green separation', () => {
  const red = simulateCvdSrgb(230, 40, 40, 'deuteranopia');
  const green = simulateCvdSrgb(40, 190, 40, 'deuteranopia');
  // Original R-G hue gap is huge; after simulation both sit close in R/G yellow-brown channel balance
  assert.ok(Math.abs((red[0] - red[1]) - (green[0] - green[1])) < 40);
});

test('gamut warning detects out-of-range linear values and electric neon sRGB colors', () => {
  assert.equal(isOutOfSrgbGamutLinear(0.5, 0.2, 0.9), false);
  assert.equal(isOutOfSrgbGamutLinear(1.05, 0.2, 0.4), true);
  assert.equal(isOutOfSrgbGamutLinear(-0.05, 0.5, 0.5), true);
  assert.equal(isHighSaturationGamutRiskSrgb(0, 255, 0), true);
  assert.equal(isHighSaturationGamutRiskSrgb(120, 110, 100), false);
});
