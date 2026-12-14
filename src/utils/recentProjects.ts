import { DocumentSettings } from '../types/editor';

export type RecentProjectSource = 'file' | 'psd' | 'autosave' | 'new';

export interface RecentProjectEntry {
  id: string;
  docId?: string;
  name: string;
  width: number;
  height: number;
  dpi: number;
  colorSpace: string;
  updatedAt: number;
  source: RecentProjectSource;
  sessionId?: string;
  thumbnailDataUrl?: string;
}

export const RECENT_PROJECTS_STORAGE_KEY = 'camaleon_recent_projects_v1';
export const MAX_RECENT_PROJECTS = 12;

export function upsertRecentProjectList(
  list: RecentProjectEntry[],
  entry: RecentProjectEntry,
  maxItems: number = MAX_RECENT_PROJECTS
): RecentProjectEntry[] {
  const cleanName = (entry.name || 'Proyecto').trim();
  const normalized: RecentProjectEntry = {
    ...entry,
    name: cleanName,
  };
  const filtered = list.filter(item => {
    if (item.id === normalized.id) return false;
    // Distinct document IDs represent separate documents even if they share a default name, size, or tab session
    if (normalized.docId && item.docId && normalized.docId !== item.docId) {
      return true;
    }
    if (normalized.docId && item.docId === normalized.docId && item.source === normalized.source) {
      return false;
    }
    if (normalized.sessionId && item.sessionId === normalized.sessionId) {
      return false;
    }
    return true;
  });
  return [normalized, ...filtered].slice(0, Math.max(1, maxItems));
}

export function loadRecentProjects(): RecentProjectEntry[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is RecentProjectEntry =>
          Boolean(x && typeof x === 'object' && typeof x.id === 'string' && typeof x.name === 'string')
      )
      .slice(0, MAX_RECENT_PROJECTS);
  } catch {
    return [];
  }
}

export function saveRecentProjects(entries: RecentProjectEntry[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      RECENT_PROJECTS_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_RECENT_PROJECTS))
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function recordRecentProject(
  doc: DocumentSettings,
  options: {
    source: RecentProjectSource;
    sessionId?: string;
    thumbnailDataUrl?: string;
  }
): RecentProjectEntry[] {
  const docId = typeof doc.id === 'string' && doc.id.trim().length > 0 ? doc.id.trim() : undefined;
  const fallbackUnique = `${doc.name || 'proyecto'}_${doc.width}x${doc.height}_${Date.now()}`;
  const entryId =
    options.source === 'autosave' && options.sessionId
      ? `${options.sessionId}_${docId || 'doc'}`
      : `${options.source}_${docId || options.sessionId || fallbackUnique}`;
  const entry: RecentProjectEntry = {
    id: entryId,
    docId,
    name: doc.name || 'Proyecto sin título',
    width: Math.max(1, Math.round(doc.width)),
    height: Math.max(1, Math.round(doc.height)),
    dpi: doc.dpi || 72,
    colorSpace: String(doc.workingProfile || doc.colorSpace || 'srgb'),
    updatedAt: Date.now(),
    source: options.source,
    sessionId: options.sessionId,
    thumbnailDataUrl: options.thumbnailDataUrl,
  };
  const next = upsertRecentProjectList(loadRecentProjects(), entry);
  saveRecentProjects(next);
  return next;
}

export function removeRecentProjectById(id: string): RecentProjectEntry[] {
  const next = loadRecentProjects().filter(item => item.id !== id && item.sessionId !== id);
  saveRecentProjects(next);
  return next;
}

export function clearRecentProjectsList(): RecentProjectEntry[] {
  saveRecentProjects([]);
  return [];
}
