import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1440, height: 900 } });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply(target, canvas, args) {
        if (args[0] === 'webgl2') args[1] = { ...args[1], preserveDrawingBuffer: true };
        return Reflect.apply(target, canvas, args);
      },
    });
  });
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await page.getByTestId('canvas-artboard').waitFor();
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 680;
    c.height = 400;
    const ctx = c.getContext('2d')!;
    ['#8a3030', '#208034', '#173498', '#127f7f'].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect((i % 2) * 340, Math.floor(i / 2) * 200, 340, 200);
    });
    return c.toDataURL().split(',')[1];
  });
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: 'Prueba.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.locator('[data-layer-id]').first()).toContainText('Prueba');
});

async function selectRaster(page: Page) {
  // Imported PNGs start as smart objects. Paste a pixel copy to exercise cutouts.
  await page.keyboard.press('Control+c');
  await page.getByRole('button', { name: 'Edición', exact: true }).click();
  await page.getByRole('button', { name: /^Pegar como capa/ }).click();
  await expect(page.locator('[data-layer-id]').first()).toContainText('Pegado');
  await page.locator('[data-layer-id]').nth(1).locator('[aria-label^=Ocultar]').first().click();
  await page.keyboard.press('Control+a');
}

async function drag(page: Page, handle: string, dx: number, dy: number) {
  const box = (await page.getByTestId('bbox-handle-' + handle).boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 4 });
  await page.mouse.up();
}

async function sampler(page: Page) {
  const box = (await page.getByTestId('bounding-box').boundingBox())!;
  return (x: number, y: number) => page.getByTestId('webgl-compositor-canvas').evaluate((el: HTMLCanvasElement, pt) => {
    const r = el.getBoundingClientRect();
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(el, Math.floor((pt.x-r.x)*el.width/r.width), Math.floor((pt.y-r.y)*el.height/r.height), 1,1,0,0,1,1);
    return Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3));
  }, { x: box.x + box.width*x, y: box.y + box.height*y });
}

const red = [138,48,48];
const blue = [23,52,152];

test('bloquear proporciones, girar, restablecer y cancelar sin crear historial', async ({page}) => {
  const id = (name: string) => page.getByTestId('ft-' + name);
  await page.keyboard.press('Alt+t');
  await expect(id('width')).toHaveValue('680');
  await id('ratio').click();
  await id('width').fill('340');
  await id('width').press('Enter');
  await expect(id('height')).toHaveValue('200');
  await id('rotation').fill('27.5');
  await id('rotation').press('Enter');
  await expect(id('rotation')).toHaveValue('27.5');
  await id('reset').click();
  await expect(id('width')).toHaveValue('680');
  await expect(id('rotation')).toHaveValue('0');
  await drag(page,'e',-60,0);
  const w = Number(await id('width').inputValue());
  expect(w).toBeLessThan(680);
  expect(Number(await id('height').inputValue())).toBeCloseTo(w*400/680,0);
  await id('cancel-btn').click();
  await page.keyboard.press('Control+t');
  await expect(id('width')).toHaveValue('680');
  await id('apply-btn').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-layer-id]').first()).not.toContainText('Prueba');
});

test('la perspectiva se desplaza y escala como una unidad al volver a Normal', async ({page}) => {
  await page.keyboard.press('Alt+t');
  const poly = page.getByTestId('perspective-quad-svg').locator('polygon').first();
  const points = async () => (await poly.getAttribute('points'))!.split(' ').map(p => p.split(',').map(Number));
  await page.getByTestId('ft-mode-perspective').click();
  await drag(page,'nw',46,3);
  const a = await points();
  expect(a[0][0]).toBeGreaterThan(30);
  expect(a[1][0]).toBeCloseTo(680-a[0][0]);
  await page.keyboard.press('Shift+ArrowRight');
  expect(await points()).toEqual(a);
  await page.getByTestId('ft-mode-free').click();
  await drag(page,'se',40,24);
  const b = await points();
  expect(b[2][0]).toBeGreaterThan(680);
  expect(b[3][1]).toBeCloseTo(b[2][1]);
  expect(b[0][0]/b[2][0]).toBeCloseTo(a[0][0]/680,4);
  await page.getByTestId('ft-reset').click();
  await expect(poly).toHaveCount(0);
  await page.getByTestId('ft-mode-skew').click();
  await drag(page, 'n', 35, 5);
  const skew = await points();
  expect(skew[0][0]).toBeGreaterThan(20);
  expect(skew[1][0] - skew[0][0]).toBeCloseTo(680);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('free-transform-hud')).toHaveCount(0);
});

for (const selected of [false,true]) {
  test('Distorsionar conserva la previsualización al aplicar y deshacer en ' + (selected ? 'selección' : 'capa'), async ({page}) => {
    if (selected) await selectRaster(page);
    await page.keyboard.press('Alt+t');
    await page.getByTestId('free-transform-hud').waitFor();
    const sample = await sampler(page);
    const corner = () => sample(0.05,0.09);
    await expect.poll(corner).toEqual(red);
    await page.getByTestId('ft-mode-distort').click();
    await drag(page,'nw',88,6);
    await expect.poll(corner).not.toEqual(red);
    await expect.poll(() => sample(0.25,0.25)).toEqual(red);
    await expect.poll(() => sample(0.25,0.8)).toEqual(blue);
    const preview = await corner();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('free-transform-hud')).toHaveCount(0);
    await expect.poll(() => sample(0.25,0.25)).toEqual(red);
    await expect.poll(corner).toEqual(preview);
    await page.keyboard.press('Control+z');
    await expect.poll(corner).toEqual(red);
    await page.keyboard.press('Control+y');
    await expect.poll(corner).toEqual(preview);
  });
}

test('mover una selección fuera de su capa mantiene los píxeles tras aplicar', async ({page}) => {
  await selectRaster(page);
  await page.keyboard.press('Alt+t');
  await page.getByTestId('free-transform-hud').waitFor();
  const sample = await sampler(page);
  const moved = () => sample(1.09,0.25);
  const green = [32,128,52];
  await expect.poll(moved).not.toEqual(green);
  const box = (await page.getByTestId('bounding-box').boundingBox())!;
  await page.mouse.move(box.x + box.width/2, box.y + box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width*0.7, box.y + box.height/2, {steps: 3});
  await page.mouse.up();
  await expect.poll(moved).toEqual(green);
  await page.getByTestId('ft-apply-btn').click();
  await expect.poll(moved).toEqual(green);
  await page.keyboard.press('Control+z');
  await expect.poll(moved).not.toEqual(green);
  await page.keyboard.press('Control+y');
  await expect.poll(moved).toEqual(green);
});

for (const selected of [false, true]) {
  test('los volteos se pueden cancelar y deshacer en ' + (selected ? 'selección' : 'imagen'), async ({page}) => {
    if (selected) await selectRaster(page);
    await page.keyboard.press('Alt+t');
    await page.getByTestId('free-transform-hud').waitFor();
    const sample = await sampler(page);
    const corner = () => sample(0.25,0.25);
    await expect.poll(corner).toEqual(red);
    await page.getByTestId('ft-flip-h').click();
    await expect.poll(corner).toEqual([32,128,52]);
    await page.getByTestId('ft-flip-v').click();
    await expect.poll(corner).toEqual([18,127,127]);
    await page.getByTestId('ft-reset').click();
    await expect.poll(corner).toEqual(red);
    await page.getByTestId('ft-flip-v').click();
    await expect.poll(corner).toEqual(blue);
    await page.keyboard.press('Escape');
    await expect.poll(corner).toEqual(red);
    await page.keyboard.press('Alt+t');
    await page.getByTestId('ft-flip-v').click();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('free-transform-hud')).toHaveCount(0);
    await expect.poll(corner).toEqual(blue);
    await page.keyboard.press('Control+z');
    await expect.poll(corner).toEqual(red);
    await page.keyboard.press('Control+y');
    await expect.poll(corner).toEqual(blue);
  });
}

test('giro con Shift, entrada inválida y deshacer antes de aplicar', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 720});
  await page.keyboard.press('Alt+t');
  const id = (key: string) => page.getByTestId('ft-' + key);
  await id('width').fill('250');
  await id('width').fill('25000');
  await id('width').press('Enter');
  await expect(id('width')).toHaveValue('680');
  await id('width-dec').click();
  await expect(id('width')).toHaveValue('679');
  await id('width-inc').click();
  await expect(id('width')).toHaveValue('680');
  await page.keyboard.down('Shift');
  await drag(page, 'rotate', 120, 55);
  await page.keyboard.up('Shift');
  const angle = Number(await id('rotation').inputValue());
  expect(angle).toBeGreaterThan(0);
  expect(angle % 15).toBe(0);
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('free-transform-hud')).toHaveCount(0);
  await expect(page.locator('[data-layer-id]').first()).toContainText('Prueba');
  await page.keyboard.press('Alt+t');
  await expect(id('rotation')).toHaveValue('0');
  await drag(page,'se',-45,-25);
  expect(Number(await id('width').inputValue())).toBeLessThan(680);
});

test('un objeto conserva la distorsión al hacer clic, editar, guardar, ocultar y revertir', async ({page}) => {
  test.setTimeout(60000);
  const sample = await sampler(page);
  const corner = () => sample(0.05,0.09);
  await page.keyboard.press('Alt+t');
  await page.getByTestId('ft-mode-distort').click();
  await drag(page,'nw',88,6);
  const board = (await page.getByTestId('canvas-artboard').boundingBox())!;
  await page.mouse.click(board.x + 3, board.y + 3);
  await page.mouse.click(board.x + board.width / 2, board.y - 8);
  await expect(page.getByTestId('free-transform-hud')).toBeVisible();
  await expect.poll(corner).not.toEqual(red);
  await page.getByTestId('ft-apply-btn').click();
  await expect.poll(corner).not.toEqual(red);
  await page.getByTestId('smart-transform-toggle').click();
  await expect.poll(corner).toEqual(red);
  await page.getByTestId('smart-transform-toggle').click();
  await expect.poll(corner).not.toEqual(red);
  await page.getByTestId('smart-transform-edit').click();
  await expect(page.getByTestId('perspective-quad-svg')).toBeVisible();
  await drag(page,'ne',-40,12);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Archivo', exact: true }).click();
  const copy = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Guardar una copia' }).click();
  await page.locator('input[accept^=".cami"]').setInputFiles({ name:'Prueba.cami', mimeType:'application/zip', buffer: await (await import('node:fs/promises')).readFile(await (await copy).path()) });
  await expect(page.getByTestId('document-tabs-bar').getByRole('tab')).toHaveCount(2);
  await page.getByTestId('smart-transform-remove').click();
  await expect(page.getByTestId('smart-transform-edit')).toHaveCount(0);
  await expect.poll(corner).toEqual(red);
  await page.keyboard.press('Control+z');
  await expect.poll(corner).not.toEqual(red);
});

for (const raster of [true, false]) {
  test('Aplicar desenfoque conserva el cambio y permite deshacer en ' + (raster ? 'raster' : 'objeto inteligente'), async ({ page }) => {
    if (raster) {
      await page.locator('[data-layer-id]').first().click({ button: 'right' });
      await page.getByText('Rasterizar capa', { exact: true }).click();
    }
    const sample = await sampler(page);
    const pixel = () => sample(0.498, 0.3);
    const original = await pixel();
    await page.getByRole('button', { name: 'Filtro', exact: true }).click();
    await page.getByTestId('menu-filtro-cat-blur').hover();
    await page.getByTestId('menu-filtro-item-gaussian-blur').click();
    await expect.poll(pixel).not.toEqual(original);
    const apply = page.getByTestId('filter-confirm-modal').getByRole('button', { name: 'Aplicar', exact: true });
    await apply.click();
    await expect(apply).toHaveCount(0);
    await expect(page.locator('[data-testid^="smart-filter-row-"]')).toHaveCount(raster ? 0 : 1);
    await expect.poll(pixel).not.toEqual(original);
    await page.keyboard.press('Control+z');
    await expect.poll(pixel).toEqual(original);
    await page.keyboard.press('Control+y');
    await expect.poll(pixel).not.toEqual(original);
  });
}

test('desenfoque de campo añade y edita puntos en el objeto inteligente', async ({ page }) => {
  await page.getByRole('button', { name: 'Filtro', exact: true }).click();
  await page.getByTestId('menu-filtro-cat-blur').hover();
  await page.getByTestId('menu-filtro-item-field-blur').click();
  const controls = page.getByTestId('filter-controls-field-blur');
  await controls.getByRole('button', { name: '+ Punto', exact: true }).click();
  const pins = page.getByTestId('field-blur-overlay').locator('circle');
  await expect(pins).toHaveCount(2);
  const radius = page.getByTestId('field-blur-radius-input');
  await radius.fill('37');
  await radius.blur();
  await page.getByTestId('apply-filter-btn').click();
  const row = page.locator('[data-testid^="smart-filter-row-"]').first();
  await expect(row).toContainText('Desenfoque de campo');
  await row.dblclick();
  await expect(pins).toHaveCount(2);
  await expect(radius).toHaveValue('37.0');
  await controls.getByRole('button', { name: 'Quitar', exact: true }).click();
  await expect(pins).toHaveCount(1);
  const canvas = page.getByTestId('field-blur-overlay').locator('rect');
  await canvas.click({ position: { x: 60, y: 65 } });
  await expect(pins).toHaveCount(2);
  const pin = await pins.last().boundingBox();
  await page.mouse.move(pin!.x + pin!.width / 2, pin!.y + pin!.height / 2);
  await page.mouse.down();
  await page.mouse.move(pin!.x + 100, pin!.y + 90, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await pins.last().boundingBox())!.x).toBeGreaterThan(pin!.x + 40);
});

test('los estilos de cromo y el mapa de degradado siguen editables', async ({ page }) => {
  const open = async () => {
    await page.locator('[data-layer-id]').first().click({ button: 'right' });
    await page.getByTestId('ctx-open-layer-styles').click();
  };
  await open();
  for (const key of ['bevel', 'innerShadow', 'satin', 'gradientOverlay']) {
    await page.getByTestId('style-enable-' + key).check();
    await expect(page.getByTestId('style-controls-' + key)).toBeVisible();
  }
  await page.getByTestId('style-gradientOverlay-size').fill('460');
  await page.getByTestId('layer-styles-accept-btn').click();
  await open();
  await page.getByTestId('style-tab-gradientOverlay').click();
  await expect(page.getByTestId('style-gradientOverlay-size')).toHaveValue('460');
  await page.getByTestId('layer-styles-cancel-btn').click();
  await page.getByTestId('add-adjustment-layer-btn').click();
  await page.getByRole('button', { name: 'Mapa de degradado', exact: true }).click();
  await page.getByRole('button', { name: 'Añadir parada' }).click();
  await expect(page.getByRole('button', { name: /Parada de degradado/ })).toHaveCount(3);
  await page.getByRole('checkbox', { name: 'Invertir' }).check();
  await expect(page.getByTestId('gradient-fill-style-select')).toHaveCount(0);
});

test('mapa de degradado permite cruzar paradas y arrastrar en sentido inverso', async ({ page }) => {
  await page.getByTestId('add-adjustment-layer-btn').click();
  await expect(page.getByRole('button', { name: /^Capa de degradado/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Mapa de degradado', exact: true }).click();
  const preset = page.getByRole('button', { name: 'Preset Oro y violeta' });
  await preset.click();
  await expect(preset).toHaveAttribute('aria-pressed', 'true');
  const stop = page.getByRole('button', { name: /Parada de degradado .*#16092c/ });
  const track = page.getByTestId('adjustment-stop-track');
  async function dragStop(fraction: number) {
    await stop.hover();
    const box = (await track.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * fraction, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  await dragStop(0.74);
  await expect(stop).toHaveAccessibleName('Parada de degradado 74% #16092c');
  await expect(preset).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('checkbox', { name: 'Invertir' }).check();
  await dragStop(1.08);
  await expect(stop).toHaveAccessibleName('Parada de degradado 0% #16092c');
  await expect(page.getByLabel('Ubicación de parada (%)', { exact: true })).toHaveValue('0');
});
