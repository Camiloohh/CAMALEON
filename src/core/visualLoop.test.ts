import assert from 'node:assert/strict';
import test from 'node:test';
import { measure, visualPlan } from './visualLoop';

test('la revisión mide transparencia y regiones en píxeles de la vista',()=>{
  const blank={width:4,height:3,rgba:new Uint8ClampedArray(48)};
  const after=structuredClone(blank);
  after.rgba[4*6+3]=255;
  after.rgba[4*11+3]=128;
  assert.deepEqual(measure(after,blank),{transparentPixels:10,
    delta:{changedPixels:2,bounds:{x:2,y:1,width:2,height:2}}});
  assert.deepEqual(measure(blank,blank).delta,{changedPixels:0,bounds:null});
  assert.equal(measure(after,{...blank,width:3,height:4}).delta,null);
  assert.equal(measure(after).delta,null);
});

test('el ciclo solo admite presupuestos acotados, variantes explícitas y descargas finales',()=>{
  const files=['files.png','files.copy','app.openExport'];
  const opt={maxEdits:2,actions:['editing.layers.position']};
  for(const maxEdits of [-1,0,1.2,13,'1',null]) assert.equal(visualPlan({...opt,maxEdits},[],files),undefined);
  for(const actions of [[],['editing.layers'],['history.undo'],['layer.select','layer.select']])
    assert.equal(visualPlan({...opt,actions},[],files),undefined);
  assert.equal(visualPlan(opt,['files.png','layer.opacity'],files),undefined);
  assert.equal(visualPlan(opt,['app.openExport'],files),undefined);
  assert.equal(visualPlan(opt,['files.create','files.copy','files.png'],files)?.start,1);
  assert.equal(visualPlan(opt,[],files)?.phase,'preview');
});
