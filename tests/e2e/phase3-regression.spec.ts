import { test, expect } from '@playwright/test';

const APP_URL = process.env.CAMALEON_E2E_URL || 'http://localhost:3000';

test('Fase 3: OPFS swap settings, linear GPU toggle, and TIFF/EXR export UI', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL, { waitUntil: 'networkidle' });

  // Enter editor from Home screen
  await page.getByTestId('home-example').click();
  await expect(page.getByTestId('webgl-compositor-canvas')).toBeVisible({ timeout: 15000 });

  // 1. Open Settings modal -> verify Rendimiento, OPFS y GPU section
  await page.getByRole('button', { name: /Configuración/i }).first().click();
  const perfSection = page.getByTestId('performance-opfs-section');
  await expect(perfSection).toBeVisible();
  await perfSection.scrollIntoViewIfNeeded();
  await expect(page.getByTestId('active-backend-badge')).toBeVisible();

  const opfsToggle = page.getByTestId('opfs-swap-toggle');
  await expect(opfsToggle).toBeChecked();
  await opfsToggle.click();
  await expect(opfsToggle).not.toBeChecked();
  await opfsToggle.click();
  await expect(opfsToggle).toBeChecked();

  const gpuToggle = page.getByTestId('gpu-precision-16f-toggle');
  await expect(gpuToggle).toBeChecked();
  await page.screenshot({ path: '.playwright-cli/phase3-settings-opfs.png' });

  // Close settings
  await page.getByRole('button', { name: 'Cerrar' }).first().click();
  await expect(page.getByTestId('settings-modal')).not.toBeVisible();

  // 2. Open Export modal -> verify TIFF (8/16b) and EXR (HALF/FLOAT) options
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  await expect(page.getByTestId('export-modal')).toBeVisible();

  await page.getByTestId('export-format-tiff').click();
  await expect(page.getByTestId('tiff-export-options')).toBeVisible();
  await expect(page.getByTestId('tiff-depth-16')).toBeVisible();
  await page.getByTestId('tiff-depth-8').click();

  await page.getByTestId('export-format-exr').click();
  await expect(page.getByTestId('exr-export-options')).toBeVisible();
  await expect(page.getByTestId('exr-type-half')).toBeVisible();
  await expect(page.getByTestId('exr-type-float')).toBeVisible();
  await page.getByTestId('exr-type-float').click();

  await page.screenshot({ path: '.playwright-cli/phase3-export-exr.png' });

  expect(errors).toEqual([]);
});
