/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const RECENT_COLORS_STORAGE_KEY = 'camaleon_recent_colors';
export const MAX_RECENT_COLORS = 12;
export const DEFAULT_RECENT_COLORS: readonly string[] = [
  '#90de4d',
  '#ffffff',
  '#000000',
  '#3b82f6',
  '#ef4444',
  '#f59e0b',
];

type RecentColorsListener = (colors: string[]) => void;
const listeners = new Set<RecentColorsListener>();

function normalizeHexColor(hex: string): string | null {
  const trimmed = (hex || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

export function loadRecentColors(): string[] {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(RECENT_COLORS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed
            .filter((item): item is string => typeof item === 'string')
            .slice(0, MAX_RECENT_COLORS);
          if (valid.length > 0) return valid;
        }
      }
    }
  } catch {
    // Ignore storage read errors in restricted environments
  }
  return [...DEFAULT_RECENT_COLORS];
}

export function recordRecentColorToStorage(hex: string): string[] {
  const normalized = normalizeHexColor(hex);
  const current = loadRecentColors();
  if (!normalized) return current;
  if (current[0]?.toLowerCase() === normalized) {
    return current;
  }
  const filtered = current.filter(c => c.toLowerCase() !== normalized);
  const updated = [normalized, ...filtered].slice(0, MAX_RECENT_COLORS);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(RECENT_COLORS_STORAGE_KEY, JSON.stringify(updated));
    }
  } catch {
    // Ignore quota/storage errors
  }
  for (const listener of listeners) {
    listener(updated);
  }
  return updated;
}

export function subscribeRecentColors(listener: RecentColorsListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
