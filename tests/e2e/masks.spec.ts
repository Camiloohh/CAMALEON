import { expect, test, type Page } from '@playwright/test';

type Target = 'mask'|'filter-mask';
const run = (page:Page, command:string, params={}) => page.evaluate(
  ([id,args])=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute(id,args), [command,params] as const);
const inspect = (page:Page)=>run(page,'doc.inspect');
const submit = async (p:Page,id:string,args={})=>run(p,id,{context:(await inspect(p)).context,requestId:crypto.randomUUID(),...args});
async function edit(p:Page,id:string,args={}) {
  const result = await submit(p,id,args);
  expect(result,id+' '+JSON.stringify(args)+' '+result.code).toMatchObject({status:'confirmed'});
}
async function open(p:Page) {
  await p.goto('/');
  await p.getByTestId('home-example').waitFor();
  await run(p,'files.create',{width:320,height:240,name:'Máscaras',background:'#735FC4'});
  await p.getByTestId('canvas-artboard').waitFor();
  await edit(p,'canvas.configure',{tool:'shape',shape:'rect',shapeFill:'#FCBA33'});
  await edit(p,'canvas.gesture',{tool:'shape',points:[{x:35,y:30},{x:260,y:200}]});
}
async function add(p:Page,target:Target) {
  if (target==='filter-mask' && (await state(p)).filterMask) await edit(p,'effects.action',{action:'target',target});
  else await edit(p,'effects.action',{action:target==='mask'?'mask':'filterMask'});
  expect((await inspect(p)).target.edit).toBe(target);
}
async function smart(p:Page) {
  await edit(p,'effects.action',{action:'smart'});
  await edit(p,'effects.action',{action:'filter',kind:'glass'});
}
async function state(p:Page) {
  const d = await inspect(p);
  const layer = d.layers.find((l:{id:string})=>l.id===d.target.activeLayerId);
  return {edit:d.target.edit,mode:d.target.maskViewMode,history:d.history.index,mask:!!layer.mask,
    filters:layer.filters.length,filterMask:!!layer.filterMask,
    image:d.target.edit==='layer'?null:(await run(p,'doc.thumbnail')).dataUrl};
}

test('máscaras coinciden con Propiedades, miniaturas y menú contextual',async ({page,context})=>{
  test.setTimeout(150000);
  const agent = await context.newPage();
  await open(page);
  await open(agent);
  const inventory = await run(agent,'ui.inventory');
  const routes = {
    'context.LayerContextMenu.onToggleMaskPreview':'mask.view',
    'context.LayerContextMenu.onInvertLayerMask':'mask.invert',
    'context.LayerContextMenu.onDeleteLayerMask':'mask.delete',
    'context.LayerContextMenu.onDeleteFilterMask':'mask.delete',
    'context.LayerContextMenu.onInvertFilterMask':'mask.invert',
    'panel.LayersPanel.onDeleteLayerMask':'mask.delete',
    'panel.LayersPanel.onInvertLayerMask':'mask.invert',
    'panel.LayersPanel.onToggleMaskPreview':'mask.view',
    'panel.LayersPanel.onInvertFilterMask':'mask.invert',
    'panel.LayersPanel.onDeleteFilterMask':'mask.delete',
    'panel.LayersPanel.onToggleFilterMaskPreview':'mask.view',
    'panel.PropertiesPanel.onInvertMask':'mask.invert',
    'panel.PropertiesPanel.onResetMask':'mask.reset',
    'panel.PropertiesPanel.onToggleMaskPreview':'mask.view',
    'panel.PropertiesPanel.onDeleteMask':'mask.delete',
    'panel.PropertiesPanel.onInvertFilterMask':'mask.invert',
    'panel.PropertiesPanel.onResetFilterMask':'mask.reset',
    'panel.PropertiesPanel.onToggleFilterMaskPreview':'mask.view',
    'panel.PropertiesPanel.onDeleteFilterMask':'mask.delete',
    'panel.RightSidebar.onDeleteLayerMask':'mask.delete',
    'panel.RightSidebar.onInvertLayerMask':'mask.invert',
    'panel.RightSidebar.onResetLayerMask':'mask.reset',
    'panel.RightSidebar.onToggleMaskPreview':'mask.view',
    'panel.RightSidebar.onInvertFilterMask':'mask.invert',
    'panel.RightSidebar.onResetFilterMask':'mask.reset',
    'panel.RightSidebar.onDeleteFilterMask':'mask.delete',
    'panel.RightSidebar.onToggleFilterMaskPreview':'mask.view',
  };
  for (const [id,command] of Object.entries(routes)) {
    const maskTarget = id.includes('Filter') ? 'filter-mask' : 'mask';
    expect(inventory.find((r:{id:string})=>r.id===id)).toMatchObject({command,maskTarget,status:'blocked'});
  }
  const compare = async () => expect(await state(agent)).toEqual(await state(page));
  for (const target of ['mask','filter-mask'] as const) {
    const filter = target==='filter-mask';
    if (filter) for (const p of [page,agent]) await smart(p);
    for (const p of [page,agent]) await add(p,target);
    const id = (await inspect(page)).target.activeLayerId;
    const thumb = page.getByTestId(target+'-thumb-'+id);
    const menu = async (name:string)=>{
      await page.locator('[data-layer-id="'+id+'"]').first().click({button:'right'});
      await page.getByTestId('layer-context-menu').getByText(name,{exact:true}).click();
    };
    const white = (await state(page)).image;
    expect(white).toMatch(/^data:image\/png/);
    await page.getByTestId('toggle-mask-preview-btn').click();
    await edit(agent,'mask.view',{target,visible:true});
    await compare();
    expect((await submit(agent,'mask.view',{target,visible:true})).code).toBe('UNCHANGED');
    await page.getByTestId('toggle-mask-preview-btn').click();
    await edit(agent,'mask.view',{target,visible:false});
    await compare();
    if (!filter) {
      await menu('Ver máscara en lienzo');
      await edit(agent,'mask.view',{target,visible:true});
      await compare();
      await page.getByTestId('toggle-mask-preview-btn').click();
      await edit(agent,'mask.view',{target,visible:false});
    }
    await thumb.click({modifiers:['Alt']});
    await edit(agent,'mask.view',{target,visible:true});
    await compare();
    await page.getByTestId('toggle-mask-preview-btn').click();
    await edit(agent,'mask.view',{target,visible:false});
    await page.getByTestId('invert-mask-btn').click();
    await edit(agent,'mask.invert',{target});
    await compare();
    expect((await state(agent)).image).not.toBe(white);
    for (const color of ['white','black']) {
      await page.getByTestId('reset-mask-'+color+'-btn').click();
      await edit(agent,'mask.reset',{target,color});
      await compare();
      expect((await state(agent)).image===white).toBe(color==='white');
    }
    await menu(filter?'Invertir máscara de filtros':'Invertir máscara');
    await edit(agent,'mask.invert',{target});
    await compare();
    expect((await state(agent)).image).toBe(white);
    await page.getByTestId('delete-mask-btn').click();
    await edit(agent,'mask.delete',{target});
    await compare();
    for (const p of [page,agent]) await add(p,target);
    await menu(filter?'Eliminar máscara de filtros':'Eliminar máscara');
    await edit(agent,'mask.delete',{target});
    await compare();
    expect((await state(agent)).edit).toBe('layer');
  }
});

test('máscaras rechazan destinos ausentes o incorrectos sin cambios',async ({page})=>{
  test.setTimeout(60000);
  await open(page);
  const commands = ['mask.view','mask.invert','mask.reset','mask.delete'];
  for (const existing of [false,true]) {
    if (existing) {
      await add(page,'mask');
      await edit(page,'effects.action',{action:'target',target:'layer'});
    }
    const before = await inspect(page);
    for (const id of commands) {
      const extra = id==='mask.reset'?{color:'black'}:id==='mask.view'?{visible:true}:{};
      expect((await submit(page,id,{target:'mask',...extra})).code).toBe(existing?'INVALID_TARGET':'NO_MASK');
      expect((await submit(page,id,{target:'filter-mask',...extra})).code).toBe('NO_MASK');
    }
    await expect(submit(page,'mask.reset',{target:'mask',color:'red'})).rejects.toThrow();
    expect(await inspect(page)).toEqual(before);
  }
});

test('máscaras conservan píxeles y eliminaciones en copias editables',async ({page},info)=>{
  test.setTimeout(150000);
  await open(page);
  const copy = async (name:string)=>{
    const download = page.waitForEvent('download',{timeout:60000});
    const before = await inspect(page);
    await run(page,'files.copy',{context:before.context});
    const path = info.outputPath(name+'.cami');
    await (await download).saveAs(path);
    const file = await page.evaluateHandle(()=>Object.assign(document.createElement('input'),{type:'file'}));
    await file.setInputFiles(path);
    const result = await file.evaluate(i=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:i.files![0]}));
    expect(result.opened).toBe(true);
    expect(result.tabId).not.toBe(before.tabId);
    await expect.poll(async ()=>(await inspect(page)).available).toBe(true);
    const active = (await inspect(page)).layers.find((l:{name:string})=>l.name==='Máscaras 9');
    await edit(page,'layer.select',{layerId:active.id});
  };
  await smart(page);
  await edit(page,'layer.rename',{name:'Máscaras 9'});
  const targets = ['mask','filter-mask'] as const;
  const select = (target:Target)=>edit(page,'effects.action',{action:'target',target});
  for (const target of targets) {
    await add(page,target);
    const white = (await state(page)).image;
    await edit(page,'mask.invert',{target});
    const black = (await state(page)).image;
    expect(black).not.toBe(white);
    await edit(page,'history.undo');
    await select(target);
    expect((await state(page)).image).toBe(white);
    await edit(page,'mask.reset',{target,color:'black'});
    expect((await state(page)).image).toBe(black);
    await edit(page,'effects.action',{action:'target',target:'layer'});
  }
  const images = async ()=>{
    const values = [];
    for (const target of targets) {
      await select(target);
      values.push((await state(page)).image);
    }
    return values;
  };
  const filled = await images();
  await copy('Negro');
  expect(await images()).toEqual(filled);
  for (const target of targets) {
    await select(target);
    await edit(page,'mask.invert',{target});
  }
  const inverted = await images();
  for (let i=0;i<2;i++) expect(inverted[i]).not.toBe(filled[i]);
  await copy('Invertido');
  expect(await images()).toEqual(inverted);
  for (const target of targets) {
    await select(target);
    await edit(page,'mask.delete',{target});
    if (target==='mask') expect((await state(page)).filterMask).toBe(true);
  }
  await copy('SinMascaras');
  expect(await state(page)).toMatchObject({edit:'layer',mask:false,filterMask:false,filters:1});
});

test('la receta 6.1 repite ediciones de máscara en un documento nuevo',async ({page})=>{
  test.setTimeout(60000);
  await open(page);
  const control = async (id:string,args={})=>run(page,id,{context:(await inspect(page)).context,...args});
  const initial = (await state(page)).history;
  await control('recipe.start');
  await add(page,'mask');
  await expect(submit(page,'mask.view',{target:'mask',visible:true})).rejects.toThrow();
  await edit(page,'mask.reset',{target:'mask',color:'black'});
  await edit(page,'mask.delete',{target:'mask'});
  await add(page,'mask');
  await edit(page,'mask.invert',{target:'mask'});
  const expected = await state(page);
  const recipe = await control('recipe.stop');
  expect(recipe.catalogVersion).toBe('6.1');
  expect(recipe.steps).toHaveLength(5);
  await open(page);
  const baseline = (await state(page)).history;
  const result = await control('recipe.play',{recipe});
  expect(result,JSON.stringify(result)).toMatchObject({ok:true});
  const actual = await state(page);
  // The initial tool configuration can differ across tabs. Compare only the recorded steps.
  expect(expected.history-initial).toBe(recipe.steps.length);
  expect(actual.history-baseline).toBe(recipe.steps.length);
  expect({...actual,history:actual.history-baseline}).toEqual({...expected,history:expected.history-initial});
});
