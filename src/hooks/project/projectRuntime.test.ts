import assert from 'node:assert/strict';
import test from 'node:test';
import { captureProjectOwner } from './projectRuntime';

test('a pending open or recovery cannot mount on a different tab', async () => {
  let activeTabId = 'a';
  const owner = captureProjectOwner(() => ({ activeTabId, tabs: [] }));
  const canMount = Promise.resolve().then(owner.isCurrent);
  activeTabId = 'b';
  assert.equal(await canMount, false);
  assert.equal(owner.tabId, 'a');
  assert.equal(captureProjectOwner(undefined).isCurrent(), true);
});
