import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_DOC } from '../constants/initialProject';
import { createInitialHistoryState, historyReducer, selectCurrentHistorySnapshot } from '../state/historyMachine';
import type { Layer } from '../types/editor';
import { buildGradientCssPreview, createDefaultGradientData, evaluateGradientShapeAtPoint } from './gradientEngine';
import {
  gradientAspectAt, gradientEnd, gradientHex, gradientStarHandle, gradientStarRatioAt,
  gradientTrackPosition, gradientVector, rotateGradient,
} from './gradientEditing';

test('gradient-only changes mark a saved document dirty and undo/redo keep independent stops', () => {
  const gradientData = createDefaultGradientData();
  const layer: Layer = {
    id: 'g', name: 'Gradient', type: 'gradient', visible: true, locked: false,
    opacity: 1, blendMode: 'normal', x: 0, y: 0, gradientData,
  };
  const original = createInitialHistoryState(INITIAL_DOC, [layer]);
  const push = { type: 'PUSH' as const, actionName: 'Editar', doc: INITIAL_DOC, layers: [layer] };
  assert.equal(historyReducer(original, push), original);
  gradientData.colorStops[0].color = '#112233';
  const color = historyReducer(original, push);
  assert.equal(color.hasUnsavedChanges, true);
  assert.equal(color.index, 1);
  gradientData.opacityStops[0].opacity = 31;
  const alpha = historyReducer(color, push);
  gradientData.endY += 15;
  const moved = historyReducer(alpha, push);
  assert.equal(moved.index, 3);
  assert.notEqual(original.stack[0].layers[0].gradientData?.colorStops[0].color, '#112233');
  assert.equal(color.stack[1].layers[0].gradientData?.opacityStops[0].opacity, 100);
  const undo = historyReducer(moved, { type: 'UNDO' });
  assert.equal(selectCurrentHistorySnapshot(undo)?.layers[0].gradientData?.endY, gradientData.endY - 15);
  const redo = historyReducer(undo, { type: 'REDO' });
  assert.deepEqual(selectCurrentHistorySnapshot(redo)?.layers[0].gradientData, gradientData);
});

test('scaled handles invert document coordinates and retain the correct radius on rotation', () => {
  for (const scale of [10, 50, 100, 275, 500]) {
    const data = gradientVector({ ...createDefaultGradientData(), scale }, 30, -20, 330, 280);
    assert.equal(data.angle, 45);
    assert.deepEqual(gradientEnd(data), { x: 330, y: 280 });
    const rotated = rotateGradient(data, 90);
    const end = gradientEnd(rotated);
    assert.ok(Math.abs(end.x - 30) < 1e-6);
    assert.ok(Math.abs(end.y + 20 - Math.hypot(300, 300)) < 1e-6);
    assert.equal(gradientAspectAt(data, -120, 130), 0.5);
  }
});

test('star handle follows the real inner edge for rotated and stretched stars', () => {
  for (const angle of [0, -45, 130]) {
    const star = rotateGradient({ ...createDefaultGradientData(), shape: 'star',
      starInnerRatio: 0.39, aspectRatio: 1.7, scale: 48, clipToShape: true }, angle);
    const { x, y } = gradientStarHandle(star);
    assert.equal(gradientStarRatioAt(star, x, y), 0.39);
    assert.ok(Math.abs(evaluateGradientShapeAtPoint(x, y, star).shapeMaskAlpha - 0.5) < 1e-5);
  }
});

test('reversed stop positions map back to the same screen location', () => {
  assert.equal(gradientTrackPosition(18, true), 82);
  assert.equal(gradientTrackPosition(18, false), 18);
  assert.equal(gradientTrackPosition(gradientTrackPosition(18, true), true), 18);
});

test('gradient hex fields normalize complete RGB codes and reject invalid text', () => {
  assert.equal(gradientHex('  #Fa0 '), '#ffaa00');
  assert.equal(gradientHex('bbAA00'), '#bbaa00');
  for (const text of ['', '#', '#abcd', 'not rgb', '12zz90', '##ABC']) assert.equal(gradientHex(text), null);
});

test('even small swatches keep every hard band and the exact transition positions', () => {
  const css = buildGradientCssPreview({
    ...createDefaultGradientData(), mode: 'bands', bandCount: 64, bandHardness: 100,
  }, 16);
  assert.equal(css.match(/rgba\(/g)?.length, 128);
  assert.equal(css.match(/ 50\.000%/g)?.length, 2);
});
