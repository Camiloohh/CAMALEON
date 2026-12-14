import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeFreeTransformOverrideEntry } from './freeTransformOverride';
import { FreeTransformState, Layer } from '../../types/editor';

describe('computeFreeTransformOverrideEntry', () => {
  it('updates vector object rotation and geometry during live Free Transform rotation', () => {
    const layers: Layer[] = [
      {
        id: 'layer_star',
        name: 'Estrella',
        type: 'shape',
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        x: 10,
        y: 20,
        objects: [
          {
            id: 'init_star',
            type: 'shape',
            shapeType: 'star',
            x: 170,
            y: 180,
            width: 220,
            height: 220,
            rotation: 15,
            fill: '#90de4d',
            stroke: '#5a9c27',
            strokeWidth: 3,
            opacity: 1,
          },
        ],
      },
    ];

    const ft: FreeTransformState = {
      active: true,
      targetType: 'vector',
      targetId: 'init_star',
      x: 200,
      y: 220,
      width: 260,
      height: 240,
      rotation: 15,
      origX: 180,
      origY: 200,
      origW: 220,
      origH: 220,
      origRotation: 15,
    };

    const res = computeFreeTransformOverrideEntry(ft, layers, { rotation: 82 });
    assert.ok(res);
    assert.equal(res.layerId, 'layer_star');
    assert.ok(res.override.objects);
    assert.equal(res.override.objects.length, 1);
    assert.equal(res.override.objects[0].rotation, 82);
    assert.equal(res.override.objects[0].x, 190);
    assert.equal(res.override.objects[0].y, 200);
    assert.equal(res.override.objects[0].width, 260);
    assert.equal(res.override.objects[0].height, 240);
  });

  it('preserves scaled position/dimensions and linked mask rotation for raster layers during rotate drag', () => {
    const layers: Layer[] = [
      {
        id: 'layer_raster',
        name: 'Raster',
        type: 'raster',
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        x: 0,
        y: 0,
        width: 400,
        height: 300,
        rotation: 0,
        mask: {
          id: 'mask_1',
          enabled: true,
          linked: true,
          imageDataUrl: '',
          density: 100,
          feather: 0,
          x: 0,
          y: 0,
          width: 400,
          height: 300,
          rotation: 0,
        },
      },
    ];

    const ft: FreeTransformState = {
      active: true,
      targetType: 'layer',
      targetId: 'layer_raster',
      x: 50,
      y: 40,
      width: 300,
      height: 200,
      rotation: 0,
      origX: 0,
      origY: 0,
      origW: 400,
      origH: 300,
      origRotation: 0,
    };

    const res = computeFreeTransformOverrideEntry(ft, layers, { rotation: 45 });
    assert.ok(res);
    assert.equal(res.layerId, 'layer_raster');
    assert.equal(res.override.x, 50);
    assert.equal(res.override.y, 40);
    assert.equal(res.override.width, 300);
    assert.equal(res.override.height, 200);
    assert.equal(res.override.rotation, 45);
    assert.ok(res.override.mask);
    assert.equal(res.override.mask.rotation, 45);
  });
});
