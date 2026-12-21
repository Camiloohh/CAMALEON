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
    projectNameAria: string;
    renameProjectTitle: string;
    localFileLinked: string;
    directDiskSave: string;
    unsavedChanges: string;
    donateTitle: string;
    donateAria: string;
  };
  tabs: {
    untitled: string;
    saving: string;
    savingFile: string;
    unsaved: string;
    closeTab: string;
    newTab: string;
    newTabTitle: string;
  };
  sidebar: {
    properties: string;
    color: string;
    brushes: string;
    history: string;
    layers: string;
    bottomPanel: string;
    expandSidebar: string;
    collapseSidebar: string;
    openLayers: string;
    splitterTitle: string;
    splitterAria: string;
    loadingColor: string;
    loadingBrushes: string;
    loadingHistory: string;
  };
  history: {
    title: string;
    tabsAria: string;
    stepsTab: string;
    versionsTab: string;
    commentsTab: string;
    maxLabel: string;
    versionPrefix: string;
    layersLabel: string;
    saveSnapshot: string;
    snapshotPlaceholder: string;
    addComment: string;
    commentPlaceholder: string;
    emptySnapshots: string;
    emptyComments: string;
    hint: string;
    deleteVersionAria: string;
    reopenCommentAria: string;
    resolveCommentAria: string;
    deleteCommentAria: string;
  };
  settings: {
    languageTitle: string;
    languageDesc: string;
    spanish: string;
    english: string;
    title: string;
    subtitle: string;
    dragHint: string;
    tabGeneral: string;
    tabTheme: string;
    tabShortcuts: string;
    reset: string;
    cancel: string;
    saveChanges: string;
  };
  common: {
    close: string;
    cancel: string;
    save: string;
    apply: string;
    reset: string;
    delete: string;
    duplicate: string;
    add: string;
    edit: string;
    search: string;
    clear: string;
    loading: string;
    enabled: string;
    disabled: string;
    none: string;
    auto: string;
    yes: string;
    no: string;
    ok: string;
    open: string;
    export: string;
    import: string;
    download: string;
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
      projectNameAria: 'Nombre del proyecto',
      renameProjectTitle: 'Haz clic para renombrar el proyecto',
      localFileLinked: 'Archivo local vinculado',
      directDiskSave: 'Guardado directo en disco',
      unsavedChanges: 'Cambios sin guardar',
      donateTitle: 'Apoyar a Camaleon Studio en Ko-fi',
      donateAria: 'Donar en Ko-fi',
    },
    tabs: {
      untitled: 'Sin título',
      saving: 'Guardando',
      savingFile: 'Guardando archivo .cami',
      unsaved: 'Cambios sin guardar',
      closeTab: 'Cerrar pestaña',
      newTab: 'Abrir nuevo documento en pestaña nueva',
      newTabTitle: 'Abrir nuevo documento en pestaña nueva (Ctrl+N)',
    },
    sidebar: {
      properties: 'Propiedades',
      color: 'Color',
      brushes: 'Pinceles',
      history: 'Historial',
      layers: 'Capas',
      bottomPanel: 'Panel Inferior',
      expandSidebar: 'Expandir panel lateral',
      collapseSidebar: 'Contraer panel lateral',
      openLayers: 'Abrir panel de capas',
      splitterTitle: 'Arrastra hacia arriba o abajo para ajustar el tamaño de los paneles',
      splitterAria: 'Separador de paneles',
      loadingColor: 'Cargando panel de color...',
      loadingBrushes: 'Cargando pinceles...',
      loadingHistory: 'Cargando historial...',
    },
    history: {
      title: 'Historial de Operaciones',
      tabsAria: 'Historial y versiones',
      stepsTab: 'Pasos',
      versionsTab: 'Versiones',
      commentsTab: 'Notas',
      maxLabel: 'máx.',
      versionPrefix: 'Versión',
      layersLabel: 'capas',
      saveSnapshot: 'Guardar versión',
      snapshotPlaceholder: 'Ej. Antes de colorizar...',
      addComment: 'Añadir',
      commentPlaceholder: 'Escribe una nota del proyecto...',
      emptySnapshots: 'Aún no hay versiones nombradas en este .cami.',
      emptyComments: 'Sin comentarios en este documento.',
      hint: 'Haz clic en cualquier acción anterior para revertir o avanzar el estado del documento.',
      deleteVersionAria: 'Eliminar versión',
      reopenCommentAria: 'Reabrir comentario',
      resolveCommentAria: 'Marcar como resuelto',
      deleteCommentAria: 'Eliminar comentario',
    },
    settings: {
      languageTitle: 'Idioma de la interfaz',
      languageDesc: 'Cambia el idioma de los menús y paneles principales de Camaleon.',
      spanish: 'Español',
      english: 'English',
      title: 'Configuración del Editor',
      subtitle: 'Preferencias generales, atajos e interfaz personalizable',
      dragHint: 'Arrastrar para mover ventana',
      tabGeneral: 'Preferencias Generales',
      tabTheme: 'Personalización',
      tabShortcuts: 'Atajos de Teclado',
      reset: 'Restablecer',
      cancel: 'Cancelar',
      saveChanges: 'Guardar Cambios',
    },
    common: {
      close: 'Cerrar',
      cancel: 'Cancelar',
      save: 'Guardar',
      apply: 'Aplicar',
      reset: 'Restablecer',
      delete: 'Eliminar',
      duplicate: 'Duplicar',
      add: 'Añadir',
      edit: 'Editar',
      search: 'Buscar',
      clear: 'Limpiar',
      loading: 'Cargando...',
      enabled: 'Activo',
      disabled: 'Desactivado',
      none: 'Ninguno',
      auto: 'Auto',
      yes: 'Sí',
      no: 'No',
      ok: 'Aceptar',
      open: 'Abrir',
      export: 'Exportar',
      import: 'Importar',
      download: 'Descargar',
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
      projectNameAria: 'Project name',
      renameProjectTitle: 'Click to rename project',
      localFileLinked: 'Linked local file',
      directDiskSave: 'Direct save to disk',
      unsavedChanges: 'Unsaved changes',
      donateTitle: 'Support Camaleon Studio on Ko-fi',
      donateAria: 'Donate on Ko-fi',
    },
    tabs: {
      untitled: 'Untitled',
      saving: 'Saving',
      savingFile: 'Saving .cami file',
      unsaved: 'Unsaved changes',
      closeTab: 'Close tab',
      newTab: 'Open new document in new tab',
      newTabTitle: 'Open new document in new tab (Ctrl+N)',
    },
    sidebar: {
      properties: 'Properties',
      color: 'Color',
      brushes: 'Brushes',
      history: 'History',
      layers: 'Layers',
      bottomPanel: 'Bottom Panel',
      expandSidebar: 'Expand side panel',
      collapseSidebar: 'Collapse side panel',
      openLayers: 'Open layers panel',
      splitterTitle: 'Drag up or down to resize panels',
      splitterAria: 'Panel splitter',
      loadingColor: 'Loading color panel...',
      loadingBrushes: 'Loading brushes...',
      loadingHistory: 'Loading history...',
    },
    history: {
      title: 'Operation History',
      tabsAria: 'History and versions',
      stepsTab: 'Steps',
      versionsTab: 'Versions',
      commentsTab: 'Notes',
      maxLabel: 'max',
      versionPrefix: 'Version',
      layersLabel: 'layers',
      saveSnapshot: 'Save snapshot',
      snapshotPlaceholder: 'e.g. Before color grading...',
      addComment: 'Add',
      commentPlaceholder: 'Write a project note...',
      emptySnapshots: 'No named snapshots saved in this .cami yet.',
      emptyComments: 'No comments on this document yet.',
      hint: 'Click any previous action to jump backward or forward in document history.',
      deleteVersionAria: 'Delete snapshot',
      reopenCommentAria: 'Reopen comment',
      resolveCommentAria: 'Mark as resolved',
      deleteCommentAria: 'Delete comment',
    },
    settings: {
      languageTitle: 'Interface language',
      languageDesc: 'Switch the language of Camaleon menus and core panels.',
      spanish: 'Español',
      english: 'English',
      title: 'Editor Settings',
      subtitle: 'General preferences, shortcuts, and customizable theme',
      dragHint: 'Drag to move window',
      tabGeneral: 'General Preferences',
      tabTheme: 'Appearance',
      tabShortcuts: 'Keyboard Shortcuts',
      reset: 'Reset',
      cancel: 'Cancel',
      saveChanges: 'Save Changes',
    },
    common: {
      close: 'Close',
      cancel: 'Cancel',
      save: 'Save',
      apply: 'Apply',
      reset: 'Reset',
      delete: 'Delete',
      duplicate: 'Duplicate',
      add: 'Add',
      edit: 'Edit',
      search: 'Search',
      clear: 'Clear',
      loading: 'Loading...',
      enabled: 'Enabled',
      disabled: 'Disabled',
      none: 'None',
      auto: 'Auto',
      yes: 'Yes',
      no: 'No',
      ok: 'OK',
      open: 'Open',
      export: 'Export',
      import: 'Import',
      download: 'Download',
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
