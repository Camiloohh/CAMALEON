import test from 'node:test';
import assert from 'node:assert/strict';
import { cascade } from '../utils/printEffect';
import { retouch,separateTypography } from '../utils/layeredTypography';
import { syncTrailCopies } from '../utils/layeredTrail';
import { printDefaults,validTypography } from './typography';
import { compareFrames } from './visualReference';
import type { Layer } from '../types/editor';

test('el cromo depende de la silueta y conserva la semilla al redibujar',()=>{
  const width=48,height=100;
  function render(length:number){
    const rgba=new Uint8ClampedArray(width*height*4);
    for(let x=10;x<30;x++)rgba[(x+width*7)*4+3]=255;
    cascade(rgba,width,height,{length,seed:11,amount:91});
    return {width,height,rgba};
  }
  const short=render(20),long=render(88);
  assert.deepEqual(long,render(88));
  assert.equal(long.rgba.slice(0,width*7*4).some(Boolean),false);
  assert.equal(long.rgba[(width*19+46)*4+3],0);
  const {metrics}=compareFrames(short,long);
  assert.ok(metrics.changedPixels>200);
  assert.ok(metrics.effects.current.chroma<metrics.effects.target.chroma);
});

test('retocar conserva el vínculo y rechaza cambios cruzados, bloqueo y excesos',()=>{
  const layers=separateTypography([{id:'a',type:'text',name:'Luz',objects:[{type:'text',id:'o',text:'Luz'}]} as Layer],
    'o',300,400,printDefaults);
  const [chrome,master,wear]=layers;
  assert.equal(retouch(chrome,{patina:printDefaults.patina}),undefined);
  assert.equal(retouch({...wear,locked:true},{patina:printDefaults.patina}),undefined);
  for(const length of [0,2001,12.5,NaN])assert.ok(!validTypography({liquid:{...printDefaults.liquid,length}}));
  const settings={liquid:{length:205,amount:73,seed:18}};
  chrome.smartObjectData=retouch(chrome,settings);
  master.objects![0].text='Ola';
  const [copy]=syncTrailCopies(layers,'o');
  const obj=copy.smartObjectData!.originalObjects![0];
  assert.equal(obj.text,'Ola');
  assert.deepEqual(obj.printEffect?.liquid,settings.liquid);
  assert.equal(copy.smartObjectData!.textSourceId,'o');
});
