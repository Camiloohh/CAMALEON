import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_RECENT_PROJECTS,
  RecentProjectEntry,
  upsertRecentProjectList,
} from './recentProjects';

function makeEntry(i: number, overrides: Partial<RecentProjectEntry> = {}): RecentProjectEntry {
  return {
    id: `proj_${i}`,
    name: `Proyecto ${i}`,
    width: 1920,
    height: 1080,
    dpi: 300,
    colorSpace: 'srgb',
    updatedAt: 1000 + i,
    source: 'file',
    ...overrides,
  };
}

test('upsertRecentProjectList places latest item first, deduplicates matching session/name, and bounds length', () => {
  let list: RecentProjectEntry[] = [];
  for (let i = 1; i <= 15; i++) {
    list = upsertRecentProjectList(list, makeEntry(i));
  }
  assert.equal(list.length, MAX_RECENT_PROJECTS);
  assert.equal(list[0].id, 'proj_15');

  // Re-recording an older entry promotes it without duplication
  const promoted = upsertRecentProjectList(
    list,
    makeEntry(10, { updatedAt: 9999 })
  );
  assert.equal(promoted.length, MAX_RECENT_PROJECTS);
  assert.equal(promoted[0].id, 'proj_10');
  assert.equal(promoted.filter(item => item.id === 'proj_10').length, 1);

  // Deduplicates by sessionId when renamed
  const withSession = upsertRecentProjectList(
    promoted,
    makeEntry(99, { id: 'custom_id', name: 'Borrador A', sessionId: 'tab_abc' })
  );
  const renamedSession = upsertRecentProjectList(
    withSession,
    makeEntry(100, { id: 'custom_id_2', name: 'Borrador Renombrado', sessionId: 'tab_abc' })
  );
  assert.equal(renamedSession.filter(item => item.sessionId === 'tab_abc').length, 1);
  assert.equal(renamedSession[0].name, 'Borrador Renombrado');
});

test('upsertRecentProjectList keeps two distinct untitled documents of the same size separate', () => {
  let list: RecentProjectEntry[] = [];
  list = upsertRecentProjectList(list, {
    id: 'new_doc_1',
    docId: 'doc_1',
    name: 'Sin título',
    width: 1920,
    height: 1080,
    dpi: 72,
    colorSpace: 'srgb',
    updatedAt: 1000,
    source: 'new',
    sessionId: 'sess_1::tab_1',
  });
  list = upsertRecentProjectList(list, {
    id: 'new_doc_2',
    docId: 'doc_2',
    name: 'Sin título',
    width: 1920,
    height: 1080,
    dpi: 72,
    colorSpace: 'srgb',
    updatedAt: 2000,
    source: 'new',
    sessionId: 'sess_1::tab_1',
  });

  assert.equal(list.length, 2);
  assert.equal(list[0].docId, 'doc_2');
  assert.equal(list[1].docId, 'doc_1');
});
