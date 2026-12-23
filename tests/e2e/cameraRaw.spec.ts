import { decodeExr } from '../../src/utils/codecs/exrCodec';
import { sampleHdrDcp, sampleLcp, sampleDcp, sampleDng, sampleDirectory } from '../helpers/adobeProfiles';
import { sampleExif } from '../helpers/sampleExif';
import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test.use({ serviceWorkers: 'block' });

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
    name: 'Retrato.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.locator('[data-layer-id]').first()).toContainText('Retrato');
});

async function openRaw(page: Page) {
  await page.getByRole('button', { name: 'Filtro', exact: true }).click();
  await page.getByTestId('menu-filtro-item-camera-raw').click();
  await page.getByTestId('camera-raw-modal').waitFor();
}
const sample = (page: Page, x = 0.5, y = 0.5) =>
  page
    .getByTestId('raw-preview')
    .evaluate(
      (el: HTMLCanvasElement, p) =>
        Array.from(el.getContext('2d')!.getImageData(el.width * p.x, el.height * p.y, 1, 1).data),
      { x, y }
    );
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
  await expect.poll(() => sample(page, 0.25)).toEqual(red);
  await expect.poll(() => sample(page, 0.75)).toEqual(brighter);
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
  await expect
    .poll(async () => {
      const [r, g, b] = await sample(page);
      return Math.max(r, g, b) - Math.min(r, g, b);
    })
    .toBeLessThan(2);
  await id('reset').click();
  await expect.poll(() => sample(page)).toEqual(red);
  await id('tab-1').click();
  await id('add-mask').click();
  await id('mask-exposure').fill('1');
  await expect.poll(() => sample(page)).toEqual([189, 69, 69, 255]);
  const adjusted = await sample(page);
  await expect.poll(() => sample(page, 0.9, 0.8)).toEqual(red);
  await id('apply').click();
  await saveAndReopen(page);
  const file = page.getByRole('button', { name: 'Archivo', exact: true });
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
  const actual = await page.evaluate(async (data) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
    const ctx = document.createElement('canvas').getContext('2d')!;
    ctx.drawImage(image, image.width / 2, image.height / 2, 1, 1, 0, 0, 1, 1);
    return Array.from(ctx.getImageData(0, 0, 1, 1).data);
  }, buffer.toString('base64'));
  expect(actual).toEqual(adjusted);
});

test('Camera Raw aplica detalle, color y efectos sobre los píxeles de una capa rasterizada', async ({
  page,
}) => {
  test.setTimeout(60000);
  const id = (s: string) => page.getByTestId('raw-' + s);
  const layer = page.locator('[data-layer-id]').first();
  await layer.click({ button: 'right' });
  await page.getByText('Rasterizar capa', { exact: true }).click();
  await openRaw(page);
  await expect(page.getByText(/Píxeles de la capa/)).toBeVisible();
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
  await expect.poll(async () => (await sample(page, 0.94, 0.96))[0]).toBeLessThan(180);
  await id('apply').click();
  await expect(page.getByTestId('camera-raw-modal')).toBeHidden();
  await expect(rows(page)).toHaveCount(0);
  await openRaw(page);
  await expect(id('exposure')).toHaveValue('0');
  await expect.poll(async () => (await sample(page))[0]).toBeGreaterThan(180);
  await id('cancel').click();
  await page.keyboard.press('Control+z');
  await expect(rows(page)).toHaveCount(0);
  await openRaw(page);
  await expect(page.getByText(/Píxeles de la capa/)).toBeVisible();
  await expect.poll(() => sample(page)).toEqual(red);
});

async function saveAndReopen(page: Page) {
  const file = page.getByRole('button', { name: 'Archivo', exact: true });
  await file.click();
  const copy = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar una copia' }).click();
  await page.locator('input[accept^=".cami"]').setInputFiles({
    name: 'Revelado.cami',
    mimeType: 'application/zip',
    buffer: await readFile(await (await copy).path()),
  });
  await expect(page.getByTestId('document-tabs-bar').getByRole('tab')).toHaveCount(2);
}

test('IA usa el consentimiento y conserva sujeto y fondo en una sola capa', async ({ page }) => {
  test.setTimeout(65000);
  // Substitute only the model worker. Exercise consent, prompts, alpha storage, WebGL and reopening.
  await page.evaluate(() => {
    const fixture = new Blob(
      [
        `self.onmessage = ({data:{id,type,payload}}) => {
      let result=true;
      if(type==='detect')result=[{id:'one',label:'Persona',score:.9,box:{x:20,y:20,width:240,height:120}}];
      if(type==='segment'){
        const {width,height,prompt}=payload;
        if(prompt.box.x!==20 || width!==640 || height!==360)throw Error('Capa o caja incorrecta');
        const alphaMask = new Uint8ClampedArray(width*height);
        alphaMask.fill(255,0,width*height/2);
        result={width,height,alphaMask,score:.99};
      }
      postMessage({id,type:'result',result});
    }`,
      ],
      { type: 'text/javascript' }
    );
    window.Worker = new Proxy(window.Worker, {
      construct(WorkerType, args) {
        if (String(args[0]).includes('/aiWorker')) args[0] = URL.createObjectURL(fixture);
        return Reflect.construct(WorkerType, args);
      },
    });
  });
  const id = (s: string) => page.getByTestId('raw-' + s);
  await openRaw(page);
  await id('tab-1').click();
  await id('subject').click();
  const download = page.getByRole('button', { name: /Descargar y usar/ });
  await expect(download).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(download).toBeHidden();
  await expect(page.getByTestId('camera-raw-modal')).toBeVisible();
  await id('subject').click();
  await download.click();
  await expect(page.getByText(/SlimSAM/).first()).toBeVisible();
  await download.click();
  await expect(id('subject-label')).toHaveText('Sujeto · Persona');
  await id('mask-exposure').fill('1');
  await expect.poll(() => sample(page, 0.5, 0.25)).toEqual([189, 69, 69, 255]);
  await expect.poll(() => sample(page, 0.5, 0.75)).toEqual(red);
  await id('background').click();
  await expect(id('subject-label')).toHaveText('Fondo · Persona');
  await id('mask-exposure').fill('-0.5');
  await expect.poll(async () => (await sample(page, 0.5, 0.75))[0]).toBeLessThan(130);
  await id('apply').click();
  await saveAndReopen(page);
  await rows(page).first().dblclick();
  await id('tab-1').click();
  await expect(id('subject-label')).toHaveText('Sujeto · Persona');
  await expect.poll(() => sample(page, 0.5, 0.25)).toEqual([189, 69, 69, 255]);
  await expect.poll(async () => (await sample(page, 0.5, 0.75))[0]).toBeLessThan(130);
});

test('los perfiles ICC y Lensfun se aplican y siguen editables', async ({ page }) => {
  test.setTimeout(60000);
  const { buildStandardIccProfileBytes } = await import('../../src/utils/colorManagement/iccProfiles');
  const id = (s: string) => page.getByTestId('raw-' + s);
  await openRaw(page);
  await id('tab-3').click();
  await expect(id('match')).toBeDisabled();
  await id('icc-file').setInputFiles({
    name: 'Prueba.icc',
    mimeType: 'application/vnd.iccprofile',
    buffer: Buffer.from(buildStandardIccProfileBytes('adobe-rgb')),
  });
  await expect(id('profile-amount')).toHaveValue('100');
  await expect.poll(async () => (await sample(page))[0]).toBeGreaterThan(145);
  await id('profile-amount').fill('0');
  await expect.poll(() => sample(page)).toEqual(red);
  await page.getByRole('textbox', { name: 'Cámara', exact: true }).fill('Canon EOS M50');
  await page.getByRole('button', { name: 'Canon EOS M50', exact: true }).click();
  const name = 'Canon EF-M 18-55mm f/3.5-5.6 IS STM';
  await page.getByRole('textbox', { name: 'Lente', exact: true }).fill(name);
  await page.getByRole('button', { name, exact: true }).click();
  await expect(id('lens-focal')).toHaveValue('18');
  await expect.poll(async () => (await sample(page, 98 / 640, 32 / 360))[0]).toBeGreaterThan(100);
  await id('lens-focal').fill('35');
  await id('profile-amount').fill('70');
  await id('apply').click();
  await saveAndReopen(page);
  await rows(page).first().dblclick();
  await id('tab-3').click();
  await expect(id('lens-focal')).toHaveValue('35');
  await expect(id('profile-amount')).toHaveValue('70');
  await id('tab-1').click();
  await id('add-mask').click();
  const pin = page.locator('.raw-pin');
  await expect(pin).toBeVisible();
  const position = await pin.evaluate((el) => [parseFloat(el.style.left), parseFloat(el.style.top)]);
  expect(position[0]).toBeCloseTo(50, 0);
  expect(position[1]).toBeCloseTo(50, 0);
});

test('EXIF propone la calibración de la toma y espera confirmación', async ({ page }) => {
  const jpeg = await page.evaluate(
    () => document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]
  );
  const header = Buffer.from([255, 216, 255, 225, 0, 136, 69, 120, 105, 102, 0, 0]);
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: 'Toma.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.concat([header, sampleExif(), Buffer.from(jpeg, 'base64').subarray(2)]),
  });
  await expect(page.locator('[data-layer-id]').first()).toContainText('Toma');
  await openRaw(page);
  await page.getByTestId('raw-tab-3').click();
  await expect(page.getByTestId('raw-lens-amount')).toHaveCount(0);
  await page.getByTestId('raw-match').click({ timeout: 5000 });
  await expect(page.getByText(/Canon EF 50mm f\/1.8 STM · 50 mm/)).toBeVisible();
  await expect(page.getByTestId('raw-lens-amount')).toHaveValue('100');
});

test('DCP y LCP se editan, rechazan archivos dañados y sobreviven al guardado', async ({ page }) => {
  test.setTimeout(65000);
  const id = (s: string) => page.getByTestId('raw-' + s);
  const load = (target: string, name: string, buffer: Buffer) =>
    id(target).setInputFiles({ name, mimeType: 'application/octet-stream', buffer });
  await openRaw(page);
  await id('tab-3').click();
  await load('icc-file', 'Color.dcp', sampleDcp());
  await expect(id('dcp-mode')).toContainText('RGB');
  await expect.poll(async () => (await sample(page))[1]).toBeGreaterThan(75);
  await id('profile-amount').fill('0');
  await expect.poll(() => sample(page)).toEqual(red);
  await load('lcp-file', 'Zoom.lcp', sampleLcp());
  await expect(id('lens-focal')).toHaveValue('18');
  await expect.poll(async () => (await sample(page, 0.85, 0.8))[0]).toBeGreaterThan(140);
  await id('lens-vignette').fill('0');
  await id('lens-ca').fill('0');
  await expect.poll(async () => (await sample(page, 98 / 640, 32 / 360))[0]).toBeGreaterThan(100);
  await id('lens-amount').fill('0');
  await expect.poll(async () => (await sample(page, 98 / 640, 32 / 360))[0]).toBe(69);
  await load('lcp-file', 'Mal.lcp', Buffer.from('<!DOCTYPE root><root/>'));
  await expect(page.locator('.raw-profiles [role=alert]')).toContainText('XML');
  await expect(id('lens-focal')).toHaveValue('18');
  await load('lcp-file', 'Gran angular.lcp', sampleLcp(true));
  await expect(page.locator('.raw-profiles [role=alert]')).toHaveCount(0);
  await expect(id('lens-amount')).toHaveValue('100');
  await id('lens-focal').fill('30');
  await id('lens-ca').fill('70');
  await id('lens-vignette').fill('65');
  await id('profile-amount').fill('80');
  await expect.poll(async () => (await sample(page))[1]).toBeGreaterThan(65);
  const final = await sample(page, 0.85, 0.8);
  await id('apply').click();
  await saveAndReopen(page);
  await rows(page).first().dblclick();
  await id('tab-3').click();
  for (const [key, val] of [
    ['profile-amount', '80'],
    ['lens-ca', '70'],
    ['lens-vignette', '65'],
    ['lens-focal', '30'],
  ])
    await expect(id(key)).toHaveValue(val);
  await expect.poll(() => sample(page, 0.85, 0.8)).toEqual(final);
  await page.getByRole('button', { name: 'Quitar perfil LCP' }).click();
  await page.getByRole('button', { name: 'Quitar perfil de color' }).click();
  await expect.poll(() => sample(page)).toEqual(red);
});

test('Camera Raw distingue el sensor DNG de las imágenes RGB', async ({ page }) => {
  const { BUILTIN_COLOR_PROFILES } = await import('../../src/utils/colorManagement/iccProfiles');
  const matrix = sampleDirectory([[50964, 10, [...BUILTIN_COLOR_PROFILES.srgb.rgbToXyzD50]]]);
  const file = { name: 'Studio.dcp', mimeType: 'application/octet-stream', buffer: matrix };
  const id = (s: string) => page.getByTestId('raw-' + s);
  await openRaw(page);
  await id('tab-3').click();
  await id('icc-file').setInputFiles(file);
  await expect(page.locator('.raw-profiles [role=alert]')).toContainText('sensor');
  await id('cancel').click();
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: 'Sensor.dng',
    mimeType: 'image/x-adobe-dng',
    buffer: sampleDng(true),
  });
  await expect(page.locator('[data-layer-id]').first()).toContainText('Sensor');
  await openRaw(page);
  await id('tab-3').click();
  await id('icc-file').setInputFiles(file);
  await expect(id('dcp-mode')).toContainText('Calibración de sensor');
});

test('DCP HDR de tres iluminantes conserva luces en EXR al reabrir el proyecto', async ({ page }) => {
  test.setTimeout(65000);
  const id = (s: string) => page.getByTestId('raw-' + s);
  await openRaw(page);
  await id('tab-3').click();
  await id('icc-file').setInputFiles({
    name: 'Studio.dcp', mimeType: 'application/octet-stream', buffer: sampleHdrDcp(),
  });
  await expect(id('hdr')).toContainText('8 × blanco');
  await expect(id('illuminants')).toContainText('0% / 0% / 100%');
  const shoulder = page.getByLabel('Comprimir luces en SDR');
  await expect(shoulder).toBeChecked();
  await shoulder.uncheck();
  await id('apply').click();
  await saveAndReopen(page);
  await rows(page).first().dblclick();
  await id('tab-3').click();
  await expect(shoulder).not.toBeChecked();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /EXR lineal/ }).click(),
  ]);
  const exr = decodeExr(await readFile(await download.path()));
  expect([exr.width, exr.height]).toEqual([640, 360]);
  expect(exr.linearRgba[4 * 320]).toBeGreaterThan(1.9);
});

test('Camera Raw muestra la imagen completa aunque la máscara de capa sea negra', async ({ page }) => {
  const layer = page.locator('[data-layer-id]').first();
  const layerId = await layer.getAttribute('data-layer-id');
  await page.getByTestId('add-layer-mask-btn').click();
  await page.getByTestId('mask-thumb-' + layerId).click();
  await page.getByTestId('invert-mask-btn').click();
  await page.getByTestId('layer-thumb-' + layerId).click();
  await openRaw(page);
  await expect.poll(() => sample(page)).toEqual(red);
  await page.getByTestId('raw-exposure').fill('1');
  await expect.poll(() => sample(page)).toEqual([189, 69, 69, 255]);
  await page.getByTestId('raw-cancel').click();
  await expect(page.getByTestId('mask-thumb-' + layerId)).toBeVisible();
});
