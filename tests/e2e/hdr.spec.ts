import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { encodeExr, decodeExr } from '../../src/utils/codecs/exrCodec';
import { encodeTiff, decodeTiff } from '../../src/utils/codecs/tiffCodec';

test.use({ serviceWorkers: 'block' });
async function open(page: Page, name: string, bytes: Uint8Array, depth: number) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click();
  await page.getByTestId('new-doc-from-image-input').setInputFiles({
    name,
    mimeType: depth === 32 ? 'image/x-exr' : 'image/tiff',
    buffer: Buffer.from(bytes),
  });
  await expect(page.getByTestId('new-doc-depth')).toContainText(depth + ' bits');
  await page.getByRole('button', { name: /Crear Proyecto/i }).click();
  await page.getByTestId('canvas-artboard').waitFor();
}
async function exportAs(page: Page, format: 'exr' | 'tiff', depth: number) {
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  await page.getByTestId('export-format-' + format).click();
  if (format === 'exr') await page.getByTestId('exr-type-float').click();
  else {
    await page.getByTestId('tiff-depth-' + depth).click();
    await page.getByTestId('tiff-deflate').check();
  }
  const job = page.waitForEvent('download');
  await page.getByTestId('export-submit-btn').click();
  const out = await readFile(await (await job).path());
  if (await page.getByTestId('export-modal').isVisible()) await page.keyboard.press('Escape');
  return out;
}

test('EXR, exposición de documento, proyecto, TIFF ZIP y EXR conservan HDR', async ({ page }) => {
  test.setTimeout(65000);
  const samples = new Float32Array(64 * 64 * 4);
  for (let i = 0; i < samples.length; i += 4) samples.set([4.125, 0.12345, -0.02, 1], i);
  await open(page, 'Luces.exr', encodeExr(null, 64, 64, { pixelType: 'float' }, samples), 32);
  await page.getByTestId('menu-imagen-btn').click();
  await page.getByRole('button', { name: /^Tamaño de imagen/ }).click();
  await page.getByRole('button', { name: 'Color y HDR' }).click();
  await page.getByTestId('document-exposure').fill('-1');
  await page.getByTestId('apply-depth').click();
  await page.getByRole('button', { name: 'Archivo', exact: true }).click();
  const copy = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar una copia' }).click();
  await page.locator('input[accept^=".cami"]').setInputFiles({
    name: 'Luces.cami',
    mimeType: 'application/zip',
    buffer: await readFile(await (await copy).path()),
  });
  await expect(page.getByTestId('document-tabs-bar').getByRole('tab')).toHaveCount(2);
  const exr = decodeExr(await exportAs(page, 'exr', 32));
  expect(exr.linearRgba[0]).toBeCloseTo(2.0625, 6);
  expect(exr.linearRgba[1]).toBeCloseTo(0.061725, 6);
  expect(exr.linearRgba[2]).toBeCloseTo(-0.01, 6);
  const tiff = decodeTiff(await exportAs(page, 'tiff', 32));
  expect(tiff.linearRgba?.[0]).toBe(exr.linearRgba[0]);
});

test('TIFF de 16 bits conserva códigos que comparten una vista de 8 bits', async ({ page }) => {
  const samples = new Uint16Array(64 * 64 * 4);
  for (let i = 0; i < samples.length; i += 4) samples.set([30100, 30101, 30102, 65535], i);
  await open(
    page,
    'Rampa.tiff',
    encodeTiff(new Uint8Array(), 64, 64, { bitDepth: 16, compression: 'deflate' }, samples),
    16
  );
  const out = decodeTiff(await exportAs(page, 'tiff', 16));
  expect(Array.from(out.rgba16!.slice(0, 4))).toEqual([30100, 30101, 30102, 65535]);
});
