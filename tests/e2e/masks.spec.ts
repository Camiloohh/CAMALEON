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
  await createMaskDocument(p);
}
async function createMaskDocument(p:Page) {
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

test('la receta 6.13 repite ediciones de máscara en un documento nuevo',async ({page})=>{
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
  expect(recipe.catalogVersion).toBe('6.13');
  expect(recipe.steps).toHaveLength(5);
  // Keep the recorded tab alive so a startup recovery prompt cannot replace the test's destination.
  await createMaskDocument(page);
  const baseline = (await state(page)).history;
  const result = await control('recipe.play',{recipe});
  expect(result,JSON.stringify(result)).toMatchObject({ok:true});
  const actual = await state(page);
  // The initial tool configuration can differ across tabs. Compare only the recorded steps.
  expect(expected.history-initial).toBe(recipe.steps.length);
  expect(actual.history-baseline).toBe(recipe.steps.length);
  expect({...actual,history:actual.history-baseline}).toEqual({...expected,history:expected.history-initial});
});

async function transferPair(page:Page) {
  await open(page);
  const source = (await inspect(page)).target.activeLayerId;
  await edit(page,'layer.duplicate');
  const dest = (await inspect(page)).target.activeLayerId;
  await edit(page,'layer.select',{layerId:source});
  await add(page,'mask');
  return {source,dest};
}

test('transferencia de máscaras por panel, menú y arrastre',async ({page,context})=>{
  test.setTimeout(150000);
  const agent = await context.newPage();
  const ui = await transferPair(page);
  const via = await transferPair(agent);
  const routes = {
    'context.LayerContextMenu.onPasteMask':'mask.paste',
    'context.LayerContextMenu.onCopyMask':'mask.copy',
    'context.LayerContextMenu.onRequestApplyMask':'mask.requestApply',
    'context.LayerContextMenu.onCopyFilterMask':'mask.copy',
    'context.LayerContextMenu.onPasteFilterMask':'mask.paste',
    'panel.LayersPanel.onCopyMask':'mask.copy',
    'panel.LayersPanel.onPasteMask':'mask.paste',
    'panel.LayersPanel.onCopyMaskToLayer':'mask.copyTo',
    'panel.LayersPanel.onRequestApplyMask':'mask.requestApply',
    'panel.LayersPanel.onCopyFilterMask':'mask.copy',
    'panel.LayersPanel.onPasteFilterMask':'mask.paste',
    'panel.PropertiesPanel.onCopyMask':'mask.copy',
    'panel.PropertiesPanel.onPasteMask':'mask.paste',
    'panel.PropertiesPanel.onRequestApplyMask':'mask.requestApply',
    'panel.PropertiesPanel.onCopyFilterMask':'mask.copy',
    'panel.PropertiesPanel.onPasteFilterMask':'mask.paste',
    'panel.RightSidebar.onCopyMask':'mask.copy',
    'panel.RightSidebar.onPasteMask':'mask.paste',
    'panel.RightSidebar.onCopyMaskToLayer':'mask.copyTo',
    'panel.RightSidebar.onRequestApplyMask':'mask.requestApply',
    'panel.RightSidebar.onCopyFilterMask':'mask.copy',
    'panel.RightSidebar.onPasteFilterMask':'mask.paste',
    'modal.apply-mask-confirm':'mask.requestApply',
  };
  const inventory = await run(agent,'ui.inventory');
  for (const [id,command] of Object.entries(routes))
    expect(inventory.find((r:{id:string})=>r.id===id)).toMatchObject({command,maskTarget:id.includes('Filter')?'filter-mask':'mask'});
  // Tool preferences are shared between pages. Measure history from the prepared pair.
  const startUi = (await state(page)).history;
  const startAgent = (await state(agent)).history;
  const compare = async ()=>{
    const a = await state(agent), b = await state(page);
    expect({...a,history:a.history-startAgent}).toEqual({...b,history:b.history-startUi});
  };
  const row = (id:string)=>page.locator('[data-layer-id="'+id+'"]').first();
  const menu = async (name:string)=>{
    await row((await inspect(page)).target.activeLayerId).click({button:'right'});
    await page.getByTestId('layer-context-menu').getByText(name,{exact:true}).click();
  };
  const target = 'mask';
  const original = (await state(page)).image;
  await page.getByTestId('copy-mask-btn').click();
  await edit(agent,'mask.copy',{target});
  for (const p of [page,agent]) await edit(p,'mask.invert',{target});
  await row(ui.dest).click();
  await edit(agent,'layer.select',{layerId:via.dest});
  await menu('Pegar máscara copiada');
  await edit(agent,'mask.paste',{target,replace:false});
  await compare();
  expect((await state(agent)).image).toBe(original);
  await page.getByTestId('mask-thumb-'+ui.source).dragTo(row(ui.dest));
  await edit(agent,'layer.select',{layerId:via.source});
  await edit(agent,'effects.action',{action:'target',target});
  await edit(agent,'mask.copyTo',{target,layerId:via.dest,replace:true});
  await compare();
  expect((await state(agent)).image).not.toBe(original);
  for (const kind of ['mask','filter-mask'] as const) {
    const filter = kind==='filter-mask';
    if (filter) for (const p of [page,agent]) {
      await edit(p,'effects.action',{action:'target',target:'layer'});
      await smart(p);
      await add(p,kind);
    }
    for (const contextual of [true,false]) {
      if (contextual) await menu(filter?'Copiar máscara de filtros':'Copiar máscara');
      else await page.getByTestId('copy-mask-btn').click();
      await edit(agent,'mask.copy',{target:kind});
      await page.getByTestId('invert-mask-btn').click();
      await edit(agent,'mask.invert',{target:kind});
      if (contextual) await menu(filter?'Pegar en máscara de filtros':'Pegar máscara');
      else await page.getByTestId('paste-mask-btn').click();
      await edit(agent,'mask.paste',{target:kind,replace:true});
      await compare();
    }
    if (!filter) for (const contextual of [true,false]) {
      if (contextual) await menu('Aplicar máscara');
      else await page.getByTestId('apply-mask-btn').click();
      expect((await submit(agent,'mask.requestApply',{target})).code).toBe('DIALOG_OPEN');
      for (const p of [page,agent]) {
        await expect(p.getByTestId('apply-mask-confirm-modal')).toBeVisible();
        await p.getByTestId('apply-mask-confirm-modal').getByText('Cancelar',{exact:true}).click();
      }
      await compare();
    }
  }
});

test('transferencias rechazan destinos y copias no autorizadas',async ({page})=>{
  test.setTimeout(60000);
  const {source,dest} = await transferPair(page);
  const target = 'mask';
  const before = await inspect(page);
  expect((await submit(page,'mask.paste',{target,replace:true})).code).toBe('COPY_REQUIRED');
  expect((await submit(page,'mask.copy',{target:'filter-mask'})).code).toBe('NO_MASK');
  expect((await submit(page,'mask.copyTo',{target,layerId:source,replace:true})).code).toBe('INVALID_TARGET');
  expect((await submit(page,'mask.copyTo',{target,layerId:dest,replace:true})).code).toBe('DESTINATION_CHANGED');
  await expect(submit(page,'mask.requestApply',{target:'filter-mask'})).rejects.toThrow();
  expect(await inspect(page)).toEqual(before);
  await edit(page,'mask.copy',{target});
  expect((await submit(page,'mask.paste',{target,replace:false})).code).toBe('DESTINATION_CHANGED');
  await page.getByTestId('copy-mask-btn').click();
  expect((await submit(page,'mask.paste',{target,replace:true})).code).toBe('COPY_REQUIRED');
  await edit(page,'mask.copy',{target});
  await run(page,'files.create',{width:120,height:90,name:'Otro',background:'#663399'});
  await expect.poll(async ()=>(await inspect(page)).available).toBe(true);
  expect((await submit(page,'mask.paste',{target,replace:false})).code).toBe('COPY_REQUIRED');
});

test('persisten copias independientes y aplicación confirmada',async ({page},info)=>{
  test.setTimeout(120000);
  const {source,dest} = await transferPair(page);
  const target = 'mask';
  await edit(page,'mask.copy',{target});
  await edit(page,'mask.invert',{target});
  const black = (await state(page)).image;
  await edit(page,'mask.copyTo',{target,layerId:dest,replace:false});
  expect((await state(page)).image).toBe(black);
  await edit(page,'effects.action',{action:'target',target:'layer'});
  await smart(page);
  await add(page,'filter-mask');
  await edit(page,'mask.reset',{target:'filter-mask',color:'black'});
  await edit(page,'mask.paste',{target:'filter-mask',replace:true});
  const white = (await state(page)).image;
  expect(white).not.toBe(black);
  await edit(page,'layer.select',{layerId:source});
  await edit(page,'effects.action',{action:'target',target});
  await edit(page,'mask.paste',{target,replace:true});
  expect((await state(page)).image).toBe(white);
  await edit(page,'mask.invert',{target});
  await run(page,'review.capture',{context:(await inspect(page)).context});
  await edit(page,'mask.requestApply',{target});
  await page.getByTestId('confirm-apply-mask-btn').click();
  await expect.poll(async ()=>(await state(page)).mask).toBe(false);
  const applied = (await inspect(page)).layers.find((l:{id:string})=>l.id===source);
  expect(applied).toMatchObject({type:'raster',mask:null});
  const appliedReview = await run(page,'review.compare',{context:(await inspect(page)).context});
  expect(appliedReview.render.changedPixels).toBe(0);
  await run(page,'review.capture',{context:(await inspect(page)).context});
  const download = page.waitForEvent('download',{timeout:60000});
  await run(page,'files.copy',{context:(await inspect(page)).context});
  const path = info.outputPath('Transferencia.cami');
  await (await download).saveAs(path);
  const file = await page.evaluateHandle(()=>Object.assign(document.createElement('input'),{type:'file'}));
  await file.setInputFiles(path);
  const result = await file.evaluate(i=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:i.files![0]}));
  expect(result.opened).toBe(true);
  await expect.poll(async ()=>(await inspect(page)).available).toBe(true);
  const layers = (await inspect(page)).layers;
  expect(layers.find((l:{name:string})=>l.name===applied.name)).toMatchObject({type:'raster',mask:null});
  const restored = await run(page,'review.compare',{context:(await inspect(page)).context});
  expect(restored.render.changedPixels).toBe(0);
  const obj = layers.find((l:{type:string})=>l.type==='smart_object');
  await edit(page,'layer.select',{layerId:obj.id});
  await edit(page,'effects.action',{action:'target',target});
  expect((await state(page)).image).toBe(black);
  await edit(page,'effects.action',{action:'target',target:'filter-mask'});
  expect((await state(page)).image).toBe(white);
});

test('el portapapeles exige otra copia al cambiar el tamaño del lienzo',async ({page})=>{
  test.setTimeout(60000);
  await open(page);
  await add(page,'mask');
  await edit(page,'mask.copy',{target:'mask'});
  await edit(page,'effects.action',{action:'target',target:'layer'});
  await edit(page,'canvas.configure',{tool:'crop'});
  await edit(page,'canvas.gesture',{tool:'crop',cropHandle:'se',ctrl:true,points:[{x:320,y:240},{x:240,y:180}]});
  await edit(page,'canvas.action',{action:'applyCrop'});
  await expect.poll(async ()=>(await inspect(page)).document.width).toBe(240);
  const before = await inspect(page);
  expect((await submit(page,'mask.paste',{target:'mask',replace:true})).code).toBe('SIZE_CHANGED');
  expect(await inspect(page)).toEqual(before);
});
