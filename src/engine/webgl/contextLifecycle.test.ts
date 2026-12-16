import assert from 'node:assert/strict';
import test from 'node:test';
import { ContextLifecycle } from './contextLifecycle';

test('context loss suspends font redraws and restoration keeps a single subscription', () => {
  const canvas = new EventTarget() as HTMLCanvasElement;
  const fonts = new EventTarget();
  const events: string[] = [];
  const context = new ContextLifecycle(canvas, {
    onLoss: () => events.push('lost'),
    onRestore: () => events.push('restored'),
    onFontsReady: () => events.push('fonts'),
    onDispose: () => events.push('disposed'),
  }, fonts);
  for (let i = 0; i < 2; i++) {
    const loss = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(loss);
    assert.ok(loss.defaultPrevented);
    assert.ok(context.isLost);
    fonts.dispatchEvent(new Event('loadingdone'));
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    assert.equal(context.isLost, false);
    fonts.dispatchEvent(new Event('loadingdone'));
  }
  context.dispose();
  context.dispose();
  const detached = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(detached);
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  fonts.dispatchEvent(new Event('loadingdone'));
  assert.equal(detached.defaultPrevented, false);
  assert.deepEqual(events, ['lost', 'restored', 'fonts', 'lost', 'restored', 'fonts', 'disposed']);
});
