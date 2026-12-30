import assert from 'node:assert/strict';
import test from 'node:test';
import {agentPng} from './agentPng';

test('el importador limita los datos y las dimensiones antes de decodificar el PNG',()=>{
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const png=bytes.toString('base64');
  assert.equal(agentPng(png).size,bytes.length);
  for(const input of [null,'file:///foo','https://example.org',png.slice(0,16),png+'a'.repeat(700000)])
    assert.throws(()=>agentPng(input),/INVALID_PNG/);
  for(const [x,y] of [[0,1],[1,4097],[2048,2049],[4097,1]]){
    bytes.writeUInt32BE(x,16);
    bytes.writeUInt32BE(y,20);
    assert.throws(()=>agentPng(bytes.toString('base64')),/INVALID_SIZE/);
  }
});
