import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canPerformOperationWithCapabilities,
  getRendererCapabilities,
} from './rendererCapabilities';

test('getRendererCapabilities exposes full support under WebGL 2 and explicit limits under Canvas 2D fallback', () => {
  const webgl = getRendererCapabilities('webgl2');
  assert.equal(webgl.isFallback, false);
  assert.equal(webgl.supportsLayerMasks, true);
  assert.equal(webgl.supportsAdjustmentLayers, true);
  assert.equal(webgl.supportsAdvancedBlendModes, true);
  assert.equal(webgl.supportsGpuMaskFeather, true);

  const fallback = getRendererCapabilities('canvas2d-fallback');
  assert.equal(fallback.isFallback, true);
  assert.equal(fallback.supportsLayerMasks, false);
  assert.equal(fallback.supportsAdjustmentLayers, false);
  assert.equal(fallback.supportsAdvancedBlendModes, false);
  assert.equal(fallback.supportsGpuMaskFeather, false);
  assert.ok(fallback.limitationSummary.includes('máscaras'));
  assert.ok(fallback.supportedSummary.includes('pintura'));
});

test('canPerformOperationWithCapabilities keeps core editing/save/export enabled and blocks unsupported GPU ops in fallback', () => {
  const fallback = getRendererCapabilities('canvas2d-fallback');

  for (const op of ['paint', 'vector', 'transform', 'layer-basic', 'save', 'export'] as const) {
    assert.equal(canPerformOperationWithCapabilities(op, fallback).allowed, true);
  }

  for (const op of ['add-mask', 'add-adjustment', 'advanced-blend'] as const) {
    const res = canPerformOperationWithCapabilities(op, fallback);
    assert.equal(res.allowed, false);
    assert.ok(res.reason && res.reason.length > 0);
  }

  const webgl = getRendererCapabilities('webgl2');
  assert.equal(canPerformOperationWithCapabilities('add-mask', webgl).allowed, true);
  assert.equal(canPerformOperationWithCapabilities('add-adjustment', webgl).allowed, true);
  assert.equal(canPerformOperationWithCapabilities('advanced-blend', webgl).allowed, true);
});
