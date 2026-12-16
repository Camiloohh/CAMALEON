import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { SurfaceStore } from '../engine/SurfaceStore';
import { DocumentSettings, Layer } from '../types/editor';
import {
  computePdfPrintPageLayout,
  exportCamaleonToPdfBlob,
  isLayerEligibleForPdfVector,
  planHybridPdf,
  rgbToNormalizedCmyk,
} from './pdfExporter';

const sampleDoc: DocumentSettings = {
  id: 'doc_pdf',
  name: 'Poster Print',
  mode: 'hybrid',
  width: 600,
  height: 900,
  unit: 'px',
  dpi: 300,
  backgroundColor: '#ffffff',
  colorSpace: 'srgb',
};

function decodePdfStreams(pdfBytes: Uint8Array): string {
  const latin1 = Buffer.from(pdfBytes).toString('latin1');
  let decoded = latin1;
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const match of latin1.matchAll(streamRegex)) {
    const rawSlice = Buffer.from(match[1], 'latin1');
    try {
      decoded += '\n' + inflateSync(rawSlice).toString('latin1');
    } catch {
      decoded += '\n' + match[1];
    }
  }
  return decoded;
}

test('computePdfPrintPageLayout adds symmetric bleed and crop mark margin points around trim size', () => {
  const layoutNoBleed = computePdfPrintPageLayout(600, 900, 300, 0, false);
  // 600 px / 300 dpi * 72 pt = 144 pt, 900 px / 300 dpi * 72 pt = 216 pt
  assert.equal(Math.round(layoutNoBleed.trimWidthPt), 144);
  assert.equal(Math.round(layoutNoBleed.trimHeightPt), 216);
  assert.equal(Math.round(layoutNoBleed.pageWidthPt), 144);

  const layout3mm = computePdfPrintPageLayout(600, 900, 300, 3, true);
  // 3 mm = (3 / 25.4) * 72 ~= 8.5039 pt per side + 18 pt mark margin
  assert.ok(layout3mm.bleedPt > 8.4 && layout3mm.bleedPt < 8.6);
  assert.equal(layout3mm.markMarginPt, 18);
  assert.ok(layout3mm.pageWidthPt > layoutNoBleed.pageWidthPt + 50);
  assert.ok(Math.abs(layout3mm.trimOffsetXPt - (layout3mm.bleedPt + 18)) < 0.001);
});

test('rgbToNormalizedCmyk converts RGB channels into normalized [0..1] CMYK values', () => {
  assert.deepEqual(rgbToNormalizedCmyk(0, 0, 0), [0, 0, 0, 1]);
  assert.deepEqual(rgbToNormalizedCmyk(255, 255, 255), [0, 0, 0, 0]);
  const [c, m, y, k] = rgbToNormalizedCmyk(255, 0, 0);
  assert.equal(c, 0);
  assert.equal(m, 1);
  assert.equal(y, 1);
  assert.equal(k, 0);
});

test('exportCamaleonToPdfBlob hybrid vector+text emits real vector/text PDF operators and crop marks without rasterizing pure vector layers', async () => {
  const store = new SurfaceStore();
  const vectorLayer: Layer = {
    id: 'l_vec',
    name: 'Tarjeta',
    type: 'vector',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    objects: [
      {
        id: 'rect_1',
        type: 'shape',
        shapeType: 'rect',
        x: 50,
        y: 50,
        width: 200,
        height: 120,
        rotation: 0,
        cornerRadius: 16,
        fill: '#90de4d',
        stroke: '#112233',
        strokeWidth: 4,
        opacity: 1,
      },
      {
        id: 'star_1',
        type: 'shape',
        shapeType: 'star',
        x: 300,
        y: 80,
        width: 140,
        height: 140,
        rotation: 0,
        sides: 5,
        cornerRadius: 6,
        innerCornerRadius: 4,
        fill: '#38bdf8',
        stroke: 'none',
        strokeWidth: 0,
        opacity: 1,
      },
    ],
  };
  const textLayer: Layer = {
    id: 'l_txt',
    name: 'Titulo',
    type: 'text',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    objects: [
      {
        id: 'txt_1',
        type: 'text',
        x: 60,
        y: 250,
        width: 400,
        height: 80,
        rotation: 0,
        text: 'Camaleon Print Ready',
        fontFamily: 'Inter, sans-serif',
        fontSize: 48,
        fontWeight: 'bold',
        fill: '#1e293b',
        stroke: 'none',
        strokeWidth: 0,
        opacity: 1,
      },
    ],
  };

  assert.equal(isLayerEligibleForPdfVector(vectorLayer), true);
  assert.equal(isLayerEligibleForPdfVector(textLayer), true);

  const res = await exportCamaleonToPdfBlob(sampleDoc, [vectorLayer, textLayer], store, {
    pdfMode: 'vector-hybrid',
    bleedMm: 3,
    includeCropMarks: true,
    cmykColorMode: true,
  });

  assert.equal(res.vectorLayersEmitted, 2);
  assert.equal(res.rasterBatchesEmitted, 0);
  const rawPdfBytes = new Uint8Array(await res.blob.arrayBuffer());
  const decodedText = decodePdfStreams(rawPdfBytes);
  assert.ok(decodedText.startsWith('%PDF-'));
  assert.ok(decodedText.includes('Camaleon Print Ready'));
  // DeviceCMYK operator 'k' emitted when cmykColorMode is enabled
  assert.ok(/\sk(\r?\n|\s)/.test(decodedText));
});

const group: Layer = {
  id: 'outer', name: 'Folder', type: 'group', visible: true, locked: false,
  opacity: 1, blendMode: 'normal', x: 0, y: 0,
};
const inner: Layer = { ...group, id: 'inner', parentId: group.id };
function makeTextLayer(id: string, parentId?: string): Layer {
  return {
    ...group, id, parentId, type: 'text', objects: [{
      id: id + '_object', type: 'text', text: id, x: 10, y: 20, width: 200, height: 40,
      fontSize: 16, fill: '#111111', rotation: 0, opacity: 1, stroke: 'none', strokeWidth: 0,
    }],
  };
}

test('hybrid PDF text streams exclude hidden or transparent ancestors and hidden clipping bases', async () => {
  const content = makeTextLayer('HIDDEN', inner.id);
  for (const root of [{ ...group, visible: false }, { ...group, opacity: 0 }]) {
    const result = await exportCamaleonToPdfBlob(sampleDoc, [
      root, inner, content, { ...makeTextLayer('BASE'), visible: false },
      { ...makeTextLayer('CLIPPED'), clippingMask: true }, makeTextLayer('VISIBLE'),
    ], new SurfaceStore());
    const decoded = decodePdfStreams(new Uint8Array(await result.blob.arrayBuffer()));
    assert.match(decoded, /VISIBLE/);
    assert.doesNotMatch(decoded, /HIDDEN|CLIPPED|BASE/);
    assert.equal(result.vectorLayersEmitted, 1);
    assert.equal(result.rasterBatchesEmitted, 0);
  }
});

test('hybrid PDF preserves simple nested vectors and roots detached raster leaves', () => {
  const leaf = makeTextLayer('nested', inner.id);
  const bitmap: Layer = { ...group, type: 'raster', id: 'bitmap', parentId: inner.id };
  const batches = planHybridPdf([group, inner, leaf, bitmap], true);
  assert.deepEqual(batches, [
    { kind: 'vector', layer: leaf },
    { kind: 'raster', layers: [{ ...bitmap, parentId: null }], backdrop: false },
  ]);
  assert.equal(bitmap.parentId, inner.id);
});

test('hybrid PDF keeps groups, masks, clipping and underlying blend inputs in the compositor', () => {
  const title = makeTextLayer('top');
  const leaf = makeTextLayer('inside', inner.id);
  const base = makeTextLayer('bottom');
  const mask = {
    id: 'mask', enabled: true, linked: true, imageDataUrl: '', density: 100,
    feather: 0, x: 0, y: 0, width: 600, height: 900,
  };
  for (const folder of [{ ...group, opacity: 0.5 }, { ...group, mask }]) {
    const tree = [folder, inner, leaf];
    assert.deepEqual(planHybridPdf([...tree, title], true), [
      { kind: 'raster', layers: tree, backdrop: false }, { kind: 'vector', layer: title },
    ]);
  }
  const clipped = [base, { ...group, clippingMask: true }, inner, leaf];
  assert.deepEqual(planHybridPdf(clipped, true), [{ kind: 'raster', layers: clipped, backdrop: false }]);
  const blend = [base, { ...group, blendMode: 'multiply' as const }, inner, leaf];
  assert.deepEqual(planHybridPdf([...blend, title], true), [
    { kind: 'raster', layers: blend, backdrop: true }, { kind: 'vector', layer: title },
  ]);
});
