import { expect, test, type Page } from '@playwright/test';

const run = (p:Page,id:string,args={})=>p.evaluate(([cmd,data])=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute(cmd,data),[id,args] as const);
const read = (p:Page)=>run(p,'doc.inspect');
const control = async (p:Page,id:string,args={})=>run(p,id,{context:(await read(p)).context,...args});
const submit = (p:Page,id:string,args={})=>control(p,id,{requestId:crypto.randomUUID(),...args});
async function edit(p:Page,id:string,args={}) {
  const r = await submit(p,id,args);
  expect(r,id+' '+r.code).toMatchObject({status:'confirmed'});
  return r;
}
async function create(p:Page) {
  await run(p,'files.create',{width:320,height:240,name:'Filtros',background:'#624788'});
  await p.getByTestId('canvas-artboard').waitFor();
  await edit(p,'canvas.configure',{tool:'shape',shape:'ellipse',shapeFill:'#FFCD77'});
  await edit(p,'canvas.gesture',{tool:'shape',points:[{x:70,y:30},{x:250,y:210}]});
  await edit(p,'effects.action',{action:'smart'});
  await edit(p,'effects.action',{action:'filter',kind:'glass'});
  await edit(p,'effects.action',{action:'target',target:'filter-mask'});
  await edit(p,'mask.reset',{target:'filter-mask',color:'black'});
  await edit(p,'effects.action',{action:'target',target:'layer'});
}
async function open(p:Page) {
  await p.goto('/');
  await p.getByTestId('home-example').waitFor();
  await create(p);
}
type Item = {id:string;type:string;enabled:boolean;opacity:number};
async function stack(p:Page) {
  const s = await read(p);
  const l = s.layers.find((item:Item)=>item.id===s.target.activeLayerId);
  const items:Item[] = l.filters;
  return {layerId:l.id,mask:l.filterMask,items,history:s.history.index,
    selected:items.findIndex(i=>i.id===s.target.selectedSmartFilterId),
    collapsed:s.target.filtersCollapsed,enabled:l.filtersEnabled};
}

test('filtros coinciden con las filas, propiedades y arrastre',async ({page,context})=>{
  test.setTimeout(120000);
  const via = await context.newPage();
  await open(page);
  await open(via);
  const routes = {
    'panel.LayersPanel.onSelectSmartFilter':'smartFilter.select',
    'panel.PropertiesPanel.onSelectSmartFilter':'smartFilter.select',
    'panel.RightSidebar.onSelectSmartFilter':'smartFilter.select',
    'panel.LayersPanel.onUpdateSmartFilter':'smartFilter.visibility',
    'panel.PropertiesPanel.onUpdateSmartFilter':'smartFilter.visibility',
    'panel.RightSidebar.onUpdateSmartFilter':'smartFilter.visibility',
    'panel.LayersPanel.onDuplicateSmartFilter':'smartFilter.duplicate',
    'panel.RightSidebar.onDuplicateSmartFilter':'smartFilter.duplicate',
    'panel.LayersPanel.onReorderSmartFilters':'smartFilter.move',
    'panel.RightSidebar.onReorderSmartFilters':'smartFilter.move',
    'panel.LayersPanel.onToggleAllSmartFilters':'smartFilter.stackVisibility',
    'panel.RightSidebar.onToggleAllSmartFilters':'smartFilter.stackVisibility',
    'panel.LayersPanel.onToggleSmartFiltersCollapsed':'smartFilter.collapse',
    'panel.RightSidebar.onToggleSmartFiltersCollapsed':'smartFilter.collapse',
  };
  const inventory = await run(via,'ui.inventory');
  for (const [id,command] of Object.entries(routes)) expect(inventory.find((r:{id:string})=>r.id===id)).toMatchObject({command});
  const ui = await stack(page), agent = await stack(via);
  const filterId = agent.items[0].id;
  const row = (id:string)=>page.getByTestId('smart-filter-row-'+id);
  const summary = async (p:Page,base:typeof ui)=>{
    const s = await stack(p);
    expect(s.mask).toEqual(base.mask);
    return {steps:s.history-base.history,selected:s.selected,collapsed:s.collapsed,enabled:s.enabled,
      items:s.items.map(({id,...rest})=>({...rest,original:id===base.items[0].id}))};
  };
  const compare = async ()=>expect(await summary(via,agent)).toEqual(await summary(page,ui));
  await row(ui.items[0].id).click();
  await edit(via,'smartFilter.select',{filterId});
  await compare();
  await page.getByTestId('smart-filter-props-toggle-enabled').click();
  await edit(via,'smartFilter.visibility',{filterId,visible:false});
  await compare();
  await page.getByRole('button',{name:'Volver a propiedades de la capa'}).click();
  await edit(via,'smartFilter.select');
  await compare();
  await page.getByTestId('sf-eye-'+ui.items[0].id).click();
  await edit(via,'smartFilter.visibility',{filterId,visible:true});
  await compare();
  await page.getByTestId('sf-dup-'+ui.items[0].id).click();
  await edit(via,'smartFilter.duplicate',{filterId});
  await compare();
  const anchorId = (await stack(via)).items[1].id;
  const copy = (await stack(page)).items[1].id;
  await row(ui.items[0].id).dragTo(row(copy),{targetPosition:{x:55,y:3}});
  await edit(via,'smartFilter.move',{filterId,anchorId,position:'above'});
  await compare();
  expect((await stack(via)).items[1].id).toBe(filterId);
  for (const visible of [false,true]) {
    await page.getByTestId('sf-master-eye-'+ui.layerId).click();
    await edit(via,'smartFilter.stackVisibility',{visible});
    await compare();
  }
  for (const collapsed of [true,false]) {
    await page.getByTestId('sf-collapse-'+ui.layerId).click();
    await edit(via,'smartFilter.collapse',{collapsed});
    await compare();
    await expect(row(copy)).toHaveCount(collapsed?0:1);
  }
});

test('filtros rechazan IDs ajenos y destinos de máscara',async ({page})=>{
  test.setTimeout(60000);
  await open(page);
  const filterId = (await stack(page)).items[0].id;
  const before = await read(page);
  for (const command of ['smartFilter.select','smartFilter.duplicate','smartFilter.visibility','smartFilter.move']) {
    const args = command==='smartFilter.move'?{anchorId:filterId,position:'below'}:
      command==='smartFilter.visibility'?{visible:false}:{};
    expect((await submit(page,command,{...args,filterId:'missing'})).code).toBe('MISSING_FILTER');
  }
  expect((await submit(page,'smartFilter.move',{filterId,anchorId:filterId,position:'above'})).code).toBe('INVALID_TARGET');
  expect((await submit(page,'smartFilter.move',{filterId,anchorId:'missing',position:'below'})).code).toBe('MISSING_FILTER');
  expect((await submit(page,'smartFilter.stackVisibility',{visible:true})).code).toBe('UNCHANGED');
  expect((await submit(page,'smartFilter.collapse',{collapsed:false})).code).toBe('UNCHANGED');
  expect(await read(page)).toEqual(before);
  await edit(page,'effects.action',{action:'target',target:'filter-mask'});
  const masked = await read(page);
  expect((await submit(page,'smartFilter.stackVisibility',{visible:false})).code).toBe('INVALID_TARGET');
  expect((await submit(page,'smartFilter.collapse',{collapsed:true})).code).toBe('INVALID_TARGET');
  expect((await submit(page,'smartFilter.duplicate',{filterId})).code).toBe('INVALID_TARGET');
  expect(await read(page)).toEqual(masked);
});

test('filtros conservan orden, estados y máscara al reabrir',async ({page},info)=>{
  test.setTimeout(120000);
  await open(page);
  const baseline = await stack(page);
  const filterId = baseline.items[0].id;
  await edit(page,'smartFilter.duplicate',{filterId});
  const anchorId = (await stack(page)).items[1].id;
  expect(anchorId).not.toBe(filterId);
  await edit(page,'smartFilter.visibility',{filterId,visible:false});
  await edit(page,'smartFilter.move',{filterId,anchorId,position:'above'});
  expect((await stack(page)).items.map(i=>i.enabled)).toEqual([true,false]);
  expect((await submit(page,'smartFilter.move',{filterId,anchorId,position:'above'})).code).toBe('UNCHANGED');
  await edit(page,'history.undo');
  expect((await stack(page)).items.map(i=>i.enabled)).toEqual([false,true]);
  await edit(page,'history.redo');
  expect((await stack(page)).items.map(i=>i.enabled)).toEqual([true,false]);
  await edit(page,'smartFilter.stackVisibility',{visible:false});
  const saved = await stack(page);
  expect(saved.mask).toEqual(baseline.mask);
  expect(saved.enabled).toBe(false);
  await edit(page,'effects.action',{action:'target',target:'filter-mask'});
  const mask = (await run(page,'doc.thumbnail')).dataUrl;
  expect(mask).toMatch(/^data:image\/png/);
  await control(page,'review.capture');
  const download = page.waitForEvent('download',{timeout:60000});
  await control(page,'files.copy');
  const path = info.outputPath('Filtros.cami');
  await (await download).saveAs(path);
  const input = await page.evaluateHandle(()=>Object.assign(document.createElement('input'),{type:'file'}));
  await input.setInputFiles(path);
  const result = await input.evaluate(i=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:i.files![0]}));
  expect(result.opened).toBe(true);
  await expect.poll(async ()=>(await read(page)).available).toBe(true);
  const review = await control(page,'review.compare');
  expect(review.match,JSON.stringify(review)).toBe(true);
  const obj = (await read(page)).layers.find((l:{type:string})=>l.type==='smart_object');
  await edit(page,'layer.select',{layerId:obj.id});
  const restored = await stack(page);
  expect(restored.enabled).toBe(false);
  expect(restored.items.map(i=>i.enabled)).toEqual([true,false]);
  await edit(page,'effects.action',{action:'target',target:'filter-mask'});
  expect((await run(page,'doc.thumbnail')).dataUrl).toBe(mask);
});

test('recetas de filtros resuelven los dos IDs del arrastre',async ({page})=>{
  test.setTimeout(90000);
  await open(page);
  const filterId = (await stack(page)).items[0].id;
  await control(page,'recipe.start');
  await edit(page,'smartFilter.select',{filterId});
  await edit(page,'smartFilter.duplicate',{filterId});
  const anchorId = (await stack(page)).items[1].id;
  await edit(page,'smartFilter.visibility',{filterId,visible:false});
  await edit(page,'smartFilter.move',{filterId:anchorId,anchorId:filterId,position:'below'});
  await edit(page,'smartFilter.stackVisibility',{visible:false});
  const recipe = await control(page,'recipe.stop');
  expect(recipe.steps).toHaveLength(5);
  expect(JSON.stringify(recipe)).not.toContain(anchorId);
  await create(page);
  expect((await stack(page)).items[0].id).not.toBe(filterId);
  const replay = await control(page,'recipe.play',{recipe});
  expect(replay.ok,JSON.stringify(replay)).toBe(true);
  const after = await stack(page);
  expect(after.items.map(i=>i.enabled)).toEqual([true,false]);
  expect(after.enabled).toBe(false);
});

test('la visibilidad modifica el render y plegar conserva los píxeles',async ({page})=>{
  test.setTimeout(60000);
  await open(page);
  await edit(page,'effects.action',{action:'target',target:'filter-mask'});
  await edit(page,'mask.reset',{target:'filter-mask',color:'white'});
  await edit(page,'effects.action',{action:'target',target:'layer'});
  await edit(page,'effects.action',{action:'filter',kind:'invert'});
  const filterId = (await read(page)).target.selectedSmartFilterId;
  await control(page,'review.capture');
  const pixels = async ()=>(await control(page,'review.compare')).render.changedPixels;
  await edit(page,'smartFilter.collapse',{collapsed:true});
  expect(await pixels()).toBe(0);
  await edit(page,'smartFilter.collapse',{collapsed:false});
  await edit(page,'smartFilter.visibility',{filterId,visible:false});
  expect(await pixels()).toBeGreaterThan(0);
  await edit(page,'smartFilter.visibility',{filterId,visible:true});
  expect(await pixels()).toBe(0);
  await edit(page,'smartFilter.stackVisibility',{visible:false});
  expect(await pixels()).toBeGreaterThan(0);
  await edit(page,'smartFilter.stackVisibility',{visible:true});
  expect(await pixels()).toBe(0);
});

async function prepareTransfer(p:Page) {
  await open(p);
  const source = await stack(p);
  await edit(p,'layer.duplicate');
  const dst = await stack(p);
  expect(dst.layerId).not.toBe(source.layerId);
  await edit(p,'layer.select',{layerId:source.layerId});
  return {source,dst};
}

test('copiar y eliminar filtros coincide con Alt y menú contextual',async ({page,context})=>{
  test.setTimeout(90000);
  const via=await context.newPage();
  const routes={
    'panel.LayersPanel.onRemoveSmartFilter':'smartFilter.remove',
    'panel.RightSidebar.onRemoveSmartFilter':'smartFilter.remove',
    'panel.PropertiesPanel.onRemoveSmartFilter':'smartFilter.remove',
    'panel.LayersPanel.onClearAllSmartFilters':'smartFilter.clear',
    'panel.RightSidebar.onClearAllSmartFilters':'smartFilter.clear',
    'context.LayerContextMenu.onClearAllSmartFilters':'smartFilter.clear',
    'panel.LayersPanel.onCopySmartFilterToLayer':'smartFilter.copyTo',
    'panel.RightSidebar.onCopySmartFilterToLayer':'smartFilter.copyTo',
  };
  const ui=await prepareTransfer(page), agent=await prepareTransfer(via);
  const inventory=await run(via,'ui.inventory');
  for (const [id,command] of Object.entries(routes)) expect(inventory.find((r:{id:string})=>r.id===id)).toMatchObject({command});
  const compare=async (count:number)=>{
    for (const [p,pair] of [[page,ui],[via,agent]] as const) {
      const s=await stack(p);
      expect(s.layerId).toBe(pair.dst.layerId);
      expect(s.items).toHaveLength(count);
      expect(s.mask).toEqual(count ? pair.dst.mask : null);
      expect(s.items.some(i=>i.id===pair.source.items[0].id)).toBe(false);
    }
    expect((await stack(page)).history).toBe((await stack(via)).history);
  };
  const row=page.locator('[data-layer-id="'+ui.dst.layerId+'"]').first();
  await page.keyboard.down('Alt');
  await page.getByTestId('smart-filter-row-'+ui.source.items[0].id).dragTo(row);
  await page.keyboard.up('Alt');
  await edit(via,'smartFilter.copyTo',{layerId:agent.dst.layerId,filterId:agent.source.items[0].id});
  await compare(2);
  await page.getByTestId('sf-del-'+(await stack(page)).items[1].id).click();
  await edit(via,'smartFilter.remove',{filterId:(await stack(via)).items[1].id});
  await compare(1);
  await row.click({button:'right'});
  await page.getByTestId('layer-context-menu').getByText('Eliminar filtros inteligentes',{exact:true}).click();
  await edit(via,'smartFilter.clear');
  await compare(0);
});

test('la transferencia rechaza destinos y filtros inexistentes',async ({page})=>{
  await open(page);
  const s=await stack(page);
  for (const layerId of [s.layerId,'unknown']) expect((await submit(page,'smartFilter.copyTo',{layerId})).code).toBe('INVALID_TARGET');
  expect((await submit(page,'smartFilter.remove',{filterId:'missing'})).code).toBe('MISSING_FILTER');
  expect((await submit(page,'smartFilter.clear',{context:'expired'})).code).toBe('STALE_CONTEXT');
  expect(await stack(page)).toEqual(s);
});

test('la pila copiada recupera su máscara al deshacer y reabrir',async ({page},info)=>{
  test.setTimeout(90000);
  const {source,dst}=await prepareTransfer(page);
  await edit(page,'layer.select',{layerId:dst.layerId});
  await edit(page,'smartFilter.clear');
  expect((await stack(page)).mask).toBeNull();
  await edit(page,'layer.select',{layerId:source.layerId});
  await edit(page,'smartFilter.copyTo',{layerId:dst.layerId});
  const copy=await stack(page);
  expect(copy.mask).toBeTruthy();
  expect(copy.mask.id).not.toBe(source.mask.id);
  expect(copy.items[0].id).not.toBe(source.items[0].id);
  await edit(page,'smartFilter.remove',{filterId:copy.items[0].id});
  expect((await stack(page)).mask).toBeNull();
  await edit(page,'history.undo');
  expect((await stack(page)).mask).toEqual(copy.mask);
  await edit(page,'layer.select',{layerId:source.layerId});
  await edit(page,'smartFilter.copyTo',{layerId:dst.layerId,filterId:source.items[0].id});
  await edit(page,'smartFilter.remove',{filterId:(await stack(page)).items[1].id});
  expect((await stack(page)).items).toEqual(copy.items);
  await control(page,'review.capture');
  const download=page.waitForEvent('download');
  await control(page,'files.copy');
  const path=info.outputPath('Pila.cami');
  await (await download).saveAs(path);
  const input=await page.evaluateHandle(()=>Object.assign(document.createElement('input'),{type:'file'}));
  await input.setInputFiles(path);
  const result=await input.evaluate(i=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:i.files![0]}));
  expect(result.opened).toBe(true);
  await expect.poll(async ()=>(await read(page)).available).toBe(true);
  expect((await control(page,'review.compare')).match).toBe(true);
});
