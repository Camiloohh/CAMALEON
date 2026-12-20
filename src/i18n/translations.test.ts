/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getTranslations,
  loadStoredLocale,
  normalizeLocale,
  saveStoredLocale,
  TRANSLATIONS,
  type StorageLike,
} from './translations';

test('translations expose complete matching es/en dictionary keys', () => {
  assert.deepEqual(Object.keys(TRANSLATIONS.es.nav), Object.keys(TRANSLATIONS.en.nav));
  assert.deepEqual(Object.keys(TRANSLATIONS.es.history), Object.keys(TRANSLATIONS.en.history));
  assert.deepEqual(Object.keys(TRANSLATIONS.es.settings), Object.keys(TRANSLATIONS.en.settings));
});

test('locale defaults to es and persists en cleanly', () => {
  const map = new Map<string, string>();
  const storage: StorageLike = {
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };
  assert.equal(normalizeLocale('fr'), 'es');
  assert.equal(loadStoredLocale(storage), 'es');
  saveStoredLocale('en', storage);
  assert.equal(loadStoredLocale(storage), 'en');
  assert.equal(getTranslations('en').nav.export, 'Export');
  assert.equal(getTranslations('es').nav.export, 'Exportar');
});
