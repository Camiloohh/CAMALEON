/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { expect, test } from '@playwright/test';

const APP_URL = process.env.CAMALEON_E2E_URL || 'http://localhost:3000';

test('Phase 4: macros modal, version snapshots & comments, AVIF & sprite sheet export, i18n toggle', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });

  // Enter editor workspace via sample document
  const homeExample = page.getByTestId('home-example');
  await expect(homeExample).toBeVisible({ timeout: 20000 });
  await homeExample.click();
  await expect(page.getByTestId('webgl-compositor-canvas')).toBeVisible({ timeout: 20000 });

  // 1. Open Macros & Batch via Window menu (and test automation bridge)
  const bridgeCommands = await page.evaluate(() => {
    const api = (window as unknown as { __CAMALEON_COMMANDS__?: { listCommands: () => Array<{ id: string }> } })
      .__CAMALEON_COMMANDS__;
    return api ? api.listCommands().map(c => c.id) : [];
  });
  expect(bridgeCommands).toContain('app.openMacros');
  expect(bridgeCommands).toContain('doc.getInfo');

  await page.getByRole('button', { name: 'Ventana', exact: true }).click();
  await page.getByTestId('menu-ventana-macros-btn').click();
  const macrosModal = page.getByTestId('macros-batch-modal');
  await expect(macrosModal).toBeVisible();
  await page.getByTestId('macro-name-input').fill('Entrega Social');
  await page.getByTestId('macro-create-btn').click();
  await page.getByTestId('macro-add-step-btn').click();
  await page.getByTestId('macro-record-toggle').click();
  await expect(page.getByTestId('macro-record-toggle')).toContainText('Detener grabación');
  await page.screenshot({ path: '.playwright-cli/phase4-macros-modal.png' });
  await macrosModal.getByRole('button', { name: 'Cerrar ventana de macros' }).click();

  // 2. History panel -> Named Version Snapshot & Document Comment
  await page.getByRole('button', { name: /Historial/i }).first().click();
  await expect(page.getByTestId('history-panel')).toBeVisible();
  await page.getByTestId('history-tab-versions').click();
  await page.getByTestId('snapshot-name-input').fill('Antes de colorizar');
  await page.getByTestId('snapshot-save-btn').click();
  await expect(page.getByTestId('snapshot-item').first()).toContainText('Antes de colorizar');

  await page.getByTestId('history-tab-comments').click();
  await page.getByTestId('comment-text-input').fill('Revisar contraste del logo');
  await page.getByTestId('comment-add-btn').click();
  await expect(page.getByTestId('comment-item').first()).toContainText('Revisar contraste del logo');
  await page.screenshot({ path: '.playwright-cli/phase4-history-comments.png' });

  // 3. Export modal -> verify AVIF entry & Sprite Sheet export control
  await page.getByTestId('navbar-export-btn').click();
  const exportModal = page.getByTestId('export-modal');
  await expect(exportModal).toBeVisible();
  await expect(page.getByTestId('export-format-avif')).toBeVisible();
  await expect(page.getByTestId('sprite-sheet-export-box')).toBeVisible();
  await page.waitForTimeout(150);
  await page.screenshot({ path: '.playwright-cli/phase4-export-modern.png' });
  await exportModal.getByRole('button', { name: 'Cerrar ventana' }).click();

  // 4. Settings -> switch language Español -> English -> verify navbar updates -> restore Español
  await page.getByTestId('navbar-settings-btn').click();
  await expect(page.getByTestId('settings-language-section')).toBeVisible();
  await page.getByTestId('settings-lang-en').click();
  await expect(page.getByTestId('navbar-export-btn')).toContainText('Export');
  await expect(page.getByTestId('navbar-settings-btn')).toContainText('Settings');
  await page.screenshot({ path: '.playwright-cli/phase4-settings-en.png' });

  // Restore Spanish default
  await page.getByTestId('settings-lang-es').click();
  await expect(page.getByTestId('navbar-export-btn')).toContainText('Exportar');
});
