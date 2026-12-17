import assert from 'node:assert/strict';
import test from 'node:test';
import { TILE_SIZE, TiledSurface } from '../TiledSurface';
import { WebGL2SurfaceTextureManager } from './surfaceTextureManager';
import { buildPaddedTileUploadBuffer, TILE_SLICE_DIM } from './tileApron';
import { TiledBrushSession } from '../tiledBrushRunner';

for (const channels of [1, 4] as const) {
  test(`sparse ${channels}-channel arrays grow without losing distant tiles`, () => {
    const uploads: number[] = [];
    const gl = {
      createTexture: () => ({}),
      deleteTexture() {}, bindTexture() {}, texParameteri() {}, pixelStorei() {}, texImage3D() {},
      texSubImage3D(...args: unknown[]) { uploads.push(args[4] as number); },
    } as unknown as WebGL2RenderingContext;
    const manager = new WebGL2SurfaceTextureManager();
    const surface = new TiledSurface('sparse', TILE_SIZE * 12, TILE_SIZE, undefined, channels);
    const sync = () => manager.syncSurfaceGpuArrayTiles(surface, gl, 8);
    const add = (x: number) => surface.getOrCreateTile(surface.getTileKey(x, 0)).fill(255);
    add(0);
    add(4);
    assert.equal(sync().chunks[0].capacity, 2);
    assert.equal(manager.getFixedVramBytes(), 2 * TILE_SLICE_DIM ** 2 * channels);
    uploads.length = 0;
    add(8);
    const grown = sync();
    assert.equal(grown.chunks[0].capacity, 8);
    assert.equal(grown.tileSlots.size, 3);
    assert.equal(new Set(uploads).size, 3);
    uploads.length = 0;
    sync();
    assert.equal(uploads.length, 0);
    for (let i = 0; i < 12; i++) add(i);
    assert.deepEqual(sync().chunks.map(chunk => chunk.capacity), [8, 8]);
  });
}

for (const channels of [1, 4] as const) {
  test(`partial brush uploads match full ${channels}-channel textures at seams, corners, undo and reset`, () => {
    // Replay actual sub-image writes into a CPU mirror of the texture array.
    const slots = new Map<number, Uint8Array>();
    let bytes = 0;
    const stride = TILE_SLICE_DIM * channels;
    const gl = {
      createTexture: () => ({}),
      deleteTexture() {}, bindTexture() {}, texParameteri() {}, pixelStorei() {}, texImage3D() {},
      texSubImage3D(_target: number, _level: number, x: number, y: number, z: number,
        w: number, h: number, _depth: number, _format: number, _type: number, data: Uint8Array) {
        assert.equal(data.length, w * h * channels);
        const slot = slots.get(z) ?? new Uint8Array(stride * TILE_SLICE_DIM);
        slots.set(z, slot);
        for (let row = 0; row < h; row++) {
          slot.set(data.subarray(row * w * channels, (row + 1) * w * channels), (row + y) * stride + x * channels);
        }
        bytes += data.length;
      },
    } as unknown as WebGL2RenderingContext;
    const manager = new WebGL2SurfaceTextureManager();
    const surface = new TiledSurface('brush', 529, 355, [0, 0, 0, 0], channels);
    for (let key = 0; key < 6; key++) {
      surface.getOrCreateTile(key).fill(72 + key);
      surface.markTileDirty(key);
    }
    const scratch = new Uint8Array(stride * TILE_SLICE_DIM);
    const verify = () => {
      bytes = 0;
      const cache = manager.syncSurfaceGpuArrayTiles(surface, gl, 64);
      assert.equal(cache.tileSlots.size, surface.tiles.size);
      for (const [key, slot] of cache.tileSlots) {
        const actual = slots.get(slot.sliceIdx)!;
        const full = buildPaddedTileUploadBuffer(surface, key, scratch, channels === 4);
        const rowBytes = full.uploadW * channels;
        for (let y = 0; y < full.uploadH; y++) {
          assert.deepEqual(actual.subarray(y * stride, y * stride + rowBytes),
            full.view.subarray(y * rowBytes, (y + 1) * rowBytes), `tile ${key}, row ${y}`);
        }
      }
    };
    verify();
    const session = new TiledBrushSession(surface, channels === 1 ? 'mask' : 'brush', [253, 33, 82], 232, 84);
    const dab = (x: number, y: number) => session.stampAnalyticDab(x, y, 24, 40, 0, 1, 80, 0.08);
    dab(128, 128);
    verify();
    assert.ok(bytes > 0 && bytes <= 28 * 28 * channels, 'no whole tile or neighbor for an interior dab');
    dab(5, 0);
    dab(215, 97);
    verify();
    dab(256, 256);
    dab(512, 256);
    verify();
    dab(528, 354);
    verify();
    const { delta } = session.commit();
    surface.applyDeltaBackward(delta);
    verify();
    surface.applyDeltaForward(delta);
    verify();
    surface.getOrCreateTile(0).fill(0);
    surface.pruneIfUniform(0);
    verify();
    surface.getOrCreateTile(0).fill(255);
    surface.markTileDirty(0);
    verify();
    surface.gpuNeedsFullReset = true;
    slots.clear();
    verify();
    verify();
    assert.equal(bytes, 0);
  });
}
