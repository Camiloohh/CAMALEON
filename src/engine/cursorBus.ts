/**
 * Zero-re-render cursor coordinate pub/sub bus.
 * Decouples high-frequency mousemove updates from React root state so hovering/painting
 * never triggers full-app React re-renders.
 */
export interface CursorPayload {
  docPos: { x: number; y: number } | null;
  screenPos: { x: number; y: number } | null;
}

type CursorListener = (payload: CursorPayload) => void;

const listeners = new Set<CursorListener>();
let latest: CursorPayload = { docPos: null, screenPos: null };

export function emitCursorPosition(payload: CursorPayload): void {
  latest = payload;
  for (const fn of listeners) {
    fn(payload);
  }
}

export function subscribeCursorPosition(fn: CursorListener): () => void {
  listeners.add(fn);
  fn(latest);
  return () => {
    listeners.delete(fn);
  };
}
