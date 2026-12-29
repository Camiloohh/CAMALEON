import { expect, test, type Page } from '@playwright/test';

const run = (page: Page, command: string, params = {}) => page.evaluate(
  ([id, p]) => Reflect.get(window, '__CAMALEON_COMMANDS__').execute(id, p), [command, params] as const);
const inspect = (page: Page) => run(page, 'doc.inspect');
const open = async (page: Page) => {
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await page.getByTestId('canvas-artboard').waitFor();
};
const edit = async (page: Page, command: string, params = {}) => {
  const args = { context: (await inspect(page)).context, requestId: crypto.randomUUID(), ...params };
  const result = await run(page, command, args);
  expect(result, command).toMatchObject({ status: 'confirmed' });
  expect(await run(page, command, args)).toEqual(result);
};

test('layer commands produce the same layers, history and pixels as panel and menu actions', async ({ page, context }) => {
  test.setTimeout(90000);
  const via = await context.newPage();
  await open(page);
  await open(via);
  const inventory = await run(via,'ui.inventory');
  expect(inventory).toEqual(expect.arrayContaining([
    expect.objectContaining({id:'panel.LayersPanel.rename',command:'layer.rename'}),
    expect.objectContaining({id:'panel.LayersPanel.onSelectLayer',command:'layer.select'}),
  ]));
  const menu = async (name: string, item: string) => {
    const button = (label: string) => page.getByRole('navigation', { name: 'Menú principal' })
      .getByRole('button', { name: label, exact: true });
    await button(name).click();
    await page.getByRole('navigation', { name: 'Menú principal' }).getByText(item, { exact: true }).click();
  };
  const row = (id: string) => page.locator('[data-layer-id="' + id + '"]');
  const compare = async () => {
    const summary = async (p: Page) => {
      const state = await inspect(p);
      const index = (id: string) => state.layers.findIndex((l: { id: string }) => l.id === id);
      return { revision: state.revision, history: state.history, active: index(state.target.activeLayerId),
        selection: state.target.selectedLayerIds.map(index),
        layers: state.layers.map((l: { name: string; type: string; opacity: number; visible: boolean; parentId: string }) =>
          [l.name, l.type, l.opacity, l.visible, index(l.parentId)]) };
    };
    expect(await summary(via)).toEqual(await summary(page));
  };
  await row('layer_rect').getByText('Rectángulo').click();
  await edit(via, 'layer.select', { layerId: 'layer_rect' });
  await compare();
  await menu('Capa', 'Duplicar capa');
  await edit(via, 'layer.duplicate');
  await compare();
  const copy = (await inspect(page)).target.activeLayerId;
  await row(copy).locator('span.cursor-text').dblclick();
  const input = page.getByTestId('layer-rename-input-' + copy);
  await input.fill('Reflejo');
  await input.press('Enter');
  await edit(via, 'layer.rename', { name: 'Reflejo' });
  await compare();
  const opacity = page.getByLabel('Opacidad de capa (%)', { exact: true });
  await opacity.click();
  await opacity.fill('42');
  await opacity.press('Enter');
  await edit(via, 'layer.opacity', { percent: 42 });
  await compare();
  await page.getByTestId('layer-eye-' + copy).click();
  await edit(via, 'layer.visibility', { visible: false });
  await compare();
  await row('layer_star').getByText('Estrella').click({ modifiers: ['Control'] });
  await edit(via, 'layer.select', { layerId: 'layer_star', mode: 'toggle' });
  await compare();
  await menu('Capa', 'Agrupar capas');
  await edit(via, 'layer.group');
  await compare();
  await menu('Edición', 'Deshacer');
  await edit(via, 'history.undo');
  await compare();
  await menu('Edición', 'Rehacer');
  await edit(via, 'history.redo');
  await compare();
  const pixels = async (p: Page) => {
    await p.bringToFront();
    // Fit the entire artboard inside the canvas viewport before comparing pixels.
    // Otherwise the cropped artboard's bounding box includes the sidebar and footer.
    await p.keyboard.press('Control+0');
    await p.mouse.move(0, 0);
    await p.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    return p.getByTestId('canvas-artboard').screenshot({ animations: 'disabled' });
  };
  const expected = await pixels(page);
  expect(expected.length).toBeGreaterThan(2000);
  expect((await pixels(via)).equals(expected)).toBe(true);
  const labels = async (p: Page) => {
    await p.getByTestId('sidebar-tab-history').click();
    await p.getByTestId('history-step-0').waitFor();
    return p.locator('[data-testid^="history-step-"] span.truncate').allTextContents();
  };
  const history = await labels(page);
  expect(history.length).toBe((await inspect(page)).history.length);
  expect(await labels(via)).toEqual(history);
});

test('no partial changes for stale targets, invalid input or cancellation', async ({ page }) => {
  await open(page);
  const initial = await inspect(page);
  await edit(page, 'layer.select', { layerId: 'layer_rect' });
  const before = await inspect(page);
  const request = () => ({ context: before.context, requestId: crypto.randomUUID() });
  expect((await run(page, 'layer.duplicate', { ...request(), context: initial.context })).code).toBe('STALE_CONTEXT');
  expect((await run(page, 'layer.select', { ...request(), layerId: 'absent' })).code).toBe('MISSING_LAYER');
  await expect(run(page, 'layer.opacity', { ...request(), percent: 101 })).rejects.toThrow();
  await expect(run(page, 'layer.duplicate', { ...request(), surfaceId: 'unknown' })).rejects.toThrow();
  const cancelled = await page.evaluate(async params => {
    const api = Reflect.get(window, '__CAMALEON_COMMANDS__');
    const result = api.execute('layer.rename', { ...params, name: 'private-name' });
    await api.execute('operations.cancel', { requestId: params.requestId });
    return result;
  }, request());
  expect(cancelled.status).toBe('cancelled');
  expect(JSON.stringify(await run(page, 'operations.list'))).not.toContain('private-name');
  expect(await inspect(page)).toEqual(before);
});
