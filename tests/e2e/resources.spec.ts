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
import {readFile} from 'node:fs/promises';

async function routes(p:Page,commands:Record<string,string[]>) {
  const rows=await run(p,'ui.inventory');
  for(const [command,ids] of Object.entries(commands))
    for(const id of ids) expect(rows.find((r:{id:string})=>r.id===id),id).toMatchObject({command,guide:id,status:'executable'});
}
async function install(p:Page){
  await edit(p,'advanced.open',{action:'plugins'});
  for(const suffix of ['social-guides','procedural-noise','sprite-atlas','color-harmonies']){
    await p.getByTestId('plugins-tab-directory').click();
    await p.getByTestId('directory-install-camaleon-starter-'+suffix).click();
    const review=p.getByTestId('plugin-permission-review');
    await review.waitFor();
    for(const check of await review.getByRole('checkbox').all()) await expect(check).toBeChecked();
    await p.getByTestId('confirm-plugin-install-btn').click();
    await review.waitFor({state:'hidden'});
  }
  await p.getByTestId('plugins-modal-close-btn').click();
}
async function asset(p:Page,kind:string,path:string){
  const input=await p.evaluateHandle(()=>Object.assign(document.createElement('input'),{type:'file'}));
  await input.setInputFiles(path);
  return input.evaluate(async (i,kind)=>{
    const editor=Reflect.get(window,'__CAMALEON_COMMANDS__');
    const {context}=await editor.execute('doc.inspect');
    return editor.execute('files.asset',{file:i.files![0],context,kind});
  },kind);
}
test('recursos locales y menús respetan los controles',async({page},info)=>{
  await open(page);
  await routes(page,{
    'files.asset':['menu.Navbar.onImportFiles','panel.ToolOptionsBar.onInstallFontFile','panel.CustomBrushesPanel.onAddCustomBrushes','panel.RightSidebar.onAddCustomBrushes'],
    'files.save':['menu.Navbar.onSaveProject','shortcut.save'],
    'panel.closeMenu':['context.LayerContextMenu.onClose','context.AdjustmentLayerPortalMenu.onClose'],
  });
  const before=await read(page);
  await page.locator('[data-layer-id="'+before.target.activeLayerId+'"]').first().click({button:'right'});
  await expect(page.getByTestId('layer-context-menu')).toBeVisible();
  await control(page,'panel.closeMenu',{menu:'context-menu'});
  await expect(page.getByTestId('layer-context-menu')).toHaveCount(0);
  await page.getByTestId('add-adjustment-layer-btn').click();
  await control(page,'panel.closeMenu',{menu:'adjustment-menu'});
  await expect(page.locator('[data-panel-overlay="adjustment-menu"]')).toHaveCount(0);
  expect((await read(page)).history).toEqual(before.history);
  const png=page.waitForEvent('download');
  expect((await control(page,'files.png')).downloadRequested).toBe(true);
  const path=info.outputPath('recurso.png');
  await (await png).saveAs(path);
  const bytes=await readFile(path);
  expect([bytes.readUInt32BE(16),bytes.readUInt32BE(20)]).toEqual([320,240]);
  expect((await asset(page,'brush',path)).brushes).toHaveLength(1);
  expect((await asset(page,'font','src/fonts/cromo-nova.woff')).family).toBeTruthy();
  expect((await asset(page,'image',path)).layers).toHaveLength(1);
  expect((await control(page,'files.importPng',{png:bytes.toString('base64')})).status).toBe('confirmed');
  await page.evaluate(()=>{ Object.defineProperty(window,'showSaveFilePicker',{value:undefined}); });
  page.once('dialog',d=>d.accept());
  expect((await control(page,'files.save')).saved).toBe(false);
  await page.locator('#save-as-name-input').fill('Recursos');
  const saved=page.waitForEvent('download');
  await page.getByRole('button',{name:'Guardar .cami',exact:true}).click();
  expect((await saved).suggestedFilename()).toMatch(/\.cami$/);
});

test('los complementos habilitados operan en el documento',async({page})=>{
  await open(page);
  await install(page);
  await routes(page,{
    'plugin.run':['menu.Navbar.onRunPluginCommand','menu.Navbar.onRunPluginFilter','modal.plugin-filter-run',
      'plugin.command.camaleon-starter-social-guides.add-social-safe-zone','plugin.command.camaleon-starter-social-guides.add-youtube-title-safe',
      'plugin.filter.camaleon-starter-procedural-noise.procedural-fbm-grain'],
    'files.atlas':['plugin.exporter.camaleon-starter-sprite-atlas.sprite-atlas-json'],
    'advanced.open':['plugin.panel.camaleon-starter-color-harmonies.color-harmonies-panel'],
  });
  for(const id of ['add-social-safe-zone','add-youtube-title-safe']){
    const n=(await read(page)).layers.length;
    await control(page,'plugin.run',{kind:'command',pluginId:'camaleon-starter-social-guides',id});
    await expect.poll(async()=>(await read(page)).layers.length).toBe(n+1);
  }
  const before=(await read(page)).history;
  await control(page,'plugin.run',{kind:'filter',pluginId:'camaleon-starter-procedural-noise',id:'procedural-fbm-grain'});
  await expect.poll(async()=>(await read(page)).history).not.toEqual(before);
  const dl=page.waitForEvent('download');
  expect((await control(page,'files.atlas',{rows:2,cols:4})).frames).toBe(8);
  expect(JSON.parse(await readFile(await (await dl).path(),'utf8')).grid).toMatchObject({frameW:80,frameH:120});
  await edit(page,'advanced.open',{action:'panel',pluginId:'camaleon-starter-color-harmonies',panelId:'color-harmonies-panel'});
  await expect(page.getByTestId('plugin-panel-close-btn')).toBeVisible();
});

test('la IA conserva el consentimiento del modelo',async({page})=>{
  await open(page);
  await routes(page,{'selection.ai':['menu.Navbar.onAiDetectObjects','panel.ToolOptionsBar.onAiDetectObjects','menu.Navbar.onAiInpaintSelection','panel.ToolOptionsBar.onAiRemoveSelectedObject']});
  for(const action of ['detect','inpaint']){
    if(action==='inpaint') await edit(page,'canvas.workspace',{action:'selectAll'});
    const pending=expect(control(page,'selection.ai',{action})).rejects.toThrow(/AI_CANCELLED_OR_FAILED/);
    await page.getByTestId('ai-download-cancel-btn').click();
    await pending;
  }
});

test('las acciones rechazan recursos y destinos no autorizados',async({page})=>{
  await open(page);
  const before=await read(page);
  await expect(run(page,'files.recovery',{action:'open',sessionId:'unknown',updatedAt:0})).rejects.toThrow(/UNKNOWN_DRAFT/);
  await expect(run(page,'files.recovery',{action:'startup'})).rejects.toThrow(/NO_RECOVERY/);
  await expect(control(page,'files.asset',{kind:'image',file:{}})).rejects.toThrow(/FILE_REQUIRED/);
  await expect(control(page,'files.importPng',{png:'https://invalid/'})).rejects.toThrow(/INVALID_PNG/);
  await expect(control(page,'files.png',{context:'stale'})).rejects.toThrow(/STALE_CONTEXT/);
  await expect(control(page,'files.atlas',{cols:1,rows:1})).rejects.toThrow(/INVALID_ATLAS/);
  await expect(control(page,'selection.ai',{action:'inpaint'})).rejects.toThrow(/INVALID_TARGET/);
  await expect(control(page,'panel.closeMenu',{menu:'context-menu'})).rejects.toThrow(/MENU_NOT_OPEN/);
  await expect(control(page,'plugin.run',{kind:'filter',pluginId:'missing',id:'unknown'})).rejects.toThrow();
  expect((await submit(page,'advanced.open',{action:'panel',pluginId:'missing',panelId:'unknown'})).code).toBe('UNAVAILABLE');
  page.once('dialog',d=>d.dismiss());
  await expect(control(page,'files.save')).rejects.toThrow(/CANCELLED/);
  expect((await read(page)).history).toEqual(before.history);
});

test('los borradores se recuperan sin reemplazar la pestaña',async({page})=>{
  await open(page);
  await routes(page,{'files.recovery':['menu.Navbar.onOpenRecoveryDraft','modal.recovery']});
  await edit(page,'layer.duplicate');
  const list=async()=>(await run(page,'files.recovery',{action:'list'})).drafts;
  await expect.poll(async()=>(await list()).length,{timeout:20000}).toBeGreaterThan(0);
  const {sessionId,updatedAt}=(await list())[0];
  await expect(run(page,'files.recovery',{action:'open',sessionId,updatedAt:updatedAt-1})).rejects.toThrow(/UNKNOWN_DRAFT/);
  expect((await run(page,'files.recovery',{action:'open',sessionId,updatedAt})).opened).toBe(true);
  const tabs=page.getByTestId('document-tabs-bar').getByRole('tab');
  await expect(tabs).toHaveCount(2);
  await expect(tabs.last()).toHaveAttribute('data-has-unsaved','true');
  await page.reload();
  await expect(page.locator('[data-active-modal="recovery"]')).toBeVisible({timeout:15000});
  expect((await run(page,'files.recovery',{action:'startup'})).opened).toBe(true);
  await expect(page.getByTestId('canvas-artboard')).toBeVisible();
});

test('los recursos y filtros se conservan al reabrir',async({page},info)=>{
  await open(page);
  await install(page);
  const png=page.waitForEvent('download');
  await control(page,'files.png');
  const path=info.outputPath('copia.png');
  await (await png).saveAs(path);
  expect((await asset(page,'image',path)).layers,'files.asset').toHaveLength(1);
  await control(page,'files.importPng',{png:(await readFile(path)).toString('base64')});
  await control(page,'plugin.run',{kind:'command',pluginId:'camaleon-starter-social-guides',id:'add-social-safe-zone'});
  await expect.poll(async()=>(await read(page)).layers.some((l:{type:string})=>l.type==='raster')).toBe(true);
  await control(page,'plugin.run',{kind:'filter',pluginId:'camaleon-starter-procedural-noise',id:'procedural-fbm-grain'});
  await control(page,'review.capture');
  const before=await read(page);
  await page.evaluate(()=>{ Object.defineProperty(window,'showSaveFilePicker',{value:undefined}); });
  page.once('dialog',d=>d.accept());
  await control(page,'files.save');
  await page.locator('#save-as-name-input').fill('Prueba');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Guardar .cami',exact:true}).click();
  const cami=info.outputPath('Prueba.cami');
  await (await download).saveAs(cami);
  const input=await page.evaluateHandle(()=>Object.assign(document.createElement('input'),{type:'file'}));
  await input.setInputFiles(cami);
  expect((await input.evaluate(i=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:i.files![0]}))).opened).toBe(true);
  await expect.poll(async ()=>(await read(page)).available).toBe(true);
  const types=(d:typeof before)=>d.layers.map((l:{type:string})=>l.type);
  expect(types(await read(page))).toEqual(types(before));
  expect((await control(page,'review.compare')).render.match).toBe(true);
});
