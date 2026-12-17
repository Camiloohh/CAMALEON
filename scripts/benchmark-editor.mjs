// Production-only benchmark. Uses new disposable Chromium contexts, never user documents.
import { chromium } from '@playwright/test';
import { preview } from 'vite';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { setTimeout as sleep } from 'node:timers/promises';

const dir = process.env.BENCH_DIST || 'dist';
const iterations = Number(process.env.BENCH_RUNS || 3);
const soak = process.argv.includes('--soak');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const files = readdirSync(dir, { recursive: true }).filter(f => statSync(join(dir, f)).isFile());
const fileSize = f => statSync(join(dir, f)).size;
const main = files.find(f => /^assets[/\\]index-[\w-]+\.js$/.test(f));
if (!main || !Number.isInteger(iterations) || iterations < 1) throw Error('Build first and use BENCH_RUNS >= 1');
const report = {
  build: {
    bytes: files.reduce((sum, f) => sum + fileSize(f), 0),
    main: fileSize(main), mainGzip: gzipSync(readFileSync(join(dir, main))).length,
    ortWasm: files.filter(f => f.includes('ort-wasm') && f.endsWith('.wasm')).map(fileSize),
  },
  runs: [],
};

// Poll across the Playwright boundary. A pending Promise can otherwise be
// treated as a truthy result before the service worker has populated its cache.
async function waitUntil(check, description) {
  const deadline = Date.now() + 60000;
  while (!await check()) {
    if (Date.now() >= deadline) throw Error('Timed out waiting for ' + description);
    await sleep(200);
  }
}

async function sample(page, warm) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('home-example').click();
  await page.waitForFunction(() => window.__CAMALEON_ENGINE_METRICS__?.().compositor.fboWidth > 0);
  const art = await page.getByTestId('canvas-artboard').boundingBox();
  const initial = await page.evaluate(() => window.__CAMALEON_ENGINE_METRICS__());
  await page.getByRole('button', { name: 'Capa nueva', exact: true }).click();
  await page.keyboard.press('b');
  const x = art.x + 120, y = art.y + 100;
  await page.mouse.move(x, y);
  const start = await page.evaluate(() => performance.now());
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 50, { steps: 3 });
  await page.mouse.up();
  await page.waitForFunction(n => window.__CAMALEON_ENGINE_METRICS__().surfaceStore.totalTileCount > n,
    initial.surfaceStore.totalTileCount, { timeout: 10000 });
  const result = await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const firstStrokeMs = Math.round(performance.now());
    const urls = performance.getEntriesByType('resource').filter(e => e.name.startsWith(location.origin));
    const canvas = document.querySelector('[data-testid="webgl-compositor-canvas"]');
    const gl = canvas.getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    return {
      firstStrokeMs, controlled: !!navigator.serviceWorker.controller,
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown',
      resourceBytes: urls.reduce((n, e) => n + e.transferSize, 0),
      ortRequests: urls.filter(e => e.name.includes('ort-wasm')).length,
      ...window.__CAMALEON_ENGINE_METRICS__(),
    };
  });
  if (result.controlled !== warm || errors.length) throw Error(JSON.stringify({ warm, errors, result }));
  const client = await page.context().newCDPSession(page);
  const heap = await client.send('Runtime.getHeapUsage');
  await client.detach();
  return { warm, initial, ...result, strokeMs: Math.round(result.firstStrokeMs - start), heap };
}

async function saves(page) {
  return page.evaluate(async () => {
    if (!(await indexedDB.databases()).some(d => d.name === 'camaleon_recovery_db')) return 0;
    return new Promise((resolve, reject) => {
      const req = indexedDB.open('camaleon_recovery_db');
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const rows = db.transaction('recovery_meta').objectStore('recovery_meta').getAll();
        rows.onsuccess = () => resolve(Math.max(0, ...rows.result.map(r => r.updatedAt)));
        rows.onerror = () => reject(rows.error);
        db.close();
      };
    });
  });
}

async function exercise(page, painting) {
  const start = Date.now();
  let previous = await saves(page);
  const commits = [];
  let strokes = 0, longestGap = 0, last = start;
  const peak = { vramBytes: 0, ramBytes: 0 };
  while (Date.now() - start < 60000) {
    const tick = Date.now();
    if (painting) {
      await page.mouse.click(250 + strokes % 45 * 12, 330 + Math.floor(strokes / 45) * 25);
      longestGap = Math.max(longestGap, tick - last);
      last = tick;
      strokes++;
    }
    const now = await saves(page);
    if (now && now !== previous) commits.push(now - start);
    previous = now;
    const { compositor, surfaceStore } = await page.evaluate(() => window.__CAMALEON_ENGINE_METRICS__());
    peak.vramBytes = Math.max(peak.vramBytes, compositor.vramBytes);
    peak.ramBytes = Math.max(peak.ramBytes, surfaceStore.ramBytes);
    await sleep(Math.max(0, 750 - (Date.now() - tick)));
  }
  return { strokes, longestGap, commits, peak };
}

const server = await preview({ configFile: false, build: { outDir: dir },
  preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
const url = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
try {
  browser = await chromium.launch({ executablePath });
  report.chromium = browser.version();
  for (let i = 0; i < iterations; i++) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const cold = await context.newPage();
    const first = await sample(cold, false);
    report.runs.push(first);
    await waitUntil(() => cold.evaluate(async () =>
      (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated'
    ), 'Workbox activation');
    first.precache = await cold.evaluate(async () => {
      const key = (await caches.keys()).find(k => k.includes('precache'));
      if (!key) throw Error('No Workbox precache');
      const cache = await caches.open(key);
      const requests = await cache.keys();
      let bytes = 0;
      for (const request of requests) bytes += (await (await cache.match(request)).arrayBuffer()).byteLength;
      return { entries: requests.length, bytes };
    });
    const warm = await context.newPage();
    await warm.goto(url + '/icon.svg');
    const repeat = await sample(warm, true);
    report.runs.push(repeat);
    console.error('cold / warm ms', first.firstStrokeMs, repeat.firstStrokeMs, 'VRAM', repeat.compositor.vramBytes, 'SW', repeat.controlled);
    await context.close();
  }
  if (soak) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await sample(page, false);
    await waitUntil(() => saves(page), 'initial recovery save');
    report.idle = await exercise(page, false);
    console.error('idle', report.idle);
    report.paint = await exercise(page, true);
    const last = await saves(page);
    await sleep(6500);
    report.finalSave = (await saves(page)) > last;
    console.error('paint', report.paint, report.finalSave);
  }
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  server.httpServer.close();
}
