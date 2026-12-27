import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_KEYBOARD_SHORTCUTS } from '../constants/shortcuts';
import { INITIAL_DOC, createInitialLayers } from '../constants/initialProject';
import { getRendererCapabilities } from '../engine/rendererCapabilities';
import { getEditorCatalog } from './editorCatalog';
import { inspectDocument, inspectLayers, restrictions, thumbnailSource } from './documentInspector';
import { inventory } from './uiInventory';
import type { Layer } from '../types/editor';

const actions = inventory({ ...DEFAULT_KEYBOARD_SHORTCUTS, undo: 'u' });
const commands = new Set<string>(getEditorCatalog().commands.map(c => c.id));
const ids = new Set(actions.map(a => a.id));
test('inventory covers each family with unique IDs and current shortcuts', () => {
  assert.equal(ids.size, actions.length);
  for (const prefix of ['menu', 'panel', 'modal', 'context', 'gesture', 'shortcut', 'tool', 'filter', 'adjustment']) {
    assert.ok(actions.some(a => a.id.startsWith(prefix + '.')), prefix);
  }
  const undo = actions.find(a => a.id === 'shortcut.undo');
  assert.ok(undo && 'shortcut' in undo && undo.shortcut === 'Ctrl+u');
  assert.equal(undo.command, 'history.undo');
});
for (const a of actions) test('inventory/' + a.id, () => {
  assert.match(a.id, /^[a-z][\w.-]+$/);
  assert.ok(a.action.trim().length);
  assert.ok(a.test.endsWith('#inventory/' + a.id));
  if (a.command) {
    assert.equal(a.coverage, 'command');
    assert.ok(commands.has(a.command));
  } else assert.equal(a.coverage, 'ui-only');
});

test('read-only tree separates text dependencies, group state, filter and pixel masks', () => {
  const initial = createInitialLayers();
  const master = initial.find(l => l.type === 'text')!;
  const group = { ...initial.find(l => l.type === 'group')!, locked: true, visible: false };
  const source = master.objects![0].id;
  const mask = { id: 'm', imageDataUrl: 'private', surfaceId: 'private-mask', enabled: true, linked: false,
    x: 0, y: 0, width: 4, height: 4, density: 100, feather: 0 };
  const copies: Layer[] = ['outline', 'one', 'two', 'three'].map(id => ({
    ...master, id, parentId: group.id, type: 'smart_object', objects: undefined, mask,
    smartFiltersMask: { ...mask, surfaceId: 'private-filter' },
    smartObjectData: { originalType: 'text', textSourceId: source, originalImageDataUrl: 'private' },
  }));
  const input = [group, ...copies, { ...master, parentId: null }];
  const original = structuredClone(input);
  const tree = inspectLayers(input);
  assert.deepEqual(tree.rootIds, [master.id, group.id]);
  assert.deepEqual(tree.layers.at(-1)?.childIds, ['three', 'two', 'one', 'outline']);
  assert.deepEqual(tree.layers[0].objects[0].dependentLayerIds, tree.layers.at(-1)?.childIds);
  assert.equal(tree.layers[1].effectiveLocked, true);
  assert.equal(tree.layers[1].effectiveVisible, false);
  assert.equal(tree.layers[1].mask?.linked, false);
  const doc = inspectDocument({ ...INITIAL_DOC, workingCustomIccBase64: 'private' },
    { hasSelection: false, surfaceId: 'private', bounds: null, surfaceVersion: 1 });
  assert.equal(doc.pixelSelection.active, false);
  assert.ok(!JSON.stringify({ tree, doc }).includes('private'));
  assert.equal(thumbnailSource(input, 'one', 'mask', undefined).surfaceId, 'private-mask');
  assert.equal(thumbnailSource(input, 'one', 'filter-mask', undefined).surfaceId, 'private-filter');
  assert.equal(thumbnailSource(input, 'one', 'mask', 'two').kind, 'layer');
  assert.throws(() => thumbnailSource(input, 'one', 'mask', 'private-filter'), /fuera/);
  tree.layers[1].mask!.density = 0;
  assert.deepEqual(input, original);
});

test('inspector reports dialog, pending, renderer and history restrictions', () => {
  const flags = { undo: false, redo: false, transform: true, merge: false, copy: true, cut: true, pixels: false };
  const read = (modal: string, pending: string[]) =>
    restrictions(getRendererCapabilities('canvas2d-fallback'), undefined, false, flags, modal, pending);
  assert.ok(read('none', []).addMask);
  assert.ok(read('none', []).deselect);
  assert.ok(read('none', [])['history.undo']);
  assert.equal(read('none', []).transform, null);
  assert.match(read('settings', []).transform!, /settings/);
  assert.match(read('none', ['save']).transform!, /save/);
});
