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
const project=(p:Page,action:string,args={})=>edit(p,'editing.document',{action,...args});
async function createEffect(p:Page,kind:'normal-map'|'lens-flare') {
  if(kind==='normal-map') {
    await edit(p,'canvas.configure',{tool:'shape',shape:'ellipse'});
    await edit(p,'canvas.gesture',{tool:'shape',points:[{x:20,y:20},{x:150,y:140}]});
    await edit(p,'editing.layers',{action:'rasterize'});
  }
  await edit(p,'editing.open',{action:'filter',kind});
  await p.getByTestId(kind==='normal-map'?'confirm-linked-tech-filter-btn':'confirm-special-layer-filter-btn').click();
  await expect.poll(async()=>(await read(p)).modal).toBe('none');
}

test('documento y propiedades coinciden con menú y paneles',async({page})=>{
  const via=await page.context().newPage();
  for(const p of [page,via]) await open(p);
  const routes:Record<string,string>={
    "menu.Navbar.onUpdateDocumentName": "editing.document",
    "menu.Navbar.onHome": "editing.document",
    "menu.Navbar.onRotateDocument": "editing.document",
    "menu.Navbar.onChangeDocumentColorSpace": "editing.document",
    "panel.ToolOptionsBar.onClearDetectedObjects": "editing.document",
    "context.AdjustmentLayerPortalMenu.onSelect": "effects.action",
    "panel.LayersPanel.onCommitHistory": "layer.opacity",
    "panel.PropertiesPanel.onCommitHistory": "editing.layers",
    "panel.PropertiesPanel.onOpenLiquifyWorkspace": "editing.document",
    "panel.PropertiesPanel.onConvertActiveLayerToWorking": "editing.document",
    "panel.PropertiesPanel.onUpdateTechnicalLayer": "editing.document",
    "panel.PropertiesPanel.onForceRecomputeTechnicalLayer": "editing.document",
    "panel.PropertiesPanel.onUpdateSpecialEffectLayer": "editing.document",
    "panel.PropertiesPanel.onLocateBrightestFlare": "editing.document",
    "panel.RightSidebar.onCommitHistory": "layer.opacity",
    "panel.RightSidebar.onClearRequestedTopTab": "editing.open",
    "panel.RightSidebar.onOpenLiquifyWorkspace": "editing.document",
    "panel.RightSidebar.onConvertActiveLayerToWorking": "editing.document",
    "panel.RightSidebar.onUpdateTechnicalLayer": "editing.document",
    "panel.RightSidebar.onForceRecomputeTechnicalLayer": "editing.document",
    "panel.RightSidebar.onUpdateSpecialEffectLayer": "editing.document",
    "panel.RightSidebar.onLocateBrightestFlare": "editing.document",
    "modal.research": "editing.document"
};
  const inventory=await run(via,'ui.inventory');
  for(const [id,command] of Object.entries(routes))
    expect(inventory.find((row:{id:string})=>row.id===id),id).toMatchObject({command,params:expect.any(Object)});
  await page.getByTestId('header-document-name').fill('Mapas');
  await project(via,'rename',{name:'Mapas'});
  expect((await read(via)).document.name).toEqual((await read(page)).document.name);
  await page.getByTestId('menu-imagen-btn').click();
  await page.getByTestId('menu-imagen-rotacion-btn').hover();
  await page.getByTestId('menu-imagen-rot-cw90').click();
  await project(via,'rotate',{operation:'cw90'});
  for(const p of [page,via]) expect((await read(p)).document).toMatchObject({width:240,height:320});
  await page.getByTestId('menu-imagen-btn').click();
  await page.getByTestId('menu-imagen-colorspace-btn').hover();
  await page.getByTestId('menu-imagen-colorspace-p3').click();
  await project(via,'profile',{space:'display-p3'});
  for(const p of [page,via]) expect((await read(p)).document.colorSpace).toBe('display-p3');
  await page.getByTestId('add-adjustment-layer-btn').click();
  await page.getByRole('button',{name:/^Invertir/}).click();
  await edit(via,'effects.action',{action:'adjustment',kind:'invert'});
  expect((await read(via)).layers.map((l:{type:string})=>l.type)).toEqual((await read(page)).layers.map((l:{type:string})=>l.type));
  await edit(via,'editing.open',{action:'sidebar',tab:'history'});
  await expect(via.getByTestId('sidebar-tab-history')).toHaveAttribute('aria-pressed','true');
  await project(via,'research');
  await expect(via.getByTestId('research-info-modal')).toBeVisible();
  await page.keyboard.press('Escape');
  await project(page,'home');
  expect((await read(page)).available).toBe(false);
});

test('mapa y destello editables desde Propiedades',async({page})=>{
  await open(page);
  await createEffect(page,'normal-map');
  const before=await read(page);
  expect(typeof before.editing.autoUpdate).toBe('boolean');
  await edit(page,'editing.open',{action:'sidebar',tab:'properties'});
  const toggle=page.getByTestId('tech-auto-update-toggle');
  await toggle.click({timeout:7000});
  await toggle.blur();
  const manual=await read(page);
  await edit(page,'history.undo');
  await project(page,'autoUpdate',{enabled:!before.editing.autoUpdate});
  expect((await read(page)).editing.autoUpdate).toBe(manual.editing.autoUpdate);
  expect((await read(page)).editing.autoUpdate).toBe(!before.editing.autoUpdate);
  await edit(page,'history.undo');
  expect((await read(page)).editing.autoUpdate).toBe(before.editing.autoUpdate);
  await edit(page,'history.redo');
  expect((await read(page)).editing.autoUpdate).toBe(!before.editing.autoUpdate);
  await project(page,'recompute');
  await createEffect(page,'lens-flare');
  await project(page,'intensity',{value:136});
  await project(page,'locate');
  expect((await read(page)).editing.flare).toMatchObject({intensity:136,centerX:expect.any(Number),centerY:expect.any(Number)});
});

test('documento rechaza destinos incompatibles sin mutar',async({page})=>{
  await open(page);
  const before=await read(page);
  for(const args of [{action:'rename',name:'../a'},{action:'working'},{action:'clearDetection'},
    {action:'autoUpdate',enabled:false},{action:'recompute'},{action:'locate'},{action:'liquify',id:'x'},{action:'intensity',value:130}])
    expect((await submit(page,'editing.document',args)).status,JSON.stringify(args)).toBe('failed');
  expect((await submit(page,'editing.layers',{action:'maskDensity',density:70})).code).toBe('MASK_REQUIRED');
  expect((await submit(page,'editing.open',{action:'maskConflict'})).status).toBe('failed');
  for(const id of ['effects.action','layer.opacity']) {
    const r=await run(page,id,{context:'obsolete',requestId:crypto.randomUUID(),...(id==='layer.opacity'?{percent:42}:{action:'adjustment',kind:'invert'})});
    expect(r.code).toBe('STALE_CONTEXT');
  }
  expect((await read(page)).history).toEqual(before.history);
});

test('documento conserva geometría y capas al reabrir',async({page},info)=>{
  await open(page);
  await edit(page,'editing.document',{action:'rotate',operation:'ccw90'});
  await createEffect(page,'normal-map');
  if((await read(page)).editing.autoUpdate) await project(page,'autoUpdate',{enabled:false});
  await createEffect(page,'lens-flare');
  await project(page,'intensity',{value:119});
  await edit(page,'layer.opacity',{percent:64});
  await edit(page,'effects.action',{action:'adjustment',kind:'invert'});
  await edit(page,'effects.action',{action:'mask'});
  await edit(page,'editing.layers',{action:'maskDensity',density:68});
  const before=await read(page);
  await control(page,'review.capture');
  const download=page.waitForEvent('download');
  await control(page,'files.copy');
  const path=info.outputPath('Mapas.cami');
  await (await download).saveAs(path);
  const input=await page.evaluateHandle(()=>Object.assign(document.createElement('input'),{type:'file'}));
  await input.setInputFiles(path);
  const result=await input.evaluate(i=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:i.files![0]}));
  expect(result.opened).toBe(true);
  await expect.poll(async ()=>(await read(page)).available).toBe(true);
  const after=await read(page);
  const details=(d:typeof before)=>d.layers.map((l:{type:string;opacity:number;mask?:{density:number}})=>[l.type,l.opacity,l.mask?.density]);
  expect(after.document).toMatchObject({width:240,height:320});
  expect(details(after)).toEqual(details(before));
  expect((await control(page,'review.compare')).match).toBe(true);
  // Opening a copy remaps identifiers to keep the two tabs independent.
  const flare=after.layers.find((l:{filters:{type:string}[]})=>l.filters.some(f=>f.type==='lens-flare'));
  expect(flare).toBeDefined();
  await edit(page,'layer.select',{layerId:flare.id});
  expect((await read(page)).editing.flare.intensity).toBe(119);
  await edit(page,'layer.select',{layerId:after.layers.find((l:{mapSourceId:string|null})=>l.mapSourceId).id});
  expect((await read(page)).editing.autoUpdate).toBe(false);
});

test('guías locales coinciden con el inventario y los controles',async({page})=>{
  await open(page);
  const manual=[
    "menu.Navbar.onSaveProject",
    "shortcut.save",
    "menu.Navbar.onImportFiles",
    "menu.Navbar.onFileError",
    "menu.Navbar.onAiDetectObjects",
    "panel.ToolOptionsBar.onAiDetectObjects",
    "menu.Navbar.onAiInpaintSelection",
    "panel.ToolOptionsBar.onAiRemoveSelectedObject",
    "menu.Navbar.onOpenRecoveryDraft",
    "modal.recovery",
    "menu.Navbar.onDiscardDraft",
    "menu.Navbar.onClearRecentProjects",
    "menu.Navbar.onRunPluginFilter",
    "modal.plugin-filter-run",
    "plugin.filter.camaleon-starter-procedural-noise.procedural-fbm-grain",
    "menu.Navbar.onRunPluginCommand",
    "plugin.command.camaleon-starter-social-guides.add-social-safe-zone",
    "plugin.command.camaleon-starter-social-guides.add-youtube-title-safe",
    "panel.ToolOptionsBar.onInstallFontFile",
    "context.LayerContextMenu.onClose",
    "context.AdjustmentLayerPortalMenu.onClose",
    "panel.CustomBrushesPanel.onAddCustomBrushes",
    "panel.RightSidebar.onAddCustomBrushes",
    "modal.unsaved-changes-confirm",
    "modal.profile-mismatch",
    "plugin.panel.camaleon-starter-color-harmonies.color-harmonies-panel",
    "plugin.exporter.camaleon-starter-sprite-atlas.sprite-atlas-json"
];
  const list=await run(page,'ui.inventory');
  const catalog=await run(page,'catalog.get');
  for(const id of manual) {
    const guide=catalog.ui.find((g:{id:string})=>g.id===id);
    expect(guide,id).toMatchObject({route:expect.any(String),requires:expect.any(String),verify:expect.any(String)});
    const row=list.find((r:{id:string})=>r.id===id);
    if(!row && id.startsWith('plugin.')) continue;
    expect(row,id).toMatchObject({command:guide.command??null,guide:id,next:guide.steps,status:guide.command?'executable':'assisted'});
  }
  await page.getByTestId('menu-archivo-btn').click();
  await expect(page.getByText('Guardar',{exact:true}).first()).toBeVisible();
  await expect(page.getByText(/Importar imágenes o SVG/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('menu-seleccionar-btn').click();
  await expect(page.getByTestId('menu-ai-detect-btn')).toBeVisible();
  await expect(page.getByTestId('menu-ai-inpaint-btn')).toBeDisabled();
  await page.keyboard.press('Escape');
  const before=await read(page);
  await page.locator('[data-layer-id="'+before.target.activeLayerId+'"]').first().click({button:'right'});
  await expect(page.getByTestId('layer-context-menu')).toBeVisible();
  await page.mouse.click(3,3);
  await expect(page.getByTestId('layer-context-menu')).toHaveCount(0);
  expect((await read(page)).history).toEqual(before.history);
});

test('las guías no autorizan ejecutar código ni escribir archivos',async({page})=>{
  await open(page);
  const before=await read(page);
  for(const id of [
    "menu.Navbar.onSaveProject",
    "shortcut.save",
    "menu.Navbar.onImportFiles",
    "menu.Navbar.onFileError",
    "menu.Navbar.onAiDetectObjects",
    "panel.ToolOptionsBar.onAiDetectObjects",
    "menu.Navbar.onAiInpaintSelection",
    "panel.ToolOptionsBar.onAiRemoveSelectedObject",
    "menu.Navbar.onOpenRecoveryDraft",
    "modal.recovery",
    "menu.Navbar.onDiscardDraft",
    "menu.Navbar.onClearRecentProjects",
    "menu.Navbar.onRunPluginFilter",
    "modal.plugin-filter-run",
    "plugin.filter.camaleon-starter-procedural-noise.procedural-fbm-grain",
    "menu.Navbar.onRunPluginCommand",
    "plugin.command.camaleon-starter-social-guides.add-social-safe-zone",
    "plugin.command.camaleon-starter-social-guides.add-youtube-title-safe",
    "panel.ToolOptionsBar.onInstallFontFile",
    "context.LayerContextMenu.onClose",
    "context.AdjustmentLayerPortalMenu.onClose",
    "panel.CustomBrushesPanel.onAddCustomBrushes",
    "panel.RightSidebar.onAddCustomBrushes",
    "modal.unsaved-changes-confirm",
    "modal.profile-mismatch",
    "plugin.panel.camaleon-starter-color-harmonies.color-harmonies-panel",
    "plugin.exporter.camaleon-starter-sprite-atlas.sprite-atlas-json"
]) await expect(run(page,id)).rejects.toThrow(/no registrado/);
  expect((await read(page)).history).toEqual(before.history);
  expect((await read(page)).modal).toBe('none');
});

test('Licuar abre solo el filtro indicado y bloquea cambios hasta salir',async({page})=>{
  await open(page);
  await edit(page,'canvas.configure',{tool:'shape',shape:'ellipse'});
  await edit(page,'canvas.gesture',{tool:'shape',points:[{x:20,y:20},{x:134,y:138}]});
  await edit(page,'effects.action',{action:'smart'});
  await page.getByRole('button',{name:'Filtro',exact:true}).click();
  await page.getByTestId('menu-filtro-cat-distort').hover();
  await page.getByTestId('menu-filtro-item-liquify').click();
  await page.getByTestId('liquify-apply-btn').click({timeout:8000});
  const doc=await read(page);
  const filter=doc.layers.find((l:{id:string})=>l.id===doc.target.activeLayerId).filters[0];
  expect(filter.type).toBe('liquify');
  expect((await submit(page,'editing.document',{action:'liquify',id:'missing'})).code).toBe('INVALID_TARGET');
  await project(page,'liquify',{id:filter.id});
  await expect(page.getByTestId('liquify-workspace-hud')).toBeVisible();
  expect((await read(page)).pending).toContain('liquify');
  expect((await submit(page,'editing.document',{action:'rotate',operation:'180'})).code).toBe('BUSY');
  await page.getByTestId('liquify-cancel-btn').click();
  expect((await read(page)).history).toEqual(doc.history);
});
