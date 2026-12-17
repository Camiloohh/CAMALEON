import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampNumberBounds,
  computeSteppedNumber,
  countStepDecimals,
  formatSteppedValueString,
  roundToStepPrecision,
} from './numberStepperUtils.ts';

describe('numberStepperUtils', () => {
  it('counts decimal places for integer, fractional, and scientific steps', () => {
    assert.equal(countStepDecimals(1), 0);
    assert.equal(countStepDecimals('0.05'), 2);
    assert.equal(countStepDecimals(0.1), 1);
    assert.equal(countStepDecimals(1e-3), 3);
    assert.equal(countStepDecimals('any'), 0);
  });

  it('rounds fractional steps cleanly without IEEE-754 artifacts', () => {
    assert.equal(roundToStepPrecision(0.1 + 0.2, 0.1), 0.3);
    assert.equal(roundToStepPrecision(1.25 + 0.05, 0.05), 1.3);
  });

  it('computes stepped values with bounds clamping and fallback', () => {
    assert.equal(computeSteppedNumber(5, 1, { min: 0, max: 10 }), 6);
    assert.equal(computeSteppedNumber(5, -1, { min: 0, max: 10 }), 4);
    assert.equal(computeSteppedNumber(10, 1, { min: 0, max: 10 }), 10);
    assert.equal(computeSteppedNumber(0, -1, { min: 0, max: 10 }), 0);
    assert.equal(computeSteppedNumber('1.2', 1, { min: 0.6, max: 3, step: 0.05 }), 1.25);
    assert.equal(computeSteppedNumber('', 1, { min: 10, max: 100 }), 11);
    assert.equal(clampNumberBounds(150, 0, 100), 100);
  });

  it('formats zero without negative sign', () => {
    assert.equal(formatSteppedValueString(-0, 1), '0');
    assert.equal(formatSteppedValueString(1.25, 0.05), '1.25');
  });
});
