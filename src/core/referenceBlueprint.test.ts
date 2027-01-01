import assert from 'node:assert/strict';
import test from 'node:test';
import { blueprint } from './referenceBlueprint';

function sample(){
  const width=80,height=60,rgba=new Uint8ClampedArray(width*height*4);
  for(let y=10;y<35;y++) for(let x=5;x<30;x++) rgba.set([255,100,0,255],4*(y*width+x));
  return {width,height,rgba};
}
const text={kind:'text',x:0,y:0,width:40,height:40,name:'Texto',text:'A',fill:'#ffffff'};
test('la propuesta aísla regiones, excluye texto y evita el aplanado',()=>{
  const plain=blueprint(sample(),{});
  assert.equal(plain.background,'transparent');
  assert.deepEqual(plain.elements,[{name:'Rectángulo 1',x:5,y:10,width:25,height:25,kind:'rect',fill:'#FF6400'}]);
  assert.deepEqual(plain.plan,['files.create','canvas.configure','canvas.gesture','layer.rename']);
  const labels=blueprint(sample(),{elements:[text,{...text,name:'Otro'}]});
  assert.equal(labels.elements.length,2);
  assert.equal(labels.steps[4].args.action,'newLayer');
  assert.equal(labels.steps.some(s=>s.command==='files.importPng'),false);
});
test('la propuesta limita las capas, las coordenadas y los parámetros disponibles',()=>{
  for(const entry of [{command:'history.undo'},{kind:'file'},{fill:'bad'},{width:81},{x:-1},{fontSize:301},{text:''}]){
    assert.throws(()=>blueprint(sample(),{elements:[{...text,...entry}]}),/INVALID_BLUEPRINT/);
  }
  assert.throws(()=>blueprint(sample(),{elements:Array(31).fill(text)}),/INVALID_BLUEPRINT/);
  assert.ok(blueprint(sample(),{elements:Array(30).fill(text)}).steps.length+2<=128);
});
