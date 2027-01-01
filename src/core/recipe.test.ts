import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_DOC, createInitialLayers } from '../constants/initialProject';
import { logicalTree, RecipeSession, type RecipeFrame } from './recipe';
import { CommandRegistry } from './commandRegistry';

function frame(id:string):RecipeFrame {
  return {tab:'tab-'+id,context:id,doc:INITIAL_DOC,layers:[{...createInitialLayers()[0],id}],
    active:id,selected:[id],target:'layer',vector:null,engine:'webgl2',tool:'shape',selection:false,preview:false};
}
test('la receta resuelve IDs nuevos sin filtrar UUID y detiene cambios de requisitos',async () => {
  const r = new RecipeSession();
  r.frame = frame('old-id');
  r.start();
  const params = {context:'old-id',requestId:'private-id',layerId:'old-id'};
  const record = () => r.track('layer.select',params,async () => ({status:'confirmed',requestId:'private-id'}));
  await record();
  await record();
  const recipe = r.stop(false);
  if (!('steps' in recipe)) throw Error();
  assert.equal(recipe.steps.length,1);
  assert.doesNotMatch(JSON.stringify(recipe),/private-id|old-id/);
  r.frame = frame('new-id');
  const registry = new CommandRegistry();
  const calls:unknown[] = [];
  registry.register({id:'layer.select',title:'test',category:'layer',execute:(p:Record<string,unknown>) => {
    calls.push(p.layerId);
    return {status:'confirmed'};
  }});
  assert.equal((await r.play(JSON.parse(JSON.stringify(recipe)),registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'old'},registry)).code,'VERSION');
  assert.equal((await r.play({...recipe,steps:[{...recipe.steps[0],command:'files.copy'}]},registry)).code,'INVALID_RECIPE');
  const legacy = {...recipe,catalogVersion:'6.0'};
  assert.equal((await r.play(legacy,registry)).ok,true);
  for (const command of ['mask.invert','mask.reset','mask.delete','mask.view']) {
    assert.equal((await r.play({...legacy,steps:[{...recipe.steps[0],command}]},registry)).code,'INVALID_RECIPE');
  }
  assert.equal((await r.play({...recipe,catalogVersion:'6.1'},registry)).ok,true);
  for (const command of ['mask.copy','mask.paste','mask.copyTo','mask.requestApply']) {
    assert.equal((await r.play({...recipe,steps:[{...recipe.steps[0],command}]},registry)).code,'INVALID_RECIPE');
  }
  assert.equal((await r.play({...recipe,catalogVersion:'6.2'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.3'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.4'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.5'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.6'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.7'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.8'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.7',steps:[{...recipe.steps[0],command:'effects.action',params:{action:'filter',kind:'median'}}]},registry)).code,'INVALID_RECIPE');
  for (const command of ['editing.document','editing.pixels','editing.layers','editing.options','editing.open','panel.layers','panel.styles','panel.history','panel.gradient','canvas.workspace','smartFilter.remove','smartFilter.clear','smartFilter.copyTo']) {
    assert.equal((await r.play({...recipe,steps:[{...recipe.steps[0],command}]},registry)).code,'INVALID_RECIPE');
  }
  for (const catalogVersion of ['6.0','6.1','6.2']) {
    assert.equal((await r.play({...recipe,catalogVersion,steps:[{...recipe.steps[0],command:'smartFilter.duplicate'}]},registry)).code,'INVALID_RECIPE');
  }
  assert.equal((await r.play({...recipe,catalogVersion:'6.9'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.10'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.11'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.12'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.13'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.14'},registry)).ok,true);
  assert.equal((await r.play({...recipe,catalogVersion:'6.15',steps:[{...recipe.steps[0],command:'effects.action',params:{action:'retouch'}}]},registry)).code,'INVALID_RECIPE');
  assert.equal((await r.play({...recipe,catalogVersion:'6.14',steps:[{...recipe.steps[0],
    command:'effects.action',params:{action:'separateTypography'}}]},registry)).code,'INVALID_RECIPE');
  r.frame.layers[0].locked = true;
  assert.equal((await r.play(recipe,registry)).code,'DEPENDENCY_CHANGED');
  assert.deepEqual(calls,Array(16).fill('new-id'));
  r.frame.layers[0].locked = false;
  const interrupted = await r.play({...recipe,steps:[...recipe.steps,...recipe.steps]},registry,(_,__,index)=>index===0);
  assert.equal(interrupted.code,'CANCELLED');
  assert.equal(interrupted.log.length,1);
  assert.equal(calls.length,17);
});
test('las paradas son locales a la capa y las referencias inexistentes se rechazan',() => {
  const a = frame('a').layers[0];
  a.adjustmentData = {type:'gradient-map',reverse:false,stops:[{id:'1',color:'#ffeedd',position:0}]};
  const {translate} = logicalTree([a,{...a,id:'b'}]);
  assert.deepEqual(translate({stopId:'1'},'a'),{stopId:'L1/S0'});
  assert.deepEqual(translate({stopId:'L1/S0'},'a',true),{stopId:'1'});
  assert.throws(() => translate({stopId:'L1/S0'},'b',true),/MISSING_REFERENCE/);
});
test('la grabación rechaza cambios manuales, archivos y comandos externos', async () => {
  const r = new RecipeSession();
  r.frame = frame('x');
  r.start();
  const never = async () => { throw Error('unexpected'); };
  await assert.rejects(r.track('files.open',{},never),/NOT_RECORDABLE/);
  r.frame.context = 'other';
  await assert.rejects(r.track('layer.rename',{},never),/RECORDING_CHANGED/);
  assert.deepEqual(r.stop(true),{discarded:true});
});
