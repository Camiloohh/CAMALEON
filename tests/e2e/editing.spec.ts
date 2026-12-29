import { expect, test, type Page } from '@playwright/test';
test.describe.configure({timeout:90000});

const run = (p:Page,id:string,args={})=>p.evaluate(([cmd,data])=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute(cmd,data),[id,args] as const);
const read = (p:Page)=>run(p,'doc.inspect');
const control = async (p:Page,id:string,args={})=>run(p,id,{context:(await read(p)).context,...args});
const submit = (p:Page,id:string,args={})=>control(p,id,{requestId:crypto.randomUUID(),...args});
async function edit(p:Page,id:string,args={}) {
  const r = await submit(p,id,args);
  expect(r,id+' '+r.code).toMatchObject({status:'confirmed'});
  return r;
}
async function open(p:Page) {
  await p.goto('/');
  await p.getByTestId('home-example').waitFor();
  await run(p,'files.create',{width:320,height:240,name:'Controles',background:'#624788'});
  await p.getByTestId('canvas-artboard').waitFor();
}
const inspect=(p:Page)=>run(p,'panel.inspect');
const active=async(p:Page)=>(await read(p)).target.activeLayerId;
async function shape(p:Page) {
  await edit(p,'canvas.configure',{tool:'shape',shape:'ellipse'});
  await edit(p,'canvas.gesture',{tool:'shape',points:[{x:20,y:20},{x:160,y:160}]});
}
async function menu(p:Page,label:string) {
  await p.locator('[data-layer-id="'+await active(p)+'"]').first().click({button:'right'});
  await p.getByTestId('layer-context-menu').getByText(label,{exact:true}).click();
}
type Item={type:string;id:string;name:string;locked:boolean;styles:string[];gradient:unknown;parentId:string|null};
async function summary(p:Page) {
  const doc=await read(p);
  return {step:doc.history.index,layers:doc.layers.map((l:Item)=>({
    type:l.type,locked:l.locked,styles:l.styles,gradient:l.gradient,child:!!l.parentId,active:doc.target.activeLayerId===l.id,
  }))};
}
async function check(p:Page,expected:Record<string,string>) {
  const list=await run(p,'ui.inventory');
  for(const [id,command] of Object.entries(expected)) expect(list.find((r:Item)=>r.id===id),id).toMatchObject({command,params:{action:expect.any(String)}});
}

const layers=(p:Page,action:string,args={})=>edit(p,'editing.layers',{action,...args});
const options=(p:Page,action:string,args={})=>edit(p,'editing.options',{action,...args});
const effects=(p:Page,action:string,args={})=>edit(p,'effects.action',{action,...args});
const current=async(p:Page)=>{const d=await read(p);return d.layers.find((l:Item)=>l.id===d.target.activeLayerId);};

test('selección y píxeles coinciden con los atajos',async({page})=>{
  const via=await page.context().newPage();
  for(const p of [page,via]) {await open(p);await shape(p);}
  await check(via,{
    'menu.Navbar.onCopySelection':'editing.pixels',
    'shortcut.ctrl.c':'editing.pixels',
    'menu.Navbar.onCutSelection':'editing.pixels',
    'shortcut.ctrl.x':'editing.pixels',
    'menu.Navbar.onPasteSelection':'editing.pixels',
    'menu.Navbar.onPasteFromClipboardOrSelection':'editing.pixels',
    'shortcut.ctrl.v':'editing.pixels',
    'menu.Navbar.onDuplicateSelection':'editing.pixels',
    'shortcut.duplicate':'editing.pixels',
    'menu.Navbar.onSelectFromTransparency':'editing.pixels',
    'panel.LayersPanel.onSelectPixelsFromThumbnail':'editing.pixels',
    'panel.RightSidebar.onSelectPixelsFromThumbnail':'editing.pixels',
    'panel.PropertiesPanel.onConvertPathToSelection':'editing.pixels',
    'panel.RightSidebar.onConvertPathToSelection':'editing.pixels',
    'panel.ToolOptionsBar.onConvertPathToSelection':'editing.pixels',
    'menu.Navbar.onApplyFastFilter':'editing.pixels',
    'shortcut.invert':'editing.pixels',
  });
  const pixels=(action:string)=>edit(via,'editing.pixels',{action});
  for(const [key,action] of [['c','copy'],['j','duplicate'],['x','cut']]) {
    await page.keyboard.press('Control+'+key);
    await pixels(action);
    expect((await read(via)).editing.clipboardReady).toBe(true);
    await expect.poll(()=>summary(page)).toEqual(await summary(via));
  }
  await pixels('paste');
  expect((await current(via)).type).toBe('raster');
  await pixels('invert');
  await pixels('transparency');
  expect((await read(via)).pixelSelection.active).toBe(true);
  await edit(via,'canvas.workspace',{action:'deselect'});
  await shape(via);
  await pixels('path');
  expect((await read(via)).pixelSelection.active).toBe(true);
});

test('capas coinciden con menú y fusión por teclado',async({page})=>{
  const via=await page.context().newPage();
  for(const p of [page,via]) {await open(p);await shape(p);}
  await check(via,{
    'panel.LayersPanel.onRasterizeLayer':'editing.layers',
    'panel.RightSidebar.onRasterizeLayer':'editing.layers',
    'context.LayerContextMenu.onRasterizeLayer':'editing.layers',
    'panel.PropertiesPanel.onRasterizeLayer':'editing.layers',
    'shortcut.mergeLayers':'editing.layers',
    'panel.LayersPanel.onMergeLayers':'editing.layers',
    'panel.RightSidebar.onMergeLayers':'editing.layers',
    'context.LayerContextMenu.onMergeLayers':'editing.layers',
    'menu.Navbar.onMergeLayers':'editing.layers',
    'panel.LayersPanel.onMergeClippingGroup':'editing.layers',
    'panel.RightSidebar.onMergeClippingGroup':'editing.layers',
    'context.LayerContextMenu.onMergeClippingGroup':'editing.layers',
    'menu.Navbar.onMergeClippingGroup':'editing.layers',
    'menu.Navbar.onFlipHorizontal':'editing.layers',
    'panel.ToolOptionsBar.onFlipHorizontal':'editing.layers',
    'menu.Navbar.onFlipVertical':'editing.layers',
    'panel.ToolOptionsBar.onFlipVertical':'editing.layers',
    'gesture.layers.range':'editing.layers',
    'panel.ToolOptionsBar.onDeleteSelectedObject':'editing.layers',
    'panel.ToolOptionsBar.onUpdateSelectedVectorObject':'editing.layers',
    'panel.PropertiesPanel.onUpdateObject':'editing.layers',
    'panel.RightSidebar.onUpdateVectorObject':'editing.layers',
    'panel.PropertiesPanel.onUpdateLayer':'editing.layers',
    'panel.PropertiesPanel.onUpdateMask':'editing.layers',
    'panel.RightSidebar.onUpdateLayerMask':'editing.layers',
    'panel.PropertiesPanel.onUpdateFilterMask':'editing.layers',
    'panel.RightSidebar.onUpdateFilterMask':'editing.layers',
    'panel.LayersPanel.onSmartTransform':'editing.layers',
    'panel.RightSidebar.onSmartTransform':'editing.layers',
    'menu.Navbar.onAddGuide':'editing.layers',
    'menu.Navbar.onClearGuides':'editing.layers',
  });
  await menu(page,'Rasterizar capa');
  await layers(via,'rasterize');
  expect(await summary(via)).toEqual(await summary(page));
  for(const p of [page,via]) {
    const id=await active(p);
    await edit(p,'layer.duplicate');
    if(p===page) {
      await p.locator('[data-layer-id="'+id+'"]').first().click({modifiers:['Shift']});
      await p.keyboard.press('Control+e');
    } else {
      await layers(p,'range',{id});
      await layers(p,'merge');
    }
  }
  await expect.poll(()=>summary(page)).toEqual(await summary(via));
  await edit(via,'layer.duplicate');
  await effects(via,'clip');
  await layers(via,'mergeClip');
  for(const action of ['flipHorizontal','flipVertical']) await layers(via,action);
  await layers(via,'position',{x:15,y:22});
  await effects(via,'smart');
  await edit(via,'canvas.action',{action:'startTransform'});
  await edit(via,'canvas.transform',{rotation:35});
  await edit(via,'canvas.action',{action:'applyTransform'});
  await layers(via,'smartTransform');
  expect((await read(via)).editing.smartTransform).toBe(false);
  await effects(via,'mask');
  await layers(via,'maskDensity',{density:64});
  expect((await current(via)).mask.density).toBe(64);
  await effects(via,'target',{target:'layer'});
  await effects(via,'filter',{kind:'glass'});
  await effects(via,'target',{target:'filter-mask'});
  await layers(via,'filterDensity',{density:56});
  expect((await current(via)).filterMask.density).toBe(56);
  await effects(via,'target',{target:'layer'});
  await shape(via);
  await layers(via,'fillObject',{color:'#ccdd33'});
  await layers(via,'deleteObject');
  await layers(via,'guide',{orientation:'vertical',position:81});
  await layers(via,'clearGuides');
  expect((await read(via)).editing.guides).toEqual([]);
});

test('opciones coinciden con el panel de pinceles',async({page})=>{
  await open(page);
  await check(page,{
    'panel.RightSidebar.onSelectBrush':'editing.options',
    'panel.CustomBrushesPanel.onSelectBrush':'editing.options',
    'panel.RightSidebar.onDeleteCustomBrush':'editing.options',
    'panel.CustomBrushesPanel.onDeleteCustomBrush':'editing.options',
    'panel.RightSidebar.onColorChange':'editing.options',
    'panel.ColorPanel.onColorChange':'editing.options',
    'panel.PropertiesPanel.onChangeEyedropperTarget':'editing.options',
    'panel.RightSidebar.onChangeEyedropperTarget':'editing.options',
    'panel.ToolOptionsBar.onClearCloneSource':'editing.options',
    'panel.ToolOptionsBar.onUpdateCropBox':'editing.options',
    'panel.PropertiesPanel.onCompareSmartFilterOriginal':'editing.options',
    'panel.RightSidebar.onCompareSmartFilterOriginal':'editing.options',
  });
  await page.getByTestId('sidebar-tab-brushes').click();
  const input=page.getByTestId('custom-brush-file-input');
  await input.setInputFiles({name:'test.png',mimeType:'image/png',buffer:await page.getByTestId('canvas-artboard').screenshot()});
  const custom=async()=>(await inspect(page)).brushes.find((b:{custom:boolean})=>b.custom);
  await expect.poll(custom).toBeTruthy();
  const {id}=await custom();
  await options(page,'brush',{id});
  await options(page,'deleteBrush',{id});
  expect(await custom()).toBeUndefined();
  await options(page,'eyedropper',{sample:'composited'});
  expect((await read(page)).editing.sample).toBe('composited');
  await options(page,'color',{color:'#abc123'});
  await edit(page,'canvas.configure',{tool:'clone-stamp'});
  await edit(page,'canvas.gesture',{tool:'clone-stamp',points:[{x:22,y:22}],alt:true});
  await options(page,'clearClone');
  await edit(page,'canvas.configure',{tool:'crop'});
  await options(page,'crop',{x:4,y:8,width:180,height:160});
  expect((await read(page)).canvas.crop).toMatchObject({width:180,height:160});
});

test('aperturas coinciden con ventanas del editor',async({page})=>{
  await open(page);
  await check(page,{
    'modal.new-doc':'editing.open',
    'modal.save-as':'editing.open',
    'menu.Navbar.onSaveProjectAs':'editing.open',
    'shortcut.ctrlShift.s':'editing.open',
    'modal.rasterize-confirm':'editing.open',
    'modal.smart-object-edit':'editing.open',
    'panel.LayersPanel.onOpenEditSmartObject':'editing.open',
    'panel.RightSidebar.onOpenEditSmartObject':'editing.open',
    'context.LayerContextMenu.onOpenEditSmartObject':'editing.open',
    'panel.PropertiesPanel.onOpenEditSmartObject':'editing.open',
    'menu.Navbar.onApplyImageAdjustment':'editing.open',
    'modal.raster-adj-confirm':'editing.open',
    'menu.Navbar.onOpenProfessionalFilter':'editing.open',
    'modal.filter-confirm':'editing.open',
    'modal.mask-selection-confirm':'editing.open',
    'menu.Navbar.onOpenPanel':'editing.open',
    'panel.ToolOptionsBar.onOpenBrushesPanel':'editing.open',
    'panel.LayersPanel.onOpenFilterProperties':'editing.open',
  });
  const show=(action:string,args={})=>edit(page,'editing.open',{action,...args});
  await show('sidebar',{tab:'history'});
  await expect(page.getByTestId('sidebar-tab-history')).toHaveAttribute('aria-pressed','true');
  await show('brushes');
  await expect(page.getByTestId('sidebar-tab-brushes')).toHaveAttribute('aria-pressed','true');
  await shape(page);
  const dialog=async(action:string,modal:string,args={})=>{
    await show(action,args);
    expect((await read(page)).modal).toBe(modal);
    await page.keyboard.press('Escape');
    await expect.poll(async()=>(await read(page)).modal).toBe('none');
  };
  await dialog('rasterize','rasterize-confirm');
  await dialog('adjustment','raster-adj-confirm',{kind:'brightness-contrast'});
  await dialog('filter','filter-confirm',{kind:'gaussian-blur'});
  await effects(page,'smart');
  await effects(page,'filter',{kind:'glass'});
  await show('filterProperties',{id:(await current(page)).filters[0].id});
  for(const enabled of [true,false]) {
    await options(page,'compare',{enabled});
    expect((await read(page)).editing.comparing).toBe(enabled);
  }
  await dialog('smartObject','smart-object-edit');
  await effects(page,'mask');
  await effects(page,'target',{target:'layer'});
  await edit(page,'canvas.workspace',{action:'selectAll'});
  await dialog('maskConflict','mask-selection-confirm');
  await dialog('saveAs','save-as');
  await show('newDocument');
  expect((await read(page)).modal).toBe('new-doc');
});

test('edición rechaza parámetros y destinos incompatibles',async({page})=>{
  await open(page);
  const before=await summary(page);
  for(const [cmd,args] of [
    ['editing.pixels',{action:'paste'}],['editing.pixels',{action:'path'}],
    ['editing.layers',{action:'merge'}],['editing.layers',{action:'maskDensity',density:20}],
    ['editing.layers',{action:'guide',orientation:'vertical',position:321}],
    ['editing.open',{action:'smartObject'}],['editing.open',{action:'maskConflict'}],
    ['editing.options',{action:'clearClone'}],['editing.options',{action:'brush',id:'missing'}],
    ['editing.options',{action:'deleteBrush',id:(await inspect(page)).brushes[0].id}],
  ] as const) expect((await submit(page,cmd,args)).status,JSON.stringify(args)).toBe('failed');
  expect(await summary(page)).toEqual(before);
  expect((await read(page)).modal).toBe('none');
});

test('edición conserva capas guías y píxeles al reabrir',async({page},info)=>{
  await open(page);
  await shape(page);
  await edit(page,'editing.options',{action:'color',color:'#ee3311'});
  await edit(page,'editing.layers',{action:'rasterize'});
  await edit(page,'editing.pixels',{action:'copy'});
  await edit(page,'editing.pixels',{action:'paste'});
  await edit(page,'editing.pixels',{action:'invert'});
  await layers(page,'position',{x:106,y:24});
  await layers(page,'guide',{orientation:'horizontal',position:98});
  const before=await read(page);
  await control(page,'review.capture');
  const download=page.waitForEvent('download');
  await control(page,'files.copy');
  const path=info.outputPath('Edicion.cami');
  await (await download).saveAs(path);
  const input=await page.evaluateHandle(()=>Object.assign(document.createElement('input'),{type:'file'}));
  await input.setInputFiles(path);
  const result=await input.evaluate(i=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:i.files![0]}));
  expect(result.opened).toBe(true);
  await expect.poll(async ()=>(await read(page)).available).toBe(true);
  const after=await read(page);
  expect(after.editing.guides).toEqual(before.editing.guides);
  expect(after.layers.map((l:Item)=>l.type)).toEqual(before.layers.map((l:Item)=>l.type));
  expect((await control(page,'review.compare')).match).toBe(true);
});
