import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampSliderValue,
  computeSliderPercent,
  computeThumbCenterOffsetPx,
  formatSliderTooltipValue,
  getStepDecimals,
} from './sliderUtils';

test('clampSliderValue bounds values cleanly including inverted ranges', () => {
  assert.equal(clampSliderValue(48, 0, 100), 48);
  assert.equal(clampSliderValue(-10, 0, 100), 0);
  assert.equal(clampSliderValue(250, 0, 100), 100);
  assert.equal(clampSliderValue(Number.NaN, 10, 50), 10);
});

test('computeSliderPercent handles normal, negative, and zero-span ranges', () => {
  assert.equal(computeSliderPercent(48, 0, 100), 48);
  assert.equal(computeSliderPercent(0, -100, 100), 50);
  assert.equal(computeSliderPercent(10, 10, 10), 0);
  assert.equal(computeSliderPercent(500, 0, 200), 100);
});

test('computeThumbCenterOffsetPx keeps bubble dead-center over circular thumb at 0%, 50%, 100%', () => {
  assert.equal(computeThumbCenterOffsetPx(0, 14), 7);
  assert.equal(computeThumbCenterOffsetPx(50, 14), 0);
  assert.equal(computeThumbCenterOffsetPx(100, 14), -7);
});

test('getStepDecimals detects decimal precision cleanly', () => {
  assert.equal(getStepDecimals(1), 0);
  assert.equal(getStepDecimals(5), 0);
  assert.equal(getStepDecimals(0.1), 1);
  assert.equal(getStepDecimals(0.05), 2);
});

test('formatSliderTooltipValue formats integers, decimals, units, and custom formatters', () => {
  assert.equal(formatSliderTooltipValue(48), '48');
  assert.equal(formatSliderTooltipValue(75, { unit: '%' }), '75%');
  assert.equal(formatSliderTooltipValue(15, { unit: '°' }), '15°');
  assert.equal(formatSliderTooltipValue(24, { unit: 'px' }), '24 px');
  assert.equal(formatSliderTooltipValue(1.5, { step: 0.1, unit: 'px' }), '1.5 px');
  assert.equal(formatSliderTooltipValue(1.0, { step: 0.1 }), '1');
  assert.equal(
    formatSliderTooltipValue(3, { formatValue: v => `Nivel ${v}` }),
    'Nivel 3'
  );
});
