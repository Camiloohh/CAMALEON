/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface VersionSnapshot {
  id: string;
  name: string;
  note?: string;
  createdAt: string;
  layerCount: number;
  width: number;
  height: number;
  historyIndex?: number;
}

export interface DocumentComment {
  id: string;
  author: string;
  text: string;
  createdAt: string;
  x?: number;
  y?: number;
  resolved?: boolean;
}

export const MAX_VERSION_SNAPSHOTS = 100;
export const MAX_DOCUMENT_COMMENTS = 500;

function createStableId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function createVersionSnapshot(input: {
  name: string;
  note?: string;
  layerCount: number;
  width: number;
  height: number;
  historyIndex?: number;
  now?: Date;
}): VersionSnapshot {
  const cleanName = input.name.trim().slice(0, 120) || 'Snapshot sin título';
  const cleanNote = input.note?.trim().slice(0, 500);
  return {
    id: createStableId('snap'),
    name: cleanName,
    ...(cleanNote ? { note: cleanNote } : {}),
    createdAt: (input.now ?? new Date()).toISOString(),
    layerCount: Math.max(0, Math.round(input.layerCount)),
    width: Math.max(1, Math.round(input.width)),
    height: Math.max(1, Math.round(input.height)),
    ...(typeof input.historyIndex === 'number' && Number.isFinite(input.historyIndex)
      ? { historyIndex: Math.max(0, Math.round(input.historyIndex)) }
      : {}),
  };
}

export function appendVersionSnapshot(
  existing: VersionSnapshot[] | undefined,
  snapshot: VersionSnapshot
): VersionSnapshot[] {
  const next = [snapshot, ...(existing ?? [])];
  return next.slice(0, MAX_VERSION_SNAPSHOTS);
}

export function removeVersionSnapshot(
  existing: VersionSnapshot[] | undefined,
  snapshotId: string
): VersionSnapshot[] {
  return (existing ?? []).filter(s => s.id !== snapshotId);
}

export function createDocumentComment(input: {
  author?: string;
  text: string;
  x?: number;
  y?: number;
  now?: Date;
}): DocumentComment {
  const text = input.text.trim().slice(0, 1000);
  if (!text) {
    throw new Error('El comentario no puede estar vacío.');
  }
  const author = (input.author?.trim() || 'Artista').slice(0, 80);
  return {
    id: createStableId('cmt'),
    author,
    text,
    createdAt: (input.now ?? new Date()).toISOString(),
    ...(typeof input.x === 'number' && Number.isFinite(input.x) ? { x: Math.round(input.x) } : {}),
    ...(typeof input.y === 'number' && Number.isFinite(input.y) ? { y: Math.round(input.y) } : {}),
    resolved: false,
  };
}

export function appendDocumentComment(
  existing: DocumentComment[] | undefined,
  comment: DocumentComment
): DocumentComment[] {
  const next = [comment, ...(existing ?? [])];
  return next.slice(0, MAX_DOCUMENT_COMMENTS);
}

export function removeDocumentComment(
  existing: DocumentComment[] | undefined,
  commentId: string
): DocumentComment[] {
  return (existing ?? []).filter(c => c.id !== commentId);
}

export function toggleDocumentCommentResolved(
  existing: DocumentComment[] | undefined,
  commentId: string
): DocumentComment[] {
  return (existing ?? []).map(c =>
    c.id === commentId ? { ...c, resolved: !c.resolved } : c
  );
}

export function normalizeVersionSnapshots(raw: unknown): VersionSnapshot[] {
  if (!Array.isArray(raw)) return [];
  const out: VersionSnapshot[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || typeof rec.name !== 'string') continue;
    out.push({
      id: rec.id.slice(0, 120),
      name: rec.name.slice(0, 120),
      ...(typeof rec.note === 'string' && rec.note ? { note: rec.note.slice(0, 500) } : {}),
      createdAt:
        typeof rec.createdAt === 'string' ? rec.createdAt : new Date(0).toISOString(),
      layerCount: typeof rec.layerCount === 'number' && Number.isFinite(rec.layerCount) ? Math.max(0, Math.round(rec.layerCount)) : 0,
      width: typeof rec.width === 'number' && Number.isFinite(rec.width) ? Math.max(1, Math.round(rec.width)) : 1,
      height: typeof rec.height === 'number' && Number.isFinite(rec.height) ? Math.max(1, Math.round(rec.height)) : 1,
      ...(typeof rec.historyIndex === 'number' && Number.isFinite(rec.historyIndex)
        ? { historyIndex: Math.max(0, Math.round(rec.historyIndex)) }
        : {}),
    });
    if (out.length >= MAX_VERSION_SNAPSHOTS) break;
  }
  return out;
}

export function normalizeDocumentComments(raw: unknown): DocumentComment[] {
  if (!Array.isArray(raw)) return [];
  const out: DocumentComment[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || typeof rec.text !== 'string') continue;
    out.push({
      id: rec.id.slice(0, 120),
      author: typeof rec.author === 'string' && rec.author.trim() ? rec.author.slice(0, 80) : 'Artista',
      text: rec.text.slice(0, 1000),
      createdAt:
        typeof rec.createdAt === 'string' ? rec.createdAt : new Date(0).toISOString(),
      ...(typeof rec.x === 'number' && Number.isFinite(rec.x) ? { x: Math.round(rec.x) } : {}),
      ...(typeof rec.y === 'number' && Number.isFinite(rec.y) ? { y: Math.round(rec.y) } : {}),
      resolved: Boolean(rec.resolved),
    });
    if (out.length >= MAX_DOCUMENT_COMMENTS) break;
  }
  return out;
}
