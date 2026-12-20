/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import {
  type AppLocale,
  type TranslationDictionary,
  getTranslations,
  loadStoredLocale,
  saveStoredLocale,
} from './translations';

const LOCALE_EVENT = 'camaleon-locale-change';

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
      setLocaleState(custom.detail === 'en' ? 'en' : 'es');
    };
    window.addEventListener(LOCALE_EVENT, handler);
    return () => window.removeEventListener(LOCALE_EVENT, handler);
  }, []);

  const setLocale = useCallback((next: AppLocale) => {
    setGlobalLocale(next);
    setLocaleState(next);
  }, []);

  return { locale, t: getTranslations(locale), setLocale };
}
