import { DocumentSettings } from '../types/editor';

export function sanitizeProjectFileName(name: string): string {
  const cleaned = name.trim().replace(/[\\/:*?"<>|]/g, '_');
  return cleaned || 'proyecto';
}

export function downloadProjectName(name: string): string {
  return name.trim().replace(/\.(cami|camaleon)$/i, '').trim();
}

export interface SaveAsResolution {
  nextDoc: DocumentSettings;
  downloadFileName: string;
}

/**
 * Resolves a "Guardar como" name update synchronously so both the document manifest
 * inside the .cami archive and the browser download filename use the exact new name.
 */
export function resolveSaveAsTarget(
  doc: DocumentSettings,
  rawName: string
): SaveAsResolution | null {
  const trimmed = downloadProjectName(rawName);
  if (!trimmed) return null;
  const nextDoc: DocumentSettings = {
    ...doc,
    name: trimmed,
  };
  return {
    nextDoc,
    downloadFileName: `${sanitizeProjectFileName(trimmed)}.cami`,
  };
}
