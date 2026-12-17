import { readFile } from 'node:fs/promises';
import { test, expect, type Locator, type Page } from '@playwright/test';

async function enter(field: Locator, value: string) {
  await field.fill(value);
  await field.press('Enter');
}

async function undo(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  await page.keyboard.press('Control+z');
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await expect(page.getByTestId('canvas-artboard')).toBeVisible();
  await page.keyboard.press('n');
  await page.getByTestId('gradient-apply-btn').click();
  await expect(page.getByTestId('gradient-layer-properties')).toBeVisible();
});

test('Degradado mantiene escala, ángulo y tiradores sincronizados con Propiedades', async ({ page }) => {
  const panel = page.getByTestId('gradient-layer-properties');
  const field = (name: string) => panel.getByLabel(name, { exact: true });
  const end = page.locator('[data-gradient-handle="end"]');
  await expect(end).toHaveAttribute('cx', '1035');
  const scale = field('Escala de degradado');
  await scale.selectText();
  await scale.pressSequentially('50');
  await scale.press('Tab');
  await expect(scale).toHaveValue('50');
  await expect(end).toHaveAttribute('cx', '720');
  await enter(field('Fin Y'), '135');
  await expect(field('Ángulo de degradado')).toHaveValue('-45');
  await undo(page);
  await expect(field('Fin Y')).toHaveValue('450');
  await enter(field('Ángulo de degradado'), '90');
  await expect(field('Fin X')).toHaveValue('405');
  await expect(field('Fin Y')).toHaveValue('765');
  await scale.fill('180');
  await scale.press('Escape');
  await expect(scale).toHaveValue('50');
  await undo(page);
  await expect(field('Ángulo de degradado')).toHaveValue('0');
  const box = (await end.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y + 60, { steps: 3 });
  await page.mouse.up();
  await expect.poll(async () => {
    const b = (await end.boundingBox())!;
    return Math.abs(b.x - (box.x - 60)) + Math.abs(b.y - (box.y + 60));
  }).toBeLessThan(3);
});

test('Degradado comparte forma, bandas y opacidad con un paso de historial por gesto', async ({ page }) => {
  const panel = page.getByTestId('gradient-layer-properties');
  const shape = page.getByTestId('gradient-shape-select');
  await shape.click();
  await page.getByTestId('gradient-shape-select-option-star').click();
  await expect(panel.getByLabel('Puntas de estrella')).toHaveValue('5');
  await page.getByTestId('gradient-mode-bands').click();
  await expect(page.getByTestId('gradient-dither-btn')).toBeDisabled();
  const bands = page.getByTestId('gradient-bands-input');
  await enter(bands, '23');
  await expect(panel.getByLabel('Cantidad de bandas')).toHaveValue('23');
  await undo(page);
  await expect(bands).toHaveValue('8');
  await panel.getByLabel('Cantidad de bandas').press('ArrowRight');
  await expect(bands).toHaveValue('9');
  await undo(page);
  await expect(bands).toHaveValue('8');
  await page.getByTestId('gradient-layer-shape-select').click();
  await page.getByTestId('gradient-layer-shape-select-option-rectangular').click();
  await expect(shape).toContainText('Rectangular');
  await enter(page.getByTestId('gradient-rect-radius-input'), '58');
  await expect(panel.getByLabel('Redondeo de esquinas')).toHaveValue('58');
  const opacity = page.getByTestId('gradient-opacity-input');
  await page.getByTestId('gradient-opacity-input-toggle').click();
  const slider = page.getByTestId('gradient-opacity-input-popover').getByRole('slider');
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(opacity).not.toHaveValue('100');
  await page.keyboard.press('Escape');
  await undo(page);
  await expect(opacity).toHaveValue('100');
});

test('Invertir refleja los puntos, valida HEX y conserva la edición al cerrar el editor', async ({ page }) => {
  const panel = page.getByTestId('gradient-layer-properties');
  const first = panel.getByTestId('gradient-color-stop-0');
  const code = panel.getByLabel('Código hexadecimal de parada');
  await enter(code, 'zzzz');
  await expect(code).toHaveValue('#90de4d');
  await enter(code, 'f30');
  await expect(code).toHaveValue('#ff3300');
  await first.click();
  await undo(page);
  await expect(code).toHaveValue('#90de4d');
  await page.getByTestId('gradient-reverse-btn').click();
  await expect(first).toHaveAttribute('style', /left: 100%/);
  await expect(page.locator('[data-gradient-handle="center"]')).toHaveAttribute('fill', '#0f172a');
  await page.getByTestId('gradient-options-swatch').click();
  const popup = page.getByTestId('gradient-editor-popover');
  const track = popup.getByTestId('gradient-color-track');
  const box = (await track.boundingBox())!;
  await track.click({ position: { x: box.width * 0.25, y: 12 } });
  await expect(popup.getByLabel('Posición de color %')).toHaveValue('25');
  await enter(popup.getByLabel('Código hexadecimal de parada'), '#2266ff');
  await page.keyboard.press('Escape');
  await expect(panel.getByTestId('gradient-color-stop-1')).toHaveAccessibleName(/#2266ff en 25%/);
});

test('En capa, máscaras y bloqueo no alteran el degradado editable', async ({ page }) => {
  const shape = page.getByTestId('gradient-shape-select');
  await shape.click();
  await page.getByTestId('gradient-shape-select-option-radial').click();
  await page.getByTestId('gradient-target-raster').click();
  await expect(page.getByTestId('gradient-canvas-overlay')).toHaveCount(0);
  await page.getByTestId('gradient-reset-btn').click();
  await expect(shape).toContainText('Lineal');
  await page.getByTestId('gradient-target-layer').click();
  await expect(shape).toContainText('Radial');
  await page.getByRole('button', { name: /^Bloquear Degradado/ }).click();
  await expect(shape).toBeDisabled();
  await expect(page.getByLabel('Escala de degradado')).toBeDisabled();
  await page.getByRole('button', { name: /^Desbloquear Degradado/ }).click();
  await page.getByRole('button', { name: 'Añadir máscara de capa' }).click();
  await expect(page.getByTestId('gradient-target-raster')).toHaveText('Máscara');
  await page.getByTestId('gradient-reset-btn').click();
  await page.locator('[title*="Doble clic: editar degradado"]').first().click();
  await expect(shape).toContainText('Radial');
});

test('un degradado con opacidad, color y bandas se conserva al reabrir el archivo', async ({ page }) => {
  const panel = page.getByTestId('gradient-layer-properties');
  await page.getByTestId('gradient-shape-select').click();
  await page.getByTestId('gradient-shape-select-option-heart').click();
  await page.getByTestId('gradient-mode-bands').click();
  await enter(page.getByTestId('gradient-bands-input'), '17');
  await enter(panel.getByLabel('Código hexadecimal de parada'), '2196af');
  await panel.getByLabel('Opacidad de parada').press('ArrowLeft');
  await page.getByRole('button', { name: 'Archivo', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar una copia' }).click();
  const buffer = await readFile(await (await pending).path());
  await page.locator('input[accept^=".cami"]').setInputFiles({
    name: 'Degradado.cami', mimeType: 'application/zip', buffer,
  });
  await expect(page.getByTestId('document-tabs-bar').getByRole('tab')).toHaveCount(2);
  await page.locator('[title*="Doble clic: editar degradado"]').first().dblclick();
  await expect(page.getByTestId('gradient-shape-select')).toContainText('Corazón');
  await expect(panel.getByLabel('Cantidad de bandas')).toHaveValue('17');
  await expect(panel.getByLabel('Código hexadecimal de parada')).toHaveValue('#2196af');
  await expect(panel.getByLabel('Opacidad de parada')).toHaveValue('99');
});

test('los presets se pueden guardar, duplicar, renombrar y borrar en el editor', async ({ page }) => {
  const panel = page.getByTestId('gradient-layer-properties');
  await panel.getByRole('button', { name: 'Guardar', exact: true }).click();
  await enter(panel.getByLabel('Nombre del nuevo preset'), 'Tinta');
  await panel.getByLabel('Duplicar preset').click();
  await panel.getByLabel('Renombrar preset').click();
  await enter(panel.getByLabel('Nuevo nombre del preset'), 'Azul');
  await expect(panel.getByLabel('Preset Azul')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('gradient-options-swatch').click();
  const editor = page.getByTestId('gradient-editor-popover');
  await editor.getByLabel('Preset Azul').click();
  await editor.getByLabel('Eliminar preset').click();
  await expect(panel.getByLabel('Preset Azul')).toHaveCount(0);
  await expect(panel.getByLabel('Preset Tinta')).toHaveCount(1);
});

test('arrastrar una parada invertida respeta la posición visual y se deshace de una vez', async ({ page }) => {
  await page.getByTestId('gradient-reverse-btn').click();
  await page.getByTestId('gradient-options-swatch').click();
  const editor = page.getByTestId('gradient-editor-popover');
  const track = (await editor.getByTestId('gradient-opacity-track').boundingBox())!;
  const stop = editor.getByRole('button', { name: /Parada de opacidad .* en 100%/ });
  const b = (await stop.boundingBox())!;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.5, track.y + 40, { steps: 5 });
  await page.mouse.up();
  const position = editor.getByLabel('Posición de opacidad %');
  await expect(position).toHaveValue('50');
  await undo(page);
  await expect(position).toHaveValue('100');
  await page.keyboard.press('Control+Shift+z');
  await expect(position).toHaveValue('50');
});
