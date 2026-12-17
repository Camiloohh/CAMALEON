import { KeyboardShortcutsConfig, PenToolType, SelectionToolType, ToolType } from '../types/editor';

export const DEFAULT_KEYBOARD_SHORTCUTS: KeyboardShortcutsConfig = {
  select: 'v',
  directSelect: 'a',
  marquee: 'm',
  magicWand: 'w',
  selectBrush: '1',
  lasso: 'l',
  polyLasso: 'k',
  magneticLasso: 'r',
  aiSelect: 'o',
  brush: 'b',
  eraser: 'e',
  cloneStamp: 's',
  healingBrush: 'j',
  fill: 'g',
  gradient: 'n',
  eyedropper: 'i',
  pen: 'p',
  shape: 'u',
  text: 't',
  crop: 'c',
  hand: 'h',
  rotateView: 'q',
  zoom: 'z',
  brushSizeDecrease: '[',
  brushSizeIncrease: ']',
  brushHardnessDecrease: ',',
  brushHardnessIncrease: '.',
  swapMaskColors: 'x',
  resetMaskColors: 'd',
  mirror: 'y',
  flipViewHorizontal: 'f',
  flipViewVertical: 'f', // with shift
  resetView: '0',
  compositionGuideCycle: 'g', // with ctrl/meta + shift
  selectAll: 'a', // with ctrl/meta
  deselect: 'd', // with ctrl/meta
  invertSelection: 'i', // with ctrl/meta + shift
  undo: 'z', // with ctrl/meta
  redo: 'y', // with ctrl/meta
  save: 's', // with ctrl/meta
  duplicate: 'j', // with ctrl/meta
  mergeLayers: 'e', // with ctrl/meta
  groupLayers: 'g', // with ctrl/meta
  curves: 'm', // with ctrl/meta
  invert: 'i', // with ctrl/meta
  transform: 't', // with ctrl/meta
  snapToggle: ';', // with ctrl/meta
  smartGuides: 'u', // with ctrl/meta
  gridToggle: "'", // with ctrl/meta
};

export const CTRL_SHORTCUT_KEYS: Array<keyof KeyboardShortcutsConfig> = [
  'undo',
  'redo',
  'save',
  'duplicate',
  'mergeLayers',
  'groupLayers',
  'curves',
  'invert',
  'transform',
  'snapToggle',
  'smartGuides',
  'gridToggle',
  'selectAll',
  'deselect',
];

export const CTRL_SHIFT_SHORTCUT_KEYS: Array<keyof KeyboardShortcutsConfig> = [
  'invertSelection',
  'compositionGuideCycle',
];

export const SHIFT_SHORTCUT_KEYS: Array<keyof KeyboardShortcutsConfig> = [
  'flipViewVertical',
];

export const RESERVED_CTRL_SHORTCUTS: Record<string, string> = {
  c: 'Copiar (Ctrl+C)',
  x: 'Cortar (Ctrl+X)',
  v: 'Pegar (Ctrl+V)',
  o: 'Abrir proyecto (Ctrl+O)',
  '=': 'Acercar vista (Ctrl+=)',
  '+': 'Acercar vista (Ctrl++)',
  '-': 'Alejar vista (Ctrl+-)',
  '0': 'Ajustar a pantalla (Ctrl+0)',
};

export const RESERVED_CTRL_SHIFT_SHORTCUTS: Record<string, string> = {
  z: 'Rehacer (Ctrl+Shift+Z)',
  s: 'Guardar como (Ctrl+Shift+S)',
};

const STORAGE_KEY = 'camaleon_keyboard_shortcuts';
const LEGACY_SELECT_BRUSH_FALLBACKS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '\\', '/'];

export function normalizeShortcutKey(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.slice(-1);
}

export function mergeKeyboardShortcuts(
  partial: Partial<Record<keyof KeyboardShortcutsConfig, unknown>> | null | undefined
): KeyboardShortcutsConfig {
  const result: KeyboardShortcutsConfig = { ...DEFAULT_KEYBOARD_SHORTCUTS };
  if (!partial || typeof partial !== 'object') return result;

  (Object.keys(DEFAULT_KEYBOARD_SHORTCUTS) as Array<keyof KeyboardShortcutsConfig>).forEach(key => {
    const candidate = partial[key];
    if (typeof candidate === 'string') {
      const normalized = normalizeShortcutKey(candidate);
      if (normalized) {
        result[key] = normalized;
      }
    }
  });

  // Migrate legacy default collision where both magicWand and selectBrush were 'w'
  if (result.magicWand === 'w' && result.selectBrush === 'w') {
    const usedSingleKeys = new Set<string>();
    (Object.keys(result) as Array<keyof KeyboardShortcutsConfig>).forEach(k => {
      if (
        k === 'selectBrush' ||
        CTRL_SHORTCUT_KEYS.includes(k) ||
        CTRL_SHIFT_SHORTCUT_KEYS.includes(k) ||
        SHIFT_SHORTCUT_KEYS.includes(k)
      ) {
        return;
      }
      usedSingleKeys.add(result[k].toLowerCase());
    });
    const replacement =
      LEGACY_SELECT_BRUSH_FALLBACKS.find(candidate => !usedSingleKeys.has(candidate)) ??
      DEFAULT_KEYBOARD_SHORTCUTS.selectBrush;
    result.selectBrush = replacement;
  }

  return result;
}

export function loadKeyboardShortcuts(): KeyboardShortcutsConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return mergeKeyboardShortcuts(JSON.parse(raw));
    }
  } catch (e) {
    console.error('Error loading shortcuts from localStorage', e);
  }
  return { ...DEFAULT_KEYBOARD_SHORTCUTS };
}

export function saveKeyboardShortcuts(shortcuts: KeyboardShortcutsConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(shortcuts));
  } catch (e) {
    console.error('Error saving shortcuts to localStorage', e);
  }
}

export function isBrushOrEraserTool(tool: ToolType): boolean {
  return tool === 'brush' || tool === 'eraser' || tool === 'clone-stamp' || tool === 'healing-brush';
}

export function isSelectionTool(tool: ToolType): tool is SelectionToolType {
  return (
    tool === 'marquee-rect' ||
    tool === 'marquee-ellipse' ||
    tool === 'magic-wand' ||
    tool === 'select-brush' ||
    tool === 'lasso' ||
    tool === 'poly-lasso' ||
    tool === 'magnetic-lasso' ||
    tool === 'ai-select'
  );
}

export function isPenTool(tool: ToolType): tool is PenToolType {
  return (
    tool === 'pen' ||
    tool === 'pen-freeform' ||
    tool === 'pen-curvature' ||
    tool === 'pen-add-point' ||
    tool === 'pen-delete-point' ||
    tool === 'pen-convert-point'
  );
}

export function isPenDraftingTool(tool: ToolType): boolean {
  return tool === 'pen' || tool === 'pen-freeform' || tool === 'pen-curvature';
}

export function supportsBrushSizeShortcuts(tool: ToolType): boolean {
  return (
    tool === 'brush' ||
    tool === 'eraser' ||
    tool === 'clone-stamp' ||
    tool === 'healing-brush' ||
    tool === 'select-brush'
  );
}

export function adjustBrushSize(currentSize: number, direction: 'increase' | 'decrease'): number {
  const safe = Math.max(1, Math.min(500, Math.round(currentSize)));
  if (direction === 'increase') {
    const step = safe < 10 ? 1 : safe < 50 ? 5 : safe < 150 ? 10 : 25;
    return Math.min(500, safe + step);
  }
  const step = safe <= 10 ? 1 : safe <= 50 ? 5 : safe <= 150 ? 10 : 25;
  return Math.max(1, safe - step);
}

export function adjustBrushHardness(currentHardness: number, direction: 'increase' | 'decrease'): number {
  const safe = Math.max(0, Math.min(100, Math.round(currentHardness)));
  const step = 10;
  return direction === 'increase'
    ? Math.min(100, safe + step)
    : Math.max(0, safe - step);
}
