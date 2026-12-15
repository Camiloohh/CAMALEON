import { expect, test } from '@playwright/test';
import { inflateSync } from 'node:zlib';
import { createServer } from 'vite';
import type { Layer } from '../../src/types/editor';

// With a single pixel, the PNG predictor has no left or upper neighbors. The
// final bytes are the sample itself for every PNG row filter used by jsPDF.
function imageSample(pdf: string, space: 'DeviceGray' | 'DeviceRGB') {
  for (const object of pdf.split('endobj')) {
    if (!object.includes('/Subtype /Image') || !object.includes('/' + space)) continue;
    const stream = object.match(/stream\r?\n([\s\S]*?)\r?\nendstream/);
    if (!stream) continue;
    const raw = Buffer.from(stream[1], 'latin1');
    const bytes = object.includes('/FlateDecode') ? inflateSync(raw) : raw;
    return [...bytes.subarray(space === 'DeviceGray' ? -1 : -3)];
  }
  throw new Error('Missing PDF image in ' + space);
}

test('hybrid PDF composites two overlapping layers at 50% group opacity exactly once', async ({ page }) => {
  const server = await createServer({
    configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
    optimizeDeps: { noDiscovery: true, include: ['jspdf'] },
  });
  try {
    await server.listen();
    const url = new URL('/pdf-test.html', server.resolvedUrls!.local[0]).href;
    await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
    await page.goto(url);
    const bytes = await page.evaluate(async () => {
      const load = (file: string) => import('/src/' + file + '.ts');
      const { exportCamaleonToPdfBlob }: typeof import('../../src/utils/pdfExporter') = await load('utils/pdfExporter');
      const { INITIAL_DOC }: typeof import('../../src/constants/initialProject') = await load('constants/initialProject');
      const { SurfaceStore }: typeof import('../../src/engine/SurfaceStore') = await load('engine/SurfaceStore');
      const store = new SurfaceStore();
      const group: Layer = {
        id: 'group', name: 'Test', type: 'group', visible: true, locked: false,
        opacity: 0.5, blendMode: 'normal', x: 0, y: 0,
      };
      const layers: Layer[] = [group, { ...group, id: 'inner', parentId: group.id, opacity: 1 }];
      for (const id of ['red', 'blue']) {
        const surface = store.create(id, 1, 1);
        surface.writeRect(0, 0, 1, 1, id === 'red'
          ? Uint8ClampedArray.of(255, 0, 0, 255) : Uint8ClampedArray.of(0, 0, 255, 255));
        layers.push({ ...group, type: 'raster', id, parentId: 'inner', surfaceId: id, opacity: 1, width: 1, height: 1 });
      }
      const result = await exportCamaleonToPdfBlob(
        { ...INITIAL_DOC, width: 1, height: 1, dpi: 72, backgroundColor: 'transparent' },
        layers, store, { pdfMode: 'vector-hybrid', includeBackground: false }
      );
      return Array.from(new Uint8Array(await result.blob.arrayBuffer()));
    });
    const pdf = Buffer.from(bytes).toString('latin1');
    expect(imageSample(pdf, 'DeviceRGB')).toEqual([0, 0, 255]);
    expect([127, 128]).toContain(imageSample(pdf, 'DeviceGray')[0]);
  } finally {
    await server.close();
  }
});
