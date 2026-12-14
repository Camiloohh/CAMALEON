import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLayerStyleAngleOffset,
  computeLayerStyleMaxExtentPx,
  createDefaultLayerStyles,
  hasActiveLayerStyles,
  hasAnyLayerStyleConfigured,
  normalizeLayerStyles,
  serializeLayerStyles,
} from './layerStyles';

test('normalizeLayerStyles clamps out-of-range values and preserves valid blend modes/positions', () => {
  const norm = normalizeLayerStyles({
    enabled: true,
    dropShadow: {
      enabled: true,
      color: '#abc',
      opacity: 150,
      blendMode: 'multiply',
      angle: 120,
      distance: 400,
      spread: -20,
      size: 25,
    },
    stroke: {
      enabled: true,
      size: 0,
      position: 'inside',
      color: '#ff00aa',
      opacity: 80,
      blendMode: 'screen',
    },
  } as any);

  assert.equal(norm.dropShadow.color, '#aabbcc');
  assert.equal(norm.dropShadow.opacity, 100);
  assert.equal(norm.dropShadow.distance, 200);
  assert.equal(norm.dropShadow.spread, 0);
  assert.equal(norm.stroke.size, 1);
  assert.equal(norm.stroke.position, 'inside');
  assert.equal(hasAnyLayerStyleConfigured(norm), true);
  assert.equal(hasActiveLayerStyles(norm), true);

  norm.enabled = false;
  assert.equal(hasAnyLayerStyleConfigured(norm), true);
  assert.equal(hasActiveLayerStyles(norm), false);
});

test('serializeLayerStyles changes deterministically with parameter changes', () => {
  const s1 = createDefaultLayerStyles();
  assert.equal(serializeLayerStyles(s1), 'none');
  s1.dropShadow.enabled = true;
  const sig1 = serializeLayerStyles(s1);
  s1.dropShadow.distance = 25;
  const sig2 = serializeLayerStyles(s1);
  assert.notEqual(sig1, 'none');
  assert.notEqual(sig1, sig2);
});

test('computeLayerStyleAngleOffset and max extent match Photoshop shadow direction', () => {
  const off120 = computeLayerStyleAngleOffset(120, 10);
  // Light at 120° (top-left) throws shadow right (+X) and down (+Y)
  assert.ok(off120.dx > 4.9 && off120.dx < 5.1);
  assert.ok(off120.dy > 8.6 && off120.dy < 8.7);

  const s = createDefaultLayerStyles();
  assert.equal(computeLayerStyleMaxExtentPx(s), 0);
  s.dropShadow.enabled = true;
  s.dropShadow.distance = 20;
  s.dropShadow.size = 10;
  assert.equal(computeLayerStyleMaxExtentPx(s), 20 + 18 + 4);

  s.dropShadow.enabled = false;
  s.stroke.enabled = true;
  s.stroke.size = 10;
  s.stroke.position = 'inside';
  assert.equal(computeLayerStyleMaxExtentPx(s), 3);
  s.stroke.position = 'outside';
  assert.equal(computeLayerStyleMaxExtentPx(s), 13);
});
