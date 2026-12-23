import { test, expect, type Page } from '@playwright/test';

async function sampleCanvasSum(page: Page): Promise<number> {
  return page.getByTestId('webgl-compositor-canvas').evaluate((el: HTMLCanvasElement) => {
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 72;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(el, 0, 0, c.width, c.height);
    return ctx.getImageData(0, 0, c.width, c.height).data.reduce((sum, ch) => sum + ch, 0);
  });
}

async function importSolidLayer(page: Page, name: string, color: string) {
  const png = await page.evaluate(hex => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 240;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, 320, 240);
    return c.toDataURL('image/png').split(',')[1];
  }, color);
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: `${name}.png`,
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.locator('[data-layer-id]').first()).toContainText(name);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply(target, canvas, args) {
        if (args[0] === 'webgl2') {
          args[1] = { ...args[1], preserveDrawingBuffer: true };
        }
        return Reflect.apply(target, canvas, args);
      },
    });
  });
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await expect(page.getByTestId('webgl-compositor-canvas')).toBeVisible();
});

test('máscara de capa: añadir, invertir y desactivar/reactivar sin perder píxeles', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await importSolidLayer(page, 'CapaMascara', '#d9483b');
  const firstLayer = page.locator('[data-layer-id]').first();
  const layerId = (await firstLayer.getAttribute('data-layer-id'))!;
  const beforeMask = await sampleCanvasSum(page);

  await page.getByTestId('add-layer-mask-btn').click();
  const maskThumb = page.getByTestId(`mask-thumb-${layerId}`);
  await expect(maskThumb).toBeVisible();
  await maskThumb.click();

  await expect(page.getByTestId('invert-mask-btn')).toBeVisible();
  await page.getByTestId('invert-mask-btn').click();
  await expect.poll(() => sampleCanvasSum(page)).not.toBe(beforeMask);
  const invertedSum = await sampleCanvasSum(page);

  await page.getByTestId('toggle-mask-enabled-btn').click();
  await expect.poll(() => sampleCanvasSum(page)).toBe(beforeMask);

  await page.getByTestId('toggle-mask-enabled-btn').click();
  await expect.poll(() => sampleCanvasSum(page)).toBe(invertedSum);

  // Selecting the mask and pressing Delete must remove ONLY the mask, keeping the layer intact
  await maskThumb.click();
  await expect(page.locator('[data-edit-target="mask"]')).toBeAttached();
  await page.keyboard.press('Delete');
  await expect(maskThumb).not.toBeVisible();
  await expect(page.locator(`[data-layer-id="${layerId}"]`)).toBeVisible();
  await expect(page.locator('[data-edit-target="layer"]')).toBeAttached();

  // Undo restores the mask; Backspace also removes ONLY the mask
  await page.keyboard.press('Control+z');
  await expect(maskThumb).toBeVisible();
  await maskThumb.click();
  await expect(page.locator('[data-edit-target="mask"]')).toBeAttached();
  await page.keyboard.press('Backspace');
  await expect(maskThumb).not.toBeVisible();
  await expect(page.locator(`[data-layer-id="${layerId}"]`)).toBeVisible();

  // Pressing Delete again now that the layer itself is targeted deletes the layer
  await page.keyboard.press('Delete');
  await expect(page.locator(`[data-layer-id="${layerId}"]`)).not.toBeVisible();
  expect(errors).toEqual([]);
});

test('operaciones multicapa: duplicar, multiseleccionar y eliminar con el botón de papelera', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  const layers = page.locator('[data-layer-id]');
  const initialIds = await layers.evaluateAll(els => els.map(el => el.getAttribute('data-layer-id') || ''));
  const initialCount = initialIds.length;

  await page.getByRole('button', { name: 'Capa nueva', exact: true }).click();
  await expect(layers).toHaveCount(initialCount + 1);
  await page.getByRole('button', { name: 'Capa nueva', exact: true }).click();
  await expect(layers).toHaveCount(initialCount + 2);

  const afterIds = await layers.evaluateAll(els => els.map(el => el.getAttribute('data-layer-id') || ''));
  const newIds = afterIds.filter(id => !initialIds.includes(id));
  expect(newIds).toHaveLength(2);

  await page.locator(`[data-layer-id="${newIds[0]}"]`).click();
  await page.locator(`[data-layer-id="${newIds[1]}"]`).click({ modifiers: ['Control'] });

  await page.getByTestId('layers-footer-delete-btn').click();
  await expect(layers).toHaveCount(initialCount);
  expect(errors).toEqual([]);
});

test('filtro inteligente no destructivo: activar y ocultar restaura píxeles exactos', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await importSolidLayer(page, 'CapaSmart', '#2864b4');
  const before = await sampleCanvasSum(page);

  await page.getByTestId('menu-imagen-btn').click();
  await page.getByTestId('menu-imagen-ajustes-btn').click();
  await page.getByTestId('menu-imagen-adj-invert').click();
  await expect(page.getByTestId('raster-adjustment-confirm-modal')).toBeVisible();
  await page.getByTestId('confirm-smart-object-adj-btn').click();
  await expect(page.getByTestId('raster-adjustment-confirm-modal')).toBeHidden();

  await expect.poll(() => sampleCanvasSum(page)).not.toBe(before);

  const filterEye = page.locator('[data-testid^="sf-eye-"]').first();
  await expect(filterEye).toBeVisible();
  await filterEye.click();
  await expect.poll(() => sampleCanvasSum(page)).toBe(before);

  await filterEye.click();
  await expect.poll(() => sampleCanvasSum(page)).not.toBe(before);
  expect(errors).toEqual([]);
});

test('cambio de tema entre oscuro y claro actualiza variables CSS sin errores', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  const readThemeState = () =>
    page.evaluate(() => ({
      surface: getComputedStyle(document.documentElement).getPropertyValue('--camaleon-surface').trim(),
      polarity: document.documentElement.getAttribute('data-ui-polarity'),
    }));

  const darkTheme = await readThemeState();
  expect(darkTheme.polarity).toBe('dark');

  await page.getByRole('button', { name: /Configuración/ }).click();
  await page.getByRole('button', { name: 'Personalización', exact: true }).click();
  await page.getByTestId('theme-preset-minimal-ivory').click();
  await page.getByTestId('settings-save-btn').click();

  await expect.poll(() => readThemeState().then(s => s.polarity)).toBe('light');
  const lightTheme = await readThemeState();
  expect(lightTheme.surface).not.toBe(darkTheme.surface);

  await page.getByRole('button', { name: /Configuración/ }).click();
  await page.getByRole('button', { name: 'Personalización', exact: true }).click();
  await page.getByTestId('theme-preset-camaleon-lime').click();
  await page.getByTestId('settings-save-btn').click();

  await expect.poll(() => readThemeState().then(s => s.polarity)).toBe('dark');
  await expect.poll(() => readThemeState().then(s => s.surface)).toBe(darkTheme.surface);
  expect(errors).toEqual([]);
});

test('una base oculta suspende toda la cadena de recorte y conserva los ojos individuales', async ({page}) => {
  await importSolidLayer(page, 'BaseClip', '#202020');
  const layer = (name: string) => page.locator('[data-layer-id]').filter({ hasText: name }).first();
  const eye = (name: string) => layer(name).locator('[data-eye-layer-id]').first();
  const original = await sampleCanvasSum(page);
  for (const name of ['ClipRojo', 'ClipAzul']) {
    await importSolidLayer(page, name, name === 'ClipRojo' ? '#ff0000' : '#000080');
    await layer(name).click({ button: 'right' });
    await page.getByTestId('ctx-toggle-clipping-mask').click();
  }
  await expect.poll(() => sampleCanvasSum(page)).not.toBe(original);
  const visible = await sampleCanvasSum(page);
  await eye('BaseClip').click();
  for (const name of ['ClipRojo', 'ClipAzul']) await expect(eye(name)).toHaveAttribute('aria-label', /^Mostrar/);
  await expect.poll(() => sampleCanvasSum(page)).not.toBe(visible);
  await eye('BaseClip').click();
  await expect.poll(() => sampleCanvasSum(page)).toBe(visible);
  await eye('ClipAzul').click();
  await eye('BaseClip').click();
  await eye('BaseClip').click();
  await expect(eye('ClipAzul')).toHaveAttribute('aria-label', /^Mostrar/);
  await expect(eye('ClipRojo')).toHaveAttribute('aria-label', /^Ocultar/);
});

test('el plugin Duotono actualiza el contenido y mantiene el objeto inteligente', async ({page}) => {
  await importSolidLayer(page, 'Fuente', '#ca3232');
  const before = await sampleCanvasSum(page);
  await page.getByRole('button', { name: 'Ventana', exact: true }).click();
  await page.getByTestId('menu-ventana-plugins-btn').click();
  await page.getByTestId('plugin-install-starter-btn').click();
  await page.getByTestId('confirm-plugin-install-btn').click();
  await page.getByTestId('plugin-uninstall-camaleon-starter-duotone').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Filtro', exact: true }).click();
  await page.getByTestId('menu-filtro-plugins').hover();
  await page.getByTestId('menu-plugin-filter-camaleon-starter-duotone-duotone-studio').click();
  await page.getByTestId('plugin-filter-apply-btn').click();
  await expect(page.getByTestId('plugin-filter-modal')).toHaveCount(0);
  await expect.poll(() => sampleCanvasSum(page)).not.toBe(before);
  await expect(page.locator('[data-layer-id]').first().getByTitle('Objeto Inteligente', { exact: true })).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(() => sampleCanvasSum(page)).toBe(before);
});
