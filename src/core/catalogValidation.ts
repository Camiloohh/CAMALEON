import type { getEditorCatalog } from './editorCatalog';
import { FILTER_REGISTRY } from '../filters/registry';
import { PIXEL_ADJUSTMENT_TYPES } from '../types/adjustments';

type Catalog = ReturnType<typeof getEditorCatalog>;

function requireText(value: unknown, where: string) {
  if (typeof value !== 'string' || !value.trim() || /^(todo|tbd|pendiente|\.\.\.)$/i.test(value.trim())) {
    throw new Error('Documentación incompleta en ' + where);
  }
}

export function validateCatalog(catalog: Catalog) {
  const ids = new Set<string>();
  for (const row of [...catalog.commands, ...catalog.ui]) {
    if (!/^[a-z][\w.-]+$/.test(row.id) || ids.has(row.id)) throw new Error('ID inválido o duplicado ' + row.id);
    ids.add(row.id);
    for (const field of ['title', 'requires', 'verify'] as const) requireText(row[field], row.id + '.' + field);
    if ('paramsSchema' in row) {
      requireText(row.description, row.id);
      for (const [key, param] of Object.entries(row.paramsSchema)) {
        requireText(param.description, row.id + '.' + key);
        if (param.required && param.default === undefined && !(key in row.example.params)) {
          throw new Error('Falta ejemplo para ' + row.id + '.' + key);
        }
      }
    } else {
      requireText(row.steps, row.id);
      requireText(row.route, row.id);
      if ('defaults' in row && (!row.defaults || typeof row.defaults !== 'object' ||
          !('type' in row.defaults) || row.id.split('.')[1] !== row.defaults.type)) {
        throw new Error('Valores iniciales inconsistentes en ' + row.id);
      }
    }
  }
  for (const key of Object.keys(FILTER_REGISTRY)) {
    if (!ids.has('filter.' + key)) throw new Error('Filtro sin guía o sin menú ' + key);
  }
  for (const key of PIXEL_ADJUSTMENT_TYPES) {
    if (!ids.has('adjustment.' + key)) throw new Error('Ajuste sin guía ' + key);
  }
  return ids;
}

export type ChangeNote = {
  kind: 'feature' | 'internal';
  files: string[];
  capabilities: string[];
  change: string;
  verification: string;
};

export function validateChanges(files: string[], notes: ChangeNote[], ids: Set<string>) {
  const documented = new Set<string>();
  for (const note of notes) {
    if (!['feature', 'internal'].includes(note.kind) || !Array.isArray(note.files) || !note.files.length ||
        !Array.isArray(note.capabilities) || (note.kind === 'feature' && !note.capabilities.length)) {
      throw new Error('Nota inválida. Indicar kind, files y capabilities.');
    }
    for (const field of ['change', 'verification'] as const) {
      requireText(note[field], field);
      if (note[field].trim().length < 20) throw new Error('Explicar ' + field + ' en la nota.');
    }
    for (const id of note.capabilities) {
      if (!ids.has(id)) throw new Error('Función ausente en el catálogo ' + id);
    }
    for (const file of note.files) documented.add(file);
  }
  const missing = files.filter(file => !documented.has(file));
  if (missing.length) throw new Error('Falta una nota nueva en docs/ia/cambios para ' + missing.join(', '));
}
