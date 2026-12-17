import { test, expect, type Page } from '@playwright/test';

async function edit(page: Page, name: RegExp) {
  await page.getByRole('button', { name: 'Edición', exact: true }).click();
  await page.getByRole('button', { name }).click();
}

async function adjustment(page: Page, id: string) {
  await page.getByTestId('menu-imagen-btn').click();
  await page.getByTestId('menu-imagen-ajustes-btn').click();
  await page.getByTestId('menu-imagen-adj-' + id).click();
  await expect(page.getByTestId('raster-adjustment-confirm-modal')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    // Exercise the internal clipboard and sample canvas pixels after the frame is presented.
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
  await expect(page.getByTestId('webgl-compositor-canvas')).toBeVisible();
});

test('copiar sin marco y comparar brillo sin modificar la capa', async ({ page }) => {
  const layers = page.locator('[data-layer-id]');
  const initial = await layers.count();
  await edit(page, /^Copiar selección/);
  await edit(page, /^Pegar como capa/);
  await expect(layers).toHaveCount(initial + 1);
  await expect(layers.first()).toContainText('(Pegado)');
  const pixels = () => page.getByTestId('webgl-compositor-canvas').evaluate((el: HTMLCanvasElement) => {
    const c = document.createElement('canvas');
    c.width = 96;
    c.height = 72;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(el, 0, 0, c.width, c.height);
    return ctx.getImageData(0, 0, c.width, c.height).data.reduce((sum, channel) => sum + channel, 0);
  });
  await adjustment(page, 'brightness-contrast');
  const toggle = page.getByTestId('adjustment-preview');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/Esta capa no es un Objeto Inteligente|Usar cálculo anterior/)).toHaveCount(0);
  const before = await pixels();
  await page.getByRole('spinbutton', { name: 'Brillo', exact: true }).fill('-75');
  await expect.poll(pixels).not.toBe(before);
  await toggle.click();
  await expect.poll(pixels).toBe(before);
  await toggle.click();
  await expect.poll(pixels).not.toBe(before);
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect.poll(pixels).toBe(before);
});

async function importQuadrants(page: Page) {
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1440;
    c.height = 900;
    const ctx = c.getContext('2d')!;
    ['#8a3030', '#208034', '#173498', '#127f7f'].forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect((i % 2) * 720, Math.floor(i / 2) * 450, 720, 450);
    });
    return c.toDataURL().split(',')[1];
  });
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: 'Cuadrantes.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.locator('[data-layer-id]').first()).toContainText('Cuadrantes');
  const box = (await page.getByTestId('canvas-artboard').boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const sample = () => page.getByTestId('webgl-compositor-canvas').evaluate((el: HTMLCanvasElement, center) => {
    const bounds = el.getBoundingClientRect();
    const c = document.createElement('canvas');
    c.width = el.width;
    c.height = el.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(el, 0, 0);
    return [[-60, -50], [60, -50], [-60, 50], [60, 50]].map(([dx, dy]) => {
      const sx = (center.x + dx - bounds.x) * c.width / bounds.width;
      const sy = (center.y + dy - bounds.y) * c.height / bounds.height;
      return Array.from(ctx.getImageData(sx, sy, 1, 1).data.slice(0, 3));
    });
  }, { x, y });
  const red = [138, 48, 48], green = [32, 128, 52], blue = [23, 52, 152], teal = [18, 127, 127];
  await expect.poll(sample).toEqual([red, green, blue, teal]);
  return { x, y, box, sample, red, green, blue, teal };
}

test('volteos, vista previa y corte en una selección de una imagen importada', async ({ page }) => {
  test.setTimeout(60_000);
  const { x, y, sample, red, green, blue, teal } = await importQuadrants(page);
  await edit(page, /^Voltear Horizontal/);
  await expect.poll(sample).toEqual([green, red, teal, blue]);
  await edit(page, /^Voltear Vertical/);
  const flipped = [teal, blue, green, red];
  await expect.poll(sample).toEqual(flipped);

  await page.keyboard.press('m');
  await page.mouse.move(x - 110, y - 110);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.up();
  await adjustment(page, 'invert');
  await expect.poll(sample).toEqual([[237, 128, 128], blue, green, red]);
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect.poll(sample).toEqual(flipped);
  await adjustment(page, 'invert');
  await page.getByTestId('confirm-smart-object-adj-btn').click();
  await expect(page.getByTestId('raster-adjustment-confirm-modal')).toBeHidden();
  await expect.poll(sample).toEqual([[237, 128, 128], blue, green, red]);
  await edit(page, /^Deshacer/);
  await expect.poll(sample).toEqual(flipped);
  await edit(page, /^Cortar selección/);
  await expect.poll(async () => (await sample())[0]).not.toEqual(teal);
  expect((await sample()).slice(1)).toEqual([blue, green, red]);
  await edit(page, /^Pegar como capa/);
  await expect.poll(sample).toEqual(flipped);
});

test('mover y escalar una máscara vinculada de ajuste con su imagen', async ({ page }) => {
  test.setTimeout(60_000);
  const { x, y, box, sample, red, green, blue, teal } = await importQuadrants(page);
  const drag = async (fromX: number, fromY: number, dx: number, dy: number) => {
    await page.mouse.move(fromX, fromY);
    await page.mouse.down();
    await page.mouse.move(fromX + dx, fromY + dy, { steps: 8 });
    await page.mouse.up();
  };
  await page.getByTestId('add-adjustment-layer-btn').click();
  await page.getByRole('button', { name: /^Invertir/ }).click();
  await page.keyboard.press('m');
  await drag(x - 110, y - 110, 110, 110);
  await page.getByTestId('add-layer-mask-btn').click();
  await page.keyboard.press('Control+d');
  await page.keyboard.press('v');
  const bounds = page.getByTestId('bounding-box');
  await expect(bounds).toHaveAttribute('data-elements-count', '1');
  const invertedRed = [117, 207, 207];
  const initial = [invertedRed, green, blue, teal];
  await expect.poll(sample).toEqual(initial);
  await drag(x - 60, y - 50, 120, 0);
  await expect.poll(sample).toEqual([red, [223, 127, 203], blue, teal]);
  await edit(page, /^Deshacer/);
  await expect.poll(sample).toEqual(initial);

  await page.locator('[data-layer-id^="adj_"]').first().click();
  await page.getByText('Cuadrantes', { exact: true }).first().click({ modifiers: ['Control'] });
  await expect(bounds).toHaveAttribute('data-elements-count', '2');
  const handle = (await page.getByTestId('bbox-handle-nw').boundingBox())!;
  await drag(handle.x + handle.width / 2, handle.y + handle.height / 2, box.width / 5, box.height / 5);
  await expect.poll(async () => (await sample())[3]).toEqual(invertedRed);
  await page.locator('[data-layer-id^="adj_"]').first().click();
  await expect(bounds).toHaveAttribute('data-elements-count', '1');
  expect((await bounds.boundingBox())!.width).toBeLessThan(box.width * 0.9);
  await edit(page, /^Deshacer/);
  await expect.poll(sample).toEqual(initial);
});

test('Shift restringe el movimiento a un eje antes y durante el arrastre', async ({ page }) => {
  const { x, y } = await importQuadrants(page);
  const box = page.getByTestId('bounding-box');
  const start = (await box.boundingBox())!;
  await page.keyboard.down('Shift');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 85, y + 27, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const left = (await box.boundingBox())!;
  expect(left.x).toBeLessThan(start.x - 50);
  expect(left.y).toBe(start.y);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 22, y + 25);
  await page.keyboard.down('Shift');
  await page.mouse.move(x + 31, y + 90, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  const down = (await box.boundingBox())!;
  expect(down.x).toBe(left.x);
  expect(down.y).toBeGreaterThan(left.y + 60);
});

test('Shift encadena segmentos para el pincel y el borrador', async ({ page }) => {
  await page.getByRole('button', { name: 'Capa nueva', exact: true }).click();
  const art = (await page.getByTestId('canvas-artboard').boundingBox())!;
  const x = art.x + 80, y = art.y + 80;
  const sample = () => page.getByTestId('webgl-compositor-canvas').evaluate((el: HTMLCanvasElement, pt) => {
    const bounds = el.getBoundingClientRect();
    const canvas = document.createElement('canvas');
    canvas.width = el.width;
    canvas.height = el.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(el, 0, 0);
    return [[65, 0], [130, 55], [65, 55]].map(([dx, dy]) => {
      const sx = (pt.x + dx - bounds.x) * el.width / bounds.width;
      const sy = (pt.y + dy - bounds.y) * el.height / bounds.height;
      return Array.from(ctx.getImageData(sx, sy, 1, 1).data);
    });
  }, { x, y });
  const chain = async (key: string) => {
    await page.keyboard.press(key);
    await page.mouse.click(x, y);
    await page.keyboard.down('Shift');
    await page.mouse.click(x + 130, y);
    await page.mouse.click(x + 130, y + 110);
    await page.keyboard.up('Shift');
  };
  const initial = await sample();
  await chain('b');
  await expect.poll(async () => (await sample())[1]).not.toEqual(initial[1]);
  const painted = await sample();
  expect(painted[0]).not.toEqual(initial[0]);
  expect(painted[2]).toEqual(initial[2]);
  await chain('e');
  await expect.poll(async () => (await sample())[1]).not.toEqual(painted[1]);
  const erased = await sample();
  for (const i of [0, 1]) {
    const distance = (pixel: number[]) => pixel.reduce((sum, n, c) => sum + Math.abs(n - initial[i][c]), 0);
    expect(distance(erased[i])).toBeLessThan(distance(painted[i]));
  }
  expect(erased[2]).toEqual(initial[2]);
});

test('superresolución usa la capa elegida y permite cancelar sin abrir un documento', async ({ page }) => {
  await importQuadrants(page);
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 50;
    c.height = 30;
    c.getContext('2d')!.fillRect(0, 0, 50, 30);
    return c.toDataURL().split(',')[1];
  });
  await page.locator('input[accept^="image/png"]').setInputFiles({
    name: 'Pequeña.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.locator('[data-layer-id]').first()).toContainText('Pequeña');
  await page.getByTestId('menu-imagen-btn').click();
  await page.getByRole('button', { name: /^Tamaño de imagen/ }).click();
  const modal = page.getByTestId('image-size-modal');
  await modal.getByRole('button', { name: 'Superresolución IA' }).click();
  await expect(modal).toContainText('150 × 90 px');
  await modal.getByLabel('Modelo', { exact: true }).click();
  await page.getByTestId('upscale-model-select-option-2').click();
  await expect(modal).toContainText('100 × 60 px');
  await modal.getByLabel('Capa de imagen', { exact: true }).click();
  await page.getByTestId('upscale-layer-select-menu').getByRole('option', { name: 'Cuadrantes' }).click();
  await expect(modal).toContainText('2880 × 1800 px');
  await page.route('**/swin2SR-lightweight-x2-64/resolve/**', route =>
    route.fulfill({ body: 'invalid', headers: { 'access-control-allow-origin': '*' } }));
  await modal.getByRole('button', { name: 'Ampliar ×2' }).click();
  await expect(modal.getByRole('alert')).toContainText('SHA-256');
  await modal.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByTestId('document-tabs-bar').getByRole('tab')).toHaveCount(1);
});
