import assert from 'node:assert/strict';
import test from 'node:test';
import type { Layer } from '../types/editor';
import { sampleTypography, validTypography } from './typography';
import { separateTypography } from '../utils/layeredTypography';
import { syncTrailCopies } from '../utils/layeredTrail';

test('la separación solo acepta efectos conocidos y parámetros completos',()=>{
  assert.equal(validTypography(sampleTypography),true);
  for(const fx of [null,{},[],{outline:{size:2,color:'red'}},{texture:{amount:101}},
    {shadow:{x:2,y:3,color:'#ffffff'}},{bevel:{size:2,angle:181}},
    {texture:{amount:2,src:'extra'}},JSON.parse('{"__proto__":{}}')]){
    assert.equal(validTypography(fx),false);
  }
});

test('las copias conservan su aspecto y posición al cambiar el texto',()=>{
  const input=[{id:'a',name:'Título',type:'text',x:2,y:3,opacity:1,visible:true,
    objects:[{id:'b',type:'text',text:'UNO',fill:'#ffffff'}]}] as Layer[];
  const separate=(layers:Layer[])=>separateTypography(layers,'b',400,200,sampleTypography);
  const locked=[{...input[0],locked:true}];
  assert.equal(separate(locked),locked);
  const result=separate(input);
  assert.equal(separate(result),result);
  assert.deepEqual(result.map(l=>l.name.split(' ')[0]),['Sombra','Contorno','Título','Bisel','Textura']);
  assert.equal(result[2],input[0]);
  result[2].objects![0].text='DOS';
  const synced=syncTrailCopies(result,'b');
  assert.equal(synced[0].x,10);
  assert.equal(synced[0].y,13);
  assert.equal(synced[0].smartFilters![0].type,'gaussian-blur');
  for(const i of [0,1,3,4]){
    const obj=synced[i].smartObjectData!.originalObjects![0];
    assert.equal(obj.text,'DOS');
    assert.notEqual(obj.fill,'#ffffff');
    assert.equal(synced[i].smartFilters,result[i].smartFilters);
  }
});
