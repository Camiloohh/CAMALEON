/**
 * Pure geometry helpers for draggable floating tool/modal windows.
 * Keeps floating panels inside the viewport so their title bar and close button remain reachable.
 */

export interface FloatingOffset {
  x: number;
  y: number;
}

export function clampFloatingOffset(params: {
  x: number;
  y: number;
  dialogWidth: number;
  dialogHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  minVisiblePadding?: number;
}): FloatingOffset {
  const {
    x,
    y,
    dialogWidth,
    dialogHeight,
    viewportWidth,
    viewportHeight,
    minVisiblePadding = 48,
  } = params;

  const halfSlackX = Math.max(0, (viewportWidth - dialogWidth) * 0.5);
  const halfSlackY = Math.max(0, (viewportHeight - dialogHeight) * 0.5);

  // Allow moving horizontally up to keeping at least `minVisiblePadding` inside viewport,
  // while keeping top bar always below y >= 0 (never clipped above top of browser).
  const maxX = Math.max(halfSlackX, viewportWidth * 0.5 + dialogWidth * 0.5 - minVisiblePadding);
  const minX = -maxX;

  const minY = -halfSlackY;
  const maxY = Math.max(
    halfSlackY,
    viewportHeight * 0.5 + dialogHeight * 0.5 - minVisiblePadding
  );

  return {
    x: Math.round(Math.max(minX, Math.min(maxX, x))),
    y: Math.round(Math.max(minY, Math.min(maxY, y))),
  };
}
