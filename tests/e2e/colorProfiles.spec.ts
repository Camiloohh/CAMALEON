import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { decodeTiff, encodeTiff } from '../../src/utils/codecs/tiffCodec';
import { buildStandardIccProfileBytes as icc } from '../../src/utils/colorManagement/iccProfiles';

test('TIFF Display P3 conserva sus muestras y permite convertir a sRGB al exportar', async ({ page }) => {
  test.setTimeout(60000);
  await page.goto('/');
  await page.getByRole('button', { name: 'Nuevo proyecto', exact: true }).click();
  const pixels = new Uint8ClampedArray(64 * 64 * 4);
  for (let i = 0; i < pixels.length; i += 4) pixels.set([181, 120, 128, 255], i);
  const data = encodeTiff(pixels, 64, 64, { iccProfileBytes: icc('display-p3'), bitDepth: 16 });
  await page.getByTestId('new-doc-from-image-input').setInputFiles({
    name: 'Gama.tiff',
    mimeType: 'image/tiff',
    buffer: Buffer.from(data),
  });
  await expect(page.getByTestId('new-doc-colorspace')).toContainText('Display P3');
  await page.getByRole('button', { name: /Crear Proyecto/i }).click();
  await page.getByTestId('canvas-artboard').waitFor();
  async function save(srgb: boolean) {
    await page.getByRole('button', { name: 'Exportar', exact: true }).click();
    await page.getByTestId('export-format-tiff').click();
    await page.getByTestId('tiff-depth-16').click();
    await page.getByTestId('export-convert-srgb').setChecked(srgb);
    await page.getByTestId('export-embed-icc').check();
    const job = page.waitForEvent('download');
    await page.getByTestId('export-submit-btn').click();
    const output = decodeTiff(await readFile(await (await job).path()));
    if (await page.getByTestId('export-modal').isVisible()) await page.keyboard.press('Escape');
    return output;
  }
  const preserved = await save(false);
  expect(Array.from(preserved.rgba8.slice(0, 4))).toEqual([181, 120, 128, 255]);
  expect(Buffer.from(preserved.iccProfileBytes!).equals(Buffer.from(icc('display-p3')))).toBe(true);
  const converted = await save(true);
  expect(converted.rgba8[0]).toBeGreaterThan(185);
  expect(Buffer.from(converted.iccProfileBytes!).equals(Buffer.from(icc('srgb')))).toBe(true);
});
