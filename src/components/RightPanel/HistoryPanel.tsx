import React, { useEffect, useMemo, useRef, useState } from 'react';
import { History } from 'lucide-react';
import { computeVirtualListRange } from '../../utils/virtualList';

export interface HistoryEntry {
  id: string;
  name: string;
  timestamp: Date;
}

interface HistoryPanelProps {
  history: HistoryEntry[];
  currentIndex: number;
  onJumpToStep: (index: number) => void;
  maxHistorySteps?: number;
}

const HISTORY_ROW_HEIGHT_PX = 32;
const HISTORY_ROW_GAP_PX = 4;
const HISTORY_ROW_STRIDE_PX = HISTORY_ROW_HEIGHT_PX + HISTORY_ROW_GAP_PX;

export const HistoryPanel: React.FC<HistoryPanelProps> = React.memo(({
  history,
  currentIndex,
  onJumpToStep,
  maxHistorySteps,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(320);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const syncSize = () => {
      setViewportHeight(el.clientHeight || 320);
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Keep active history step visible when jumping or pushing steps
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || currentIndex < 0 || currentIndex >= history.length) return;
    const rowTop = currentIndex * HISTORY_ROW_STRIDE_PX;
    const rowBottom = rowTop + HISTORY_ROW_HEIGHT_PX;
    const viewTop = el.scrollTop;
    const viewBottom = viewTop + el.clientHeight;
    if (rowTop < viewTop) {
      el.scrollTop = rowTop;
      setScrollTop(rowTop);
    } else if (rowBottom > viewBottom && el.clientHeight > 0) {
      const nextTop = Math.max(0, rowBottom - el.clientHeight);
      el.scrollTop = nextTop;
      setScrollTop(nextTop);
    }
  }, [currentIndex, history.length]);

  const range = useMemo(
    () =>
      computeVirtualListRange({
        itemCount: history.length,
        itemStridePx: HISTORY_ROW_STRIDE_PX,
        scrollTop,
        viewportHeight,
        overscan: 6,
      }),
    [history.length, scrollTop, viewportHeight]
  );

  const visibleEntries = useMemo(
    () => history.slice(range.startIndex, range.endIndex),
    [history, range.startIndex, range.endIndex]
  );

  return (
    <div
      data-testid="history-panel"
      className="flex flex-col h-full bg-neutral-900 text-neutral-200 text-xs p-3 space-y-3 overflow-hidden"
    >
      <div className="flex items-center justify-between shrink-0">
        <span className="font-semibold text-neutral-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
          Historial de Operaciones
        </span>
        <span className="text-[11px] text-neutral-400 font-mono bg-neutral-800/80 px-2 py-0.5 rounded border border-neutral-700/60">
          {currentIndex + 1} / {history.length} {maxHistorySteps ? `(máx. ${maxHistorySteps})` : ''}
        </span>
      </div>

      <div
        ref={scrollContainerRef}
        data-testid="history-scroll-container"
        onScroll={e => setScrollTop(e.currentTarget.scrollTop)}
        className="flex-1 overflow-y-auto pr-1"
      >
        <div
          style={{ height: Math.max(0, range.totalHeightPx - HISTORY_ROW_GAP_PX) }}
          className="relative w-full"
        >
          <div
            style={{ transform: `translateY(${range.offsetTopPx}px)` }}
            className="flex flex-col gap-1 will-change-transform"
          >
            {visibleEntries.map((entry, localIdx) => {
              const idx = range.startIndex + localIdx;
              const isActive = idx === currentIndex;
              const isFuture = idx > currentIndex;

              return (
                <button
                  key={entry.id}
                  data-testid={`history-step-${idx}`}
                  onClick={() => onJumpToStep(idx)}
                  style={{ height: HISTORY_ROW_HEIGHT_PX }}
                  className={`w-full flex items-center justify-between px-2.5 rounded-lg text-left transition shrink-0 ${
                    isActive
                      ? 'bg-[var(--camaleon-accent)]/20 border border-[var(--camaleon-accent)]/60 text-white font-medium'
                      : isFuture
                      ? 'text-neutral-500 hover:text-neutral-300 hover:bg-neutral-800/40 opacity-60'
                      : 'text-neutral-300 hover:text-white hover:bg-neutral-800'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isActive ? 'bg-[var(--camaleon-accent)]' : isFuture ? 'bg-neutral-600' : 'bg-neutral-400'
                      }`}
                    />
                    <span className="truncate text-xs">{entry.name}</span>
                  </div>
                  <span className="text-[11px] text-neutral-500 font-mono shrink-0 ml-2">
                    {entry.timestamp.toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="text-[11px] text-neutral-500 pt-2 border-t border-neutral-800 shrink-0">
        Haz clic en cualquier acción anterior para revertir o avanzar el estado del documento.
      </div>
    </div>
  );
});
