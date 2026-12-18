import type { Layer } from '../types/editor';

// Shared by menu availability and keyboard/confirmation handlers.
export function pixelRestriction(type: Layer['type'] | undefined, locked: boolean) {
  if (!type || type === 'empty' || type === 'group' || type === 'adjustment') {
    return 'Elige una capa con contenido.';
  }
  if (locked) return 'Desbloquea la capa o su grupo.';
}
