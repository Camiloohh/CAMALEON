import { expect, test } from '@playwright/test';
import { createServer } from 'node:http';
import { once } from 'node:events';

test('el despliegue se actualiza al entrar sin recargar proyectos ni perder el inicio offline', async ({ page, context, baseURL }) => {
  test.setTimeout(60000);
  let version = 'first';
  // A separate origin keeps the real worker and HTTP cache active across deployments.
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(baseURL!);
      const { pathname, search } = new URL(req.url!, url);
      url.pathname = pathname;
      url.search = search;
      const response = await fetch(url);
      res.writeHead(response.status, {
        'content-type': response.headers.get('content-type') ?? 'application/octet-stream',
        'cache-control': pathname === '/sw.js' ? 'no-cache' : 'max-age=3600',
      });
      if (pathname === '/version.json' && version === 'second') {
        res.end(JSON.stringify({ version }));
      } else if (pathname === '/sw.js') {
        // Give each release its own offline copies of both pages.
        res.end((await response.text()).replaceAll('index.html?offline', 'index.html?offline=' + version));
      } else if (response.headers.get('content-type')?.includes('text/html')) {
        res.end((await response.text()).replace('<html ', `<html data-deploy="${version}" `));
      } else {
        res.end(Buffer.from(await response.arrayBuffer()));
      }
    } catch {
      res.destroy();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Sin puerto de prueba');
    const origin = 'http://127.0.0.1:' + address.port;
    await page.goto(origin);
    await page.getByTestId('home-example').click();
    await expect(page.getByTestId('canvas-artboard')).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 }).toBe(true);
    await page.evaluate(() => {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        document.body.dataset.updated = 'yes';
      }, { once: true });
    });

    const tabs = page.getByTestId('document-tabs-bar').getByRole('tab');
    await page.getByRole('button', { name: 'Duplicar capa', exact: true }).click();
    await expect(tabs).toHaveAttribute('data-has-unsaved', 'true');
    const thumbnails = page.getByTestId(/^layer-thumb-/);
    const count = await thumbnails.count();
    const first = await tabs.getAttribute('data-testid');
    await page.getByTestId('new-doc-tab-btn').click();
    await page.getByRole('button', { name: /Crear Proyecto/i }).click();
    await expect(tabs).toHaveCount(2);
    await page.getByTestId('header-document-name').fill('Boceto');
    await page.getByTestId('header-document-name').blur();
    await expect(page.getByTestId('update-notice')).toBeHidden();
    version = 'second';
    const visitor = await context.newPage();
    await visitor.goto(origin);
    await expect(visitor.locator('html')).toHaveAttribute('data-deploy', 'second');
    await expect(page.locator('body')).toHaveAttribute('data-updated', 'yes', { timeout: 20000 });
    await expect(page.locator('html')).toHaveAttribute('data-deploy', 'first');
    await expect(page.getByTestId('canvas-artboard')).toBeVisible();

    await page.bringToFront();
    const update = page.getByRole('button', { name: 'Actualizar ahora' });
    await expect(update).toBeVisible();
    await page.evaluate(() => {
      const open = indexedDB.open.bind(indexedDB);
      indexedDB.open = (name, v) => {
        if (name === 'camaleon-update') {
          delete (indexedDB as Partial<IDBFactory>).open;
          throw new DOMException('Full', 'QuotaExceededError');
        }
        return open(name, v);
      };
    });
    await update.click();
    await expect(page.getByTestId('update-notice')).toContainText('siguen abiertos');
    await expect(page.locator('html')).toHaveAttribute('data-deploy', 'first');
    await expect(tabs).toHaveCount(2);
    await update.click();
    await expect(page.locator('html')).toHaveAttribute('data-deploy', 'second', { timeout: 15000 });
    await expect(tabs).toHaveCount(2);
    await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('header-document-name')).toHaveValue('Boceto');
    await expect(tabs.first()).toHaveAttribute('data-testid', first!);
    await expect(tabs.first()).toHaveAttribute('data-has-unsaved', 'true');
    await tabs.first().click();
    await expect(page.getByTestId('canvas-artboard')).toBeVisible();

    await expect(thumbnails).toHaveCount(count);
    await page.keyboard.press('Control+z');
    await expect(thumbnails).toHaveCount(count - 1);
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('camaleon:update:v1'))).toBeNull();

    await context.setOffline(true);
    for (const [path, lang] of [['/?ref=offline', 'es'], ['/en/', 'en']]) {
      await visitor.goto(origin + path);
      await expect(visitor.locator('html')).toHaveAttribute('lang', lang);
      await expect(visitor.locator('html')).toHaveAttribute('data-deploy', 'second');
      await expect(visitor.getByTestId('home-screen')).toBeVisible();
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
