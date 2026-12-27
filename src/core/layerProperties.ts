import type { Layer } from '../types/editor';

type Update = (id: string, patch: Partial<Layer>, label: string | null) => void;

export function renameLayer(update: Update, id: string, name: string) {
  if (name.trim()) update(id, { name: name.trim() }, 'Renombrar Capa');
}

export const opacityLabel = 'Cambiar Opacidad de Capa';

export function setLayerOpacity(update: Update, id: string, percent: number, preview = false) {
  const opacity = Math.max(0, Math.min(100, percent)) / 100;
  update(id, { opacity }, preview ? null : opacityLabel);
}
