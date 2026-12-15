import { expect, test } from '@playwright/test';
import { createServer } from 'vite';
import type { Layer } from '../../src/types/editor';

// Exercise the real worker and IndexedDB without exposing test hooks in the app.
test('recovery commits, rolls back and retries isolated revisions in Chromium', async ({ page }) => {
  const server = await createServer({
    configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    await server.listen();
    const url = new URL('/recovery-test.html', server.resolvedUrls!.local[0]).href;
    await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<html></html>' }));
    await page.goto(url);
    const results = await page.evaluate(async () => {
      const load = (file: string) => import('/src/' + file + '.ts');
      const r: typeof import('../../src/utils/projectRecovery') = await load('utils/projectRecovery');
      const { INITIAL_DOC }: typeof import('../../src/constants/initialProject') = await load('constants/initialProject');
      const { SurfaceStore }: typeof import('../../src/engine/SurfaceStore') = await load('engine/SurfaceStore');
      const store = new SurfaceStore();
      const tile = store.create('pixels', 1, 1);
      const layer: Layer = {
        id: 'paint', type: 'raster', name: 'Paint', visible: true, locked: false,
        opacity: 1, blendMode: 'normal', x: 0, y: 0, surfaceId: tile.id,
      };
      const old = r.makeWorkspaceTabRecoverySessionId('browser', 'original');
      const id = r.makeWorkspaceTabRecoverySessionId('browser', 'restored');
      const save = (sessionId: string, value: number, replacesSessionId?: string) => {
        tile.writeRect(0, 0, 1, 1, Uint8ClampedArray.of(value, 0, 0, 255));
        return r.saveRecoveryIncremental({
          sessionId, replacesSessionId, document: { ...INITIAL_DOC, width: 1, height: 1 },
          layers: [layer], savedSelections: [], surfaceStore: store,
          activeLayerId: layer.id, hasUnsavedChanges: true,
        });
      };
      const pixel = async (key: string) =>
        (await r.loadRecoverySnapshot(key))?.surfaces[0].tiles[0]?.[1][0] ?? null;
      const first = await save(old, 11);
      const post = Worker.prototype.postMessage;
      // Simulate the worker failing after receiving a structured clone.
      Worker.prototype.postMessage = function (this: Worker, message: { id: number }, options?: Transferable[] | StructuredSerializeOptions) {
        const request = structuredClone(message, Array.isArray(options) ? { transfer: options } : options);
        queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', {
          data: { id: request.id, ok: false, error: 'Worker stopped' },
        })));
      };
      const fallback = await save(old, 22);
      const afterFallback = await pixel(old);
      const put = IDBObjectStore.prototype.put;
      // Fail after queuing the tile writes. The transaction must roll back.
      IDBObjectStore.prototype.put = function (this: IDBObjectStore, value, key) {
        if (this.name === 'recovery_meta') throw new DOMException('Storage full', 'QuotaExceededError');
        return put.call(this, value, key);
      };
      const failed = await save(id, 33, old);
      const afterFailure = [await pixel(old), await pixel(id)];
      IDBObjectStore.prototype.put = put;
      Worker.prototype.postMessage = post;
      const retry = await save(id, 44, old);
      const afterRetry = [await pixel(old), await pixel(id)];
      const queued = await Promise.all([save(id, 55), save(id, 66)]);
      const [latest] = await r.loadAllRecoverySnapshotsForBrowserSession('browser');
      const lastPixel = latest.surfaces[0].tiles[0][1][0];
      r.resetRecoveryTracker(id);
      tile.fillSolidWithDelta([0, 0, 0, 0]);
      const empty = await r.saveRecoveryIncremental({
        sessionId: id, document: latest.document, layers: latest.layers, savedSelections: [],
        surfaceStore: store, activeLayerId: layer.id, hasUnsavedChanges: true,
      });
      const count = await new Promise<number>((resolve, reject) => {
        const db = indexedDB.open('camaleon_recovery_db');
        db.onsuccess = () => {
          const req = db.result.transaction('recovery_tiles').objectStore('recovery_tiles').count();
          req.onsuccess = () => { resolve(req.result); db.result.close(); };
          req.onerror = () => reject(req.error);
        };
        db.onerror = () => reject(db.error);
      });
      return {
        first, fallback, afterFallback, failed: failed.ok, afterFailure, retry: retry.ok,
        afterRetry, queued: queued.map(result => result.ok), lastPixel, empty: empty.ok, count,
      };
    });
    expect(results).toEqual({
      first: { ok: true, via: 'worker' }, fallback: { ok: true, via: 'indexedDB' },
      afterFallback: 22, failed: false, afterFailure: [22, null], retry: true,
      afterRetry: [null, 44], queued: [true, true], lastPixel: 66, empty: true, count: 0,
    });
  } finally {
    await server.close();
  }
});
