import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { SurfaceStore } from '../engine/SurfaceStore';
import { DocumentSettings, Layer } from '../types/editor';
import {
  computePdfPrintPageLayout,
  exportCamaleonToPdfBlob,
  isLayerEligibleForPdfVector,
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
