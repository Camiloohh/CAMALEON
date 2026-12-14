import test from 'node:test';
import assert from 'node:assert/strict';
import { LayerMask } from '../types/editor';
import { buildProcessedMaskAlphaData } from '../utils/maskPixelOps';
import {
  DEFAULT_EXPORT_BAND_HEIGHT,
  assembleTiledSurfaceRegionRgba,
  computeExportBands,
  computeMaskBandHaloPx,
  computeMaskSrcWindowForBand,
  computeSurfaceSourceRegionForBand,
  doesLayerRectIntersectBand,
} from './exportBands';
import { TILE_SIZE, TiledSurface } from './TiledSurface';

test('exportBands splits 4K height into bounded 256px bands and culls non-intersecting layers', () => {
  const bands = computeExportBands(2160, DEFAULT_EXPORT_BAND_HEIGHT);
  assert.equal(bands.length, 9);
  assert.equal(bands[0].bandY, 0);
  assert.equal(bands[0].bandH, 256);
  assert.equal(bands[8].bandY, 2048);
  assert.equal(bands[8].bandH, 112);

  const topLayer = { type: 'raster' as const, x: 50, y: 10, width: 200, height: 200, rotation: 0 };
  assert.equal(doesLayerRectIntersectBand(topLayer, 3840, 2160, 0, 256), true);
  assert.equal(doesLayerRectIntersectBand(topLayer, 3840, 2160, 256, 256), false);

  const adjLayer = { type: 'adjustment' as const, x: 0, y: 0, width: 0, height: 0, rotation: 0 };
  assert.equal(doesLayerRectIntersectBand(adjLayer, 3840, 2160, 1024, 256), true);
});

test('Band-based mask processing with spatial halo produces seam-free pixel-identical results vs full-canvas processing', () => {
  const w = 128;
  const h = 640;
  const fullRgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Circle straddling band boundary at y=256 and y=512
      const dx = x - 64;
      const dy = y - 256;
      const dx2 = x - 64;
      const dy2 = y - 512;
      const v = dx * dx + dy * dy <= 42 * 42 || dx2 * dx2 + dy2 * dy2 <= 30 * 30 ? 255 : 0;
      const p = (y * w + x) * 4;
      fullRgba[p] = v;
      fullRgba[p + 1] = v;
      fullRgba[p + 2] = v;
      fullRgba[p + 3] = 255;
    }
  }

  const mask: LayerMask = {
    id: 'mask_test_band',
    imageDataUrl: '',
    enabled: true,
    linked: true,
    x: 0,
    y: 0,
    width: w,
    height: h,
    rotation: 0,
    feather: 8,
    expandContract: 6,
    smooth: 5,
    density: 90,
    backgroundValue: 0,
  };

  const { alphaBuffer: fullAlpha } = buildProcessedMaskAlphaData(
    fullRgba,
    w,
    h,
    mask.density,
    mask.feather,
    0,
    mask.expandContract,
    mask.smooth
  );

  const halo = computeMaskBandHaloPx(mask);
  assert.ok(halo >= 30);

  const bands = computeExportBands(h, 256);
  const stitchedAlpha = new Uint8ClampedArray(w * h);

  for (const band of bands) {
    const win = computeMaskSrcWindowForBand(band.bandY, band.bandH, h, halo);
    const bandInput = fullRgba.subarray(win.srcY * w * 4, (win.srcY + win.srcH) * w * 4);
    const { alphaBuffer: processedWin } = buildProcessedMaskAlphaData(
      bandInput,
      w,
      win.srcH,
      mask.density,
      mask.feather,
      0,
      mask.expandContract,
      mask.smooth
    );
    const sliceStart = win.sliceOffsetRow * w;
    const sliceEnd = sliceStart + win.sliceHeight * w;
    stitchedAlpha.set(processedWin.subarray(sliceStart, sliceEnd), band.bandY * w);
  }

  let maxDiff = 0;
  for (let i = 0; i < fullAlpha.length; i++) {
    const d = Math.abs(fullAlpha[i] - stitchedAlpha[i]);
    if (d > maxDiff) maxDiff = d;
  }
  assert.ok(maxDiff <= 1, `Expected seam-free band mask parity (maxDiff <= 1), got ${maxDiff}`);
});

test('assembleTiledSurfaceRegionRgba stitches multi-tile 4-channel and 1-channel surfaces across 256/512 tile boundaries with zero seams', () => {
  const surfW = 700;
  const surfH = 700;
  const rgbaSurface = new TiledSurface('surf_seam_4ch', surfW, surfH, [18, 34, 56, 255], 4);

  // Fill every tile across x=256,512 and y=256,512 with continuous gradient
  for (let ty = 0; ty < rgbaSurface.rows; ty++) {
    for (let tx = 0; tx < rgbaSurface.cols; tx++) {
      // Leave tile (2, 1) unallocated so defaultFill [18, 34, 56, 255] also participates seamlessly
      if (tx === 2 && ty === 1) continue;
      const tc = rgbaSurface.getTileCoords(tx, ty);
      const buf = new Uint8ClampedArray(tc.width * tc.height * 4);
      for (let ly = 0; ly < tc.height; ly++) {
        for (let lx = 0; lx < tc.width; lx++) {
          const gx = tc.x + lx;
          const gy = tc.y + ly;
          const off = (ly * tc.width + lx) * 4;
          buf[off] = gx % 251;
          buf[off + 1] = gy % 241;
          buf[off + 2] = 180;
          buf[off + 3] = 255;
        }
      }
      rgbaSurface.tiles.set(tc.key, buf);
    }
  }

  // Simulate scaled + slightly fractional positioned layer spanning band y=200..456
  const region = computeSurfaceSourceRegionForBand(rgbaSurface, 0.5, 0.5, 1400, 1400, 0, 200, 256, 1400);
  assert.ok(region);
  assert.ok(region.srcX === 0);
  assert.ok(region.srcY <= 99);
  assert.ok(region.srcY + region.srcH >= 229);

  // Request a region straddling both x=256, x=512 and y=256, y=512 tile boundaries
  const fullRegion = { srcX: 240, srcY: 240, srcW: 300, srcH: 300 };
  const stitched = assembleTiledSurfaceRegionRgba(rgbaSurface, fullRegion);
  assert.equal(stitched.length, 300 * 300 * 4);

  for (let ry = 0; ry < fullRegion.srcH; ry++) {
    const gy = fullRegion.srcY + ry;
    for (let rx = 0; rx < fullRegion.srcW; rx++) {
      const gx = fullRegion.srcX + rx;
      const off = (ry * fullRegion.srcW + rx) * 4;
      const tx = Math.floor(gx / TILE_SIZE);
      const ty = Math.floor(gy / TILE_SIZE);
      if (tx === 2 && ty === 1) {
        assert.deepEqual(
          [stitched[off], stitched[off + 1], stitched[off + 2], stitched[off + 3]],
          [18, 34, 56, 255]
        );
      } else {
        assert.equal(stitched[off], gx % 251, `R mismatch at (${gx}, ${gy})`);
        assert.equal(stitched[off + 1], gy % 241, `G mismatch at (${gx}, ${gy})`);
        assert.equal(stitched[off + 2], 180, `B mismatch at (${gx}, ${gy})`);
        assert.equal(stitched[off + 3], 255, `A mismatch at (${gx}, ${gy})`);
      }
    }
  }

  // Test 1-channel surface + rotated source region across tile boundary
  const maskSurface = new TiledSurface('surf_seam_1ch', 600, 600, [42, 42, 42, 255], 1);
  const t00 = maskSurface.getTileCoords(0, 0);
  const t10 = maskSurface.getTileCoords(1, 0);
  maskSurface.tiles.set(t00.key, new Uint8ClampedArray(t00.width * t00.height).fill(210));
  maskSurface.tiles.set(t10.key, new Uint8ClampedArray(t10.width * t10.height).fill(210));

  const rotRegion = computeSurfaceSourceRegionForBand(maskSurface, 100, 100, 600, 600, 28, 256, 256, 900);
  assert.ok(rotRegion);
  assert.ok(rotRegion.srcW > 0 && rotRegion.srcH > 0);

  const maskStitched = assembleTiledSurfaceRegionRgba(maskSurface, { srcX: 250, srcY: 10, srcW: 16, srcH: 4 });
  for (let i = 0; i < maskStitched.length; i += 4) {
    assert.deepEqual(
      [maskStitched[i], maskStitched[i + 1], maskStitched[i + 2], maskStitched[i + 3]],
      [210, 210, 210, 255]
    );
  }
});

