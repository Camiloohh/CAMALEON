/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RECENT_COLORS,
  loadRecentColors,
  MAX_RECENT_COLORS,
  RECENT_COLORS_STORAGE_KEY,
  recordRecentColorToStorage,
  subscribeRecentColors,
} from './recentColors';

function withMockLocalStorage(fn: (store: Map<string, string>) => void): void {
  const store = new Map<string, string>();
  const orig = (globalThis as { localStorage?: Storage }).localStorage;
  const mockStorage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockStorage,
  });
  try {
    fn(store);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: orig,
    });
  }
}

test('recentColors normalizes, deduplicates, caps at MAX_RECENT_COLORS, and notifies subscribers', () => {
  withMockLocalStorage(store => {
    assert.deepEqual(loadRecentColors(), [...DEFAULT_RECENT_COLORS]);

    const seenEvents: string[][] = [];
    const unsubscribe = subscribeRecentColors(colors => {
      seenEvents.push(colors);
    });

    try {
      // Shorthand hex normalizes to 6-digit lowercase
      const afterShort = recordRecentColorToStorage('#F0A');
      assert.equal(afterShort[0], '#ff00aa');
      assert.equal(seenEvents.length, 1);

      // Re-recording the current head is a no-op
      const afterSame = recordRecentColorToStorage('#FF00AA');
      assert.equal(afterSame[0], '#ff00aa');
      assert.equal(seenEvents.length, 1);

      // Fill beyond MAX_RECENT_COLORS
      for (let i = 0; i < MAX_RECENT_COLORS + 4; i++) {
        const hex = `#${i.toString(16).padStart(2, '0')}1122`;
        recordRecentColorToStorage(hex);
      }

      const loaded = loadRecentColors();
      assert.equal(loaded.length, MAX_RECENT_COLORS);
      assert.equal(loaded[0], `#${(MAX_RECENT_COLORS + 3).toString(16).padStart(2, '0')}1122`);

      // Invalid hex does not overwrite or notify
      const prevLen = seenEvents.length;
      const unchanged = recordRecentColorToStorage('not-a-color');
      assert.deepEqual(unchanged, loaded);
      assert.equal(seenEvents.length, prevLen);

      // Persisted cleanly in storage
      const raw = store.get(RECENT_COLORS_STORAGE_KEY);
      assert.ok(raw);
      assert.deepEqual(JSON.parse(raw), loaded);
    } finally {
      unsubscribe();
    }
  });
});
