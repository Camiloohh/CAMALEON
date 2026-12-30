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
