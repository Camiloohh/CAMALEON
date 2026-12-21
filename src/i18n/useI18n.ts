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

const LOCALE_EVENT = 'camaleon-locale-change';

export function getCurrentLocale(): AppLocale {
  return loadStoredLocale();
}

export function setGlobalLocale(next: AppLocale): void {
  saveStoredLocale(next);
  if (typeof document !== 'undefined') {
    document.documentElement.lang = next;
  }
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
  const [locale, setLocaleState] = useState<AppLocale>(() => loadStoredLocale());

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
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

  const tr = useCallback(
    (es: string, en: string) => (locale === 'en' ? en : es),
    [locale]
  );

  return { locale, t: getTranslations(locale), tr, setLocale };
}
