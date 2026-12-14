import { expect, test } from '@playwright/test';

test.describe('Camaleon Studio E2E Smoke', () => {
  test('boots cleanly, supports multi-document tabs, recent/recovery menu, tools, and export controls', async ({
    page,
  }) => {
    const runtimeErrors: string[] = [];
    page.on('pageerror', err => {
      runtimeErrors.push(`pageerror: ${err.message}`);
    });
    page.on('console', msg => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (
          text.includes('Uncaught') ||
          text.includes('TypeError') ||
          text.includes('ReferenceError')
        ) {
          runtimeErrors.push(`console.error: ${text}`);
        }
      }
    });

    await page.goto('/');

    // 1. Boot, canvas artboard, DocumentTabsBar, and PWA manifest link
    const artboard = page.locator('[data-testid="canvas-artboard"]');
    const tabsBar = page.locator('[data-testid="document-tabs-bar"]');
    await expect(artboard).toBeVisible();
    await expect(tabsBar).toBeVisible();
    await expect(page.locator('[data-testid^="doc-tab-"]')).toHaveCount(1);

    const manifestHref = await page
      .locator('link[rel="manifest"]')
      .first()
      .getAttribute('href');
    expect(manifestHref).toBeTruthy();

    // 2. Multi-Document Workspace Tabs: create 2nd tab, switch back, close 2nd tab
    await page.locator('[data-testid="new-doc-tab-btn"]').click();
    await expect(page.locator('[data-active-modal="new-doc"]')).toBeVisible();

    await page.getByRole('button', { name: /Crear Proyecto/i }).click();
    const docTabs = page.locator('[data-testid^="doc-tab-"]');
    await expect(docTabs).toHaveCount(2);

    const firstTabTestId = await docTabs.nth(0).getAttribute('data-testid');
    const secondTabTestId = await docTabs.nth(1).getAttribute('data-testid');
    expect(firstTabTestId).toBeTruthy();
    expect(secondTabTestId).toBeTruthy();

    if (firstTabTestId) {
      await page.locator(`[data-testid="${firstTabTestId}"]`).click();
      await expect(
        page.locator('[data-testid^="doc-tab-"][data-active="true"]')
      ).toHaveAttribute('data-testid', firstTabTestId);
    }

    if (secondTabTestId) {
      const tab2Id = secondTabTestId.replace('doc-tab-', '');
      await page.locator(`[data-testid="close-doc-tab-${tab2Id}"]`).click();
      await expect(docTabs).toHaveCount(1);
    }

    // 3. Tool switching + Archivo -> Recientes y borradores submenu
    await page.keyboard.press('b');
    await expect(page.locator('.camaleon-ui-chrome[data-active-tool="brush"]')).toBeVisible();
    await page.keyboard.press('v');
    await expect(page.locator('.camaleon-ui-chrome[data-active-tool="select"]')).toBeVisible();

    await page.getByRole('button', { name: 'Archivo', exact: true }).click();
    await page.locator('[data-testid="menu-recent-projects-btn"]').click();
    await expect(page.locator('[data-testid="recent-projects-submenu"]')).toBeVisible();

    // 4. Open ExportModal and validate scope, scale @2x, PDF CMYK/bleed, and PSD CMYK controls
    await page.getByRole('button', { name: /Exportar como\.\.\./i }).click();
    await expect(page.locator('[data-testid="export-submit-btn"]')).toBeVisible();
    await expect(page.locator('[data-testid="export-scope-document"]')).toBeVisible();
    await expect(page.locator('[data-testid="export-scope-active-layer"]')).toBeVisible();
    await expect(page.locator('[data-testid="export-scale-2x"]')).toBeVisible();

    await page.locator('[data-testid="export-format-pdf"]').click();
    await expect(page.locator('[data-testid="pdf-mode-hybrid"]')).toBeVisible();
    await expect(page.locator('[data-testid="pdf-crop-marks"]')).toBeVisible();
    await expect(page.locator('[data-testid="pdf-cmyk-mode"]')).toBeVisible();
    await expect(page.locator('[data-testid="pdf-bleed-3mm"]')).toBeVisible();

    await page.locator('[data-testid="export-format-psd"]').click();
    await expect(page.locator('[data-testid="psd-mode-cmyk"]')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('[data-active-modal="none"]')).toBeVisible();

    // 5. UX & Accessibility checks: lang="es", unlocked browser zoom outside canvas, accessible modals & UI scale
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    const viewportContent = await page.locator('meta[name="viewport"]').getAttribute('content');
    expect(viewportContent).toBeTruthy();
    expect(viewportContent).not.toContain('user-scalable=no');
    expect(viewportContent).not.toContain('maximum-scale=1');

    const canvasWorkspaceTouchAction = await page
      .locator('[data-testid="canvas-artboard"]')
      .evaluate(el => {
        let cur: HTMLElement | null = el as HTMLElement;
        while (cur) {
          if (getComputedStyle(cur).touchAction === 'none') return 'none';
          cur = cur.parentElement;
        }
        return 'other';
      });
    expect(canvasWorkspaceTouchAction).toBe('none');

    const settingsTrigger = page.getByRole('button', { name: 'Configuración', exact: true });
    await settingsTrigger.click();
    const dialog = page.locator('[role="dialog"][aria-modal="true"]');
    await expect(dialog).toBeVisible();
    await page.getByRole('button', { name: /Personalización/i }).click();
    await page.locator('[data-testid="ui-scale-preset-120"]').click();
    await expect(page.locator('[data-testid="ui-scale-value"]')).toHaveText('120%');
    const uiScaleVar = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--camaleon-ui-scale').trim()
    );
    expect(uiScaleVar).toBe('1.2');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-active-modal="none"]')).toBeVisible();

    // 6. Assert zero uncaught runtime console/page errors
    expect(runtimeErrors).toEqual([]);
  });
});
