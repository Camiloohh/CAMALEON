import { readFile } from 'node:fs/promises';
import { expect, test as base, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { getLocalizedAdjustmentName } from '../../src/i18n/domainLabels';

const test = base.extend<{ editor: Page; editorPath: string }>({
  editorPath: '/',
  editor: async ({ page, editorPath }, runTest) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error' && /Uncaught|TypeError|ReferenceError/.test(message.text())) {
        errors.push(message.text());
      }
    });
    await page.goto(editorPath);
    await page.getByTestId('home-example').click();
    await expect(page.getByTestId('canvas-artboard')).toBeVisible();
    await runTest(page);
    expect(errors).toEqual([]);
  },
});

const fileMenu = (page: Page) => page.getByRole('button', { name: 'Archivo', exact: true });
const tabs = (page: Page) => page.getByTestId('document-tabs-bar').getByRole('tab');
const submenus = ['recent-projects', 'recovery-files'] as const;

async function openExport(page: Page) {
  await fileMenu(page).click();
  await page.getByRole('button', { name: /Exportar como\.\.\./i }).click();
  await expect(page.getByTestId('export-submit-btn')).toBeVisible();
}

test('arranque con lienzo, pestaña inicial y manifiesto', async ({ editor: page }) => {
  await expect(page.getByTestId('document-tabs-bar')).toBeVisible();
  await expect(tabs(page)).toHaveCount(1);
  await expect(page.locator('link[rel="manifest"]').first()).toHaveAttribute('href', /\S/);
});

test('pestañas independientes al crear, alternar y cerrar', async ({ editor: page }) => {
  const documents = tabs(page);
  const original = await documents.first().getAttribute('data-testid');
  await page.getByTestId('new-doc-tab-btn').click();
  await expect(page.locator('[data-active-modal="new-doc"]')).toBeVisible();
  await page.getByRole('button', { name: /Crear Proyecto/i }).click();
  await expect(documents).toHaveCount(2);
  await expect(documents.last()).toHaveAttribute('data-active', 'true');
  await documents.first().click();
  await expect(documents.first()).toHaveAttribute('data-active', 'true');
  await documents.last().getByTestId(/^close-doc-tab-/).click();
  await expect(documents).toHaveCount(1);
  await expect(documents).toHaveAttribute('data-testid', original!);
});

test('atajos de pincel y selección', async ({ editor: page }) => {
  const chrome = page.locator('.camaleon-ui-chrome');
  await page.keyboard.press('b');
  await expect(chrome).toHaveAttribute('data-active-tool', 'brush');
  await page.keyboard.press('v');
  await expect(chrome).toHaveAttribute('data-active-tool', 'select');
});

test('mouse abre cada submenú y permite hacer clic y entrar al panel', async ({ editor: page }) => {
  await fileMenu(page).click();
  for (const id of submenus) {
    const trigger = page.getByTestId(`menu-${id}-btn`);
    const panel = page.getByTestId(`${id}-submenu`);
    await trigger.hover();
    await expect(panel).toBeVisible();
    await trigger.click();
    await expect(panel).toBeVisible();
    await panel.hover({ position: { x: 5, y: 12 } });
    await expect(panel).toBeVisible();
    await fileMenu(page).hover();
    await expect(panel).toBeHidden();
  }
  await page.getByTestId('menu-recent-projects-btn').click();
  await page.mouse.click(800, 500);
  await expect(fileMenu(page)).toHaveAttribute('aria-expanded', 'false');
});

test('teclado abre, cierra y devuelve el foco en Archivo', async ({ editor: page }) => {
  await fileMenu(page).press('Enter');
  for (const id of submenus) {
    const trigger = page.getByTestId(`menu-${id}-btn`);
    const panel = page.getByTestId(`${id}-submenu`);
    await trigger.press('Enter');
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.press('ArrowRight');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(panel).toBeHidden();
  }
  await page.keyboard.press('Escape');
  await expect(fileMenu(page)).toHaveAttribute('aria-expanded', 'false');
});

test.describe('pantalla táctil', () => {
  test.use({ hasTouch: true });

  test('toque abre, cambia de submenú y cierra al tocar fuera', async ({ editor: page }) => {
    await fileMenu(page).tap();
    await page.getByTestId('menu-recent-projects-btn').tap();
    await expect(page.getByTestId('recent-projects-submenu')).toBeVisible();
    await page.getByTestId('menu-recovery-files-btn').tap();
    await expect(page.getByTestId('recent-projects-submenu')).toBeHidden();
    await expect(page.getByTestId('recovery-files-submenu')).toBeVisible();
    await page.touchscreen.tap(800, 500);
    await expect(fileMenu(page)).toHaveAttribute('aria-expanded', 'false');
  });
});

test('recientes restaura un borrador autoguardado sin reemplazar la edición', async ({ editor: page }) => {
  await page.getByRole('button', { name: 'Duplicar capa', exact: true }).click();
  await expect(tabs(page)).toHaveAttribute('data-has-unsaved', 'true');
  await fileMenu(page).click();
  await page.getByTestId('menu-recent-projects-btn').click();
  const restore = page.getByRole('button', { name: /Restaurar borrador/ });
  await expect(restore).toBeVisible({ timeout: 15_000 });
  await restore.click();
  await expect(tabs(page)).toHaveCount(2);
  await expect(tabs(page).last()).toHaveAttribute('data-has-unsaved', 'true');
});

test('controles de exportación de documento, capa, PDF y PSD', async ({ editor: page }) => {
  await openExport(page);
  for (const id of ['export-scope-document', 'export-scope-active-layer', 'export-scale-2x']) {
    await expect(page.getByTestId(id)).toBeVisible();
  }
  await page.getByTestId('export-format-pdf').click();
  for (const id of ['pdf-mode-hybrid', 'pdf-crop-marks', 'pdf-cmyk-mode', 'pdf-bleed-3mm']) {
    await expect(page.getByTestId(id)).toBeVisible();
  }
  await page.getByTestId('export-format-psd').click();
  await expect(page.getByTestId('psd-mode-cmyk')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-active-modal="none"]')).toBeVisible();
});

test('el navegador decodifica el PNG descargado al doble de tamaño', async ({ editor: page }) => {
  const size = await page.getByTestId('canvas-artboard').evaluate(el => [el.clientWidth, el.clientHeight]);
  await openExport(page);
  await page.getByTestId('export-format-png').click();
  await page.getByTestId('export-scale-2x').click();
  const pending = page.waitForEvent('download');
  await page.getByTestId('export-submit-btn').click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.png$/i);
  const png = await readFile(await download.path());
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const decoded = await page.evaluate(async base64 => {
    const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const dimensions = [bitmap.width, bitmap.height];
    bitmap.close();
    return dimensions;
  }, png.toString('base64'));
  expect(decoded).toEqual(size.map(n => n * 2));
});

test('descarga una copia .cami, lee su manifiesto y la reabre desde recientes', async ({ editor: page }) => {
  await fileMenu(page).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar una copia' }).click();
  const copy = await pending;
  expect(copy.suggestedFilename()).toMatch(/_Copia\.cami$/);
  const buffer = await readFile(await copy.path());
  const archive = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const manifest = JSON.parse(await archive.file('manifest.json')!.async('text'));
  expect(manifest.layers.length).toBeGreaterThan(0);
  const file = { name: 'Prueba.cami', mimeType: 'application/zip', buffer };
  await page.locator('input[accept^=".cami"]').setInputFiles(file);
  await expect(tabs(page)).toHaveCount(2);
  await expect(tabs(page).last()).toContainText('Prueba');
  // Exercise the standard file input fallback, including browsers without a native picker.
  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });
  });
  await fileMenu(page).click();
  await page.getByTestId('menu-recent-projects-btn').click();
  const choose = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Prueba.*Volver a elegir archivo/ }).click();
  await (await choose).setFiles({ ...file, name: 'Reabierto.cami' });
  await expect(tabs(page)).toHaveCount(3);
  await expect(tabs(page).nth(1)).toContainText('Prueba');
  const active = tabs(page).filter({ hasText: 'Reabierto' });
  await expect(active).toHaveAttribute('aria-selected', 'true');
  await expect(active).toContainText(`${manifest.document.width}×${manifest.document.height}`);
});

test('accesibilidad, zoom y escala del diálogo de configuración', async ({ editor: page }) => {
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
});

for (const locale of ['es', 'en'] as const) {
  test.describe(`Brillo y contraste (${locale})`, () => {
    const english = locale === 'en';
    test.use({ editorPath: english ? '/en/' : '/' });

    test('crea la capa, aplica los extremos y restablece ambos controles', async ({ editor: page }) => {
      await page.getByTestId('add-adjustment-layer-btn').click();
      const name = getLocalizedAdjustmentName('brightness-contrast', locale);
      await page.getByRole('button', { name, exact: true }).click();
      const brightness = page.getByRole('spinbutton', { name: english ? 'Brightness' : 'Brillo', exact: true });
      const contrast = page.getByRole('spinbutton', { name: english ? 'Contrast' : 'Contraste', exact: true });
      await expect(brightness).toHaveValue('0');
      await expect(contrast).toHaveValue('0');
      await contrast.fill('-100');
      await brightness.fill('100');
      await brightness.blur();
      await expect(contrast).toHaveValue('-100');
      await expect(brightness).toHaveValue('100');
      await page.getByRole('button', { name: english ? 'Reset' : 'Restablecer', exact: true }).click();
      await expect(contrast).toHaveValue('0');
      await expect(brightness).toHaveValue('0');
      await expect(page.getByText(/Usar cálculo anterior|Use Legacy/i)).toHaveCount(0);
    });
  });
}

const saveAs = async (page: Page) => {
  await fileMenu(page).click();
  await page.getByRole('button', { name: /^Guardar como\.\.\./ }).click();
};

test('Guardar como cancela sin descargar y Guardar reutiliza el archivo elegido', async ({ editor: page }) => {
  const downloads: string[] = [];
  page.on('download', download => downloads.push(download.suggestedFilename()));
  await page.evaluate(() => {
    const status = document.documentElement.dataset;
    let requests = 0;
    let writes = 0;
    Object.defineProperty(window, 'showOpenFilePicker', { value: async () => [] });
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: async () => {
        status.requests = String(++requests);
        if (requests === 1) throw new DOMException('Cancelado', 'AbortError');
        return {
          kind: 'file', name: 'Destino.cami',
          createWritable: async () => {
            let bytes = 0;
            return {
              write: async (chunk: Uint8Array) => { bytes += chunk.byteLength; },
              close: async () => { if (bytes > 0) status.writes = String(++writes); },
            };
          },
        };
      },
    });
  });
  await saveAs(page);
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-requests', '1');
  await expect(page.locator('[data-active-modal="none"]')).toBeVisible();
  await saveAs(page);
  await expect(tabs(page)).toContainText('Destino', { timeout: 15_000 });
  await expect(page.getByTestId('header-document-name')).toHaveValue('Destino');
  await expect(html).toHaveAttribute('data-writes', '1');
  await fileMenu(page).click();
  await page.getByRole('button', { name: /^Guardar \(en disco\)/ }).click();
  await expect(html).toHaveAttribute('data-writes', '2', { timeout: 15_000 });
  await expect(html).toHaveAttribute('data-requests', '2');
  expect(downloads).toEqual([]);
});

test('Guardar conserva el nombre del disco al deshacer y cambiar de pestaña', async ({ editor: page }) => {
  const input = page.getByTestId('header-document-name');
  await input.fill('Sin-titulo-1');
  await page.getByRole('button', { name: 'Duplicar capa', exact: true }).click();
  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', { value: async () => [] });
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: async () => ({
        kind: 'file', name: 'Portada.final.cami',
        createWritable: async () => ({ write: async () => {}, close: async () => {} }),
      }),
    });
  });
  await page.keyboard.press('Control+s');
  await expect(input).toHaveValue('Portada.final', { timeout: 15000 });
  await page.keyboard.press('Control+z');
  await expect(tabs(page)).toHaveAttribute('data-has-unsaved', 'true');
  await expect(input).toHaveValue('Portada.final');
  await page.getByTestId('new-doc-tab-btn').click();
  await page.getByRole('button', { name: /Crear Proyecto/i }).click();
  await tabs(page).first().click();
  await expect(input).toHaveValue('Portada.final');
});

test('Guardar sin selector conserva el nombre en la descarga y el manifiesto', async ({ editor: page }) => {
  await page.evaluate(() => {
    Object.defineProperty(window, 'showSaveFilePicker', { value: undefined });
  });
  await page.keyboard.press('Control+s');
  await page.locator('#save-as-name-input').fill('Copia de prueba.cami');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar .cami', exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('Copia de prueba.cami');
  const archive = await JSZip.loadAsync(await readFile(await download.path()), { checkCRC32: true });
  const manifest = JSON.parse(await archive.file('manifest.json')!.async('text'));
  expect(manifest.document.name).toBe('Copia de prueba');
  await expect(tabs(page)).toContainText('Copia de prueba');
  await expect(page.getByTestId('header-document-name')).toHaveValue('Copia de prueba');
});

for (const action of ['crear', 'abrir'] as const) {
  test(`${action} otro archivo conserva la única pestaña guardada`, async ({ editor: page }) => {
    await page.evaluate(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }));
    await saveAs(page);
    await page.locator('#save-as-name-input').fill('Original');
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Guardar .cami', exact: true }).click();
    const saved = await pending;
    const original = tabs(page).first();
    await expect(original).toContainText('Original');
    await expect(original).toHaveAttribute('data-has-unsaved', 'false');
    const id = await original.getAttribute('data-testid');
    if (action === 'crear') {
      await fileMenu(page).click();
      await page.getByRole('button', { name: /^Nuevo archivo/ }).click();
      await page.getByRole('button', { name: /Crear Proyecto/i }).click();
    } else {
      await page.locator('input[accept^=".cami"]').setInputFiles({
        name: 'Segundo.cami', mimeType: 'application/zip', buffer: await readFile(await saved.path()),
      });
    }
    await expect(tabs(page)).toHaveCount(2);
    await expect(tabs(page).last()).toHaveAttribute('aria-selected', 'true');
    await expect(original).toHaveAttribute('data-testid', id!);
    await original.click();
    await expect(original).toHaveAttribute('aria-selected', 'true');
    await expect(original).toContainText('Original');
    await expect(original).toHaveAttribute('data-has-unsaved', 'false');
  });
}

test('cambiar de pestaña mientras se elige un destino no guarda el otro documento', async ({ editor: page }) => {
  await page.getByTestId('new-doc-tab-btn').click();
  await page.getByRole('button', { name: /Crear Proyecto/i }).click();
  await expect(tabs(page)).toHaveCount(2);
  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', { value: async () => [] });
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: () => new Promise(resolve => {
        document.documentElement.dataset.picker = 'waiting';
        window.addEventListener('finish-picker', () => resolve({
          kind: 'file', name: 'Incorrecto.cami',
          createWritable: async () => { document.documentElement.dataset.written = 'yes'; },
        }), { once: true });
      }),
    });
  });
  await saveAs(page);
  await expect(page.locator('html')).toHaveAttribute('data-picker', 'waiting');
  await tabs(page).first().click();
  await expect(tabs(page).first()).toHaveAttribute('data-active', 'true');
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('finish-picker'));
    // Let picker continuation and the pre-write paint frame finish.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  await expect(page.locator('html')).not.toHaveAttribute('data-written', 'yes');
  await expect(page.locator('[data-active-modal="none"]')).toBeVisible();
  await expect(page.getByTestId('document-tabs-bar')).not.toContainText('Incorrecto');
});

test('las opciones siguen la herramienta activa y cierran el editor de degradado', async ({ editor: page }) => {
  const gradient = page.getByTestId('gradient-editor-popover');
  await page.keyboard.press('n');
  await page.getByTestId('gradient-options-swatch').click();
  await expect(gradient).toBeVisible();
  await page.keyboard.press('t');
  await expect(page.getByTestId('text-tracking-input')).toBeVisible();
  await expect(gradient).toHaveCount(0);
  await page.keyboard.press('c');
  await expect(page.getByTestId('crop-snap-toggle')).toBeVisible();
  await expect(page.getByTestId('text-tracking-input')).toHaveCount(0);
  await page.keyboard.press('b');
  await expect(page.getByTestId('hardness-preview-icon')).toBeVisible();
  await page.keyboard.press('n');
  await expect(page.getByTestId('gradient-options-bar')).toBeVisible();
  await expect(gradient).toHaveCount(0);
});

test('Imagen mantiene un solo submenú y devuelve el foco al salir', async ({ editor: page }) => {
  await page.getByTestId('menu-imagen-btn').click();
  const adjustments = page.getByTestId('menu-imagen-ajustes-btn');
  await adjustments.hover();
  await adjustments.click();
  await expect(page.getByTestId('menu-imagen-ajustes-submenu')).toBeVisible();
  const profile = page.getByTestId('menu-imagen-colorspace-btn');
  await profile.hover();
  await expect(page.getByTestId('menu-imagen-ajustes-submenu')).toHaveCount(0);
  await expect(page.getByTestId('menu-imagen-colorspace-submenu')).toBeVisible();
  const rotation = page.getByTestId('menu-imagen-rotacion-btn');
  await rotation.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('menu-imagen-rot-cw90')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(rotation).toBeFocused();
  await expect(page.getByTestId('menu-imagen-rotacion-submenu')).toHaveCount(0);
});
