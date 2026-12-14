import test from 'node:test';
import assert from 'node:assert/strict';
import { hexToRgba, rgbaToHex, matchesWithTolerance } from './color';

test('hexToRgba parses standard and short hex colors', () => {
  const c1 = hexToRgba('#ff0000');
  assert.equal(c1.r, 255);
  assert.equal(c1.g, 0);
  assert.equal(c1.b, 0);

  const c2 = hexToRgba('#0f0');
  assert.equal(c2.r, 0);
  assert.equal(c2.g, 255);
  assert.equal(c2.b, 0);
});

test('rgbaToHex produces valid hex string', () => {
  assert.equal(rgbaToHex(255, 0, 128), '#ff0080');
  assert.equal(rgbaToHex(0, 0, 0), '#000000');
});

test('colorDistance and tolerance matching', () => {
  const white = { r: 255, g: 255, b: 255, a: 255 };
  const offWhite = { r: 250, g: 250, b: 250, a: 255 };
  const black = { r: 0, g: 0, b: 0, a: 255 };

  assert.ok(matchesWithTolerance(white, offWhite, 5));
  assert.ok(!matchesWithTolerance(white, black, 10));
});
