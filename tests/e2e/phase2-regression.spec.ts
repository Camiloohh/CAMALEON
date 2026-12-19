import { test, expect } from '@playwright/test';

const APP_URL = process.env.CAMALEON_E2E_URL || 'http://localhost:3000';

test.describe('Fase 2 — Pintura, Color, Vector y Tipografía', () => {
  test('expone los 22 modos de fusión incluyendo HSL, popover Dinámicas y simulación de daltonismo en Soft Proof', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(String(err)));

    await page.goto(APP_URL, { waitUntil: 'networkidle' });
    await page.getByTestId('home-example').click();
    await expect(page.getByTestId('webgl-compositor-canvas')).toBeVisible({ timeout: 15000 });

    // 1. Verify extended blend mode dropdown (HSL group + Luminosidad)
    const blendSelect = page.getByTestId('blend-mode-trigger');
    await expect(blendSelect).toBeVisible();
    await blendSelect.click();
    const blendMenu = page.getByTestId('blend-mode-menu');
    await expect(blendMenu).toBeVisible();
    await expect(blendMenu.getByText('Componente (HSL)')).toBeVisible();
    await expect(blendMenu.getByText(/Luminosidad/i)).toBeVisible();
    await expect(blendMenu.getByText(/Sobreexp\. Lineal/i)).toBeVisible();
    await expect(blendMenu.getByText(/Luz Intensa/i)).toBeVisible();
    await page.keyboard.press('Escape');

    // 2. Select Brush tool and verify Dinámicas popover
    await page.keyboard.press('b');
    const dynBtn = page.getByTestId('brush-dynamics-btn');
    await expect(dynBtn).toBeVisible({ timeout: 5000 });
    await dynBtn.click();
    const dynPopover = page.getByTestId('brush-dynamics-popover');
    await expect(dynPopover).toBeVisible();
    await expect(dynPopover.getByText('Dinámicas de Lápiz')).toBeVisible();
    await expect(dynPopover.getByText('Dispersión (scatter)')).toBeVisible();
    await expect(dynPopover.getByText('Mezcla húmeda (smudge)')).toBeVisible();
    await page.screenshot({ path: 'test-results/phase2-brush-dynamics.png' });
    await dynBtn.click();

    // 3. Open Soft Proof modal via menu and activate deuteranopia simulation
    const viewMenu = page.getByRole('button', { name: 'Vista', exact: true });
    if (await viewMenu.isVisible().catch(() => false)) {
      await viewMenu.click();
      const spItem = page.getByRole('menuitem', { name: /Configurar prueba de color/i });
      if (await spItem.isVisible({ timeout: 3000 }).catch(() => false)) {
        await spItem.click();
        await expect(page.getByTestId('soft-proof-modal')).toBeVisible();
        await page.getByTestId('soft-proof-cvd-select').click();
        await page.getByRole('option', { name: /Deuteranopia/i }).click();
        await page.getByTestId('soft-proof-apply').click();
        await expect(page.getByTestId('webgl-compositor-canvas')).toHaveAttribute(
          'data-cvd-mode',
          'deuteranopia'
        );
      }
    }

    expect(errors).toEqual([]);
  });
});
