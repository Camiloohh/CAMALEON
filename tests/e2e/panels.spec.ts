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
async function open(p:Page) {
  await p.goto('/');
  await p.getByTestId('home-example').waitFor();
  await run(p,'files.create',{width:320,height:240,name:'Controles',background:'#624788'});
  await p.getByTestId('canvas-artboard').waitFor();
}
const inspect=(p:Page)=>run(p,'panel.inspect');
const active=async(p:Page)=>(await read(p)).target.activeLayerId;
const layer=(p:Page,action:string,args={})=>edit(p,'panel.layers',{action,...args});
const history=(p:Page,action:string,args={})=>edit(p,'panel.history',{action,...args});
const gradient=(p:Page,action:string,args={})=>edit(p,'panel.gradient',{action,...args});
async function shape(p:Page) {
  await edit(p,'canvas.configure',{tool:'shape',shape:'ellipse'});
  await edit(p,'canvas.gesture',{tool:'shape',points:[{x:20,y:20},{x:160,y:160}]});
}
async function styled(p:Page) {
  await shape(p);
  await edit(p,'effects.preview',{action:'style',style:'bevel',enabled:true});
  await edit(p,'effects.resolve',{action:'apply'});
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

test('capas y estilos coinciden con los botones y el menú',async ({page,context})=>{
  test.setTimeout(90000);
  const via=await context.newPage();
  for(const p of [page,via]) {await open(p);await styled(p);}
  await check(via,{
    'panel.LayersPanel.onAddLayer':'panel.layers',
    'panel.RightSidebar.onAddLayer':'panel.layers',
    'panel.LayersPanel.onAddFolder':'panel.layers',
    'panel.RightSidebar.onAddFolder':'panel.layers',
    'menu.Navbar.onAddFolder':'panel.layers',
    'panel.LayersPanel.onDeleteLayer':'panel.layers',
    'panel.RightSidebar.onDeleteLayer':'panel.layers',
    'context.LayerContextMenu.onDeleteLayer':'panel.layers',
    'panel.LayersPanel.onDeleteSelectedLayers':'panel.layers',
    'panel.RightSidebar.onDeleteSelectedLayers':'panel.layers',
    'context.LayerContextMenu.onDeleteSelectedLayers':'panel.layers',
    'panel.LayersPanel.onDuplicateLayer':'panel.layers',
    'panel.RightSidebar.onDuplicateLayer':'panel.layers',
    'context.LayerContextMenu.onDuplicateLayer':'panel.layers',
    'panel.LayersPanel.onToggleLock':'panel.layers',
    'panel.RightSidebar.onToggleLock':'panel.layers',
    'context.LayerContextMenu.onToggleLock':'panel.layers',
    'panel.LayersPanel.onMoveLayer':'panel.layers',
    'panel.RightSidebar.onMoveLayer':'panel.layers',
    'panel.LayersPanel.onSetLayerParent':'panel.layers',
    'panel.RightSidebar.onSetLayerParent':'panel.layers',
    'panel.LayersPanel.onReorderLayers':'panel.layers',
    'panel.RightSidebar.onReorderLayers':'panel.layers',
    'panel.LayersPanel.onDuplicateAndReorderLayers':'panel.layers',
    'panel.RightSidebar.onDuplicateAndReorderLayers':'panel.layers',
    'panel.LayersPanel.onExtractLayersFromFolder':'panel.layers',
    'panel.RightSidebar.onExtractLayersFromFolder':'panel.layers',
    'context.LayerContextMenu.onExtractLayersFromFolder':'panel.layers',
    'panel.LayersPanel.onReleaseClippingGroup':'panel.layers',
    'panel.RightSidebar.onReleaseClippingGroup':'panel.layers',
    'context.LayerContextMenu.onReleaseClippingGroup':'panel.layers',
    'menu.Navbar.onReleaseClippingGroup':'panel.layers',
    'panel.LayersPanel.onDuplicateClippingSet':'panel.layers',
    'panel.RightSidebar.onDuplicateClippingSet':'panel.layers',
    'context.LayerContextMenu.onDuplicateClippingSet':'panel.layers',
    'panel.LayersPanel.onUnpackSmartObject':'panel.layers',
    'panel.RightSidebar.onUnpackSmartObject':'panel.layers',
    'context.LayerContextMenu.onUnpackSmartObject':'panel.layers',
    'menu.Navbar.onDeleteActiveLayer':'panel.layers',
    'context.LayerContextMenu.onChangeFolderColor':'panel.layers',
    'panel.LayersPanel.onUpdateLayer':'panel.layers',
    'panel.RightSidebar.onUpdateLayer':'panel.layers',
    'panel.LayersPanel.onCopyLayerStyle':'panel.styles',
    'panel.RightSidebar.onCopyLayerStyle':'panel.styles',
    'context.LayerContextMenu.onCopyLayerStyle':'panel.styles',
    'panel.LayersPanel.onPasteLayerStyle':'panel.styles',
    'panel.RightSidebar.onPasteLayerStyle':'panel.styles',
    'context.LayerContextMenu.onPasteLayerStyle':'panel.styles',
    'panel.LayersPanel.onClearLayerStyles':'panel.styles',
    'panel.RightSidebar.onClearLayerStyles':'panel.styles',
    'context.LayerContextMenu.onClearLayerStyles':'panel.styles',
  });
  const compare=async()=>expect(await summary(via)).toEqual(await summary(page));
  await menu(page,'Copiar estilo de capa');
  await edit(via,'panel.styles',{action:'copy'});
  expect((await inspect(via)).styleCopied).toBe(true);
  await menu(page,'Duplicar capa');
  await layer(via,'duplicateLayer');
  await compare();
  for(const [label,action] of [['Borrar estilos de capa','clear'],['Pegar estilo de capa','paste']]) {
    await menu(page,label);
    await edit(via,'panel.styles',{action});
    await compare();
  }
  for(const label of ['Bloquear capa','Desbloquear capa']) {
    await menu(page,label);
    await layer(via,'toggleLock');
    await compare();
  }
  await menu(page,'Eliminar capa');
  await layer(via,'deleteLayer');
  await compare();
  await page.getByRole('button',{name:'Crear carpeta',exact:true}).click();
  await layer(via,'addFolder');
  await compare();
  await page.getByTitle('Capa nueva (vacía)').click();
  await layer(via,'addLayer');
  await compare();
});

test('pasos versiones y comentarios coinciden con Historial',async ({page,context})=>{
  test.setTimeout(60000);
  const via=await context.newPage();
  for(const p of [page,via]) {await open(p);await layer(p,'addFolder');}
  await check(via,{
    'panel.HistoryPanel.onJumpToStep':'panel.history',
    'panel.RightSidebar.onJumpToHistoryStep':'panel.history',
    'panel.HistoryPanel.onSaveSnapshot':'panel.history',
    'panel.RightSidebar.onSaveVersionSnapshot':'panel.history',
    'panel.HistoryPanel.onDeleteSnapshot':'panel.history',
    'panel.RightSidebar.onDeleteVersionSnapshot':'panel.history',
    'panel.HistoryPanel.onAddComment':'panel.history',
    'panel.RightSidebar.onAddDocumentComment':'panel.history',
    'panel.HistoryPanel.onToggleCommentResolved':'panel.history',
    'panel.RightSidebar.onToggleDocumentCommentResolved':'panel.history',
    'panel.HistoryPanel.onDeleteComment':'panel.history',
    'panel.RightSidebar.onDeleteDocumentComment':'panel.history',
  });
  const ui=(id:string)=>page.getByTestId(id);
  await ui('sidebar-tab-history').click();
  await ui('history-step-0').click();
  await history(via,'jump',{index:0});
  expect(await summary(via)).toEqual(await summary(page));
  await ui('history-tab-versions').click();
  await ui('snapshot-name-input').fill('Base');
  await ui('snapshot-save-btn').click();
  await history(via,'snapshot',{name:'Base'});
  const snap=(await run(via,'panel.inspect')).snapshots[0];
  expect(snap.name).toEqual((await inspect(page)).snapshots[0].name);
  await ui('snapshot-item').getByRole('button').last().click();
  await history(via,'deleteSnapshot',{id:snap.id});
  await ui('history-tab-comments').click();
  await ui('comment-text-input').fill('Revisar');
  await ui('comment-add-btn').click();
  await history(via,'comment',{text:'Revisar'});
  const item=(await inspect(via)).comments[0];
  expect(item.text).toEqual((await inspect(page)).comments[0].text);
  await ui('comment-item').getByRole('button').first().click();
  await history(via,'resolve',{id:item.id});
  for(const p of [via,page]) expect((await inspect(p)).comments[0].resolved).toBe(true);
  await ui('comment-item').getByRole('button').last().click();
  await history(via,'deleteComment',{id:item.id});
  for(const p of [via,page]) expect(await inspect(p)).toMatchObject({comments:[],snapshots:[]});
});

test('degradados y presets coinciden con Propiedades',async ({page,context})=>{
  test.setTimeout(90000);
  const via=await context.newPage();
  for(const p of [page,via]) await open(p);
  await check(via,{
    'panel.ToolOptionsBar.onSaveGradientPreset':'panel.gradient',
    'panel.PropertiesPanel.onSaveGradientPreset':'panel.gradient',
    'panel.RightSidebar.onSaveGradientPreset':'panel.gradient',
    'panel.ToolOptionsBar.onRenameGradientPreset':'panel.gradient',
    'panel.PropertiesPanel.onRenameGradientPreset':'panel.gradient',
    'panel.RightSidebar.onRenameGradientPreset':'panel.gradient',
    'panel.ToolOptionsBar.onDuplicateGradientPreset':'panel.gradient',
    'panel.PropertiesPanel.onDuplicateGradientPreset':'panel.gradient',
    'panel.RightSidebar.onDuplicateGradientPreset':'panel.gradient',
    'panel.ToolOptionsBar.onDeleteGradientPreset':'panel.gradient',
    'panel.PropertiesPanel.onDeleteGradientPreset':'panel.gradient',
    'panel.RightSidebar.onDeleteGradientPreset':'panel.gradient',
    'menu.Navbar.onAddGradientLayer':'panel.gradient',
    'panel.ToolOptionsBar.onApplyGradientTool':'panel.gradient',
    'panel.ToolOptionsBar.onResetGradientTool':'panel.gradient',
    'panel.LayersPanel.onOpenGradientEditor':'panel.gradient',
    'panel.RightSidebar.onOpenGradientEditor':'panel.gradient',
    'panel.ToolOptionsBar.onUpdateActiveGradientLayer':'panel.gradient',
    'panel.PropertiesPanel.onUpdateGradientLayer':'panel.gradient',
    'panel.RightSidebar.onUpdateGradientLayer':'panel.gradient',
  });
  await page.getByTestId('menu-capa-btn').click();
  await page.getByText('Capa de degradado editable',{exact:true}).click();
  await gradient(via,'create');
  expect(await summary(via)).toEqual(await summary(page));
  await page.getByTestId('gradient-reverse-btn').click();
  await gradient(via,'reverse');
  expect(await summary(via)).toEqual(await summary(page));
  const box=page.getByTestId('gradient-layer-properties');
  const custom=async(p:Page)=>(await inspect(p)).presets.filter((r:{builtin:boolean})=>!r.builtin);
  const presetNames=async(p:Page)=>(await custom(p)).map((r:Item)=>r.name);
  await box.getByTitle('Guardar degradado actual como preset').click();
  await box.getByLabel('Nombre del nuevo preset').fill('Nuevo');
  await box.getByLabel('Confirmar guardar preset').click();
  await gradient(via,'save',{name:'Nuevo'});
  expect(await presetNames(via)).toEqual(await presetNames(page));
  const id=(await custom(via))[0].id;
  await box.getByLabel('Renombrar preset',{exact:true}).click();
  await box.getByLabel('Nuevo nombre del preset').fill('Prueba');
  await box.getByLabel('Confirmar nombre de preset').click();
  await gradient(via,'rename',{id,name:'Prueba'});
  expect(await presetNames(via)).toEqual(await presetNames(page));
  await box.getByLabel('Duplicar preset',{exact:true}).click();
  await gradient(via,'duplicate',{id});
  expect(await presetNames(via)).toEqual(await presetNames(page));
  await box.getByLabel('Eliminar preset',{exact:true}).click();
  await gradient(via,'delete',{id:(await custom(via))[1].id});
  expect(await presetNames(via)).toEqual(await presetNames(page));
  for(const action of ['reset','apply']) {
    await page.getByTestId('gradient-'+action+'-btn').click();
    await gradient(via,action);
    expect(await summary(via)).toEqual(await summary(page));
  }
});

test('los paneles rechazan destinos y parámetros sin efectos parciales',async ({page})=>{
  await open(page);
  const before=await read(page), panel=await inspect(page);
  for(const [command,args] of [
    ['panel.layers',{action:'reorderLayers',layerId:'missing',position:'above'}],
    ['panel.layers',{action:'deleteLayer',layerId:'other'}],
    ['panel.layers',{action:'folderColor',color:'#ff0000'}],
    ['panel.layers',{action:'moveLayer',direction:'up'}],
    ['panel.layers',{action:'extractLayersFromFolder'}],
    ['panel.layers',{action:'unpackSmartObject'}],
    ['panel.layers',{action:'releaseClippingGroup'}],
    ['panel.styles',{action:'copy'}],['panel.styles',{action:'paste'}],['panel.styles',{action:'clear'}],
    ['panel.history',{action:'jump',index:100}],['panel.history',{action:'deleteSnapshot',id:'missing'}],
    ['panel.history',{action:'comment',text:'  '}],['panel.history',{action:'snapshot',name:'  '}],
    ['panel.history',{action:'resolve',id:'missing'}],['panel.history',{action:'deleteComment',id:'missing'}],
    ['panel.gradient',{action:'reverse'}],['panel.gradient',{action:'rename',id:panel.presets[0].id,name:'Otro'}],
    ['panel.gradient',{action:'duplicate',id:'missing'}],['panel.gradient',{action:'delete',id:panel.presets[0].id}],
    ['panel.gradient',{action:'apply'}],['panel.gradient',{action:'save',name:' '}],
  ] as const) expect((await submit(page,command,args)).status,JSON.stringify(args)).toBe('failed');
  await expect(run(page,'panel.inspect',{write:true})).rejects.toThrow();
  expect(await inspect(page)).toEqual(panel);
  expect((await read(page)).layers).toEqual(before.layers);
  await styled(page);
  await edit(page,'panel.styles',{action:'copy'});
  expect((await submit(page,'panel.styles',{action:'paste'})).code).toBe('REPLACE_REQUIRED');
  await layer(page,'toggleLock');
  for(const action of ['deleteLayer','deleteSelectedLayers','duplicateLayer','setLayerParent'])
    expect((await submit(page,'panel.layers',{action})).code).toBe('LOCKED');
  expect((await submit(page,'panel.styles',{action:'clear'})).code).toBe('LOCKED');
});

test('orden carpetas recortes y objetos se pueden deshacer',async ({page})=>{
  test.setTimeout(60000);
  await open(page);
  await shape(page);
  const source=await active(page);
  await layer(page,'duplicateLayer');
  const copy=await active(page);
  await layer(page,'moveLayer',{direction:'down'});
  expect((await read(page)).layers[0].id).toBe(source);
  await layer(page,'reorderLayers',{layerId:source,position:'above'});
  expect((await read(page)).layers[0].id).toBe(copy);
  await edit(page,'effects.action',{action:'clip'});
  await layer(page,'duplicateClippingSet');
  expect((await read(page)).layers.filter((r:{clippingBaseId:string})=>r.clippingBaseId)).toHaveLength(2);
  await edit(page,'history.undo');
  await edit(page,'layer.select',{layerId:copy});
  await layer(page,'releaseClippingGroup');
  expect((await read(page)).layers.every((r:{clippingBaseId:string})=>!r.clippingBaseId)).toBe(true);
  await layer(page,'addFolder');
  const folder=await active(page);
  await layer(page,'folderColor',{color:'#123456'});
  expect((await read(page)).layers[0].folderColor).toBe('#123456');
  await edit(page,'layer.select',{layerId:source});
  await layer(page,'setLayerParent',{layerId:folder});
  expect((await read(page)).layers.find((r:Item)=>r.id===source).parentId).toBe(folder);
  await layer(page,'extractLayersFromFolder');
  expect((await read(page)).layers.find((r:Item)=>r.id===source).parentId).toBeNull();
  await layer(page,'duplicateAndReorderLayers',{layerId:folder,position:'inside-folder'});
  expect((await read(page)).layers.find((r:Item)=>r.id===folder).childIds).toHaveLength(1);
  await edit(page,'layer.select',{layerId:source});
  await edit(page,'effects.action',{action:'smart'});
  await layer(page,'unpackSmartObject');
  expect((await read(page)).layers.find((r:Item)=>r.id===source).type).toBe('shape');
  await edit(page,'layer.select',{layerId:copy,mode:'toggle'});
  const length=(await read(page)).layers.length;
  await layer(page,'deleteSelectedLayers');
  expect((await read(page)).layers).toHaveLength(length-2);
  await edit(page,'history.undo');
  expect((await read(page)).layers).toHaveLength(length);
});

test('persisten capas estilos degradados y anotaciones al reabrir',async ({page},info)=>{
  test.setTimeout(90000);
  await open(page);
  await styled(page);
  await edit(page,'panel.styles',{action:'copy'});
  await edit(page,'panel.layers',{action:'duplicateLayer'});
  await edit(page,'panel.styles',{action:'clear'});
  await edit(page,'panel.styles',{action:'paste'});
  await edit(page,'panel.gradient',{action:'create'});
  await gradient(page,'reverse');
  await gradient(page,'open');
  await gradient(page,'save',{name:'Persistente'});
  await layer(page,'addFolder');
  await layer(page,'folderColor',{color:'#123456'});
  await edit(page,'panel.history',{action:'snapshot',name:'Control'});
  await history(page,'comment',{text:'Mantener las capas'});
  await history(page,'resolve',{id:(await inspect(page)).comments[0].id});
  const original=await run(page,'panel.inspect');
  await edit(page,'history.undo');
  expect((await read(page)).history.dirty).toBe(true);
  expect((await inspect(page)).comments).toEqual(original.comments);
  await edit(page,'history.redo');
  expect((await inspect(page)).snapshots).toEqual(original.snapshots);
  await control(page,'review.capture');
  const download=page.waitForEvent('download');
  await control(page,'files.copy');
  const path=info.outputPath('Paneles.cami');
  await (await download).saveAs(path);
  const input=await page.evaluateHandle(()=>Object.assign(document.createElement('input'),{type:'file'}));
  await input.setInputFiles(path);
  const result=await input.evaluate(i=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:i.files![0]}));
  expect(result.opened).toBe(true);
  await expect.poll(async ()=>(await read(page)).available).toBe(true);
  const restored=await inspect(page);
  expect(restored.snapshots).toEqual(original.snapshots);
  expect(restored.comments).toEqual(original.comments);
  expect((await read(page)).layers[0].folderColor).toBe('#123456');
  const review=await control(page,'review.compare');
  expect(review.match,JSON.stringify(review)).toBe(true);
  const fresh=await page.context().newPage();
  await open(fresh);
  expect((await inspect(fresh)).presets).toEqual(original.presets);
});
