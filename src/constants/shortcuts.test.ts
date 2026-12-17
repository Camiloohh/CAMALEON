import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adjustBrushHardness,
  adjustBrushSize,
  CTRL_SHIFT_SHORTCUT_KEYS,
  CTRL_SHORTCUT_KEYS,
  DEFAULT_KEYBOARD_SHORTCUTS,
  isBrushOrEraserTool,
  mergeKeyboardShortcuts,
  normalizeShortcutKey,
  RESERVED_CTRL_SHIFT_SHORTCUTS,
  RESERVED_CTRL_SHORTCUTS,
  SHIFT_SHORTCUT_KEYS,
} from './shortcuts';
import { KeyboardShortcutsConfig } from '../types/editor';

test('DEFAULT_KEYBOARD_SHORTCUTS has no conflicts within Ctrl, Ctrl+Shift, Shift, reserved, or single-key groups', () => {
  const singleKeys = new Map<string, string>();
  const shiftKeys = new Map<string, string>();
  const ctrlKeys = new Map<string, string>();
  const ctrlShiftKeys = new Map<string, string>();

  (Object.keys(DEFAULT_KEYBOARD_SHORTCUTS) as Array<keyof KeyboardShortcutsConfig>).forEach(k => {
    const val = DEFAULT_KEYBOARD_SHORTCUTS[k].toLowerCase();
    assert.ok(val.length === 1, `Shortcut ${k} must be a single character`);
    if (CTRL_SHORTCUT_KEYS.includes(k)) {
      assert.equal(ctrlKeys.has(val), false, `Duplicate Ctrl shortcut '${val}' on ${k} and ${ctrlKeys.get(val)}`);
      assert.equal(
        Boolean(RESERVED_CTRL_SHORTCUTS[val]),
        false,
        `Ctrl shortcut '${val}' on ${k} conflicts with reserved command ${RESERVED_CTRL_SHORTCUTS[val]}`
      );
      ctrlKeys.set(val, k);
    } else if (CTRL_SHIFT_SHORTCUT_KEYS.includes(k)) {
      assert.equal(
        ctrlShiftKeys.has(val),
        false,
        `Duplicate Ctrl+Shift shortcut '${val}' on ${k} and ${ctrlShiftKeys.get(val)}`
      );
      assert.equal(
        Boolean(RESERVED_CTRL_SHIFT_SHORTCUTS[val]),
        false,
        `Ctrl+Shift shortcut '${val}' on ${k} conflicts with reserved command ${RESERVED_CTRL_SHIFT_SHORTCUTS[val]}`
      );
      ctrlShiftKeys.set(val, k);
    } else if (SHIFT_SHORTCUT_KEYS.includes(k)) {
      assert.equal(shiftKeys.has(val), false, `Duplicate Shift shortcut '${val}' on ${k} and ${shiftKeys.get(val)}`);
      shiftKeys.set(val, k);
    } else {
      assert.equal(singleKeys.has(val), false, `Duplicate single shortcut '${val}' on ${k} and ${singleKeys.get(val)}`);
      singleKeys.set(val, k);
    }
  });
  assert.equal(DEFAULT_KEYBOARD_SHORTCUTS.flipViewHorizontal, 'f');
  assert.equal(DEFAULT_KEYBOARD_SHORTCUTS.flipViewVertical, 'f');
});

test('mergeKeyboardShortcuts heals legacy w+w collision between magicWand and selectBrush', () => {
  const healed = mergeKeyboardShortcuts({
    magicWand: 'w',
    selectBrush: 'w',
    brush: 'k',
  });
  assert.equal(healed.magicWand, 'w');
  assert.equal(healed.selectBrush, DEFAULT_KEYBOARD_SHORTCUTS.selectBrush);
  assert.notEqual(healed.magicWand, healed.selectBrush);
  assert.equal(healed.brush, 'k');

  const healedAvoidingCustomOne = mergeKeyboardShortcuts({
    magicWand: 'w',
    selectBrush: 'w',
    lasso: '1',
  });
  assert.equal(healedAvoidingCustomOne.magicWand, 'w');
  assert.equal(healedAvoidingCustomOne.selectBrush, '2');
  assert.equal(healedAvoidingCustomOne.lasso, '1');
});

test('mergeKeyboardShortcuts backfills newly added shortcuts and preserves valid overrides', () => {
  const merged = mergeKeyboardShortcuts({
    brush: 'K',
    brushSizeIncrease: '}',
    emptyTest: '   ',
    mergeLayers: '' as any,
  } as any);

  assert.equal(merged.brush, 'k');
  assert.equal(merged.brushSizeIncrease, '}');
  assert.equal(merged.mergeLayers, DEFAULT_KEYBOARD_SHORTCUTS.mergeLayers);
  assert.equal(merged.brushHardnessIncrease, DEFAULT_KEYBOARD_SHORTCUTS.brushHardnessIncrease);
  assert.equal(merged.swapMaskColors, DEFAULT_KEYBOARD_SHORTCUTS.swapMaskColors);
  assert.equal(merged.rotateView, DEFAULT_KEYBOARD_SHORTCUTS.rotateView);
  assert.equal(merged.flipViewHorizontal, DEFAULT_KEYBOARD_SHORTCUTS.flipViewHorizontal);
  assert.equal(merged.flipViewVertical, DEFAULT_KEYBOARD_SHORTCUTS.flipViewVertical);
  assert.equal(merged.resetView, DEFAULT_KEYBOARD_SHORTCUTS.resetView);
  assert.equal(merged.compositionGuideCycle, DEFAULT_KEYBOARD_SHORTCUTS.compositionGuideCycle);
  assert.equal(merged.aiSelect, DEFAULT_KEYBOARD_SHORTCUTS.aiSelect);
});

test('normalizeShortcutKey extracts lowercase single key without whitespace', () => {
  assert.equal(normalizeShortcutKey(' A '), 'a');
  assert.equal(normalizeShortcutKey('ab['), '[');
  assert.equal(normalizeShortcutKey('   '), '');
});

test('adjustBrushSize steps proportionally and clamps between 1 and 500', () => {
  assert.equal(adjustBrushSize(1, 'decrease'), 1);
  assert.equal(adjustBrushSize(5, 'increase'), 6);
  assert.equal(adjustBrushSize(20, 'increase'), 25);
  assert.equal(adjustBrushSize(20, 'decrease'), 15);
  assert.equal(adjustBrushSize(10, 'decrease'), 9);
  assert.equal(adjustBrushSize(500, 'increase'), 500);
});

test('adjustBrushHardness steps by 10 and clamps between 0 and 100', () => {
  assert.equal(adjustBrushHardness(0, 'decrease'), 0);
  assert.equal(adjustBrushHardness(50, 'increase'), 60);
  assert.equal(adjustBrushHardness(50, 'decrease'), 40);
  assert.equal(adjustBrushHardness(95, 'increase'), 100);
  assert.equal(adjustBrushHardness(5, 'decrease'), 0);
});

test('isBrushOrEraserTool binds size and hardness shortcuts strictly to brush and eraser', () => {
  assert.equal(isBrushOrEraserTool('brush'), true);
  assert.equal(isBrushOrEraserTool('eraser'), true);
  assert.equal(isBrushOrEraserTool('select'), false);
  assert.equal(isBrushOrEraserTool('fill'), false);
  assert.equal(isBrushOrEraserTool('pen'), false);
  assert.equal(isBrushOrEraserTool('text'), false);
});
