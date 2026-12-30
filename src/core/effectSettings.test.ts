import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultAdjustmentData, createDefaultFilterData } from '../types/adjustments';
import { liquifyStroke, tuneAdjustment, tuneFilter } from './effectSettings';
import { getEditorCatalog } from './editorCatalog';
import { queryCatalog } from './catalogQuery';

test('consulta compacta de efectos no confunde guías con comandos',()=>{
  const catalog=getEditorCatalog();
  const result=queryCatalog(catalog,'list');
  assert.ok('effects' in result && result.effects?.length===43);
  for (const {id} of result.effects) {
    const item=queryCatalog(catalog,id);
    assert.ok('guide' in item && item.guide?.id===id);
  }
  assert.deepEqual(queryCatalog(catalog,'mcp.session'),{error:'UNKNOWN_EFFECT'});
  assert.equal(queryCatalog(catalog,undefined),catalog);
});

test('editar el filtro respeta los límites del registro sin aceptar campos privados',()=>{
  const motion=createDefaultFilterData('motion-blur');
  const next=tuneFilter(motion,{distance:180,angle:90,mode:'linear'});
  assert.ok(next?.type==='motion-blur' && next.distance===180 && next.angle===90);
  for (const patch of [{distance:Infinity},{distance:-1},{mode:'unknown'},{type:'median'},{version:2},
    {sourceLayerId:'l1'},JSON.parse('{"__proto__":null}')]) assert.equal(tuneFilter(motion,patch),null);
  const blur=createDefaultFilterData('field-blur');
  const pin={x:0.25,y:0.5,radius:30};
  assert.ok(tuneFilter(blur,{pins:[pin]}));
  assert.equal(tuneFilter(blur,{pins:Array(17).fill(pin)}),null);
  assert.equal(tuneFilter(createDefaultFilterData('glass'),{texture:'file'}),null);
  assert.equal(tuneFilter(createDefaultFilterData('normal-map'),{sourceLayerId:'other'}),null);
  assert.ok(tuneFilter(createDefaultFilterData('bloom'),{tintColor:'#AABBCC'}));
});

test('ajustes parciales y paradas conservan el original y validan la geometría',()=>{
  const levels=createDefaultAdjustmentData('levels');
  assert.equal(tuneAdjustment(levels,{inBlack:200,inWhite:10}),null);
  assert.ok(tuneAdjustment(levels,{gamma:0.9}));
  const map=createDefaultAdjustmentData('gradient-map');
  const stops=[{position:0,color:'#ffffff'},{position:80,color:'#000000'},{position:100,color:'#ffff00'}];
  const next=tuneAdjustment(map,{stops});
  assert.ok(map.type==='gradient-map' && next?.type==='gradient-map');
  assert.equal(map.stops.length,2);
  assert.equal(next.stops.length,3);
  assert.equal(next.stops[0].id,map.stops[0].id);
  assert.equal(tuneAdjustment(map,{stops:stops.reverse()}),null);
  assert.equal(tuneAdjustment(map,{stops:[stops[0]]}),null);
  assert.equal(tuneAdjustment(createDefaultAdjustmentData('curves'),{rgb:[{x:2,y:3},{x:2,y:4}]}),null);
  const hue=createDefaultAdjustmentData('hue-saturation');
  const changed=tuneAdjustment(hue,{ranges:{reds:{hue:24}}});
  assert.ok(changed?.type==='hue-saturation' && changed.ranges.reds.hue===24 && changed.ranges.reds.lightness===0);
  assert.equal(tuneAdjustment(hue,{ranges:{reds:{saturation:101}}}),null);
  assert.equal(tuneAdjustment(createDefaultAdjustmentData('color-balance'),{shadows:{red:3}}),null);
});

test('Licuar limita puntos y pincel antes de abrir el espacio de trabajo',()=>{
  const p={x:5,y:8};
  assert.ok(liquifyStroke([p],{tool:'bloat'},10,10));
  assert.equal(liquifyStroke([p],undefined,10,10),null);
  assert.equal(liquifyStroke([p,{x:11,y:8}],undefined,10,10),null);
  assert.equal(liquifyStroke([p],{tool:'bloat',brushSize:401},10,10),null);
  assert.equal(liquifyStroke(Array(129).fill(p),{},10,10),null);
});
