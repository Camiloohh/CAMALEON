import { expect, test, type Page } from '@playwright/test';

const tabs = (page: Page) => page.getByTestId('document-tabs-bar').getByRole('tab');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const create = (page: Page) => page.getByRole('button', { name: /Crear Proyecto/i }).click();

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home-screen')).toBeVisible();
  await expect(page.getByTestId('canvas-artboard')).toHaveCount(0);
});

test('Inicio crea solo el documento elegido y retoma el original desde Favoritos', async ({ page }) => {
  await button(page, 'Nuevo proyecto').click();
  await expect(page.locator('#new-doc-width')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tabs(page)).toHaveCount(0);
  await page.getByTestId('home-category').click();
  await page.getByTestId('home-category-option-print').click();
  await page.getByRole('button', { name: /A4 Impresión/ }).click();
  await expect(page.locator('#new-doc-width')).toHaveValue('210');
  await expect(page.locator('#new-doc-height')).toHaveValue('297');
  await create(page);
  await expect(tabs(page)).toHaveCount(1);
  await expect(page.getByTestId('canvas-artboard')).toHaveCSS('width', '2480px');
  await expect(page.getByTestId('canvas-artboard')).toHaveCSS('height', '3508px');
  const id = await tabs(page).getAttribute('data-testid');
  await button(page, 'Inicio').click();
  await button(page, 'Añadir a favoritos').click();
  await page.getByText('Historia', { exact: true }).click();
  await create(page);
  await expect(tabs(page)).toHaveCount(2);
  await button(page, 'Inicio').click();
  await expect(page.getByTestId('home-project')).toHaveCount(2);
  await button(page, 'Lista').click();
  await page.getByTestId('home-order').click();
  await page.getByTestId('home-order-option-old').click();
  await expect(page.getByTestId('home-project').first()).toContainText('2480');
  await page.getByRole('searchbox').fill('prueba');
  await expect(page.getByText('Sin resultados')).toBeVisible();
  await button(page, 'Favoritos').click();
  await expect(page.getByTestId('home-project')).toHaveCount(1);
  await page.getByTestId('home-project').getByText(/2480/).click();
  await expect(tabs(page)).toHaveCount(2);
  await expect(page.getByTestId(id!)).toHaveAttribute('aria-selected', 'true');
});

test('soltar una imagen usa sus dimensiones y no modifica el ejemplo', async ({ page }) => {
  await page.getByTestId('home-screen').evaluate(async element => {
    const canvas = document.createElement('canvas');
    canvas.width = 353;
    canvas.height = 189;
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!)));
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([blob], 'Muestra.png', { type: 'image/png' }));
    element.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }));
  });
  await expect(page.getByTestId('new-doc-from-image-selected')).toBeVisible();
  await create(page);
  await expect(tabs(page)).toHaveCount(1);
  await expect(tabs(page)).toContainText('Muestra');
  await expect(page.getByTestId('canvas-artboard')).toHaveCSS('width', '353px');
  await expect(page.getByTestId('canvas-artboard')).toHaveCSS('height', '189px');
});

test('Inicio respeta el tema guardado y cabe en una ventana estrecha', async ({ page }) => {
  await button(page, 'Configuración').click();
  await page.getByText('Personalización', { exact: true }).click();
  await page.getByTestId('theme-preset-minimal-ivory').click();
  await page.getByTestId('settings-save-btn').click();
  await page.reload();
  await expect(button(page, 'Nuevo proyecto')).toHaveCSS('background-color', 'rgb(3, 105, 161)');
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(button(page, 'Abrir archivo')).toBeInViewport();
  expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('Borradores retoma la pestaña con cambios y la recuperación al reiniciar no añade el ejemplo', async ({ page }) => {
  await page.getByTestId('home-example').click();
  await button(page, 'Duplicar capa').click();
  await expect(tabs(page)).toHaveAttribute('data-has-unsaved', 'true');
  await button(page, 'Inicio').click();
  await page.getByRole('button', { name: /^Borradores/ }).click();
  const entry = page.getByTestId('home-project');
  await expect(entry).toBeVisible({ timeout: 15000 });
  await entry.getByText('Abierto').click();
  await expect(tabs(page)).toHaveCount(1);
  await expect(tabs(page)).toHaveAttribute('data-has-unsaved', 'true');
  await page.reload();
  await button(page, 'Recuperar proyecto').click();
  await expect(tabs(page)).toHaveCount(1);
  await expect(tabs(page)).toHaveAttribute('data-has-unsaved', 'true');
});

test('un .cami vinculado se puede reabrir desde Inicio tras recargar', async ({ page }) => {
  await page.evaluate(() => {
    // Use Chromium's private file system so IndexedDB stores a real, cloneable handle.
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: async () => (await navigator.storage.getDirectory()).getFileHandle('Portada.cami', { create: true }),
    });
  });
  await page.getByText('Full HD', { exact: true }).click();
  await create(page);
  await button(page, 'Archivo').click();
  await page.getByRole('button', { name: /^Guardar como\.\.\./ }).click();
  await expect(tabs(page)).toContainText('Portada', { timeout: 15000 });
  await button(page, 'Inicio').click();
  await expect(page.getByTestId('home-project')).toContainText('Portada');
  await page.reload();
  await page.getByText('Abrir .cami', { exact: true }).click();
  await expect(tabs(page)).toHaveCount(1);
  await expect(tabs(page)).toContainText('Portada');
  await expect(tabs(page)).toHaveAttribute('data-has-unsaved', 'false');
});

test('Abrir ejemplo descarga NEOBOT bajo demanda sin reemplazar el proyecto abierto', async ({ page }) => {
  test.setTimeout(90000);
  const psd = '**/examples/NEOBOT.psd';
  let requests = 0;
  await page.route(psd, async route => {
    requests++;
    await route.continue();
  });
  await page.reload();
  await page.getByTestId('home-example').click();
  await expect(tabs(page)).toHaveCount(1);
  await button(page, 'Inicio').click();
  expect(requests).toBe(0);
  await page.getByTestId('home-neobot').click();
  await expect(tabs(page)).toHaveCount(2, { timeout: 60000 });
  await expect(tabs(page).last()).toContainText('NEOBOT');
  await expect(page.getByText('Relleno de color 1', { exact: true }).first()).toBeVisible();
  expect(requests).toBe(1);
});

test('NEOBOT edita las copias de un mismo objeto y permite deshacer el cambio', async ({ page }) => {
  test.setTimeout(120000);
  await page.getByTestId('home-neobot').click();
  await expect(tabs(page).last()).toContainText('NEOBOT', { timeout: 60000 });
  const editor = page.getByTestId('smart-object-content-modal');
  const open = async (name: string) => {
    await page.getByLabel(`Seleccionar contenido de ${name}`, { exact: true }).dblclick();
    await expect(editor).toBeVisible();
    return editor.getByAltText('Previsualización de contenido').getAttribute('src');
  };
  const original = await open('glare 2 copia');
  expect(original?.startsWith('data:image/jpeg')).toBe(true);
  await editor.getByRole('button', { name: 'Voltear horizontal' }).click();
  await page.getByTestId('save-smart-object-content-btn').click();
  await expect(editor).toBeHidden({ timeout: 30000 });
  const edited = await open('glare 2');
  expect(edited?.startsWith('data:image/png')).toBe(true);
  await editor.getByRole('button', { name: 'Cancelar' }).click();
  await page.keyboard.press('Control+z');
  expect((await open('glare 2 copia')) === original).toBe(true);
});
