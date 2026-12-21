import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface } from './TiledSurface';
import { SurfaceStore } from './SurfaceStore';
import { TiledBrushSession } from './tiledBrushRunner';
import { flipSurface, transformNativeTiles } from './layerFlip';
import { changePrecision, loadSamples } from './highPrecision';
import { renderLinear, renderPreview } from './linearComposite';
import { decodeTiledSurfaceBinary, encodeTiledSurfaceBinarySync } from '../utils/camiTilesFormat';
import { PROJECT_IMPORT_LIMITS } from '../utils/projectLimits';
import type { DocumentSettings, Layer } from '../types/editor';

const doc: DocumentSettings = {
  id: 'd',
  name: 'D',
  width: 1,
  height: 1,
  mode: 'raster',
  dpi: 72,
  unit: 'px',
  backgroundColor: 'transparent',
  bitDepth: 32,
  colorSpace: 'srgb',
};
const layer: Layer = {
  type: 'raster',
  id: 'a',
  surfaceId: 'a',
  name: 'A',
  visible: true,
  locked: false,
  opacity: 1,
  blendMode: 'normal',
  x: 0,
  y: 0,
};
function sample(s: TiledSurface, key = 0) {
  return s.precision!.resolve(s, key, s.tiles.get(key)!);
}
test('native CTIL preserves low bits, extended RGB and edge tiles through flips and rotation', () => {
  for (const Type of [Uint16Array, Float32Array]) {
    const s = new TiledSurface('p', 257, 2, [0, 0, 0, 0]);
    const pixels = new Type(257 * 2 * 4);
    pixels.set(Type === Uint16Array ? [12001, 12002, 12003, 65535] : [4.125, -0.01, 0.00001, 1]);
    loadSamples(s, pixels, 'display-p3');
    const bytes = encodeTiledSurfaceBinarySync(s);
    const copy = decodeTiledSurfaceBinary(bytes, 'copy', PROJECT_IMPORT_LIMITS);
    assert.equal(copy.precision?.profile, 'display-p3');
    const first = pixels.slice(0, 4);
    const delta = flipSurface(copy, 'flip-h');
    assert.deepEqual(sample(copy, 1).slice(0, 4), first);
    copy.applyDeltaBackward(delta);
    assert.deepEqual(sample(copy).slice(0, 4), first);
    copy.applyDeltaForward(delta);
    const rotated = new TiledSurface('r', 2, 257, [0, 0, 0, 0]);
    transformNativeTiles(copy, rotated, 'cw90');
    assert.deepEqual(sample(rotated, 1).slice(4, 8), first);
    assert.throws(() => decodeTiledSurfaceBinary(bytes.slice(0, -3), 'bad', PROJECT_IMPORT_LIMITS));
  }
});

test('brush and eraser preserve non-painted HDR pixels, clone and undo even for identical previews', () => {
  const s = new TiledSurface('p', 16, 16, [0, 0, 0, 0]);
  const src = new Float32Array(16 * 16 * 4);
  for (let i = 0; i < src.length; i += 4) src.set([4.125, 0.5, 0.3, 1], i);
  loadSamples(s, src, 'srgb');
  const clone = s.clone('snapshot');
  const i = (8 * 16 + 8) * 4;
  for (const tool of ['brush', 'eraser'] as const) {
    const previous = sample(s);
    const session = new TiledBrushSession(s, tool, [0, 0, 0], 0, 50);
    session.stampAnalyticDab(8.5, 8.5, 8, 100, 0, 1, 100, 0.08, 'max');
    const { delta } = session.commit();
    const after = sample(s);
    assert.equal(after[i + (tool === 'eraser' ? 3 : 0)], tool === 'eraser' ? 0.5 : 2.0625);
    assert.deepEqual(after.slice(0, 4), src.slice(0, 4));
    s.applyDeltaBackward(delta);
    assert.deepEqual(sample(s), previous);
    s.applyDeltaForward(delta);
    assert.deepEqual(sample(s), after);
    assert.deepEqual(sample(clone), src);
  }
});

test('exposure follows compositing and SDR preview never modifies scene values', async () => {
  const store = new SurfaceStore();
  loadSamples(store.create('a', 1, 1, [0, 0, 0, 0]), new Float32Array([4.125, 0.1, -0.25, 1]), 'srgb');
  loadSamples(store.create('b', 1, 1, [0, 0, 0, 0]), new Float32Array([2, 0.3, 0, 1]), 'srgb');
  const layers = [layer, { ...layer, id: 'b', surfaceId: 'b', opacity: 0.5 }];
  const d = { ...doc, exposureEV: -1 };
  const preview = await renderPreview(d, layers, store);
  assert.ok(preview[0] < 255);
  const result = await renderLinear(d, layers, store);
  assert.equal(result[0], (4.125 + 2) / 4);
  assert.equal(result[2], -0.0625);
  assert.equal(result[3], 1);
});

test('16-bit codes survive transfer curves and a legacy single-channel edit', () => {
  const s = new TiledSurface('r', 1, 1, [0, 0, 0, 0]);
  const data = new Uint16Array([30010, 30011, 30012, 65535]);
  loadSamples(s, data, 'srgb');
  changePrecision(s, 32, 'srgb');
  changePrecision(s, 16, 'srgb');
  assert.deepEqual(sample(s), data);
  s.tiles.get(0)![1] = 90;
  s.markTileDirty(0);
  assert.deepEqual([...sample(s)], [30010, 90 * 257, 30012, 65535]);
});

test('Camera Raw and merge retain HDR without baking the document exposure twice', async () => {
  const { renderDocumentToSurfaceSmart } = await import('./gpuExporter');
  const { createSmartFilterItem } = await import('../utils/smartFilterEngine');
  const { rawSettings } = await import('../filters/cameraRaw');
  const filter = createSmartFilterItem('camera-raw', 'raw', rawSettings({ exposure: 1 }));
  const store = new SurfaceStore();
  loadSamples(store.create('a', 1, 1, [0, 0, 0, 0]), new Float32Array([4.125, 0.1, -0.25, 1]), 'srgb');
  const d = { ...doc, exposureEV: -1 };
  const merged = await renderDocumentToSurfaceSmart(
    'm',
    d,
    [{ ...layer, type: 'smart_object', smartFilters: [filter] }],
    store
  );
  assert.equal(sample(merged)[0], 8.25);
  const result = await renderLinear(d, [{ ...layer, surfaceId: 'm' }], store);
  assert.equal(result[0], 4.125);
  assert.equal(result[2], -0.25);
});

test('destructive native edits preserve sub-byte precision and undo', async () => {
  const { applyAdjustmentLayerTiled } = await import('./tiledAdjustments');
  const s = new TiledSurface('r', 1, 1, [0, 0, 0, 0]);
  const data = new Uint16Array([30010, 30011, 30012, 65535]);
  loadSamples(s, data, 'srgb');
  const delta = await applyAdjustmentLayerTiled(s, { type: 'brightness-contrast', brightness: 5, contrast: 0 });
  const after = sample(s);
  assert.ok(after[0] > data[0] && after[2] > after[0]);
  s.applyDeltaBackward(delta!);
  assert.deepEqual(sample(s), data);
});

test('ICC conversion retains 16-bit codes and alpha across import', async () => {
  const { applyColorManagementPolicyToRawRgba } = await import('../utils/decodeColorManagedRgba');
  const { inspectEncodedImageColorMetadata } = await import('../utils/imageColorManagement');
  const input = new Uint16Array([30000, 30004, 30008, 53333]);
  const result = await applyColorManagementPolicyToRawRgba(
    new Uint8ClampedArray([117, 117, 117, 208]),
    1,
    1,
    inspectEncodedImageColorMetadata(new Uint8Array()),
    { workingProfile: 'display-p3', missingProfilePolicy: 'treat-as-srgb' },
    input
  );
  assert.equal(result.sampleProfile, 'display-p3');
  assert.equal(result.samples?.[3], 53333);
  assert.ok(result.samples![2] > result.samples![0]);
});

test('Camera Raw profile export reads the floating-point layer before display mapping', async () => {
  const { exportProfileExr } = await import('../filters/rawHdrExport');
  const { decodeExr } = await import('../utils/codecs/exrCodec');
  const { rawSettings } = await import('../filters/cameraRaw');
  const { buildDcpProfile } = await import('../filters/dcp');
  const { sampleHdrDcp } = await import('../../tests/helpers/adobeProfiles');
  const s = new TiledSurface('p', 2, 1, [0, 0, 0, 0]);
  loadSamples(s, new Float32Array([1, 1, 1, 1, 4, 4, 4, 0.12345]), 'srgb');
  const raw = rawSettings({ cameraProfile: buildDcpProfile(sampleHdrDcp(), 'HDR', 'srgb') });
  const { linearRgba: a } = decodeExr(exportProfileExr(s, raw));
  assert.equal(a[4], 4 * a[0]);
  assert.equal(a[7], Math.fround(0.12345));
});
