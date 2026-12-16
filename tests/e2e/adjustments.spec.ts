import { expect, test } from '@playwright/test';
import { createServer } from 'vite';
import type { AdjustmentLayerData } from '../../src/types/adjustments';
import type { Layer } from '../../src/types/editor';

// Run the real WebGL2 export renderer against the CPU adjustment engine.
// No test-only globals or data hooks are exposed by the production app.
test('all pixel adjustments agree on CPU and WebGL2 for a gray ramp and color patches', async ({ page }) => {
  const server = await createServer({
    configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    await server.listen();
    const url = new URL('/adjustment-test.html', server.resolvedUrls!.local[0]).href;
    await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
    await page.goto(url);
    const differences = await page.evaluate(async () => {
      const load = (name: string) => import('/src/' + name + '.ts');
      const { WebGL2Compositor }: typeof import('../../src/engine/WebGL2Compositor') = await load('engine/WebGL2Compositor');
      const { SurfaceStore }: typeof import('../../src/engine/SurfaceStore') = await load('engine/SurfaceStore');
      const { INITIAL_DOC }: typeof import('../../src/constants/initialProject') = await load('constants/initialProject');
      const { applyAdjustmentLayer }: typeof import('../../src/utils/adjustmentEngine') = await load('utils/adjustmentEngine');
      const defaults: typeof import('../../src/types/adjustments') = await load('types/adjustments');
      const renderer = new WebGL2Compositor(document.createElement('canvas'));
      if (!renderer.isWebGL2Available()) throw new Error('WebGL2 unavailable');
      const doc = { ...INITIAL_DOC, width: 256, height: 2 };
      const store = new SurfaceStore();
      const base: Layer = {
        id: 'pixels', type: 'raster', surfaceId: 'pixels', name: 'Pixels', x: 0, y: 0,
        width: doc.width, height: doc.height, visible: true, locked: false, opacity: 1, blendMode: 'normal',
      };
      const input = new Uint8ClampedArray(doc.width * doc.height * 4);
      for (let x = 0; x < 256; x++) {
        input.set([x, x, x, 255], x * 4);
        input.set([x, 255 - x, 48, 255], (256 + x) * 4);
      }
      store.create('pixels', doc.width, doc.height).writeRect(0, 0, doc.width, doc.height, input);
      const hue = structuredClone(defaults.DEFAULT_HUE_SATURATION);
      hue.ranges.master = { hue: 90, saturation: 60, lightness: 0 };
      hue.ranges.reds.saturation = -100;
      const balance = structuredClone(defaults.DEFAULT_COLOR_BALANCE);
      balance.highlights = { cyanRed: 100, magentaGreen: -100, yellowBlue: -100 };
      const cases: AdjustmentLayerData[] = [
        { type: 'brightness-contrast', brightness: 100, contrast: 0 },
        { type: 'brightness-contrast', brightness: 0, contrast: -100 },
        { ...defaults.DEFAULT_LEVELS, gamma: 1.6, channel: 'green' },
        { ...defaults.DEFAULT_CURVES, rgb: [{ x: 0, y: 0 }, { x: 120, y: 190 }, { x: 255, y: 255 }] },
        hue, balance, defaults.DEFAULT_BLACK_WHITE,
        { ...defaults.DEFAULT_PHOTO_FILTER, color: '#ff0000', density: 100, preserveLuminosity: true },
        defaults.DEFAULT_INVERT, defaults.DEFAULT_POSTERIZE, defaults.DEFAULT_THRESHOLD,
      ];
      const failures: string[] = [];
      try {
        for (const adj of cases) {
          const cpu = new ImageData(input.slice(), doc.width, doc.height);
          applyAdjustmentLayer(cpu, adj);
          const layer: Layer = {
            ...base, id: 'adjust', type: 'adjustment', surfaceId: undefined, adjustmentData: adj,
          };
          const gpu = await renderer.renderDocumentToRgbaBandedGpu(doc, [base, layer], store);
          if (!gpu) throw new Error('Missing WebGL2 output');
          const i = gpu.findIndex((v, index) => Math.abs(cpu.data[index] - v) > 1);
          if (i >= 0) failures.push(`${adj.type} at byte ${i}: CPU ${cpu.data[i]}, WebGL ${gpu[i]}`);
        }
      } finally {
        renderer.releaseAllGpuResources();
      }
      return failures;
    });
    expect(differences).toEqual([]);
  } finally {
    await server.close();
  }
});
