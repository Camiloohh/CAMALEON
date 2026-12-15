import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface, TILE_SIZE } from '../engine/TiledSurface';
import {
  CamiTileEncodeCache,
  decodeTiledSurfaceBinary,
  encodeTiledSurfaceBinarySync,
  inspectCtilHeader,
} from './camiTilesFormat';
import { runWithConcurrency } from './concurrency';
import { PROJECT_IMPORT_LIMITS } from './projectFile';

test('CTIL sparse tile encoding preserves unpremultiplied RGBA pixels and skips uniform tiles', () => {
  const surf = new TiledSurface('surf_sparse', 600, 320, [0, 0, 0, 0], 4);
  // Paint tile (0, 0) at (10, 12) with subtle low-alpha unpremultiplied color
  surf.writeRect(10, 12, 1, 1, new Uint8ClampedArray([123, 45, 67, 17]));
  // Paint tile (2, 1) at local (4, 8)
  surf.writeRect(2 * TILE_SIZE + 4, TILE_SIZE + 8, 1, 1, new Uint8ClampedArray([250, 199, 12, 255]));

  const bytes = encodeTiledSurfaceBinarySync(surf);
  const header = inspectCtilHeader(bytes, PROJECT_IMPORT_LIMITS, 'sparse');
  assert.equal(header.width, 600);
  assert.equal(header.height, 320);
  assert.equal(header.channels, 4);
  assert.equal(header.tileCount, 2, 'Only 2 populated tiles out of 6 should be stored');

  const decoded = decodeTiledSurfaceBinary(bytes, 'decoded_sparse', PROJECT_IMPORT_LIMITS, 'sparse');
  assert.equal(decoded.tiles.size, 2);

  const px0 = decoded.readRect(10, 12, 1, 1);
  assert.deepEqual(Array.from(px0), [123, 45, 67, 17]);

  const pxLast = decoded.readRect(2 * TILE_SIZE + 4, TILE_SIZE + 8, 1, 1);
  assert.deepEqual(Array.from(pxLast), [250, 199, 12, 255]);

  const pxEmpty = decoded.readRect(300, 10, 1, 1);
  assert.deepEqual(Array.from(pxEmpty), [0, 0, 0, 0]);
});

test('CTIL 1-channel mask encoding shrinks payload size and preserves grayscale + background', () => {
  const maskSurf = new TiledSurface('surf_mask', 512, 256, [255, 255, 255, 255], 1);
  maskSurf.writeRect(
    TILE_SIZE,
    0,
    4,
    1,
    new Uint8ClampedArray([
      0, 0, 0, 255,
      17, 17, 17, 255,
      128, 128, 128, 255,
      254, 254, 254, 255,
    ])
  );

  const bytes = encodeTiledSurfaceBinarySync(maskSurf);
  const header = inspectCtilHeader(bytes, PROJECT_IMPORT_LIMITS, 'mask');
  assert.equal(header.channels, 1);
  assert.equal(header.tileCount, 1);
  assert.deepEqual(header.defaultFill, [255, 255, 255, 255]);

  const decoded = decodeTiledSurfaceBinary(bytes, 'decoded_mask', PROJECT_IMPORT_LIMITS, 'mask');
  assert.equal(decoded.channels, 1);
  const p = decoded.readRect(TILE_SIZE, 0, 4, 1);
  assert.equal(p[0], 0);
  assert.equal(p[3], 255);
  assert.equal(p[4], 17);
  assert.equal(p[8], 128);
  assert.equal(p[12], 254);

  const untouched = decoded.readRect(5, 5, 1, 1);
  assert.deepEqual(Array.from(untouched), [255, 255, 255, 255]);
});

test('CTIL decoder rejects corrupted magic, truncated buffers, and out-of-range dimensions or tile coordinates', () => {
  assert.throws(
    () => decodeTiledSurfaceBinary(new Uint8Array([1, 2, 3, 4]), 'bad', PROJECT_IMPORT_LIMITS, 'bad'),
    /cabecera válida|inválido|corrupto/i
  );

  const surf = new TiledSurface('valid', 256, 256, [0, 0, 0, 0], 4);
  surf.writeRect(0, 0, 1, 1, new Uint8ClampedArray([10, 20, 30, 255]));
  const validBytes = encodeTiledSurfaceBinarySync(surf);

  // Truncate payload
  assert.throws(
    () =>
      decodeTiledSurfaceBinary(
        validBytes.slice(0, validBytes.length - 4),
        'trunc',
        PROJECT_IMPORT_LIMITS,
        'trunc'
      ),
    /truncado|corrupto/i
  );

  // Forge out-of-range tx coordinate (header is 28 bytes: tx uint16 LE at offset 28)
  const badCoord = validBytes.slice();
  const dv = new DataView(badCoord.buffer, badCoord.byteOffset, badCoord.byteLength);
  dv.setUint16(28, 99, true);
  assert.throws(
    () => decodeTiledSurfaceBinary(badCoord, 'badcoord', PROJECT_IMPORT_LIMITS, 'badcoord'),
    /fuera de rango|corrupto/i
  );
});

test('CamiTileEncodeCache achieves full hit on cloned unchanged surfaces and partial hit on single-tile dirty edit', async () => {
  const cache = new CamiTileEncodeCache();
  const surf = new TiledSurface('cache_surf', 600, 300, [0, 0, 0, 0], 4);
  surf.writeRect(0, 0, 1, 1, new Uint8ClampedArray([10, 20, 30, 200]));
  surf.writeRect(TILE_SIZE, 0, 1, 1, new Uint8ClampedArray([40, 50, 60, 150]));
  surf.writeRect(TILE_SIZE * 2, 0, 1, 1, new Uint8ClampedArray([70, 80, 90, 90]));

  let encodedBatches = 0;
  const first = await cache.encodeSurfaceIncremental(surf, async jobs => {
    encodedBatches += 1;
    const { encodeSingleTilePayload } = await import('./camiTilesFormat');
    return jobs.map(j => {
      const res = encodeSingleTilePayload(j.buffer, j.channels);
      return { key: j.key, tx: j.tx, ty: j.ty, codec: res.codec, payload: res.payload };
    });
  });
  assert.equal(first.cacheHit, 'miss');
  assert.equal(first.encodedTileCount, 3);
  assert.equal(encodedBatches, 1);

  // Clone preserves surface id, resetEpoch, version, and per-tile CoW buffers -> 100% cache hit
  const cloneUnchanged = surf.clone('cache_surf');
  const second = await cache.encodeSurfaceIncremental(cloneUnchanged);
  assert.equal(second.cacheHit, 'full');
  assert.equal(second.encodedTileCount, 0);
  assert.equal(second.bytes, first.bytes);

  // Edit only tile (1, 0) on a clone -> partial hit encodes only 1 tile!
  const cloneEdited = surf.clone('cache_surf');
  cloneEdited.writeRect(TILE_SIZE, 0, 1, 1, new Uint8ClampedArray([222, 50, 60, 150]));

  const third = await cache.encodeSurfaceIncremental(cloneEdited);
  assert.equal(third.cacheHit, 'partial');
  assert.equal(third.encodedTileCount, 1);

  const decoded = decodeTiledSurfaceBinary(third.bytes, 'dec_cache', PROJECT_IMPORT_LIMITS, 'dec');
  assert.equal(decoded.readRect(TILE_SIZE, 0, 1, 1)[0], 222);
  assert.equal(decoded.readRect(0, 0, 1, 1)[3], 200);
  assert.equal(decoded.readRect(TILE_SIZE * 2, 0, 1, 1)[3], 90);
});

test('runWithConcurrency caps simultaneous tasks and preserves input order', async () => {
  let inFlight = 0;
  let peakInFlight = 0;
  const inputs = [0, 1, 2, 3, 4, 5, 6, 7];

  const results = await runWithConcurrency(inputs, 3, async (item, idx) => {
    inFlight += 1;
    peakInFlight = Math.max(peakInFlight, inFlight);
    await new Promise(resolve => setTimeout(resolve, (8 - idx) * 3));
    inFlight -= 1;
    return item * 10;
  });

  assert.ok(peakInFlight <= 3 && peakInFlight >= 2, `Expected peak concurrency <= 3, got ${peakInFlight}`);
  assert.deepEqual(results, [0, 10, 20, 30, 40, 50, 60, 70]);
});

test('independent CTIL loads with identical IDs and versions retain their own pixels', async () => {
  const cache = new CamiTileEncodeCache();
  const load = (rgba: number[]) => {
    const input = new TiledSurface('input', 1, 1);
    input.writeRect(0, 0, 1, 1, Uint8ClampedArray.from(rgba));
    return decodeTiledSurfaceBinary(encodeTiledSurfaceBinarySync(input), 'surf_L1', PROJECT_IMPORT_LIMITS);
  };
  const red = load([255, 0, 0, 255]);
  const blue = load([0, 0, 255, 255]);
  assert.equal(red.version, blue.version);
  assert.equal(red.resetEpoch, blue.resetEpoch);
  for (const surface of [red, blue, red]) {
    const result = await cache.encodeSurfaceIncremental(surface.clone(surface.id));
    const decoded = decodeTiledSurfaceBinary(result.bytes, 'result', PROJECT_IMPORT_LIMITS);
    assert.deepEqual(decoded.readFullRgba(), surface.readFullRgba());
  }
});

test('divergent clones with the same version only reuse their unchanged tile', async () => {
  const cache = new CamiTileEncodeCache();
  const base = new TiledSurface('mask', TILE_SIZE + 1, 1, [255, 255, 255, 255], 1);
  base.writeRect(0, 0, 1, 1, Uint8ClampedArray.of(17, 17, 17, 255));
  const left = base.clone(base.id);
  const right = base.clone(base.id);
  left.writeRect(TILE_SIZE, 0, 1, 1, Uint8ClampedArray.of(64, 64, 64, 255));
  right.writeRect(TILE_SIZE, 0, 1, 1, Uint8ClampedArray.of(128, 128, 128, 255));
  assert.equal(left.version, right.version);
  await cache.encodeSurfaceIncremental(left);
  const saved = await cache.encodeSurfaceIncremental(right);
  assert.equal(saved.cacheHit, 'partial');
  assert.equal(saved.encodedTileCount, 1);
  const decoded = decodeTiledSurfaceBinary(saved.bytes, 'result', PROJECT_IMPORT_LIMITS);
  assert.deepEqual(decoded.readFullRgba(), right.readFullRgba());
});

test('editing during asynchronous encoding cannot cache old bytes under a new version', async () => {
  const cache = new CamiTileEncodeCache();
  const surface = new TiledSurface('pending', 1, 1);
  const red = Uint8ClampedArray.of(255, 0, 0, 255);
  const blue = Uint8ClampedArray.of(0, 0, 255, 255);
  surface.writeRect(0, 0, 1, 1, red);
  const pending = cache.encodeSurfaceIncremental(surface);
  surface.writeRect(0, 0, 1, 1, blue);
  const first = await pending;
  const second = await cache.encodeSurfaceIncremental(surface);
  assert.deepEqual(decodeTiledSurfaceBinary(first.bytes, 'first', PROJECT_IMPORT_LIMITS).readFullRgba(), red);
  assert.deepEqual(decodeTiledSurfaceBinary(second.bytes, 'second', PROJECT_IMPORT_LIMITS).readFullRgba(), blue);
});
