const BROWSER_CTRL_INTERCEPT_KEYS = new Set([
  'a',
  't',
  's',
  'o',
  'p',
  'f',
  'g',
  'h',
  'j',
  'k',
  'e',
  'u',
  'd',
  'i',
  'm',
  'y',
  'z',
  ';',
  "'",
  ',',
  '+',
  '=',
  '-',
  '_',
  '0',
]);

/**
 * Returns true for Ctrl/Cmd + key combinations whose default browser action
 * (Save, Print, Find, View Source, Downloads, Bookmark, Page Zoom, New Tab if dispatched)
 * should be prevented while the user works on the Camaleon canvas.
 * Preserves DevTools (Ctrl+Shift+I / J / C) so developer workflows remain intact.
 */
export function shouldBlockBrowserCtrlShortcut(
  key: string,
  shiftKey: boolean,
  code?: string
): boolean {
  const lower = key.toLowerCase();
  if (shiftKey && (lower === 'i' || lower === 'j' || lower === 'c')) {
    return false;
  }
  if (BROWSER_CTRL_INTERCEPT_KEYS.has(lower)) {
    return true;
  }
  if (
    code === 'Equal' ||
    code === 'Minus' ||
    code === 'Digit0' ||
    code === 'NumpadAdd' ||
    code === 'NumpadSubtract' ||
    code === 'Numpad0'
  ) {
    return true;
  }
  return false;
}

/**
 * Checks whether a key event triggers Free Transform.
 * Supports both Ctrl/Cmd + <transformKey> (works in PWA / fullscreen Keyboard Lock / capture)
 * and Alt + <transformKey> as a browser-tab-safe fallback (since normal browser tabs reserve Ctrl+T at OS/UI level).
 */
export function isFreeTransformTriggerKey(
  e: {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  },
  transformShortcutKey: string
): boolean {
  const key = e.key.toLowerCase();
  const target = transformShortcutKey.toLowerCase();
  if (key !== target || e.shiftKey) return false;
  const ctrlOrMeta = e.ctrlKey || e.metaKey;
  if (ctrlOrMeta && !e.altKey) return true;
  if (e.altKey && !ctrlOrMeta) return true;
  return false;
}
