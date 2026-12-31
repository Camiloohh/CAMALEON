import assert from 'node:assert/strict';
import test from 'node:test';
import { CommandRegistry } from './commandRegistry';
import { McpSession, type Permission } from './mcpSession';

const scope = {tab:'one',doc:'example',context:'fresh',ready:true};
async function setup(plan:string[], permissions:Permission[]) {
  const registry = new CommandRegistry();
  const session = new McpSession(registry,()=>{});
  const call = (name:string,args={},ticket='step') => session.call(ticket,name,args,'Client');
  await call('session.request',{goal:'Cartel',plan});
  session.update(scope);
  session.approve(permissions);
  return {call,session,registry};
}

test('los permisos se aíslan por sesión y la edición usa un UUID del adaptador',async () => {
  const {call,session,registry} = await setup(['layer.rename'],['edit']);
  const other = new McpSession(registry,()=>{});
  other.update(scope);
  const ids:string[] = [];
  registry.register({id:'layer.rename',title:'rename',category:'layer',execute:(p:Record<string,unknown>)=>{
    ids.push(String(p.requestId));
    return {status:'confirmed'};
  }});
  assert.deepEqual(await other.call('two','layer.rename',{},'Client'),{error:'NOT_AUTHORIZED'});
  assert.deepEqual(await other.call('two','doc.inspect',{},'Client'),{error:'NOT_AUTHORIZED'});
  assert.deepEqual(await call('doc.inspect'),{error:'PERMISSION_DENIED'});
  assert.deepEqual(await call('layer.rename',{requestId:'old'}),{error:'NOT_ALLOWED'});
  assert.equal(Reflect.get(await call('session.status'),'context'),'fresh');
  await call('layer.rename',{context:scope.context,name:'prueba'});
  assert.equal(ids.length,1);
  assert.match(ids[0],/^[0-9a-f-]{36}$/);
  assert.deepEqual(await call('layer.rename'),{error:'OUT_OF_PLAN'});
  session.update({...scope,doc:'other'});
  assert.deepEqual(await call('session.results'),{error:'NOT_AUTHORIZED'});
});

test('una respuesta tardía de lectura se descarta al revocar',async ()=>{
  const {call,session,registry} = await setup([],['read']);
  let resolve!:()=>void;
  const gate = new Promise<void>(r=>{resolve=r;});
  registry.register({id:'doc.inspect',title:'inspect',category:'automation',execute:async()=>{
    await gate;
    return {private:'hidden'};
  }});
  const pending = call('doc.inspect');
  session.stop('revoked');
  resolve();
  assert.deepEqual(await pending,{error:'CANCELLED'});
  assert.equal(session.snapshot().history[0].status,'cancelled');
});

test('una cancelación solo afecta su solicitud y evita la descarga en preparación',async ()=>{
  const {call,session,registry} = await setup(['files.copy'],['files']);
  let release!:()=>void;
  const gate = new Promise<void>(r=>{release=r;});
  let downloaded = false;
  registry.register({id:'files.copy',title:'copy',category:'file',execute:async()=>{
    const allowed = session.downloadGuard()!;
    await gate;
    downloaded = allowed();
    return {downloadRequested:downloaded};
  }});
  const pending = call('files.copy');
  session.stop('cancelled','unknown');
  assert.equal(session.snapshot().status,'active');
  session.stop('cancelled','step');
  release();
  assert.deepEqual(await pending,{error:'CANCELLED'});
  assert.equal(downloaded,false);
  assert.deepEqual(await call('session.request',{goal:'again',plan:[]}),{error:'SESSION_USED'});
});

test('cancelar comunica el UUID en curso al historial de edición',async()=>{
  const {call,registry} = await setup(['layer.duplicate'],['edit']);
  let issued:unknown, cancelled:unknown;
  registry.register({id:'operations.cancel',title:'cancel',category:'automation',execute:(p:Record<string,unknown>)=>{ cancelled=p.requestId; }});
  registry.register({id:'layer.duplicate',title:'duplicate',category:'layer',execute:(p:Record<string,unknown>)=>{
    issued=p.requestId;
    return {status:'confirmed'};
  }});
  const operation = call('layer.duplicate');
  await call('session.cancel');
  assert.ok(issued);
  assert.equal(issued,cancelled);
  assert.deepEqual(await operation,{error:'CANCELLED'});
});

test('la sesión no puede confirmar una vista previa que no inició',async()=>{
  const {call} = await setup(['effects.resolve'],['edit']);
  assert.deepEqual(await call('effects.resolve',{action:'apply'}),{error:'NO_AGENT_PREVIEW'});
});

test('revocar o cambiar de documento impide confirmar PNG en curso',async()=>{
  for (const command of ['files.importPng','files.png']) {
    const {call,session,registry}=await setup([command],[command==='files.png'?'files':'edit']);
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    let committed=false;
    registry.register({id:command,title:command,category:'file',execute:async()=>{
      const guard=session.downloadGuard()!;
      assert.equal(guard(),true);
      await gate;
      committed=guard();
      return {downloadRequested:committed,status:'confirmed'};
    }});
    const pending=call(command);
    if (command==='files.png') session.stop('revoked');
    else session.update({...scope,tab:'other'});
    release();
    assert.deepEqual(await pending,{error:'CANCELLED'});
    assert.equal(committed,false);
    assert.equal(session.snapshot().index,0);
  }
});

test('MCP protege las transformaciones manuales y los portapapeles reemplazados',async()=>{
  const {call,session,registry}=await setup(['panel.styles','panel.styles'],['edit']);
  const style={};
  registry.register({id:'panel.styles',title:'style',category:'layer',execute:()=>{
    session.update({...scope,style});
    return {status:'confirmed'};
  }});
  assert.deepEqual(await call('panel.styles',{action:'paste'}),{error:'COPY_REQUIRED'});
  await call('panel.styles',{action:'copy'});
  session.update({...scope,style:{}});
  assert.deepEqual(await call('panel.styles',{action:'paste'}),{error:'COPY_REQUIRED'});
  assert.equal(session.snapshot().index,1);
  const other=await setup(['canvas.action'],['edit']);
  other.session.update({...scope,transforming:true,ready:false});
  assert.deepEqual(await other.call('canvas.action',{action:'applyTransform'}),{error:'NO_AGENT_TRANSFORM'});
  assert.equal(other.session.snapshot().index,0);
});

test('MCP no delega cambios de pestaña, permisos, atajos ni eliminación de recursos del usuario',async()=>{
  for(const [id,actions] of Object.entries({
    'editing.document':['home'],'editing.options':['deleteBrush'],'editing.open':['newDocument','smartObject','saveAs'],
    'panel.gradient':['rename','delete','duplicate','save'],'canvas.action':['enter','escape'],
    'advanced.open':['plugins','panel'],
  })){
    const {call,registry,session}=await setup([id],['edit']);
    let ran=false;
    registry.register({id,title:id,category:'automation',execute:()=>{ran=true;}});
    for(const action of actions) assert.deepEqual(await call(id,{action}),{error:'NOT_ALLOWED'});
    assert.equal(ran,false);
    assert.equal(session.snapshot().index,0);
  }
});

test('MCP solo abre diálogos con autorización y confirmación del controlador',async()=>{
  for(const id of ['app.openCameraRaw','app.openMacros','app.openPbr3dPreview','app.openSettings']){
    const {call,registry,session}=await setup([id],['edit']);
    let opened=false;
    registry.register({id,title:id,category:'automation',execute:()=>({opened})});
    assert.deepEqual(await call(id),{error:'NOT_STARTED'});
    assert.equal(session.snapshot().index,0);
    opened=true;
    assert.deepEqual(await call(id),{opened:true});
    assert.equal(session.snapshot().index,1);
    assert.deepEqual(await call(id),{error:'OUT_OF_PLAN'});
  }
});

test('el inventario MCP conserva destinos y distingue rutas locales y restringidas',async()=>{
  const {call,registry}=await setup([],['read']);
  registry.register({id:'ui.inventory',title:'ui',category:'automation',execute:()=>[
    {family:'tool',id:'tool.ai-select',command:'canvas.configure',status:'executable'},
    {family:'tool',id:'tool.clone-stamp',command:'canvas.configure',status:'executable'},
    {family:'shortcut',id:'shortcut.transform',command:'canvas.action',status:'executable'},
    {family:'modal',id:'modal.plugins-manager',command:'advanced.open',status:'executable'},
    {family:'modal',id:'modal.layer-styles',command:'advanced.open',status:'blocked',reason:'Bloqueo'},
  ]});
  assert.deepEqual(await call('ui.inventory',{family:'tool'}),{untrustedData:[
    {id:'tool.ai-select',status:'executable',mcp:null},
    {id:'tool.clone-stamp',status:'executable',mcp:'canvas.configure',params:{tool:'clone-stamp'}},
  ]});
  assert.deepEqual(await call('ui.inventory',{id:'shortcut.transform'}),{untrustedData:[
    {id:'shortcut.transform',status:'executable',mcp:'canvas.action',params:{action:'startTransform'}},
  ]});
  assert.deepEqual(await call('ui.inventory',{family:'modal'}),{untrustedData:[
    {id:'modal.plugins-manager',status:'executable',mcp:null},
    {id:'modal.layer-styles',status:'blocked',mcp:'advanced.open',params:{action:'styles'},reason:'Bloqueo'},
  ]});
  assert.deepEqual(await call('review.compare',{png:{}}),{error:'NOT_ALLOWED'});
  assert.deepEqual(await call('panel.layers',{action:'deleteLayer'}),{error:'PERMISSION_DENIED'});
});

test('crear limita los píxeles y exige el comprobante de la nueva pestaña',async()=>{
  const {session,call,registry}=await setup(['files.create'],['read','edit']);
  assert.deepEqual(await call('files.create',{width:8192,height:8192}),{error:'DOCUMENT_TOO_LARGE'});
  assert.equal(Reflect.get(await call('session.status'),'context'),undefined);
  registry.register({id:'files.create',category:'file',title:'Crear',execute:()=>{
    session.update({...scope,tab:'two',doc:'other'});
    return {created:true,tabId:'two',documentId:'wrong'};
  }});
  assert.deepEqual(await call('files.create'),{error:'CREATION_FAILED'});
  assert.equal(session.snapshot().status,'revoked');
  assert.deepEqual(await call('doc.inspect'),{error:'NOT_AUTHORIZED'});
});

test('cambiar de pestaña cancela el paso activo y bloquea el resto de la receta',async()=>{
  const {session,call,registry}=await setup(['recipe.play','layer.rename','layer.rename'],['edit']);
  const cancelled:unknown[]=[];
  registry.register({id:'operations.cancel',category:'automation',title:'Cancelar',
    execute:(p:Record<string,unknown>)=>cancelled.push(p.requestId)});
  registry.register({id:'layer.rename',category:'layer',title:'Nombre',execute:()=>{}});
  registry.register({id:'recipe.play',category:'automation',title:'Receta',execute:()=>{
    const authorize=session.recipeGuard()!;
    assert.equal(authorize('first','layer.rename',0),true);
    session.update({...scope,tab:'two'});
    assert.equal(authorize('second','layer.rename',1),false);
    return {ok:false};
  }});
  const step={command:'layer.rename',params:{name:'Sol'}};
  const play=(second:string)=>call('recipe.play',{recipe:{steps:[step,{...step,command:second}]}});
  assert.deepEqual(await play('history.undo'),{error:'INVALID_RECIPE_PLAN'});
  assert.deepEqual(await play('layer.rename'),{error:'CANCELLED'});
  assert.deepEqual(cancelled,['first']);
  assert.equal(session.snapshot().index,0);
});

test('una receta con ejecución parcial revoca el plan y conserva el índice del fallo',async()=>{
  const {session,call,registry}=await setup(['recipe.play','layer.rename'],['edit']);
  registry.register({id:'layer.rename',category:'layer',title:'Nombre',execute:()=>{}});
  registry.register({id:'recipe.play',category:'automation',title:'Receta',execute:()=>
    ({ok:false,log:[{status:'confirmed'}],code:'RESULT_CHANGED',step:1})});
  assert.deepEqual(await call('recipe.play',{recipe:{steps:[{command:'layer.rename',params:{name:'Sol'}}]}}),
    {error:'RESULT_CHANGED',partial:true,step:1});
  assert.equal(session.snapshot().status,'revoked');
});

test('revisión exige ambos permisos y limita la variante incluso con una decisión válida',async()=>{
  const registry=new CommandRegistry();
  const session=new McpSession(registry,()=>{});
  const call=(cmd:string,p={})=>session.call('ticket',cmd,p,'Client');
  session.update(scope);
  const action='editing.layers.position';
  await call('session.request',{goal:'Centrar',plan:['files.png'],visual:{actions:[action],maxEdits:1}});
  session.approve(['edit']);
  assert.equal(session.snapshot().status,'pending');
  session.approve(['read','edit','files']);
  registry.register({id:'review.preview',category:'automation',title:'Imagen',
    execute:()=>session.reviewFrame({width:1,height:1,rgba:new Uint8ClampedArray(4)})});
  const preview=async()=>Reflect.get(Reflect.get(await call('review.preview'),'untrustedData'),'previewId');
  const decide=(previewId:string,choice:string)=>call('session.decide',{previewId,action:choice,reason:'Centrar'});
  await decide(await preview(),action);
  assert.deepEqual(await call('editing.layers',{context:scope.context,action:'merge'}),{error:'OUT_OF_PLAN'});
  registry.register({id:'editing.layers',category:'edit',title:'Posición',execute:()=>({status:'failed',code:'LOCKED'})});
  assert.deepEqual(await call('editing.layers',{context:scope.context,action:'position'}),{error:'LOCKED'});
  assert.equal(session.snapshot().visual?.used,0);
  assert.equal(session.snapshot().visual?.phase,'preview');
  await decide(await preview(),'accept');
  let allowed:boolean|undefined;
  registry.register({id:'files.png',category:'file',title:'Exportar',execute:()=>{
    const guard=session.downloadGuard()!;
    session.update({...scope,context:'manual'});
    allowed=guard();
    return {downloadRequested:allowed};
  }});
  assert.deepEqual(await call('files.png'),{error:'NOT_STARTED'});
  assert.equal(allowed,false);
});
