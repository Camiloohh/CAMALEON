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
type Row = {id:string;command:string;params:Record<string,string>;shortcut:string};
const rows = async(p:Page):Promise<Row[]>=>run(p,'ui.inventory');
const work = (p:Page,action:string)=>edit(p,'canvas.workspace',{action});
test('atajos y controles coinciden con la interfaz',async ({page,context})=>{
  test.setTimeout(120000);
  const via = await context.newPage();
  await open(page);
  await open(via);
  const routes:Record<string,string> = {
    'panel.ToolOptionsBar.onUpdateSettings':'canvas.configure',
    'panel.ToolOptionsBar.onUpdateSelectionSettings':'canvas.configure',
    'gesture.gradient.stops':'canvas.configure',
    'shortcut.select':'canvas.configure',
    'shortcut.directSelect':'canvas.configure',
    'shortcut.marquee':'canvas.configure',
    'shortcut.magicWand':'canvas.configure',
    'shortcut.selectBrush':'canvas.configure',
    'shortcut.lasso':'canvas.configure',
    'shortcut.polyLasso':'canvas.configure',
    'shortcut.magneticLasso':'canvas.configure',
    'shortcut.aiSelect':'canvas.configure',
    'shortcut.brush':'canvas.configure',
    'shortcut.eraser':'canvas.configure',
    'shortcut.cloneStamp':'canvas.configure',
    'shortcut.healingBrush':'canvas.configure',
    'shortcut.fill':'canvas.configure',
    'shortcut.gradient':'canvas.configure',
    'shortcut.eyedropper':'canvas.configure',
    'shortcut.pen':'canvas.configure',
    'shortcut.shape':'canvas.configure',
    'shortcut.text':'canvas.configure',
    'shortcut.crop':'canvas.configure',
    'shortcut.hand':'canvas.configure',
    'shortcut.rotateView':'canvas.configure',
    'shortcut.zoom':'canvas.configure',
    'menu.Navbar.onActivateAiSelect':'canvas.configure',
    'panel.Toolbar.onSelectSelectionTool':'canvas.configure',
    'panel.Toolbar.onSelectPenTool':'canvas.configure',
    'panel.Toolbar.onSelectShape':'canvas.configure',
    'panel.ToolOptionsBar.onSelectShape':'canvas.configure',
    'panel.ToolOptionsBar.onViewRotationChange':'canvas.view',
    'gesture.viewport.zoom':'canvas.view',
    'menu.Navbar.onToggleFlipView':'canvas.view',
    'panel.ToolOptionsBar.onToggleFlipView':'canvas.view',
    'shortcut.flipViewHorizontal':'canvas.view',
    'menu.Navbar.onToggleFlipViewVertical':'canvas.view',
    'panel.ToolOptionsBar.onToggleFlipViewVertical':'canvas.view',
    'shortcut.flipViewVertical':'canvas.view',
    'shortcut.ctrl.key61':'canvas.workspace',
    'shortcut.ctrl.key43':'canvas.workspace',
    'shortcut.ctrl.key45':'canvas.workspace',
    'shortcut.ctrl.0':'canvas.workspace',
    'menu.Navbar.onFitToScreen':'canvas.workspace',
    'shortcut.resetView':'canvas.workspace',
    'menu.Navbar.onResetViewTransform':'canvas.workspace',
    'panel.ToolOptionsBar.onResetViewTransform':'canvas.workspace',
    'shortcut.mirror':'canvas.workspace',
    'menu.Navbar.onToggleMirror':'canvas.workspace',
    'shortcut.snapToggle':'canvas.workspace',
    'menu.Navbar.onUpdateSnapConfig':'canvas.workspace',
    'panel.ToolOptionsBar.onUpdateSnapConfig':'canvas.workspace',
    'shortcut.smartGuides':'canvas.workspace',
    'shortcut.gridToggle':'canvas.workspace',
    'shortcut.compositionGuideCycle':'canvas.workspace',
    'shortcut.brushSizeDecrease':'canvas.workspace',
    'shortcut.brushSizeIncrease':'canvas.workspace',
    'shortcut.brushHardnessDecrease':'canvas.workspace',
    'shortcut.brushHardnessIncrease':'canvas.workspace',
    'menu.Navbar.onToggleSoftProof':'canvas.workspace',
    'menu.Navbar.onToggleGamutWarning':'canvas.workspace',
    'menu.Navbar.onToggleCompareOriginal':'canvas.workspace',
    'menu.Navbar.onToggleRawUnmanaged':'canvas.workspace',
    'shortcut.swapMaskColors':'canvas.workspace',
    'panel.ColorPanel.onSwapMaskColors':'canvas.workspace',
    'panel.RightSidebar.onSwapMaskColors':'canvas.workspace',
    'shortcut.resetMaskColors':'canvas.workspace',
    'panel.ColorPanel.onResetMaskColors':'canvas.workspace',
    'panel.RightSidebar.onResetMaskColors':'canvas.workspace',
    'shortcut.deselect':'canvas.workspace',
    'menu.Navbar.onDeselect':'canvas.workspace',
    'panel.ToolOptionsBar.onDeselect':'canvas.workspace',
    'shortcut.invertSelection':'canvas.workspace',
    'menu.Navbar.onInvertSelection':'canvas.workspace',
    'panel.ToolOptionsBar.onInvertSelection':'canvas.workspace',
    'shortcut.selectAll':'canvas.workspace',
    'menu.Navbar.onSelectAll':'canvas.workspace',
    'panel.ToolOptionsBar.onMaskForegroundColorChange':'canvas.workspace',
    'panel.RightSidebar.onMaskForegroundColorChange':'canvas.workspace',
    'panel.RightSidebar.onMaskBackgroundColorChange':'canvas.workspace',
    'panel.ColorPanel.onMaskBackgroundColorChange':'canvas.workspace',
  };
  const list = await rows(via);
  for (const [id,command] of Object.entries(routes)) {
    expect(list.find(r=>r.id===id),id).toMatchObject({command,params:expect.any(Object)});
  }
  for (const row of list.filter(r=>r.id.startsWith('shortcut.') && routes[r.id]==='canvas.configure')) {
    await page.keyboard.press(row.shortcut.toLowerCase());
    await edit(via,row.command,row.params);
    expect((await read(page)).tool,row.id).toEqual((await read(via)).tool);
  }
  await edit(via,'canvas.configure',{tool:'shape',shape:'ellipse'});
  expect((await read(via)).canvas.shape).toBe('ellipse');
  for(const id of ['panel.ToolOptionsBar.onUpdateSettings','panel.ToolOptionsBar.onUpdateSelectionSettings','gesture.gradient.stops']) {
    const row=list.find(r=>r.id===id)!;
    await edit(via,row.command,row.params);
  }
  const configured=(await read(via)).canvas;
  expect(configured.settings.brushSize).toBe(24);
  expect(configured.selection.feather).toBe(2);
  expect(configured.gradient.data.colorStops.map((stop:{position:number})=>stop.position)).toEqual([0,40,100]);
  const focus = async (p:Page)=>edit(p,'canvas.configure',{tool:'brush',brushSize:40,brushHardness:50});
  for (const p of [page,via]) await focus(p);
  for (const [key,action] of [['[','brushSizeDecrease'],[']','brushSizeIncrease'],[',','brushHardnessDecrease'],['.','brushHardnessIncrease'],
    ['y','mirror'],['Control+;','snapToggle'],['Control+u','smartGuides'],["Control+'",'gridToggle'],['Control+Shift+g','compositionGuideCycle']]) {
    await page.keyboard.press(key);
    await work(via,action);
    const a=(await read(page)).canvas,b=(await read(via)).canvas;
    expect(b.settings,action).toEqual(a.settings);
    expect(b.workspace,action).toEqual(a.workspace);
  }
  for (const p of [page,via]) await edit(p,'canvas.view',{rotation:30,zoom:1.25});
  for (const [key,id] of [['f','flipViewHorizontal'],['Shift+f','flipViewVertical'],['0','resetView'],
    ['Control+=','ctrl.key61'],['Control+-','ctrl.key45'],['Control+0','ctrl.0']]) {
    const row = (await rows(via)).find(r=>r.id==='shortcut.'+id)!;
    await page.keyboard.press(key);
    await edit(via,row.command,row.params);
    await expect.poll(async()=> (await read(via)).canvas.view,{message:id}).toEqual((await read(page)).canvas.view);
  }
  for (const [id,action] of [['soft-proof-toggle','softProof'],['gamut-warning','gamutWarning'],['compare-original','compareOriginal'],['raw-unmanaged','rawUnmanaged']]) {
    await page.getByTestId('menu-vista-btn').click();
    await page.getByTestId('menu-proof-btn').hover();
    await page.getByTestId('menu-vista-'+id).click();
    await work(via,action);
    expect((await read(via)).canvas.workspace).toEqual((await read(page)).canvas.workspace);
  }
  for (const [key,action] of [['Control+a','selectAll'],['Control+Shift+i','invertSelection'],['Control+a','selectAll'],['Control+d','deselect']]) {
    await page.keyboard.press(key);
    await work(via,action);
    const a=await read(page),b=await read(via);
    expect(b.pixelSelection,action).toEqual(a.pixelSelection);
    expect(b.history.index).toBe(a.history.index);
  }
  for (const p of [page,via]) {
    await edit(p,'canvas.configure',{tool:'shape',shape:'rect'});
    await edit(p,'canvas.gesture',{tool:'shape',points:[{x:50,y:50},{x:95,y:95}]});
    await edit(p,'effects.action',{action:'mask'});
  }
  for (const [key,action] of [['x','swapMaskColors'],['d','resetMaskColors']]) {
    await page.keyboard.press(key);
    await work(via,action);
    expect((await read(via)).canvas.workspace).toEqual((await read(page)).canvas.workspace);
  }
  for (const action of ['maskForeground','maskBackground']) {
    await edit(via,'canvas.workspace',{action,color:'#777777'});
    expect((await read(via)).canvas.workspace[action]).toBe('#777777');
  }
});

test('los controles rechazan destino y contexto incorrectos',async ({page})=>{
  await open(page);
  await edit(page,'canvas.configure',{tool:'hand'});
  const before = await read(page);
  for (const action of ['maskBackground','maskForeground','swapMaskColors','resetMaskColors','brushSizeIncrease','brushHardnessDecrease','deselect','invertSelection']) {
    expect((await submit(page,'canvas.workspace',{action})).status).toBe('failed');
  }
  for (const action of ['loadSelection','saveSelection','modifySelection']) expect((await submit(page,'advanced.open',{action})).status).toBe('failed');
  for (const [cmd,args] of [['canvas.configure',{tool:'select'}],['canvas.view',{zoom:2}],['canvas.workspace',{action:'mirror'}],['advanced.open',{action:'fonts'}]] as const)
    expect((await submit(page,cmd,{...args,context:'stale'})).code).toBe('STALE_CONTEXT');
  expect(await read(page)).toMatchObject({tool:before.tool,history:before.history,modal:before.modal,canvas:{workspace:before.canvas.workspace}});
});

test('los diálogos coinciden con menú y teclado sin confirmar cambios',async ({page,context})=>{
  test.setTimeout(90000);
  const via=await context.newPage();
  await open(page);
  await open(via);
  const routes:Record<string,string> = {
    'modal.fonts':'advanced.open',
    'menu.Navbar.onOpenFontsModal':'advanced.open',
    'panel.ToolOptionsBar.onOpenFontsModal':'advanced.open',
    'panel.RightSidebar.onOpenFontsModal':'advanced.open',
    'panel.PropertiesPanel.onOpenFontsModal':'advanced.open',
    'modal.palette-customizer':'advanced.open',
    'panel.ColorPanel.onOpenPaletteCustomizer':'advanced.open',
    'panel.RightSidebar.onOpenPaletteCustomizer':'advanced.open',
    'modal.snap-settings':'advanced.open',
    'menu.Navbar.onOpenSnapSettings':'advanced.open',
    'modal.canvas-size':'advanced.open',
    'menu.Navbar.onOpenCanvasSize':'advanced.open',
    'modal.curves':'advanced.open',
    'shortcut.curves':'advanced.open',
    'menu.Navbar.onOpenCurvesModal':'advanced.open',
    'panel.RightSidebar.onOpenCurvesModal':'advanced.open',
    'modal.modify-selection':'advanced.open',
    'menu.Navbar.onOpenModifySelection':'advanced.open',
    'panel.ToolOptionsBar.onOpenModifySelection':'advanced.open',
    'modal.load-selection':'advanced.open',
    'menu.Navbar.onOpenLoadSelection':'advanced.open',
    'modal.save-selection':'advanced.open',
    'menu.Navbar.onOpenSaveSelection':'advanced.open',
  };
  const list = await rows(via);
  for (const [id,command] of Object.entries(routes)) expect(list.find(r=>r.id===id),id).toMatchObject({command});
  for (const p of [page,via]) await work(p,'selectAll');
  for (const [action,menu,label] of [
    ['fonts','ventana','Gestionar fuentes...'],['snap','vista','Configurar ajuste y guías...'],
    ['canvasSize','imagen','Tamaño de lienzo...'],['modifySelection','seleccionar','Expandir...'],
    ['saveSelection','seleccionar','Guardar selección...'],['loadSelection','seleccionar','Cargar selección...'],
    ['palette','','Personalizar paleta'],['curves','',''],
  ]) {
    if (action==='palette') await page.getByRole('button',{name:'Color',exact:true}).click();
    if (action==='curves') for (const p of [page,via]) {
      await edit(p,'canvas.action',{action:'newLayer'});
      await edit(p,'canvas.configure',{tool:'brush'});
      await edit(p,'canvas.gesture',{tool:'brush',points:[{x:20,y:20},{x:60,y:60}]});
      await expect.poll(async()=> (await read(p)).layers[0].type).toBe('raster');
    }
    if (menu) await page.getByTestId('menu-'+menu+'-btn').click();
    if (label) await page.getByText(label,{exact:true}).first().click();
    else await page.keyboard.press('Control+m');
    await edit(via,'advanced.open',{action});
    const expected = list.find(r=>r.id.startsWith('modal.')&&r.params?.action===action)!.id.slice(6);
    for (const p of [page,via]) {
      expect((await read(p)).modal,action).toBe(expected);
      if (action==='saveSelection') await p.getByTestId('save-sel-confirm-btn').click();
      else await p.keyboard.press('Escape');
      await expect.poll(async()=>(await read(p)).modal).toBe('none');
    }
  }
});

test('las preferencias sobreviven al reinicio y la selección se deshace',async ({page})=>{
  await open(page);
  const original=await read(page);
  for (const action of ['mirror','gridToggle','snapToggle','smartGuides','compositionGuideCycle','softProof','compareOriginal'])
    await edit(page,'canvas.workspace',{action});
  const changed=await read(page);
  expect(changed.history).toEqual(original.history);
  expect(changed.canvas.workspace.snap.showGrid).toBe(!original.canvas.workspace.snap.showGrid);
  expect(changed.canvas.workspace).toMatchObject({mirror:true,compareOriginal:true});
  await open(page);
  expect((await read(page)).canvas.workspace).toEqual({...changed.canvas.workspace,mirror:false,compareOriginal:false});
  await work(page,'selectAll');
  const selection=(await read(page)).pixelSelection;
  expect(selection.active).toBe(true);
  for (const action of ['invertSelection','deselect']) {
    await work(page,action);
    expect((await read(page)).pixelSelection.active).toBe(false);
    await edit(page,'history.undo');
    expect((await read(page)).pixelSelection.bounds).toEqual(selection.bounds);
  }
});
