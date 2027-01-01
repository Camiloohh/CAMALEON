import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialLayers } from '../constants/initialProject';
import { EditSession, type EditFrame } from './editSession';

function fixture() {
  const session = new EditSession();
  let count = 0;
  const frame: EditFrame = {
    documentId: 'doc', tabId: 'tab', revision: 0, index: 0,
    layers: createInitialLayers(), selected: ['layer_star'], active: 'layer_star',
    vector: null, filter: null, selectionVersion: 0, target: 'layer',
    locked: false, undo: false, redo: false, ready: () => true,
    apply: (_, p) => {
      count++;
      session.update({ ...frame, index: 1, revision: 1,
        layers: frame.layers.map(l => l.id === frame.active ? { ...l, name: String(p.name) } : l) });
    },
  };
  const params = { context: session.update(frame), requestId: crypto.randomUUID(), name: 'confidencial' };
  return { session, params, frame, count: () => count };
}

test('concurrent and completed retries replay one isolated receipt without leaking names', async () => {
  const { session, params, count } = fixture();
  const run = () => session.run('layer.rename', params);
  const first = run();
  assert.equal(session.list().at(-1)?.status, 'pending');
  const second = run();
  assert.throws(() => session.run('layer.rename', { ...params, name: 'otro' }), /REQUEST_CONFLICT/);
  const receipt = await first;
  assert.equal(receipt.status, 'confirmed');
  assert.deepEqual(await second, receipt);
  receipt.status = 'failed';
  assert.equal((await run()).status, 'confirmed');
  assert.equal(count(), 1);
  assert.deepEqual(session.list().map(r => r.status), ['requested', 'pending', 'confirmed']);
  assert.ok(!JSON.stringify(session.list()).includes(params.name));
  assert.equal(session.cancel(params.requestId).cancelled, false);
});

test('editing rechecks the latest frame before dispatch, including selection-only changes', async () => {
  for (const patch of [{ tabId: 'other' }, { documentId: 'other' }, { revision: 1 }, { target: 'mask' },
    { active: 'layer_rect' }, { selected: ['layer_rect'] }, { filter: 'f' }, { vector: 'v' }, { selectionVersion: 2 }]) {
    const { session, params, frame, count } = fixture();
    const pending = session.run('layer.rename', params);
    session.update({ ...frame, ...patch });
    assert.equal((await pending).code, 'STALE_CONTEXT');
    assert.equal(count(), 0);
  }
});

test('cancellation, busy editor, missing history, invalid name, locked group and mask never run a handler', async () => {
  const { session, params, frame, count } = fixture();
  const pending = session.run('layer.rename', params);
  assert.equal((await session.run('layer.group', { ...params, requestId: crypto.randomUUID() })).code, 'BUSY');
  assert.ok(session.cancel(params.requestId).cancelled);
  assert.equal((await pending).status, 'cancelled');
  const args = (patch: Partial<EditFrame>) => ({ context: session.update({ ...frame, ...patch }), requestId: crypto.randomUUID() });
  assert.equal((await session.run('history.undo', args({}))).code, 'NO_UNDO');
  assert.equal((await session.run('history.redo', args({}))).code, 'NO_REDO');
  assert.equal((await session.run('layer.group', args({ locked: true }))).code, 'LOCKED');
  assert.equal((await session.run('layer.rename', { ...args({}), name: '  ' })).code, 'EMPTY_NAME');
  assert.equal((await session.run('layer.duplicate', args({ ready: () => false }))).code, 'BUSY');
  assert.equal((await session.run('layer.duplicate', args({ target: 'mask' }))).code, 'WRONG_TARGET');
  assert.equal(count(), 0);
});

test('renombrar con el nombre actual confirma sin alterar el historial',async()=>{
  const {session,params,frame,count}=fixture();
  const name=frame.layers.find(l=>l.id===frame.active)!.name;
  const result=await session.run('layer.rename',{...params,name:' '+name+' '});
  assert.equal(result.code,'UNCHANGED');
  assert.equal(result.status,'confirmed');
  assert.equal(count(),0);
});
