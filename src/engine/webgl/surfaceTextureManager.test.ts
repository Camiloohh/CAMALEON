import assert from 'node:assert/strict';
import test from 'node:test';
import { TILE_SIZE, TiledSurface } from '../TiledSurface';
import { WebGL2SurfaceTextureManager } from './surfaceTextureManager';
import { TILE_SLICE_DIM } from './tileApron';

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
