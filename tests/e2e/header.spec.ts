import { expect, test, type Page } from '@playwright/test';

const nav = (page: Page) => page.getByRole('navigation', { name: 'Menú principal' });
const menu = (page: Page, name: string) => nav(page).getByRole('button', { name, exact: true });
const item = (page: Page, name: RegExp) => nav(page).getByRole('button', { name });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await expect(page.getByTestId('canvas-artboard')).toBeVisible();
});

test('los ocho menús caben en una ventana baja y permiten navegar con flechas', async ({ page }) => {
  await page.setViewportSize({width: 1180, height: 400});
  const triggers = nav(page).locator('[data-trigger]');
  await expect(triggers).toHaveCount(8);
  for (const trigger of await triggers.all()) {
    await trigger.click();
    const panel = nav(page).locator('[data-menu-root] > [data-menu-panel]');
    await expect(panel).toBeInViewport({ ratio: 0.99 });
    await trigger.press('ArrowDown');
    await expect(panel.locator('button:enabled').first()).toBeFocused();
    await page.keyboard.press('End');
    await expect(panel.locator('button:enabled').last()).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(panel).toHaveCount(0);
  }
  await menu(page, 'Archivo').press('ArrowRight');
  await expect(menu(page, 'Edición')).toBeFocused();
  await page.keyboard.press('Control+n');
  await expect(page.locator('[data-active-modal="new-doc"]')).toBeVisible();
});

test('Filtro mantiene la categoría al hacer clic y abre el filtro elegido', async ({ page }) => {
  await menu(page, 'Filtro').click();
  const blur = page.getByTestId('menu-filtro-cat-blur');
  await blur.hover();
  await blur.click();
  await expect(blur).toHaveAttribute('aria-expanded','true');
  await page.getByTestId('menu-filtro-item-gaussian-blur').click();
  await expect(page.locator('[data-active-modal="filter-confirm"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await menu(page, 'Filtro').click();
  await item(page, /^Invertir colores/).click();
  await expect(page.getByTestId('raster-adjustment-confirm-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+m');
  await expect(page.getByTestId('raster-adjustment-confirm-modal')).toBeVisible();
});

test('Seleccionar y Capa separan la copia completa del recorte y respetan el bloqueo', async ({ page }) => {
  const layers = page.locator('[data-layer-id]');
  const count = await layers.count();
  await menu(page, 'Seleccionar').click();
  await expect(item(page, /^Cargar selección/)).toBeDisabled();
  await item(page, /^Todo/).click();
  await menu(page, 'Capa').click();
  await expect(item(page, /^Duplicar selección/)).toBeEnabled();
  await menu(page, 'Duplicar capa').click();
  await expect(layers).toHaveCount(count + 1);
  await layers.first().getByTitle('Bloquear', { exact: true }).click();
  await menu(page, 'Edición').click();
  await expect(item(page, /^Cortar selección/)).toBeDisabled();
  await menu(page, 'Imagen').click();
  await page.getByTestId('menu-imagen-ajustes-btn').click();
  await expect(page.getByTestId('menu-imagen-adj-invert')).toBeDisabled();
  await menu(page, 'Filtro').click();
  await expect(item(page, /^Invertir colores/)).toBeDisabled();
});

test('Vista actualiza la cuadrícula y Ventana abre paneles y vuelve a centrar el lienzo', async ({ page }) => {
  await menu(page, 'Vista').click();
  const grid = page.getByTestId('menu-show-grid-btn');
  const checked = await grid.getAttribute('aria-pressed');
  await grid.click();
  await menu(page, 'Vista').click();
  await expect(grid).toHaveAttribute('aria-pressed', String(checked !== 'true'));
  await menu(page, 'Ventana').click();
  await menu(page, 'Historial').click();
  await expect(page.getByTestId('sidebar-tab-history')).toHaveAttribute('aria-pressed','true');
  await menu(page, 'Ventana').click();
  await item(page, /^Zoom al 200/).click();
  await page.setViewportSize({width: 1220, height: 680});
  await menu(page, 'Ventana').click();
  await item(page, /^Ajustar a pantalla/).click();
  await expect.poll(async () => {
    const canvas = await page.getByTestId('canvas-artboard').boundingBox();
    const viewport = await page.getByTestId('webgl-compositor-canvas').boundingBox();
    if (!canvas || !viewport) return false;
    return canvas.width <= viewport.width && canvas.height <= viewport.height &&
      Math.abs(canvas.x + canvas.width / 2 - viewport.x - viewport.width / 2) < 1 &&
      Math.abs(canvas.y + canvas.height / 2 - viewport.y - viewport.height / 2) < 1;
  }).toBe(true);
});

test('Archivo importa varios SVG como capas vectoriales desde un solo selector', async ({ page }) => {
  await menu(page, 'Archivo').click();
  const picker = page.waitForEvent('filechooser');
  await item(page, /^Importar imágenes o SVG/).click();
  const chooser = await picker;
  expect(chooser.isMultiple()).toBe(true);
  await chooser.setFiles(['red', 'blue'].map(color => ({
    name: color + '.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50">' +
      '<rect width="50" height="50" fill="' + color + '"/></svg>'),
  })));
  await expect(page.locator('[data-layer-id^="layer_svg_"]')).toHaveCount(2);
});

test('Escape cierra el menú sin cancelar la transformación en curso', async ({ page }) => {
  const transform = page.getByTestId('free-transform-hud');
  await page.keyboard.press('Alt+t');
  await expect(transform).toBeVisible();
  const view = menu(page, 'Vista');
  await view.press('Enter');
  await expect(view).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(view).toHaveAttribute('aria-expanded', 'false');
  await expect(transform).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(transform).toBeHidden();
});
