/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendDocumentComment,
  appendVersionSnapshot,
  createDocumentComment,
  createVersionSnapshot,
  normalizeDocumentComments,
  normalizeVersionSnapshots,
  removeDocumentComment,
  removeVersionSnapshot,
  toggleDocumentCommentResolved,
} from './versionSnapshots';

test('version snapshots create, prepend, normalize, and delete cleanly', () => {
  const s1 = createVersionSnapshot({
    name: 'Antes de colorizar',
    note: 'Línea limpia',
    layerCount: 5,
    width: 1920,
    height: 1080,
    historyIndex: 12,
  });
  const list = appendVersionSnapshot([], s1);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, 'Antes de colorizar');
  assert.equal(list[0].historyIndex, 12);

  const normalized = normalizeVersionSnapshots([...list, { bad: true }]);
  assert.equal(normalized.length, 1);
  assert.deepEqual(removeVersionSnapshot(list, s1.id), []);
});

test('document comments validate non-empty text, resolve toggle, and delete cleanly', () => {
  assert.throws(() => createDocumentComment({ text: '   ' }), /vacío/);
  const c1 = createDocumentComment({ author: 'Ana', text: 'Revisar sombra del logo', x: 120, y: 80 });
  const list = appendDocumentComment([], c1);
  assert.equal(list.length, 1);
  assert.equal(list[0].author, 'Ana');
  assert.equal(list[0].resolved, false);

  const toggled = toggleDocumentCommentResolved(list, c1.id);
  assert.equal(toggled[0].resolved, true);

  const normalized = normalizeDocumentComments([...toggled, null]);
  assert.equal(normalized.length, 1);
  assert.deepEqual(removeDocumentComment(toggled, c1.id), []);
});
