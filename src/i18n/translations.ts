/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type AppLocale = 'es' | 'en';

export const LOCALE_STORAGE_KEY = 'camaleon_locale_v1';

export interface TranslationDictionary {
  nav: {
    home: string;
    file: string;
    edit: string;
    image: string;
    layer: string;
    select: string;
    filter: string;
    view: string;
    window: string;
    settings: string;
    mirror: string;
    donate: string;
    export: string;
    macrosAndBatch: string;
    pbr3dPreview: string;
  };
  history: {
    title: string;
    stepsTab: string;
    versionsTab: string;
    commentsTab: string;
    saveSnapshot: string;
    snapshotPlaceholder: string;
    addComment: string;
    commentPlaceholder: string;
    emptySnapshots: string;
    emptyComments: string;
    hint: string;
  };
  settings: {
    languageTitle: string;
    languageDesc: string;
    spanish: string;
    english: string;
  };
}

export const TRANSLATIONS: Record<AppLocale, TranslationDictionary> = {
  es: {
    nav: {
      home: 'Inicio',
      file: 'Archivo',
      edit: 'Edición',
      image: 'Imagen',
      layer: 'Capa',
      select: 'Seleccionar',
      filter: 'Filtro',
      view: 'Vista',
      window: 'Ventana',
      settings: 'Configuración',
      mirror: 'Espejo',
      donate: 'Donar',
      export: 'Exportar',
      macrosAndBatch: 'Macros y lotes...',
      pbr3dPreview: 'Vista previa 3D PBR...',
    },
    history: {
      title: 'Historial de Operaciones',
      stepsTab: 'Pasos',
      versionsTab: 'Versiones',
      commentsTab: 'Notas',
      saveSnapshot: 'Guardar versión',
      snapshotPlaceholder: 'Ej. Antes de colorizar...',
      addComment: 'Añadir',
      commentPlaceholder: 'Escribe una nota del proyecto...',
      emptySnapshots: 'Aún no hay versiones nombradas en este .cami.',
      emptyComments: 'Sin comentarios en este documento.',
      hint: 'Haz clic en cualquier acción anterior para revertir o avanzar el estado del documento.',
    },
    settings: {
      languageTitle: 'Idioma de la interfaz',
      languageDesc: 'Cambia el idioma de los menús y paneles principales de Camaleon.',
      spanish: 'Español',
      english: 'English',
    },
  },
  en: {
    nav: {
      home: 'Home',
      file: 'File',
      edit: 'Edit',
      image: 'Image',
      layer: 'Layer',
      select: 'Select',
      filter: 'Filter',
      view: 'View',
      window: 'Window',
      settings: 'Settings',
      mirror: 'Mirror',
      donate: 'Donate',
      export: 'Export',
      macrosAndBatch: 'Macros & Batch...',
      pbr3dPreview: '3D PBR Preview...',
    },
    history: {
      title: 'Operation History',
      stepsTab: 'Steps',
      versionsTab: 'Versions',
      commentsTab: 'Notes',
      saveSnapshot: 'Save snapshot',
      snapshotPlaceholder: 'e.g. Before color grading...',
      addComment: 'Add',
      commentPlaceholder: 'Write a project note...',
      emptySnapshots: 'No named snapshots saved in this .cami yet.',
      emptyComments: 'No comments on this document yet.',
      hint: 'Click any previous action to jump backward or forward in document history.',
    },
    settings: {
      languageTitle: 'Interface language',
      languageDesc: 'Switch the language of Camaleon menus and core panels.',
      spanish: 'Español',
      english: 'English',
    },
  },
};

export function normalizeLocale(raw: unknown): AppLocale {
  return raw === 'en' ? 'en' : 'es';
}

export function getTranslations(locale: AppLocale): TranslationDictionary {
  return TRANSLATIONS[locale] ?? TRANSLATIONS.es;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function loadStoredLocale(
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): AppLocale {
  if (!storage) return 'es';
  try {
    return normalizeLocale(storage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return 'es';
  }
}

export function saveStoredLocale(
  locale: AppLocale,
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): void {
  if (!storage) return;
  try {
    storage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore quota errors
  }
}
