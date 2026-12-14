import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface } from './TiledSurface';
import { TiledBrushSession } from './tiledBrushRunner';
import { tiledFloodFillZeroAlloc } from './floodFillOps';
import { applyGradientToSurfaceWithDelta, createDefaultGradientData } from '../utils/gradientEngine';
import {
  buildIncrementalRecoveryPlan,
  hydrateSurfaceFromRecovery,
  hydrateSurfacesFromTileRecords,
  serializeSurfaceForRecovery,
} from '../utils/projectRecovery';
import { SurfaceStore } from './SurfaceStore';
import { computeJfaStepsForRadius, packJfaCoord12, unpackJfaCoord12 } from './webgl/shaders';

test('TiledSurface channels=1 stores 1 byte per pixel (4x memory reduction) and supports full API', () => {
  const mask1 = new TiledSurface('m1', 512, 512, [255, 255, 255, 255], 1);
  const rgba4 = new TiledSurface('m4', 512, 512, [255, 255, 255, 255], 4);

  const patch1 = new Uint8ClampedArray(64 * 64).fill(90);
  const patch4 = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < 64 * 64; i++) {
    patch4[i * 4] = 90;
    patch4[i * 4 + 1] = 90;
    patch4[i * 4 + 2] = 90;
    patch4[i * 4 + 3] = 255;
  }

  mask1.writeRect(10, 10, 64, 64, patch1);
  rgba4.writeRect(10, 10, 64, 64, patch4);

  assert.equal(mask1.channels, 1);
  assert.equal(mask1.tiles.size, 1);
  assert.equal(mask1.getMemoryBytes(), 256 * 256); // 64 KB
  assert.equal(rgba4.getMemoryBytes(), 256 * 256 * 4); // 256 KB

  const gray = mask1.readGrayRect(10, 10, 4, 4);
  assert.equal(gray.length, 16);
  assert.equal(gray[0], 90);

  const expanded = mask1.readRect(10, 10, 2, 2);
  assert.deepEqual(Array.from(expanded.slice(0, 8)), [90, 90, 90, 255, 90, 90, 90, 255]);

  const invDelta = mask1.invertGrayscaleWithDelta();
  assert.equal(mask1.readGrayRect(10, 10, 1, 1)[0], 165);
  assert.equal(mask1.readGrayRect(0, 0, 1, 1)[0], 0);
  mask1.applyDeltaBackward(invDelta);
  assert.equal(mask1.readGrayRect(10, 10, 1, 1)[0], 90);
  assert.equal(mask1.readGrayRect(0, 0, 1, 1)[0], 255);
  mask1.applyDeltaForward(invDelta);
  assert.equal(mask1.readGrayRect(10, 10, 1, 1)[0], 165);

  const cloned = mask1.clone('m1_copy');
  assert.equal(cloned.channels, 1);
  assert.equal(cloned.readGrayRect(10, 10, 1, 1)[0], 165);
});

test('TiledBrushSession, floodFill, and gradient work directly on channels=1 mask surface', () => {
  const mask = new TiledSurface('mask_paint', 128, 128, [255, 255, 255, 255], 1);
  const session = new TiledBrushSession(mask, 'mask', [0, 0, 0], 0, 100);
  session.stampCapsulePolyline([{ x: 32, y: 32 }, { x: 48, y: 32 }], 20, 100, 0, 1);
  const painted = mask.readGrayRect(32, 32, 1, 1)[0];
  assert.equal(painted, 0);
  const { delta } = session.commit();
  mask.applyDeltaBackward(delta);
  assert.equal(mask.readGrayRect(32, 32, 1, 1)[0], 255);
  mask.applyDeltaForward(delta);
  assert.equal(mask.readGrayRect(32, 32, 1, 1)[0], 0);

  // Flood fill back to white inside black painted region
  const ffRes = tiledFloodFillZeroAlloc(mask, 32, 32, { r: 200, g: 200, b: 200, a: 255 }, 10);
  assert.ok(ffRes && ffRes.afterTiles.length > 0);
  assert.equal(mask.readGrayRect(32, 32, 1, 1)[0], 200);

  // Gradient on 1-channel mask
  const gradData = createDefaultGradientData(128, 128);
  const gDelta = applyGradientToSurfaceWithDelta(mask, gradData, {
    targetRect: { x: 0, y: 0, width: 128, height: 128, rotation: 0 },
    globalOpacity: 1,
    blendMode: 'normal',
    isMask: true,
    docWidth: 128,
    docHeight: 128,
  });
  assert.ok(gDelta.afterTiles.length > 0);
  assert.equal(mask.tiles.get(0)?.byteLength, 128 * 128);
});

test('projectRecovery preserves channels=1 mask surfaces across serialization and IDB incremental plans', () => {
  const store = new SurfaceStore();
  const mask = store.create('mask_rec', 300, 200, [255, 255, 255, 255], 1);
  mask.writeRect(5, 5, 10, 10, new Uint8ClampedArray(100).fill(42));

  const serialized = serializeSurfaceForRecovery(mask);
  assert.equal(serialized.channels, 1);
  const hydrated = hydrateSurfaceFromRecovery(serialized);
  assert.equal(hydrated.channels, 1);
  assert.equal(hydrated.readGrayRect(5, 5, 1, 1)[0], 42);

  // Also test inference when channels field is omitted in legacy records
  const hydratedInferred = hydrateSurfaceFromRecovery({ ...serialized, channels: undefined });
  assert.equal(hydratedInferred.channels, 1);

  const plan = buildIncrementalRecoveryPlan(
    {
      document: {
        id: 'doc_test',
        name: 't',
        mode: 'hybrid',
        width: 300,
        height: 200,
        unit: 'px',
        dpi: 72,
        backgroundColor: '#ffffff',
        colorSpace: 'srgb',
        workingProfile: 'srgb',
      },
      layers: [
        {
          id: 'l1',
          name: 'L1',
          type: 'raster',
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'normal',
          x: 0,
          y: 0,
          width: 300,
          height: 200,
          mask: {
            id: 'mk1',
            enabled: true,
            linked: true,
            surfaceId: 'mask_rec',
            imageDataUrl: '',
            x: 0,
            y: 0,
            width: 300,
            height: 200,
            density: 100,
            feather: 0,
            backgroundValue: 255,
          },
        },
      ],
      activeLayerId: 'l1',
      savedSelections: [],
      surfaceStore: store,
      hasUnsavedChanges: true,
    },
    new Map()
  );

  assert.equal(plan.meta.surfaces[0]?.channels, 1);
  const restored = hydrateSurfacesFromTileRecords(
    plan.meta.surfaces,
    plan.upsertTiles.map(t => ({ ...t }))
  );
  const restoredSurf = hydrateSurfaceFromRecovery(restored[0]);
  assert.equal(restoredSurf.channels, 1);
  assert.equal(restoredSurf.readGrayRect(5, 5, 1, 1)[0], 42);
});

test('12-bit JFA coordinate pack/unpack roundtrips cleanly across 4K coordinates', () => {
  const coords: Array<[number, number]> = [
    [0, 0],
    [1, 1],
    [255, 256],
    [1920, 1080],
    [3839, 2159],
    [4095, 4095],
  ];
  for (const [x, y] of coords) {
    const packed = packJfaCoord12(x, y);
    const [ux, uy] = unpackJfaCoord12(packed);
    assert.equal(ux, x);
    assert.equal(uy, y);
  }
  assert.deepEqual(computeJfaStepsForRadius(5), [8, 4, 2, 1, 1]);
  assert.deepEqual(computeJfaStepsForRadius(20), [32, 16, 8, 4, 2, 1, 1]);
});
