import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await page.getByTestId('canvas-artboard').waitFor();
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 360;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#8a3030';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#457cc3';
    ctx.fillRect(0, 0, 100, 50);
    return c.toDataURL().split(',')[1];
  });
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: 'Retrato.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.locator('[data-layer-id]').first()).toContainText('Retrato');
});

async function openRaw(page: Page) {
  await page.getByRole('button', { name: 'Filtro', exact: true }).click();
  await page.getByTestId('menu-filtro-item-camera-raw').click();
  await page.getByTestId('camera-raw-modal').waitFor();
}
const sample = (page: Page, x = .5, y = .5) => page.getByTestId('raw-preview').evaluate((el: HTMLCanvasElement, p) =>
  Array.from(el.getContext('2d')!.getImageData(el.width * p.x, el.height * p.y, 1, 1).data), { x, y });
const red = [138, 48, 48, 255];
const rows = (page: Page) => page.locator('[data-testid^="smart-filter-row-"]');

test('Camera Raw compara, cancela y edita el mismo filtro sin duplicar el historial', async ({ page }) => {
  const id = (s: string) => page.getByTestId('raw-' + s);
  await openRaw(page);
  await expect.poll(() => sample(page)).toEqual(red);
  await id('exposure').fill('1');
  await expect.poll(() => sample(page)).toEqual([189, 69, 69, 255]);
  const brighter = await sample(page);
  await id('before').click();
  await expect.poll(() => sample(page)).toEqual(red);
  await id('split').click();
  await expect.poll(() => sample(page, .25)).toEqual(red);
  await expect.poll(() => sample(page, .75)).toEqual(brighter);
  await id('cancel').click();
  await expect(rows(page)).toHaveCount(0);
  await page.keyboard.press('Control+Shift+a');
  await expect(id('exposure')).toHaveValue('0');
  await id('exposure').fill('1');
  await expect.poll(() => sample(page)).toEqual(brighter);
  await id('apply').click();
  await expect(rows(page)).toHaveCount(1);
  await id('reopen').click();
  await expect(id('exposure')).toHaveValue('1');
  await id('exposure').fill('-1');
  await expect.poll(async () => (await sample(page))[0]).toBeLessThan(110);
  await id('apply').click();
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await rows(page).first().dblclick();
  await expect(id('exposure')).toHaveValue('1');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await expect(rows(page)).toHaveCount(0);
  await page.keyboard.press('Control+y');
  await expect(rows(page)).toHaveCount(1);
});

test('máscara local, preset, guardado .cami y exportación PNG conservan el revelado', async ({ page }) => {
  test.setTimeout(60000);
  const id = (s: string) => page.getByTestId('raw-' + s);
  await openRaw(page);
  await id('tab-2').click();
  await page.getByTestId('preset-raw-5').click();
  await expect.poll(async () => { const [r, g, b] = await sample(page); return Math.max(r, g, b) - Math.min(r, g, b); }).toBeLessThan(2);
  await id('reset').click();
  await expect.poll(() => sample(page)).toEqual(red);
  await id('tab-1').click();
  await id('add-mask').click();
  await id('mask-exposure').fill('1');
  await expect.poll(() => sample(page)).toEqual([189, 69, 69, 255]);
  const adjusted = await sample(page);
  await expect.poll(() => sample(page, .9, .8)).toEqual(red);
  await id('apply').click();
  const file = page.getByRole('button', { name: 'Archivo', exact: true });
  await file.click();
  const copy = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar una copia' }).click();
  await page.locator('input[accept^=".cami"]').setInputFiles({
    name: 'Revelado.cami', mimeType: 'application/zip', buffer: await readFile(await (await copy).path()),
  });
  await expect(page.getByTestId('document-tabs-bar').getByRole('tab')).toHaveCount(2);
  await rows(page).first().dblclick();
  await id('tab-1').click();
  await expect(id('mask-exposure')).toHaveValue('1');
  await expect.poll(() => sample(page)).toEqual(adjusted);
  await id('cancel').click();
  await file.click();
  await page.getByRole('button', { name: /Exportar como\.\.\./i }).click();
  await page.getByTestId('export-format-png').click();
  const png = page.waitForEvent('download');
  await page.getByTestId('export-submit-btn').click();
  const buffer = await readFile(await (await png).path());
  const actual = await page.evaluate(async data => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))]));
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.drawImage(image, image.width / 2, image.height / 2, 1, 1, 0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  }, buffer.toString('base64'));
  expect(actual).toEqual(adjusted);
});

test('una capa rasterizada conserva su origen y permite combinar detalle, color y efectos', async ({ page }) => {
  test.setTimeout(60000);
  const id = (s: string) => page.getByTestId('raw-' + s);
  const layer = page.locator('[data-layer-id]').first();
  await layer.click({ button: 'right' });
  await page.getByText('Rasterizar capa', { exact: true }).click();
  await openRaw(page);
  await expect(page.getByText(/Se convertirá en objeto inteligente/)).toBeVisible();
  await expect.poll(() => sample(page)).toEqual(red);
  await id('section-detail').click();
  await id('colorNoise').fill('15');
  await id('sharpen').fill('32');
  await id('section-effects').click();
  await id('texture').fill('15');
  await id('clarity').fill('25');
  await id('vignette').fill('-45');
  await id('exposure').fill('1');
  await expect.poll(async () => (await sample(page))[0]).toBeGreaterThan(180);
  await expect.poll(async () => (await sample(page, .94, .96))[0]).toBeLessThan(180);
  await id('apply').click();
  await expect(rows(page)).toHaveCount(1);
  await id('reopen').click();
  await id('section-detail').click();
  await expect(id('colorNoise')).toHaveValue('15');
  await id('before').click();
  await expect.poll(() => sample(page)).toEqual(red);
  await id('cancel').click();
  await page.keyboard.press('Control+z');
  await expect(rows(page)).toHaveCount(0);
  await openRaw(page);
  await expect(page.getByText(/Se convertirá en objeto inteligente/)).toBeVisible();
  await expect.poll(() => sample(page)).toEqual(red);
});
