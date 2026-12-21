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
import {
  getLocalizedAdjustmentName,
  getLocalizedBlendModeLabel,
  getLocalizedFilterName,
  getLocalizedGuideOption,
  getLocalizedStarterTemplate,
} from './domainLabels';

test('translations expose complete matching es/en dictionary keys across all sections', () => {
  const esSections = Object.keys(TRANSLATIONS.es) as Array<keyof typeof TRANSLATIONS.es>;
  const enSections = Object.keys(TRANSLATIONS.en) as Array<keyof typeof TRANSLATIONS.en>;
  assert.deepEqual(esSections, enSections);

  for (const section of esSections) {
    assert.deepEqual(
      Object.keys(TRANSLATIONS.es[section]),
      Object.keys(TRANSLATIONS.en[section]),
      `Mismatch in section ${section}`
    );
  }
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
  assert.equal(getTranslations('en').sidebar.layers, 'Layers');
  assert.equal(getTranslations('en').tabs.untitled, 'Untitled');
});

test('domainLabels translate adjustments, filters, blend modes, guides, and templates', () => {
  assert.equal(getLocalizedAdjustmentName('brightness-contrast', 'en'), 'Brightness / Contrast');
  assert.equal(getLocalizedAdjustmentName('brightness-contrast', 'es'), 'Brillo / Contraste');
  assert.equal(getLocalizedFilterName('gaussian-blur', 'Desenfoque gaussiano', 'en'), 'Gaussian Blur');
  assert.equal(getLocalizedFilterName('liquify', 'Licuar', 'en'), 'Liquify');
  assert.equal(getLocalizedBlendModeLabel('multiply', 'Multiplicar', 'en'), 'Multiply');
  assert.equal(
    getLocalizedGuideOption('thirds', { label: 'Ley de tercios', shortLabel: 'Tercios', description: '' }, 'en').shortLabel,
    'Thirds'
  );
  assert.equal(
    getLocalizedStarterTemplate({ id: 'pbr-material-1k', name: 'Material PBR 1K', subtitle: '' }, 'en').name,
    'PBR Material 1K'
  );
});
