import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_KEYBOARD_SHORTCUTS as keys } from '../constants/shortcuts';
import { inventory } from './uiInventory';
import { checkClassified, checkIncrease, coverage, starterItems, verifyProof, type Index } from '../../scripts/ai-coverage';

test('plugin inventory',()=>{
  const plugins = starterItems();
  const rows = inventory(keys,{plugins}).filter(r=>r.family==='plugin');
  assert.equal(rows.length,plugins.length);
  assert.deepEqual(new Set(plugins.map(p=>p.kind)),new Set(['command','panel','filter','exporter']));
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  for (const r of rows) {
    assert.equal(r.guide,r.id);
    const cmd = r.id.startsWith('plugin.exporter.') ? 'files.atlas' : r.id.startsWith('plugin.panel.') ? 'advanced.open' : 'plugin.run';
    assert.equal(r.command,cmd);
    assert.equal(r.status,cmd ? 'executable' : 'assisted');
  }
  assert.ok(!inventory(keys).some(r=>r.family==='plugin'));
  const tricky = inventory(keys,{plugins:[{...plugins[0],pluginId:'a.b',id:'c'},{...plugins[0],pluginId:'a',id:'b.c'}]});
  assert.ok(tricky.filter(r=>r.family==='plugin').every(r=>r.status==='pending'));
  assert.equal(new Set(tricky.map(r=>r.id)).size,tricky.length);
});

test('el bloqueo temporal conserva la ruta al comando y la guía',()=>{
  const rows = inventory(keys,{blocked:{'history.redo':'Sin paso posterior',transform:'Bloqueada'}});
  for (const id of ['shortcut.redo','shortcut.ctrlShift.z','shortcut.transform','menu.Navbar.onFreeTransform']) {
    const row = rows.find(r=>r.id===id)!;
    assert.equal(row.status,'blocked');
    assert.ok(row.command && row.next===row.reason);
  }
  assert.equal(rows.find(r=>r.id==='tool.text')?.status,'executable');
  assert.equal(rows.find(r=>r.id==='mcp.session')?.status,'assisted');
  const busy = inventory(keys,{busy:'Resolver diálogo'}).find(r=>r.id==='tool.text')!;
  assert.equal(busy.status,'blocked');
  assert.equal(busy.guide,'tool.text');
});

test('la matriz cruza guías, comandos y comprobaciones de contrato',()=>{
  const {index} = coverage();
  assert.ok(index['command:ui.inventory'].proof);
  assert.ok(index['panel.LayersPanel.rename'].proof?.persistence);
  assert.equal(index['shortcut.ctrl.o'].command,'files.open');
  checkClassified(index);
  assert.throws(()=>checkClassified({nueva:{...index['tool.text'],command:null,guide:null,status:'pending'}}),/sin clasificar.*nueva/);
  checkIncrease(index,index);
  for (const r of Object.values(index)) assert.ok(r.test.includes('#'));
});

test('CI rechaza altas sin pruebas y pérdida de guías o evidencia',()=>{
  const {index} = coverage();
  const item = index['panel.LayersPanel.rename'];
  const old:Index = {rename:item};
  assert.throws(()=>checkIncrease(old,{...old,extra:{...item,proof:undefined}}),/ficha/);
  assert.throws(()=>checkIncrease(old,{rename:{...item,proof:undefined}}),/Retroceso/);
  assert.throws(()=>checkIncrease({x:index['tool.text']},{x:{...index['tool.text'],guide:null}}),/Retroceso/);
  assert.throws(()=>checkIncrease({},{x:{...item,command:null}}),/ficha/);
  checkIncrease({},old);
});

test('los casos deben existir, ser distintos y comprobar el ID',()=>{
  const p = {parity:'tests/e2e/a.spec.ts#paridad',rejection:'src/a.test.ts#rechazo',transient:'Consulta sin persistencia'};
  const read = ()=>"test('paridad',()=>expect('demo').toBeDefined()); test('rechazo',()=>assert.ok('demo'));";
  verifyProof('demo',p,read);
  assert.throws(()=>verifyProof('demo',{...p,transient:''},read),/incompleta/);
  assert.throws(()=>verifyProof('demo',{...p,rejection:p.parity},read),/distintos/);
  assert.throws(()=>verifyProof('otro',p,read),/ausente/);
  assert.throws(()=>verifyProof('demo',p,()=>read().replace('test(','test.skip(')),/ausente/);
  assert.throws(()=>verifyProof('demo',p,()=>read().replace('expect','void ')),/ausente/);
});

test('el inventario distingue máscara de capa, de filtros y bloqueos heredados',()=>{
  const state = {target:'mask',single:true,locked:false,mask:true,filterMask:true};
  const routes = (maskState:typeof state)=>inventory(keys,{maskState}).filter(r=>['mask.view','mask.reset','mask.invert','mask.delete'].includes(r.command??''));
  const rows = routes(state);
  assert.equal(rows.length,27);
  for (const r of rows) {
    assert.equal(r.status,r.maskTarget==='mask'?'executable':'blocked');
    assert.equal(r.maskTarget,r.action.includes('Filter')?'filter-mask':'mask');
  }
  for (const change of [{locked:true},{single:false},{mask:false},{target:'layer'}])
    assert.ok(routes({...state,...change}).every(r=>r.status==='blocked' && r.reason));
  assert.equal(routes({...state,target:'filter-mask'}).filter(r=>r.status==='executable').length,13);
});

test('inventario de transferencia distingue creación, reemplazo y confirmación',()=>{
  const maskState = {target:'layer',single:true,locked:false,mask:false,filterMask:false,clipboard:null};
  const status = (id:string,change={})=>inventory(keys,{maskState:{...maskState,...change}}).find(r=>r.id===id)?.status;
  const paste = 'context.LayerContextMenu.onPasteMask';
  assert.equal(status(paste),'executable');
  assert.equal(status(paste,{clipboard:'COPY_REQUIRED'}),'blocked');
  assert.equal(status(paste,{clipboard:'SIZE_CHANGED'}),'blocked');
  assert.equal(status('panel.PropertiesPanel.onPasteMask'),'blocked');
  assert.equal(status(paste,{mask:true}),'blocked');
  const ready = {target:'mask',mask:true};
  assert.equal(status(paste,ready),'executable');
  assert.equal(status('modal.apply-mask-confirm',{...ready,canApply:false}),'blocked');
  assert.equal(status('modal.apply-mask-confirm',ready),'executable');
});

test('los filtros distinguen cantidad, bloqueo y destino de edición',()=>{
  const commands = (change={})=>inventory(keys,{filterState:{count:2,locked:false,single:true,target:'layer',...change}})
    .filter(r=>r.command?.startsWith('smartFilter.'));
  assert.equal(commands().length,22);
  assert.ok(commands().every(r=>r.status==='executable'));
  for (const change of [{count:0},{locked:true},{single:false},{target:'filter-mask'}])
    assert.ok(commands(change).every(r=>r.status==='blocked' && r.reason));
  for (const row of commands({count:1})) assert.equal(row.status==='blocked',row.command==='smartFilter.move');
});

test('los parámetros del inventario siguen el destino y los atajos personalizados',()=>{
  const workspace = {tool:'marquee-ellipse',pen:'pen-curvature',mask:false,selection:false,saved:false,
    raster:false,flipH:true,flipV:false} as const;
  const rows = inventory({...keys,brush:'ñ'},{workspace});
  const route = (id:string)=>rows.find(row=>row.id===id)!;
  assert.equal(route('shortcut.brush').params?.tool,'brush');
  const shortcut = route('shortcut.brush');
  assert.ok('shortcut' in shortcut && shortcut.shortcut==='ñ');
  assert.equal(route('shortcut.pen').params?.tool,'pen-curvature');
  assert.equal(route('shortcut.marquee').params?.tool,'marquee-ellipse');
  assert.equal(route('shortcut.flipViewHorizontal').params?.flipH,false);
  assert.equal(route('shortcut.flipViewVertical').params?.flipV,true);
  for (const id of ['shortcut.brushSizeDecrease','shortcut.swapMaskColors','shortcut.invertSelection',
    'modal.curves','modal.modify-selection','modal.load-selection','modal.save-selection'])
    assert.equal(route(id).status,'blocked',id);
  const ready=inventory(keys,{workspace:{...workspace,tool:'brush',mask:true,selection:true,saved:true}});
  for (const row of ready.filter(r=>r.params && r.params.action!=='curves')) assert.equal(row.status,'executable',row.id);
});

test('los paneles reflejan bloqueos, contenido y disponibilidad de datos',()=>{
  const panels={type:'shape',single:true,locked:false,parentLocked:false,content:true,hasParent:false,
    clipped:false,styled:false,copied:false,gradient:false,layerMode:true,hasPresets:false,snapshots:0,comments:0,steps:1};
  const status=(id:string,change={})=>inventory(keys,{panels:{...panels,...change}}).find(row=>row.id===id);
  const prefix='panel.LayersPanel.on';
  assert.equal(status(prefix+'ToggleLock',{locked:true})?.status,'executable');
  assert.equal(status(prefix+'ToggleLock',{parentLocked:true})?.reason,'LOCKED');
  assert.equal(status(prefix+'DeleteLayer',{single:false})?.reason,'INVALID_TARGET');
  assert.equal(status(prefix+'DeleteSelectedLayers',{single:false})?.status,'executable');
  assert.equal(status(prefix+'PasteLayerStyle')?.reason,'COPY_REQUIRED');
  assert.equal(status(prefix+'PasteLayerStyle',{copied:true})?.status,'executable');
  assert.equal(status(prefix+'DuplicateClippingSet')?.reason,'NO_CLIPPING_GROUP');
  assert.equal(status('panel.HistoryPanel.onJumpToStep')?.reason,'NO_STEP');
  assert.equal(status('panel.HistoryPanel.onDeleteComment')?.reason,'NO_COMMENT');
  assert.equal(status('panel.RightSidebar.onDeleteVersionSnapshot')?.reason,'NO_SNAPSHOT');
  assert.equal(status('panel.PropertiesPanel.onDeleteGradientPreset')?.reason,'NO_CUSTOM_PRESET');
  assert.equal(status('panel.ToolOptionsBar.onUpdateActiveGradientLayer')?.reason,'GRADIENT_REQUIRED');
});

test('edición condiciona portapapeles, máscaras, guías y objetos al estado real',()=>{
  const editing={type:'raster',single:true,locked:false,target:'layer',canMerge:false,clipped:false,
    copy:true,cut:true,paste:false,selected:false,hasMask:false,object:false,path:false,smartTransform:false,
    filter:false,clone:false,crop:false,guides:true,guidesLocked:true,custom:false,comparing:false};
  const route=(id:string,change={})=>inventory(keys,{editing:{...editing,...change}}).find(r=>r.id===id)!;
  assert.equal(route('shortcut.ctrl.v').reason,'COPY_REQUIRED');
  assert.equal(route('shortcut.ctrl.v',{paste:true}).status,'executable');
  assert.equal(route('shortcut.ctrl.x',{locked:true}).reason,'LOCKED');
  assert.equal(route('menu.Navbar.onClearGuides').reason,'LOCKED');
  assert.equal(route('panel.RightSidebar.onUpdateFilterMask').reason,'MASK_REQUIRED');
  assert.equal(route('panel.RightSidebar.onUpdateFilterMask',{target:'filter-mask'}).status,'executable');
  assert.equal(route('panel.ToolOptionsBar.onDeleteSelectedObject').reason,'NO_OBJECT');
  assert.equal(route('shortcut.mergeLayers').reason,'MULTIPLE_LAYERS_REQUIRED');
});
