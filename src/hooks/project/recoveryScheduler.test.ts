import assert from 'node:assert/strict';
import test from 'node:test';
import { createRecoveryScheduler } from './recoveryScheduler';

test('continuous edits trigger a deadline, followed by a single trailing save', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const save = t.mock.fn();
  const timer = createRecoveryScheduler(save);
  for (let i = 0; i < 30; i++) {
    timer.schedule();
    t.mock.timers.tick(1000);
    assert.equal(save.mock.callCount(), Math.floor((i + 1) / 15));
  }
  timer.schedule();
  t.mock.timers.tick(4000);
  timer.schedule();
  t.mock.timers.tick(4499);
  assert.equal(save.mock.callCount(), 2);
  t.mock.timers.tick(1);
  assert.equal(save.mock.callCount(), 3);
  t.mock.timers.tick(60000);
  assert.equal(save.mock.callCount(), 3);
});

test('clean state, immediate save or unmount cancels both pending timers', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const save = t.mock.fn();
  const timer = createRecoveryScheduler(save);
  timer.schedule();
  t.mock.timers.tick(3000);
  timer.cancel();
  t.mock.timers.tick(60000);
  assert.equal(save.mock.callCount(), 0);
});
