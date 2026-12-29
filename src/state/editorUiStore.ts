import { useRef, useSyncExternalStore } from 'react';

export interface LiveViewportSnapshot {
  pan: { x: number; y: number };
  zoom: number;
  viewRotation: number;
  viewFlipH: boolean;
  viewFlipV: boolean;
  rotateHudAngle: number | null;
  isGestureActive: boolean;
}

export interface LivePenDraftSnapshot {
  pointCount: number;
  subTool: string;
}

export interface HistogramSnapshot {
  composite: number[];
  red: number[];
  green: number[];
  blue: number[];
  maxCount: number;
}

export interface ExternalZoomCommand {
  fit?: boolean;
  zoom: number;
  seq: number;
}

export interface EditorUiSnapshot {
  viewport: LiveViewportSnapshot;
  settledZoom: number;
  externalZoomCommand: ExternalZoomCommand;
  penDraft: LivePenDraftSnapshot;
  histogram: HistogramSnapshot | null;
  isSliderAdjusting: boolean;
}

const initialViewport: LiveViewportSnapshot = {
  pan: { x: 50, y: 50 },
  zoom: 0.75,
  viewRotation: 0,
  viewFlipH: false,
  viewFlipV: false,
  rotateHudAngle: null,
  isGestureActive: false,
};

const initialPenDraft: LivePenDraftSnapshot = {
  pointCount: 0,
  subTool: 'pen',
};

let currentSnapshot: EditorUiSnapshot = {
  viewport: initialViewport,
  settledZoom: 0.75,
  externalZoomCommand: { zoom: 0.75, seq: 0 },
  penDraft: initialPenDraft,
  histogram: null,
  isSliderAdjusting: false,
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeEditorUi(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getEditorUiSnapshot(): EditorUiSnapshot {
  return currentSnapshot;
}

export function getEditorZoom(): number {
  return currentSnapshot.viewport.zoom;
}

// The canvas owns the measured viewport and the current rotation.
export function requestViewportFit(): void {
  const seq = currentSnapshot.externalZoomCommand.seq + 1;
  currentSnapshot = {
    ...currentSnapshot,
    externalZoomCommand: { zoom: currentSnapshot.viewport.zoom, seq, fit: true },
  };
  emit();
}

export function requestZoomStep(direction:'in'|'out') {
  return requestExternalZoom(prev=>direction==='in'
    ? Math.min(8,Number((prev*1.15).toFixed(2)))
    : Math.max(0.05,Number((prev/1.15).toFixed(2))));
}

export function requestExternalZoom(
  next: number | ((prev: number) => number)
): number {
  const raw = typeof next === 'function' ? next(currentSnapshot.viewport.zoom) : next;
  const clamped = Number.isFinite(raw) ? Math.max(0.05, Math.min(10, raw)) : 0.75;
  const nextSeq = currentSnapshot.externalZoomCommand.seq + 1;
  currentSnapshot = {
    ...currentSnapshot,
    viewport: {
      ...currentSnapshot.viewport,
      zoom: clamped,
    },
    settledZoom: clamped,
    externalZoomCommand: { zoom: clamped, seq: nextSeq },
  };
  emit();
  return clamped;
}

export function publishLiveViewport(next: {
  pan: { x: number; y: number };
  zoom: number;
  viewRotation: number;
  viewFlipH: boolean;
  viewFlipV?: boolean;
  isGestureActive: boolean;
}): void {
  const prev = currentSnapshot.viewport;
  const nextFlipV = Boolean(next.viewFlipV);
  const nextSettledZoom = next.isGestureActive ? currentSnapshot.settledZoom : next.zoom;
  if (
    prev.pan.x === next.pan.x &&
    prev.pan.y === next.pan.y &&
    prev.zoom === next.zoom &&
    prev.viewRotation === next.viewRotation &&
    prev.viewFlipH === next.viewFlipH &&
    prev.viewFlipV === nextFlipV &&
    prev.isGestureActive === next.isGestureActive &&
    currentSnapshot.settledZoom === nextSettledZoom
  ) {
    return;
  }
  currentSnapshot = {
    ...currentSnapshot,
    viewport: {
      pan: { x: next.pan.x, y: next.pan.y },
      zoom: next.zoom,
      viewRotation: next.viewRotation,
      viewFlipH: next.viewFlipH,
      viewFlipV: nextFlipV,
      rotateHudAngle: prev.rotateHudAngle,
      isGestureActive: next.isGestureActive,
    },
    settledZoom: nextSettledZoom,
  };
  emit();
}

export function publishRotateHudAngle(angle: number | null): void {
  const prev = currentSnapshot.viewport;
  if (prev.rotateHudAngle === angle) return;
  currentSnapshot = {
    ...currentSnapshot,
    viewport: {
      ...prev,
      rotateHudAngle: angle,
    },
  };
  emit();
}

export function publishPenDraftState(pointCount: number, subTool: string): void {
  const prev = currentSnapshot.penDraft;
  if (prev.pointCount === pointCount && prev.subTool === subTool) return;
  currentSnapshot = {
    ...currentSnapshot,
    penDraft: { pointCount, subTool },
  };
  emit();
}

export function publishHistogram(histogram: HistogramSnapshot | null): void {
  if (currentSnapshot.histogram === histogram) return;
  currentSnapshot = {
    ...currentSnapshot,
    histogram,
  };
  emit();
}

export function setSliderAdjusting(active: boolean): void {
  if (currentSnapshot.isSliderAdjusting === active) return;
  currentSnapshot = {
    ...currentSnapshot,
    isSliderAdjusting: active,
  };
  emit();
}

export function resetEditorUiStoreForTests(): void {
  currentSnapshot = {
    viewport: {
      pan: { x: 50, y: 50 },
      zoom: 0.75,
      viewRotation: 0,
      viewFlipH: false,
      viewFlipV: false,
      rotateHudAngle: null,
      isGestureActive: false,
    },
    settledZoom: 0.75,
    externalZoomCommand: { zoom: 0.75, seq: 0 },
    penDraft: {
      pointCount: 0,
      subTool: 'pen',
    },
    histogram: null,
    isSliderAdjusting: false,
  };
  emit();
}

export function shallowEqualViewport(a: LiveViewportSnapshot, b: LiveViewportSnapshot): boolean {
  return (
    a.pan.x === b.pan.x &&
    a.pan.y === b.pan.y &&
    a.zoom === b.zoom &&
    a.viewRotation === b.viewRotation &&
    a.viewFlipH === b.viewFlipH &&
    a.viewFlipV === b.viewFlipV &&
    a.rotateHudAngle === b.rotateHudAngle &&
    a.isGestureActive === b.isGestureActive
  );
}

export function useEditorUiSelector<T>(
  selector: (snapshot: EditorUiSnapshot) => T,
  isEqual: (a: T, b: T) => boolean = Object.is
): T {
  const cachedRef = useRef<{ initialized: boolean; value: T }>({
    initialized: false,
    value: undefined as unknown as T,
  });

  const getSelectedSnapshot = () => {
    const nextValue = selector(getEditorUiSnapshot());
    if (cachedRef.current.initialized && isEqual(cachedRef.current.value, nextValue)) {
      return cachedRef.current.value;
    }
    cachedRef.current = { initialized: true, value: nextValue };
    return nextValue;
  };

  return useSyncExternalStore(subscribeEditorUi, getSelectedSnapshot, getSelectedSnapshot);
}
