import test from 'node:test';
import assert from 'node:assert/strict';
import { compareFrames } from './visualReference';

function frame(x:number,size=2) {
  const width=12,height=8;
  const rgba=new Uint8ClampedArray(width*height*4);
  for(let y=2;y<2+size;y++) for(let i=x;i<x+size;i++) rgba.set([255,0,0,255],4*(y*width+i));
  return {width,height,rgba};
}

test('la referencia distingue traslación, escala y coincidencia',()=>{
  const original=frame(2);
  const moved=compareFrames(original,frame(6)).metrics;
  assert.deepEqual(moved.layout.offset,{x:4,y:0});
  assert.equal(moved.changedPixels,8);
  assert.deepEqual(moved.bounds,{x:2,y:2,width:6,height:2});
  assert.deepEqual(moved.meanDeltaRGBA,[0,0,0,0]);
  const scaled=compareFrames(original,frame(2,4)).metrics;
  assert.ok(scaled.layout.target!.spreadX>scaled.layout.current!.spreadX);
  const exact=compareFrames(original,original);
  assert.equal(exact.metrics.rmse,0);
  assert.equal(exact.metrics.bounds,null);
  assert.equal(exact.heat.every((v,i)=>v===(i%4===3?255:0)),true);
});

test('la comparación pondera el color por alfa e ignora RGB invisible',()=>{
  const pixel=(...rgba:number[])=>({width:1,height:1,rgba:new Uint8ClampedArray(rgba)});
  const blank=pixel(0,0,0,0);
  assert.equal(compareFrames(blank,pixel(255,255,255,0)).metrics.rmse,0);
  const {metrics}=compareFrames(blank,pixel(255,255,255,128));
  assert.equal(metrics.rmse,128/255);
  assert.deepEqual(metrics.meanDeltaRGBA,[128,128,128,128]);
  assert.equal(metrics.layout.offset,null);
  assert.throws(()=>compareFrames(blank,frame(1)),/SIZE_MISMATCH/);
});
