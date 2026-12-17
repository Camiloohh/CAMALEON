import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEditorUiSnapshot,
  getEditorZoom,
  publishHistogram,
  publishLiveViewport,
  publishRotateHudAngle,
  requestExternalZoom,
  resetEditorUiStoreForTests,
  setSliderAdjusting,
  subscribeEditorUi,
} from './editorUiStore';

test('editorUiStore notifies subscribers on viewport changes and skips no-op updates', () => {
  resetEditorUiStoreForTests();
  let notifications = 0;
  const unsub = subscribeEditorUi(() => {
    notifications += 1;
  });

  publishLiveViewport({
    pan: { x: 120, y: 80 },
    zoom: 1.5,
    viewRotation: 15,
    viewFlipH: true,
    viewFlipV: true,
    isGestureActive: true,
  });
  assert.equal(notifications, 1);
  assert.deepEqual(getEditorUiSnapshot().viewport.pan, { x: 120, y: 80 });
  assert.equal(getEditorUiSnapshot().viewport.zoom, 1.5);
  assert.equal(getEditorUiSnapshot().viewport.viewRotation, 15);
  assert.equal(getEditorUiSnapshot().viewport.viewFlipH, true);
  assert.equal(getEditorUiSnapshot().viewport.viewFlipV, true);
  assert.equal(getEditorUiSnapshot().viewport.isGestureActive, true);

  // Identical payload should not trigger re-notification
  publishLiveViewport({
    pan: { x: 120, y: 80 },
    zoom: 1.5,
    viewRotation: 15,
    viewFlipH: true,
    viewFlipV: true,
    isGestureActive: true,
  });
  assert.equal(notifications, 1);

  publishRotateHudAngle(45);
  assert.equal(notifications, 2);
  assert.equal(getEditorUiSnapshot().viewport.rotateHudAngle, 45);

  publishRotateHudAngle(null);
  assert.equal(notifications, 3);
  assert.equal(getEditorUiSnapshot().viewport.rotateHudAngle, null);

  unsub();
});

test('editorUiStore tracks settledZoom, externalZoomCommand, histogram, and slider drag state', () => {
  resetEditorUiStoreForTests();
  assert.equal(getEditorZoom(), 0.75);
  assert.equal(getEditorUiSnapshot().settledZoom, 0.75);

  // Interactive gesture updates live viewport zoom without changing settledZoom until settled
  publishLiveViewport({
    pan: { x: 20, y: 30 },
    zoom: 1.8,
    viewRotation: 0,
    viewFlipH: false,
    isGestureActive: true,
  });
  assert.equal(getEditorUiSnapshot().viewport.zoom, 1.8);
  assert.equal(getEditorUiSnapshot().settledZoom, 0.75);

  // Settled frame commits settledZoom
  publishLiveViewport({
    pan: { x: 20, y: 30 },
    zoom: 1.8,
    viewRotation: 0,
    viewFlipH: false,
    isGestureActive: false,
  });
  assert.equal(getEditorUiSnapshot().settledZoom, 1.8);

  // External zoom command clamps range and increments seq
  const applied = requestExternalZoom(25);
  assert.equal(applied, 10);
  assert.equal(getEditorUiSnapshot().viewport.zoom, 10);
  assert.equal(getEditorUiSnapshot().settledZoom, 10);
  assert.equal(getEditorUiSnapshot().externalZoomCommand.seq, 1);
  assert.equal(getEditorUiSnapshot().externalZoomCommand.zoom, 10);

  // Histogram and slider adjusting notifications skip no-ops
  let histCalls = 0;
  const unsub = subscribeEditorUi(() => {
    histCalls += 1;
  });
  const snapHist = {
    composite: [1, 2],
    red: [1, 2],
    green: [1, 2],
    blue: [1, 2],
    maxCount: 2,
  };
  publishHistogram(snapHist);
  publishHistogram(snapHist);
  assert.equal(histCalls, 1);
  assert.equal(getEditorUiSnapshot().histogram, snapHist);

  setSliderAdjusting(true);
  setSliderAdjusting(true);
  assert.equal(histCalls, 2);
  assert.equal(getEditorUiSnapshot().isSliderAdjusting, true);
  setSliderAdjusting(false);
  assert.equal(histCalls, 3);
  assert.equal(getEditorUiSnapshot().isSliderAdjusting, false);
  unsub();
});
