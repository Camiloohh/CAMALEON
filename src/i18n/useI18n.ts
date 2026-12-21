/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import {
  LOCALE_STORAGE_KEY,
  type AppLocale,
  type TranslationDictionary,
  getTranslations,
  loadStoredLocale,
  normalizeLocale,
  saveStoredLocale,
} from './translations';

import { pageMetadata, pages } from './site';

const LOCALE_EVENT = 'camaleon-locale-change';

export function getCurrentLocale(): AppLocale {
  if (typeof location !== 'undefined' && ['/en', '/en/', '/en/index.html'].includes(location.pathname))
    return 'en';
  return loadStoredLocale();
}

function syncPage(locale: AppLocale) {
  if (typeof document === 'undefined' || document.documentElement.lang === locale) return;
  document.documentElement.lang = locale;
  // Switch in place to preserve open documents and pending edits.
  if (['/', '/index.html', '/en', '/en/', '/en/index.html'].includes(location.pathname)) {
    history.replaceState(history.state, '', pages[locale].path + location.search + location.hash);
  }
  const meta = pageMetadata(locale);
  document.title = meta.title;
  document.querySelector('link[rel="canonical"]')?.setAttribute('href', meta.url);
  for (const [name, value] of Object.entries(meta.names)) {
    document.querySelector(`meta[name="${name}"]`)?.setAttribute('content', value);
  }
  for (const [property, value] of Object.entries(meta.properties)) {
    document.querySelector(`meta[property="${property}"]`)?.setAttribute('content', value);
  }
  const schema = document.getElementById('site-schema');
  if (schema) schema.textContent = JSON.stringify(meta.graph);
}

export function setGlobalLocale(next: AppLocale): void {
  saveStoredLocale(next);
  syncPage(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AppLocale>(LOCALE_EVENT, { detail: next }));
  }
}

export function useI18n(): {
  locale: AppLocale;
  t: TranslationDictionary;
  tr: (es: string, en: string) => string;
  setLocale: (next: AppLocale) => void;
} {
  const [locale, setLocaleState] = useState<AppLocale>(getCurrentLocale);

  useEffect(() => {
    syncPage(locale);
  }, [locale]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handler = (ev: Event) => {
      const custom = ev as CustomEvent<AppLocale>;
      setLocaleState(normalizeLocale(custom.detail));
    };
    const storageHandler = (ev: StorageEvent) => {
      if (ev.key === LOCALE_STORAGE_KEY) {
        setLocaleState(normalizeLocale(ev.newValue));
      }
    };
    window.addEventListener(LOCALE_EVENT, handler);
    window.addEventListener('storage', storageHandler);
    return () => {
      window.removeEventListener(LOCALE_EVENT, handler);
      window.removeEventListener('storage', storageHandler);
    };
  }, []);

  const setLocale = useCallback((next: AppLocale) => {
    setGlobalLocale(next);
    setLocaleState(next);
  }, []);

  const tr = useCallback((es: string, en: string) => (locale === 'en' ? en : es), [locale]);

  return { locale, t: getTranslations(locale), tr, setLocale };
}
