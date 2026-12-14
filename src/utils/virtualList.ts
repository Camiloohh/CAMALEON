export interface VirtualListRangeInput {
  itemCount: number;
  itemStridePx: number;
  scrollTop: number;
  viewportHeight: number;
  overscan?: number;
}

export interface VirtualListRange {
  startIndex: number;
  endIndex: number;
  offsetTopPx: number;
  totalHeightPx: number;
}

export function computeVirtualListRange({
  itemCount,
  itemStridePx,
  scrollTop,
  viewportHeight,
  overscan = 6,
}: VirtualListRangeInput): VirtualListRange {
  const safeCount = Math.max(0, Math.floor(itemCount));
  const safeStride = Math.max(1, itemStridePx);
  const safeScrollTop = Number.isFinite(scrollTop) ? Math.max(0, scrollTop) : 0;
  const safeViewport =
    Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : safeStride * 12;
  const safeOverscan = Math.max(0, Math.floor(overscan));

  if (safeCount === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      offsetTopPx: 0,
      totalHeightPx: 0,
    };
  }

  const totalHeightPx = safeCount * safeStride;
  const maxScroll = Math.max(0, totalHeightPx - safeViewport);
  const clampedScroll = Math.min(safeScrollTop, maxScroll);

  const visibleStart = Math.floor(clampedScroll / safeStride);
  const visibleEnd = Math.ceil((clampedScroll + safeViewport) / safeStride);

  const startIndex = Math.max(0, visibleStart - safeOverscan);
  const endIndex = Math.min(safeCount, Math.max(startIndex + 1, visibleEnd + safeOverscan));

  return {
    startIndex,
    endIndex,
    offsetTopPx: startIndex * safeStride,
    totalHeightPx,
  };
}
