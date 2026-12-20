import { expect, test } from '@playwright/test';

const APP_URL = process.env.CAMALEON_E2E_URL || 'http://localhost:3000';

test.describe('Fase 5 — 3D PBR Preview, Plugins SDK v2 Catalog & Starter Templates', () => {
  test('renders home templates, opens PBR 1K template into 3D viewer, and verifies expanded plugin catalog', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(APP_URL, { waitUntil: 'domcontentloaded' });

    // 1. Verify Home screen starter templates gallery and capture screenshot
    const templatesSection = page.getByTestId('home-templates');
    await expect(templatesSection).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('home-template-pbr-material-1k')).toBeVisible();
    await page.screenshot({ path: 'test-results/phase5-home-templates.png', fullPage: false });

    // 2. Open the PBR 1K starter template directly into the editor
    await page.getByTestId('home-template-pbr-material-1k').click();
    await expect(page.getByTestId('webgl-compositor-canvas')).toBeVisible({ timeout: 15000 });

    // 3. Open Ventana -> Vista previa 3D PBR...
    await page.getByRole('button', { name: 'Ventana' }).click();
    await page.getByTestId('menu-ventana-pbr3d-btn').click();
    await expect(page.getByTestId('pbr-3d-modal')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('pbr-3d-canvas')).toBeVisible({ timeout: 15000 });

    // Wait a moment for Three.js RoomEnvironment & textures to draw, then switch to cube + warm sunset
    await page.waitForTimeout(600);
    await page.getByTestId('pbr-mesh-cube').click();
    await page.getByTestId('pbr-light-warm-sunset').click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: 'test-results/phase5-pbr-3d-preview.png', fullPage: false });

    // Test collapsing and re-expanding bottom control dock
    await page.getByTestId('pbr-3d-dock-toggle').click();
    await expect(page.getByTestId('pbr-mesh-sphere')).not.toBeVisible();
    await page.getByTestId('pbr-3d-dock-toggle').click();
    await expect(page.getByTestId('pbr-mesh-sphere')).toBeVisible();

    // Close 3D preview
    await page.getByTestId('pbr-3d-close').click();
    await expect(page.getByTestId('pbr-3d-modal')).not.toBeVisible();

    // 4. Open Ventana -> Gestionar plugins... -> Directorio tab
    await page.getByRole('button', { name: 'Ventana' }).click();
    await page.getByTestId('menu-ventana-plugins-btn').click();
    await page.getByRole('button', { name: /Directorio/i }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'test-results/phase5-plugins-catalog.png', fullPage: false });

    // Verify new official SDK v2 starter plugins appear in directory
    await expect(page.getByText('Ruido Procedural y Grano (SDK v2)')).toBeVisible();
    await expect(page.getByText('Armonías Cromáticas (SDK v2)')).toBeVisible();
    await expect(page.getByText('Exportador Atlas de Sprites JSON (SDK v2)')).toBeVisible();
    await expect(page.getByText('Guías de Zonas Seguras Sociales (SDK v2)')).toBeVisible();

    expect(errors, `Unexpected page errors: ${errors.join('\n')}`).toHaveLength(0);
  });
});
