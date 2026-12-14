import test from 'node:test';
import assert from 'node:assert/strict';
import { computeNudgeUpdates, getArrowNudgeDelta, NudgeElementDescriptor } from './nudge';
import { Layer } from '../types/editor';

test('getArrowNudgeDelta handles 1px and Shift+Arrow 10px steps', () => {
  assert.deepEqual(getArrowNudgeDelta('ArrowUp', false), { dx: 0, dy: -1 });
  assert.deepEqual(getArrowNudgeDelta('ArrowDown', false), { dx: 0, dy: 1 });
  assert.deepEqual(getArrowNudgeDelta('ArrowLeft', false), { dx: -1, dy: 0 });
  assert.deepEqual(getArrowNudgeDelta('ArrowRight', false), { dx: 1, dy: 0 });

  assert.deepEqual(getArrowNudgeDelta('ArrowUp', true), { dx: 0, dy: -10 });
  assert.deepEqual(getArrowNudgeDelta('ArrowDown', true), { dx: 0, dy: 10 });
  assert.deepEqual(getArrowNudgeDelta('ArrowLeft', true), { dx: -10, dy: 0 });
  assert.deepEqual(getArrowNudgeDelta('ArrowRight', true), { dx: 10, dy: 0 });

  assert.equal(getArrowNudgeDelta('Enter', false), null);
  assert.equal(getArrowNudgeDelta('a', true), null);
});

test('computeNudgeUpdates translates vector objects including bezier points & handles + linked masks', () => {
  const layers: Layer[] = [
    {
      id: 'layer_vec',
      name: 'Forma',
      type: 'vector',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 800,
      height: 600,
      rotation: 0,
      objects: [
        {
          id: 'obj_1',
          type: 'path',
          x: 100,
          y: 120,
          width: 80,
          height: 80,
          rotation: 0,
          fill: '#90de4d',
          stroke: 'none',
          strokeWidth: 1,
          opacity: 1,
          points: [
            { x: 100, y: 120, handleOut: { x: 115, y: 120 } },
            { x: 180, y: 200, handleIn: { x: 165, y: 200 } },
          ],
        },
      ],
      mask: {
        id: 'mask_1',
        enabled: true,
        linked: true,
        x: 0,
        y: 0,
        width: 800,
        height: 600,
        rotation: 0,
        density: 100,
        feather: 0,
        imageDataUrl: '',
      },
    },
  ];

  const elements: NudgeElementDescriptor[] = [
    {
      id: 'obj_1',
      layerId: 'layer_vec',
      type: 'vector',
      origX: 100,
      origY: 120,
      origW: 80,
      origH: 80,
      origLayerX: 0,
      origLayerY: 0,
    },
  ];

  const res = computeNudgeUpdates(elements, layers, 10, -10);
  assert.equal(res.vectorUpdates.length, 1);
  assert.equal(res.vectorUpdates[0].updates.x, 110);
  assert.equal(res.vectorUpdates[0].updates.y, 110);
  assert.deepEqual(res.vectorUpdates[0].updates.points?.[0], {
    x: 110,
    y: 110,
    handleIn: undefined,
    handleOut: { x: 125, y: 110 },
  });
  // Linked mask translated too
  assert.equal(res.layerUpdates.length, 1);
  assert.equal(res.layerUpdates[0].updates.mask?.x, 10);
  assert.equal(res.layerUpdates[0].updates.mask?.y, -10);
});

test('computeNudgeUpdates translates raster layers and unlinked masks independently', () => {
  const layers: Layer[] = [
    {
      id: 'layer_raster',
      name: 'Pintura',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 20,
      y: -30,
      width: 500,
      height: 500,
      rotation: 0,
      mask: {
        id: 'mask_r',
        enabled: true,
        linked: false,
        x: 5,
        y: 15,
        width: 500,
        height: 500,
        rotation: 0,
        density: 100,
        feather: 0,
        imageDataUrl: '',
      },
    },
  ];

  const rasterRes = computeNudgeUpdates(
    [
      {
        id: 'layer_raster',
        layerId: 'layer_raster',
        type: 'raster',
        origX: 20,
        origY: -30,
        origW: 500,
        origH: 500,
        origLayerX: 20,
        origLayerY: -30,
      },
    ],
    layers,
    1,
    1
  );
  assert.equal(rasterRes.layerUpdates[0].updates.x, 21);
  assert.equal(rasterRes.layerUpdates[0].updates.y, -29);
  assert.equal(rasterRes.layerUpdates[0].updates.mask, undefined);

  const maskRes = computeNudgeUpdates(
    [
      {
        id: 'mask_r',
        layerId: 'layer_raster',
        type: 'mask',
        origX: 5,
        origY: 15,
        origW: 500,
        origH: 500,
        origLayerX: 5,
        origLayerY: 15,
      },
    ],
    layers,
    -10,
    0
  );
  assert.equal(maskRes.layerUpdates[0].updates.mask?.x, -5);
  assert.equal(maskRes.layerUpdates[0].updates.mask?.y, 15);
  assert.equal(maskRes.layerUpdates[0].updates.x, undefined);
});
