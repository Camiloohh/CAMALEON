import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Check, History, MessageSquare, Plus, Trash2 } from 'lucide-react';
import { computeVirtualListRange } from '../../utils/virtualList';
import type { DocumentComment, VersionSnapshot } from '../../utils/project/versionSnapshots';
import { useI18n } from '../../i18n/useI18n';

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
  snapshots?: VersionSnapshot[];
  comments?: DocumentComment[];
  onSaveSnapshot?: (name: string) => void;
  onDeleteSnapshot?: (snapshotId: string) => void;
  onAddComment?: (text: string) => void;
  onToggleCommentResolved?: (commentId: string) => void;
  onDeleteComment?: (commentId: string) => void;
}

const HISTORY_ROW_HEIGHT_PX = 32;
const HISTORY_ROW_GAP_PX = 4;
const HISTORY_ROW_STRIDE_PX = HISTORY_ROW_HEIGHT_PX + HISTORY_ROW_GAP_PX;

export const HistoryPanel: React.FC<HistoryPanelProps> = React.memo(({
  history,
  currentIndex,
  onJumpToStep,
  maxHistorySteps,
  snapshots = [],
  comments = [],
  onSaveSnapshot,
  onDeleteSnapshot,
  onAddComment,
  onToggleCommentResolved,
  onDeleteComment,
}) => {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<'steps' | 'versions' | 'comments'>('steps');
  const [snapshotName, setSnapshotName] = useState('');
  const [commentText, setCommentText] = useState('');

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(320);

  useEffect(() => {
    if (activeTab !== 'steps') return;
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
  }, [activeTab]);

  // Keep active history step visible when jumping or pushing steps
  useEffect(() => {
    if (activeTab !== 'steps') return;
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
  }, [activeTab, currentIndex, history.length]);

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

  const handleCreateSnapshot = () => {
    const clean = snapshotName.trim() || `${t.history.versionPrefix} ${snapshots.length + 1}`;
    onSaveSnapshot?.(clean);
    setSnapshotName('');
  };

  const handleCreateComment = () => {
    const clean = commentText.trim();
    if (!clean) return;
    onAddComment?.(clean);
    setCommentText('');
  };

  return (
    <div
      data-testid="history-panel"
      className="flex flex-col h-full bg-neutral-900 text-neutral-200 text-xs p-3 space-y-2.5 overflow-hidden"
    >
      <div className="flex items-center justify-between shrink-0 gap-2">
        <span className="font-semibold text-neutral-300 uppercase tracking-wider text-[11px] flex items-center gap-1.5 truncate">
          <History className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />
          <span className="truncate">{t.history.title}</span>
        </span>
        <span className="text-[11px] text-neutral-400 font-mono bg-neutral-800/80 px-2 py-0.5 rounded border border-neutral-700/60 shrink-0">
          {currentIndex + 1} / {history.length} {maxHistorySteps ? `(${t.history.maxLabel} ${maxHistorySteps})` : ''}
        </span>
      </div>

      {/* Sub-tabs: Steps / Named Versions / Comments */}
      <div className="flex items-center gap-1 bg-neutral-950/60 p-1 rounded-lg border border-neutral-800 shrink-0" role="tablist" aria-label={t.history.tabsAria}>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'steps'}
          data-testid="history-tab-steps"
          onClick={() => setActiveTab('steps')}
          className={`flex-1 px-2 py-1 rounded text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
            activeTab === 'steps'
              ? 'bg-[var(--camaleon-accent)]/20 text-white border border-[var(--camaleon-accent)]/50'
              : 'text-neutral-400 hover:text-neutral-200 border border-transparent'
          }`}
        >
          {t.history.stepsTab}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'versions'}
          data-testid="history-tab-versions"
          onClick={() => setActiveTab('versions')}
          className={`flex-1 px-1.5 py-1 rounded text-[11px] font-medium transition cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'versions'
              ? 'bg-[var(--camaleon-accent)]/20 text-white border border-[var(--camaleon-accent)]/50'
              : 'text-neutral-400 hover:text-neutral-200 border border-transparent'
          }`}
        >
          <Bookmark className="w-3 h-3 shrink-0" />
          <span>{t.history.versionsTab}</span>
          {snapshots.length > 0 && <span className="font-mono text-[10px] opacity-80">{snapshots.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'comments'}
          data-testid="history-tab-comments"
          onClick={() => setActiveTab('comments')}
          className={`flex-1 px-1.5 py-1 rounded text-[11px] font-medium transition cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'comments'
              ? 'bg-[var(--camaleon-accent)]/20 text-white border border-[var(--camaleon-accent)]/50'
              : 'text-neutral-400 hover:text-neutral-200 border border-transparent'
          }`}
        >
          <MessageSquare className="w-3 h-3 shrink-0" />
          <span>{t.history.commentsTab}</span>
          {comments.length > 0 && <span className="font-mono text-[10px] opacity-80">{comments.length}</span>}
        </button>
      </div>

      {activeTab === 'steps' && (
        <>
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
            {t.history.hint}
          </div>
        </>
      )}

      {activeTab === 'versions' && (
        <div className="flex-1 flex flex-col gap-2.5 overflow-hidden">
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="text"
              data-testid="snapshot-name-input"
              aria-label={t.history.saveSnapshot}
              placeholder={t.history.snapshotPlaceholder}
              value={snapshotName}
              onChange={e => setSnapshotName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleCreateSnapshot();
              }}
              className="flex-1 min-w-0 px-2.5 py-1.5 bg-neutral-950 border border-neutral-700 rounded-lg text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
            <button
              type="button"
              data-testid="snapshot-save-btn"
              onClick={handleCreateSnapshot}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold text-[11px] hover:brightness-110 transition cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.history.saveSnapshot}</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {snapshots.length === 0 ? (
              <div className="text-[11px] text-neutral-500 italic py-4 text-center">
                {t.history.emptySnapshots}
              </div>
            ) : (
              snapshots.map(snap => (
                <div
                  key={snap.id}
                  data-testid="snapshot-item"
                  className="p-2 rounded-lg bg-neutral-950/60 border border-neutral-800 flex items-start justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof snap.historyIndex === 'number' && snap.historyIndex < history.length) {
                        onJumpToStep(snap.historyIndex);
                      }
                    }}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="font-medium text-neutral-100 truncate">{snap.name}</div>
                    <div className="text-[11px] text-neutral-500 font-mono">
                      {snap.width}×{snap.height}px · {snap.layerCount} {t.history.layersLabel} ·{' '}
                      {new Date(snap.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </div>
                  </button>
                  {onDeleteSnapshot && (
                    <button
                      type="button"
                      aria-label={`${t.history.deleteVersionAria} ${snap.name}`}
                      onClick={() => onDeleteSnapshot(snap.id)}
                      className="p-1 text-neutral-500 hover:text-red-400 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'comments' && (
        <div className="flex-1 flex flex-col gap-2.5 overflow-hidden">
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="text"
              data-testid="comment-text-input"
              aria-label={t.history.addComment}
              placeholder={t.history.commentPlaceholder}
              value={commentText}
              onChange={e => setCommentText(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') handleCreateComment();
              }}
              className="flex-1 min-w-0 px-2.5 py-1.5 bg-neutral-950 border border-neutral-700 rounded-lg text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
            <button
              type="button"
              data-testid="comment-add-btn"
              onClick={handleCreateComment}
              disabled={!commentText.trim()}
              className="px-2.5 py-1.5 rounded-lg bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold text-[11px] hover:brightness-110 transition cursor-pointer disabled:opacity-40 shrink-0"
            >
              {t.history.addComment}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
            {comments.length === 0 ? (
              <div className="text-[11px] text-neutral-500 italic py-4 text-center">
                {t.history.emptyComments}
              </div>
            ) : (
              comments.map(c => (
                <div
                  key={c.id}
                  data-testid="comment-item"
                  className={`p-2 rounded-lg border flex items-start justify-between gap-2 ${
                    c.resolved
                      ? 'bg-neutral-950/30 border-neutral-800/60 opacity-65'
                      : 'bg-neutral-950/60 border-neutral-800'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                      <span className="font-semibold text-neutral-200">{c.author}</span>
                      <span>·</span>
                      <span className="font-mono">
                        {new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className={`text-xs mt-0.5 break-words ${c.resolved ? 'line-through text-neutral-500' : 'text-neutral-200'}`}>
                      {c.text}
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {onToggleCommentResolved && (
                      <button
                        type="button"
                        aria-label={c.resolved ? t.history.reopenCommentAria : t.history.resolveCommentAria}
                        onClick={() => onToggleCommentResolved(c.id)}
                        className={`p-1 rounded cursor-pointer ${
                          c.resolved ? 'text-emerald-400' : 'text-neutral-500 hover:text-emerald-400'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {onDeleteComment && (
                      <button
                        type="button"
                        aria-label={t.history.deleteCommentAria}
                        onClick={() => onDeleteComment(c.id)}
                        className="p-1 text-neutral-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
});
