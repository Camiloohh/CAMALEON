import test from 'node:test';
import assert from 'node:assert/strict';
import { Layer, LayerMask, VectorObject } from '../types/editor';
import {
  addSmartFilterToLayer,
  applySmartFilterStackToRgba,
  computeCanvasResizeOffset,
  createSmartFilterItem,
  duplicateSmartFilterInLayer,
  hasActiveSmartFilters,
  removeSmartFilterFromLayer,
  reorderSmartFiltersInLayer,
  resizeRgbaBufferBilinear,
  rotateOrFlipRgbaBuffer,
  toggleAllSmartFiltersInLayer,
  transformRectForDocumentOp,
  transformVectorObjectForDocumentOp,
  updateSmartFilterInLayer,
} from './smartFilterEngine';

function makeSmartObjectLayer(overrides: Partial<Layer> = {}): Layer {
  return {
    id: 'so_1',
    name: 'Objeto Inteligente 1',
    type: 'smart_object',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    smartObjectData: { originalType: 'raster' },
    ...overrides,
  };
}

function makeWhiteFilterMask(): LayerMask {
  return {
    id: 'fmask_1',
    imageDataUrl: '',
    enabled: true,
    linked: true,
    density: 100,
    feather: 0,
    backgroundValue: 255,
    x: 0,
    y: 0,
    width: 100,
    height: 100,
  };
}

test('Smart Filter stack CRUD, reorder, duplicate, and master eye toggle', () => {
  const base = makeSmartObjectLayer();
  const f1 = createSmartFilterItem('hue-saturation', 'f_hue');
  const f2 = createSmartFilterItem('curves', 'f_curves');
  const f3 = createSmartFilterItem('brightness-contrast', 'f_bc');

  let maskCreated = 0;
  let layer = addSmartFilterToLayer(base, f1, () => {
    maskCreated++;
    return makeWhiteFilterMask();
  });
  layer = addSmartFilterToLayer(layer, f2, () => {
    maskCreated++;
    return makeWhiteFilterMask();
  });
  layer = addSmartFilterToLayer(layer, f3, () => {
    maskCreated++;
    return makeWhiteFilterMask();
  });

  assert.equal(maskCreated, 1, 'Shared filter mask should only be auto-created once');
  assert.equal(layer.smartFilters?.length, 3);
  assert.equal(hasActiveSmartFilters(layer), true);

  // Update individual filter
  layer = updateSmartFilterInLayer(layer, 'f_bc', { opacity: 0.5, blendMode: 'multiply' });
  assert.equal(layer.smartFilters?.[2].opacity, 0.5);
  assert.equal(layer.smartFilters?.[2].blendMode, 'multiply');

  // Reorder: move f_hue above f_bc -> [f_curves, f_bc, f_hue]
  layer = reorderSmartFiltersInLayer(layer, 'f_hue', 'f_bc', 'above');
  assert.deepEqual(
    layer.smartFilters?.map(f => f.id),
    ['f_curves', 'f_bc', 'f_hue']
  );

  // Move f_hue below f_curves -> [f_hue, f_curves, f_bc]
  layer = reorderSmartFiltersInLayer(layer, 'f_hue', 'f_curves', 'below');
  assert.deepEqual(
    layer.smartFilters?.map(f => f.id),
    ['f_hue', 'f_curves', 'f_bc']
  );

  assert.equal(reorderSmartFiltersInLayer(layer,'f_hue','f_curves','below'),layer);
  assert.equal(reorderSmartFiltersInLayer(layer,'f_curves','f_hue','above'),layer);

  // Duplicate f_curves
  const dupRes = duplicateSmartFilterInLayer(layer, 'f_curves');
  assert.ok(dupRes.duplicated);
  assert.notEqual(dupRes.duplicated.data,layer.smartFilters?.[1].data);
  assert.equal(dupRes.layer.smartFiltersMask,layer.smartFiltersMask);
  assert.equal(dupRes.layer.smartFilters?.length, 4);
  assert.equal(dupRes.layer.smartFilters?.[2].type, 'curves');
  assert.notEqual(dupRes.layer.smartFilters?.[2].id, 'f_curves');

  // Master eye toggle disables active check without removing filters
  layer = toggleAllSmartFiltersInLayer(dupRes.layer, false);
  assert.equal(hasActiveSmartFilters(layer), false);
  assert.equal(layer.smartFilters?.length, 4);

  layer = toggleAllSmartFiltersInLayer(layer, true);
  assert.equal(hasActiveSmartFilters(layer), true);

  // Remove filters until empty clears stack & mask metadata
  for (const id of layer.smartFilters!.map(f => f.id)) {
    layer = removeSmartFilterFromLayer(layer, id);
  }
  assert.equal(layer.smartFilters, undefined);
  assert.equal(layer.smartFiltersMask, undefined);
});

test('applySmartFilterStackToRgba processes filters sequentially with opacity, blendMode, and shared mask preserving alpha', () => {
  // 2x1 pixels: Left pixel red (200, 40, 20, 255), Right pixel green (20, 200, 40, 128)
  const base = new Uint8ClampedArray([200, 40, 20, 255, 20, 200, 40, 128]);
  const invertFilter = createSmartFilterItem('invert', 'sf_inv');
  const layer = addSmartFilterToLayer(makeSmartObjectLayer(), invertFilter);

  // Mask: pixel 0 is fully white (255 -> filtered), pixel 1 is fully black (0 -> original)
  const maskAlpha = new Uint8ClampedArray([255, 0]);
  const out = applySmartFilterStackToRgba(base, 2, 1, layer, maskAlpha);

  // Pixel 0 inverted: (55, 215, 235), alpha untouched 255
  assert.equal(out[0], 55);
  assert.equal(out[1], 215);
  assert.equal(out[2], 235);
  assert.equal(out[3], 255);

  // Pixel 1 unmasked (original): (20, 200, 40), alpha untouched 128
  assert.equal(out[4], 20);
  assert.equal(out[5], 200);
  assert.equal(out[6], 40);
  assert.equal(out[7], 128);

  // Base input buffer remains non-destructively mutated-free
  assert.equal(base[0], 200);

  // Opacity 50% on invert -> midpoint between 200 and 55 ≈ 128
  const halfLayer = updateSmartFilterInLayer(layer, 'sf_inv', { opacity: 0.5 });
  const halfOut = applySmartFilterStackToRgba(base, 2, 1, halfLayer);
  assert.ok(Math.abs(halfOut[0] - 128) <= 1);
  assert.equal(halfOut[3], 255);
});

test('computeCanvasResizeOffset handles all 9 anchor positions accurately', () => {
  assert.deepEqual(computeCanvasResizeOffset(100, 100, 200, 200, 'tl'), { dx: 0, dy: 0 });
  assert.deepEqual(computeCanvasResizeOffset(100, 100, 200, 200, 'tc'), { dx: 50, dy: 0 });
  assert.deepEqual(computeCanvasResizeOffset(100, 100, 200, 200, 'tr'), { dx: 100, dy: 0 });
  assert.deepEqual(computeCanvasResizeOffset(100, 100, 200, 200, 'ml'), { dx: 0, dy: 50 });
  assert.deepEqual(computeCanvasResizeOffset(100, 100, 200, 200, 'mc'), { dx: 50, dy: 50 });
  assert.deepEqual(computeCanvasResizeOffset(100, 100, 200, 200, 'mr'), { dx: 100, dy: 50 });
  assert.deepEqual(computeCanvasResizeOffset(100, 100, 200, 200, 'bl'), { dx: 0, dy: 100 });
  assert.deepEqual(computeCanvasResizeOffset(100, 100, 200, 200, 'bc'), { dx: 50, dy: 100 });
  assert.deepEqual(computeCanvasResizeOffset(100, 100, 200, 200, 'br'), { dx: 100, dy: 100 });
});

test('rotateOrFlipRgbaBuffer and resizeRgbaBufferBilinear preserve pixel integrity', () => {
  // 2x1 buffer: [R=10, G=20, B=30, A=255] at (0,0), [R=90, G=80, B=70, A=255] at (1,0)
  const src = new Uint8ClampedArray([10, 20, 30, 255, 90, 80, 70, 255]);
  const cw90 = rotateOrFlipRgbaBuffer(src, 2, 1, 'cw90');
  assert.equal(cw90.width, 1);
  assert.equal(cw90.height, 2);
  assert.deepEqual(Array.from(cw90.data.slice(0, 4)), [10, 20, 30, 255]);
  assert.deepEqual(Array.from(cw90.data.slice(4, 8)), [90, 80, 70, 255]);

  const flipH = rotateOrFlipRgbaBuffer(src, 2, 1, 'flip-h');
  assert.deepEqual(Array.from(flipH.data.slice(0, 4)), [90, 80, 70, 255]);
  assert.deepEqual(Array.from(flipH.data.slice(4, 8)), [10, 20, 30, 255]);

  const scaled = resizeRgbaBufferBilinear(src, 2, 1, 4, 2);
  assert.equal(scaled.length, 4 * 2 * 4);
  assert.equal(scaled[3], 255);
});

test('transformRectForDocumentOp & transformVectorObjectForDocumentOp transform coords cleanly', () => {
  const rectCw = transformRectForDocumentOp(10, 20, 40, 30, 0, 200, 100, 'cw90');
  assert.deepEqual(rectCw, { x: 50, y: 10, width: 30, height: 40, rotation: 90 });

  const obj: VectorObject = {
    id: 'v1',
    type: 'shape',
    shapeType: 'rect',
    x: 10,
    y: 20,
    width: 40,
    height: 30,
    fill: '#ffffff',
    stroke: '#000000',
    strokeWidth: 2,
    opacity: 1,
    rotation: 0,
  };
  const rotatedVec = transformVectorObjectForDocumentOp(obj, 0, 0, 0, 0, 200, 100, 'cw90');
  assert.equal(rotatedVec.rotation, 90);
});

test('copySmartFiltersBetweenLayers duplicates single filter or entire stack onto another layer cleanly', async () => {
  const { canLayerReceiveSmartFilters, copySmartFiltersBetweenLayers } =
    await import('./smartFilterEngine');

  const f1 = createSmartFilterItem('gaussian-blur', 'sf_blur');
  const f2 = createSmartFilterItem('brightness-contrast', 'sf_bc');

  const srcLayer: Layer = {
    id: 'l_src',
    name: 'Objeto A',
    type: 'smart_object',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    smartFilters: [f1, f2],
    smartFiltersEnabled: true,
    smartFiltersCollapsed: false,
    smartFiltersMask: {
      id: 'fm_src',
      imageDataUrl: '',
      enabled: true,
      linked: true,
      density: 100,
      feather: 0,
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      surfaceId: 'surf_fm_src',
    },
    smartObjectData: { originalType: 'raster', originalObjects: [] },
  };

  const dstSmart: Layer = {
    id: 'l_dst_so',
    name: 'Objeto B',
    type: 'smart_object',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 10,
    y: 10,
    width: 100,
    height: 100,
    smartObjectData: { originalType: 'raster', originalObjects: [] },
  };

  const dstRaster: Layer = {
    id: 'l_dst_raster',
    name: 'Capa Raster',
    type: 'raster',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
  };

  const dstGroup: Layer = {
    id: 'l_group',
    name: 'Grupo 1',
    type: 'group',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
  };

  assert.equal(canLayerReceiveSmartFilters(dstSmart), true);
  assert.equal(canLayerReceiveSmartFilters(dstRaster), true);
  assert.equal(canLayerReceiveSmartFilters(dstGroup), false);

  // 1. Copy full stack onto another smart object (with cloned filter mask)
  const stackRes = copySmartFiltersBetweenLayers(
    [srcLayer, dstSmart, dstRaster, dstGroup],
    'l_src',
    null,
    'l_dst_so',
    {
      cloneFilterMask: mask => ({ ...mask, id: 'fm_cloned', surfaceId: 'surf_fm_cloned' }),
    }
  );
  assert.ok(stackRes);
  assert.equal(stackRes.copiedStack, true);
  assert.equal(stackRes.copiedFilters.length, 2);
  const updatedDstSo = stackRes.layers.find(l => l.id === 'l_dst_so')!;
  assert.equal(updatedDstSo.smartFilters?.length, 2);
  assert.notEqual(updatedDstSo.smartFilters?.[0].id, f1.id);
  assert.notEqual(updatedDstSo.smartFilters?.[1].id, f2.id);
  assert.equal(updatedDstSo.smartFiltersMask?.id, 'fm_cloned');

  // 2. Copy single filter onto a raster layer -> auto-converts to smart_object with that filter
  const singleRes = copySmartFiltersBetweenLayers(
    [srcLayer, dstSmart, dstRaster, dstGroup],
    'l_src',
    'sf_blur',
    'l_dst_raster'
  );
  assert.ok(singleRes);
  assert.equal(singleRes.copiedStack, false);
  assert.equal(singleRes.copiedFilters.length, 1);
  const updatedRaster = singleRes.layers.find(l => l.id === 'l_dst_raster')!;
  assert.equal(updatedRaster.type, 'smart_object');
  assert.equal(updatedRaster.smartObjectData?.originalType, 'raster');
  assert.equal(updatedRaster.smartFilters?.length, 1);
  assert.equal(updatedRaster.smartFilters?.[0].type, 'gaussian-blur');
  assert.notEqual(updatedRaster.smartFilters?.[0].id, 'sf_blur');

  // 3. Rejects dropping onto a group folder
  const invalidRes = copySmartFiltersBetweenLayers(
    [srcLayer, dstGroup],
    'l_src',
    null,
    'l_group'
  );
  assert.equal(invalidRes, null);
});


test('smart brightness and contrast use the photographic curve without changing the original', () => {
  const input = Uint8ClampedArray.of(32, 128, 224, 255);
  const filter = createSmartFilterItem('brightness-contrast', 'tone', {
    type: 'brightness-contrast', brightness: 100, contrast: -100,
  });
  const layer = addSmartFilterToLayer(makeSmartObjectLayer(), filter);
  assert.deepEqual([...applySmartFilterStackToRgba(input, 1, 1, layer)], [87, 177, 239, 255]);
  assert.deepEqual([...input], [32, 128, 224, 255]);
});
