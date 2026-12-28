import { expect, test, type Page } from '@playwright/test';

const inspect = (page: Page) => page.evaluate(() => {
  const api = Reflect.get(window, '__CAMALEON_COMMANDS__');
  return api.execute('doc.inspect');
});

test('inspector reads only the active target and does not advance history', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('home-example')).toBeVisible();
  expect(await inspect(page)).toMatchObject({ available: false });
  await page.getByTestId('home-example').click();
  await expect(page.getByTestId('canvas-artboard')).toBeVisible();
  const before = await inspect(page);
  expect(before.pixelSelection.active).toBe(false);
  expect(before.blocked.deselect).toBeTruthy();
  expect(before.target.edit).toBe('layer');
  const rejected = await page.evaluate(async () => {
    const api = Reflect.get(window, '__CAMALEON_COMMANDS__');
    return api.execute('doc.thumbnail', { layerId: 'not-in-tab' }).then(() => false, () => true);
  });
  expect(rejected).toBe(true);
  expect(await inspect(page)).toEqual(before);
  if (before.renderer.supportsLayerMasks) {
    await page.getByTestId('add-layer-mask-btn').click();
    await expect.poll(async () => (await inspect(page)).target.edit).toBe('mask');
    const masked = await inspect(page);
    expect(masked.pixelSelection.active).toBe(false);
    const thumb = await page.evaluate(() => Reflect.get(window, '__CAMALEON_COMMANDS__').execute('doc.thumbnail'));
    expect(thumb.kind).toBe('mask');
    expect(thumb.dataUrl).toMatch(/^data:image\/png/);
    expect(await inspect(page)).toEqual(masked);
  } else expect(before.blocked.addMask).toBeTruthy();
  await page.keyboard.press('Control+a');
  await expect.poll(async () => (await inspect(page)).pixelSelection.active).toBe(true);
  expect((await inspect(page)).blocked.deselect).toBeNull();
});

test('inventario refleja la selección sin alterar el historial',async ({page})=>{
  await page.goto('/');
  await expect(page.getByTestId('home-example')).toBeVisible();
  const item = (id:string)=>page.evaluate(async key=>{
    const rows = await Reflect.get(window,'__CAMALEON_COMMANDS__').execute('ui.inventory');
    return rows.find((row:{id:string})=>row.id === key);
  },id);
  expect((await item('panel.LayersPanel.rename')).status).toBe('blocked');
  await page.getByTestId('home-example').click();
  await expect(page.getByTestId('canvas-artboard')).toBeVisible();
  const before = await inspect(page);
  expect(await item('menu.Navbar.onDeselect')).toMatchObject({status:'blocked',reason:before.blocked.deselect});
  expect(await item('panel.LayersPanel.rename')).toMatchObject({status:'executable',command:'layer.rename'});
  expect(await inspect(page)).toEqual(before);
  await page.keyboard.press('Control+a');
  await expect.poll(async ()=>(await item('menu.Navbar.onDeselect')).reason).toBeNull();
  expect((await item('menu.Navbar.onDeselect')).status).toBe('pending');
});

test('inventario rechaza parámetros de escritura', async ({page})=>{
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await expect(page.getByTestId('canvas-artboard')).toBeVisible();
  const before = await inspect(page);
  expect(await page.evaluate(()=>Reflect.get(window,'__CAMALEON_COMMANDS__')
    .execute('ui.inventory',{execute:'layer.rename'}).then(()=>false,()=>true))).toBe(true);
  expect(await inspect(page)).toEqual(before);
});
