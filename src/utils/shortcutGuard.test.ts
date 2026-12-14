import test from 'node:test';
import assert from 'node:assert/strict';
import { isFreeTransformTriggerKey, shouldBlockBrowserCtrlShortcut } from './shortcutGuard';

test('shouldBlockBrowserCtrlShortcut intercepts common browser shortcuts while preserving DevTools', () => {
  for (const k of ['t', 's', 'o', 'p', 'f', 'g', 'u', 'd', 'j', '+', '=', '-', '0']) {
    assert.equal(shouldBlockBrowserCtrlShortcut(k, false), true, `Expected Ctrl+${k} to be intercepted`);
  }
  // Numpad/Equal codes
  assert.equal(shouldBlockBrowserCtrlShortcut('+', true, 'Equal'), true);
  assert.equal(shouldBlockBrowserCtrlShortcut('0', false, 'Numpad0'), true);

  // DevTools shortcuts must still work for developers
  assert.equal(shouldBlockBrowserCtrlShortcut('I', true), false);
  assert.equal(shouldBlockBrowserCtrlShortcut('J', true), false);
  assert.equal(shouldBlockBrowserCtrlShortcut('C', true), false);
});

test('isFreeTransformTriggerKey supports both Ctrl+T/Cmd+T and browser-tab-safe Alt+T', () => {
  assert.equal(
    isFreeTransformTriggerKey({ key: 't', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false }, 't'),
    true
  );
  assert.equal(
    isFreeTransformTriggerKey({ key: 'T', ctrlKey: false, metaKey: true, altKey: false, shiftKey: false }, 't'),
    true
  );
  assert.equal(
    isFreeTransformTriggerKey({ key: 't', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false }, 't'),
    true
  );
  // Bare 't' (Text tool) and Shift+T must NOT trigger Free Transform
  assert.equal(
    isFreeTransformTriggerKey({ key: 't', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, 't'),
    false
  );
  assert.equal(
    isFreeTransformTriggerKey({ key: 'T', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true }, 't'),
    false
  );
  // Respects customized shortcut key
  assert.equal(
    isFreeTransformTriggerKey({ key: 'k', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false }, 'k'),
    true
  );
});
