export interface FolderColorPreset {
  id: string;
  label: string;
  hex: string;
}

export const DEFAULT_FOLDER_COLOR = '#fbbf24';

export const FOLDER_COLOR_PRESETS: FolderColorPreset[] = [
  { id: 'amber', label: 'Ámbar (Predeterminado)', hex: '#fbbf24' },
  { id: 'red', label: 'Rojo', hex: '#ef4444' },
  { id: 'orange', label: 'Naranja', hex: '#f97316' },
  { id: 'yellow', label: 'Amarillo', hex: '#eab308' },
  { id: 'lime', label: 'Lima Camaleon', hex: '#90de4d' },
  { id: 'green', label: 'Verde', hex: '#22c55e' },
  { id: 'cyan', label: 'Cian', hex: '#06b6d4' },
  { id: 'blue', label: 'Azul', hex: '#3b82f6' },
  { id: 'violet', label: 'Violeta', hex: '#8b5cf6' },
  { id: 'pink', label: 'Rosa', hex: '#ec4899' },
  { id: 'gray', label: 'Gris', hex: '#a1a1aa' },
];

export function normalizeFolderColor(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return undefined;
}
