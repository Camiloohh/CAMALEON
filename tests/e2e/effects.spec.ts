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

test('previsualizar, cancelar, aplicar y deshacer sin perder la capa', async ({page}) => {
  await open(page);
  const before = await inspect(page);
  const pixels = () => page.getByTestId('canvas-artboard').screenshot({ animations:'disabled' });
  await page.mouse.move(0,0);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const original = (await pixels()).toString('base64');
  // RGB RMS, normalized to 0..1. Vector edge antialiasing varies after compositing.
  const difference = async () => page.evaluate(async sources => {
    const [a,b] = await Promise.all(sources.map(async source => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + source;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img,0,0);
      return ctx.getImageData(0,0,img.width,img.height).data;
    }));
    if (a.length !== b.length) throw Error('Cambió el tamaño del lienzo');
    let sum = 0;
    for (let i = 0; i < a.length; i++) if (i % 4 !== 3) sum += (a[i]-b[i]) ** 2;
    return Math.sqrt(sum / (a.length * 0.75)) / 255;
  }, [original,(await pixels()).toString('base64')]);
  const style = { action:'style', style:'bevel', enabled:true };
  await edit(page,'effects.preview',style);
  const draft = await inspect(page);
  expect(draft.effectPreview).toMatchObject(style);
  await expect.poll(difference).toBeGreaterThan(0.015);
  expect(draft.history).toEqual(before.history);
  expect(draft.layers).toEqual(before.layers);
  expect(await run(page,'app.openExport')).toEqual({opened:false});
  await edit(page,'effects.resolve',{action:'cancel'});
  await expect.poll(difference).toBeLessThan(0.01);
  expect((await inspect(page)).layers).toEqual(before.layers);
  expect((await inspect(page)).revision).toBe(before.revision);
  await edit(page,'effects.preview',style);
  await edit(page,'effects.resolve',{action:'apply'});
  const done = await inspect(page);
  expect(done.history.index).toBe(before.history.index+1);
  expect(done.layers.find((l:{id:string}) => l.id === before.target.activeLayerId).styles).toContain('bevel');
  await edit(page,'history.undo');
  expect((await inspect(page)).layers).toEqual(before.layers);
});

test('máscara, vínculos, objeto inteligente, filtros y ajuste editable', async ({page}) => {
  await open(page);
  const action = (action:string, p = {}) => edit(page,'effects.action',{action,...p});
  await action('mask');
  expect((await inspect(page)).target.edit).toBe('mask');
  await action('link');
  await action('target',{target:'layer'});
  await action('smart');
  await action('filter',{kind:'glass'});
  const d = await inspect(page);
  const l = d.layers.find((l:{id:string}) => l.id === d.target.activeLayerId);
  expect(l.filters[0].type).toBe('glass');
  expect(l.mask.linked).toBe(false);
  await edit(page,'effects.preview',{action:'filter',filterId:l.filters[0].id,percent:35});
  await edit(page,'effects.resolve',{action:'apply'});
  expect((await inspect(page)).layers.find((x:{id:string}) => x.id === l.id).filters[0].opacity).toBeCloseTo(0.35);
  await action('adjustment',{kind:'gradient-map'});
  await action('clip');
  const after = await inspect(page);
  expect(after.layers.find((x:{id:string}) => x.id === after.target.activeLayerId).clippingBaseId).toBe(l.id);
});

test('modelo ausente, complemento ausente, bloqueo y diálogo real', async ({page}) => {
  await open(page);
  await expect.poll(async () => (await run(page,'advanced.status')).models?.swin2sr).toBe(false);
  const attempt = async (cmd:string, p:object) => run(page,cmd,{...p,context:(await inspect(page)).context,requestId:crypto.randomUUID()});
  expect(await attempt('advanced.open',{action:'panel',pluginId:'missing',panelId:'missing'})).toMatchObject({code:'UNAVAILABLE'});
  const id = (await inspect(page)).target.activeLayerId;
  await page.locator('[data-layer-id="'+id+'"] [title="Bloquear"]').first().click();
  expect(await attempt('effects.action',{action:'smart'})).toMatchObject({code:'LOCKED'});
  await edit(page,'advanced.open',{action:'size'});
  expect((await inspect(page)).modal).toBe('image-size');
});

test('Mediana conserva radio y texto editable al reabrir una copia', async ({page},info) => {
  const guide = 'filter.median';
  test.setTimeout(120000);
  await page.goto('/');
  await page.getByTestId('home-example').waitFor();
  await run(page,'files.create',{name:'Mediana',width:240,height:180,background:'#000000'});
  await page.getByTestId('canvas-artboard').waitFor();
  await edit(page,'canvas.configure',{tool:'text',fontSize:68,textColor:'#ffffff'});
  await edit(page,'canvas.gesture',{tool:'text',points:[{x:30,y:40}],text:'M'});
  await edit(page,'effects.action',{action:'smart'});
  await edit(page,'effects.action',{action:'filter',kind:'median'});
  const radius = page.getByTestId('filter-median-radius-input');
  await radius.fill('3');
  await radius.press('Enter');
  const snapshot = async () => (await inspect(page)).layers[0];
  const expected = {
    originalType:'text',objects:[{text:'M'}],filters:[{type:'median',settings:{radius:3}}],
  };
  await expect.poll(snapshot).toMatchObject(expected);
  const download = page.waitForEvent('download',{timeout:60000});
  await run(page,'files.copy',{context:(await inspect(page)).context});
  const copy = info.outputPath('Mediana.cami');
  await (await download).saveAs(copy);
  const input = await page.evaluateHandle(() => document.createElement('input'));
  await input.evaluate(i => { i.type='file'; });
  await input.setInputFiles(copy);
  const reopened = await input.evaluate(i =>
    Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:i.files![0]}));
  expect(reopened.opened,guide).toBe(true);
  await expect.poll(snapshot).toMatchObject(expected);
  await edit(page,'layer.select',{layerId:(await snapshot()).id});
  const content = page.locator('textarea:visible');
  await expect(content).toHaveValue('M');
  await content.fill('T');
  await content.blur();
  expect(await snapshot()).toMatchObject({...expected,objects:[{text:'T'}]});
});

test('Mediana coincide con el selector y el radio de Propiedades', async ({page}) => {
  await open(page);
  const guide = 'filter.median';
  await edit(page,'effects.action',{action:'smart'});
  const row = (await run(page,'ui.inventory')).find((r:{id:string}) => r.id === guide);
  expect(row).toMatchObject({guide,status:'executable',command:'effects.action'});
  await page.getByTestId('props-quick-add-smart-filter').click();
  await page.getByTestId('props-quick-add-smart-filter-option-median').click();
  const filters = async () => {
    const doc = await inspect(page);
    return doc.layers.find((l:{id:string}) => l.id === doc.target.activeLayerId).filters;
  };
  const manual = (await filters())[0].settings;
  expect(manual).toMatchObject({type:'median',radius:2});
  await edit(page,'history.undo');
  await edit(page,'effects.action',{action:'filter',kind:'median'});
  expect((await filters())[0].settings).toEqual(manual);
  await expect(page.getByTestId('filter-median-radius-input')).toHaveValue('2');
});

test('Mediana rechaza un destino sin objeto inteligente', async ({page}) => {
  await open(page);
  const guide = 'filter.median';
  const before = await inspect(page);
  const result = await run(page,'effects.action',{action:'filter',kind:'median',
    context:before.context,requestId:crypto.randomUUID()});
  expect(result,guide).toMatchObject({status:'failed',code:'SMART_OBJECT_REQUIRED'});
  expect((await inspect(page)).layers).toEqual(before.layers);
});
