import React from 'react';
import { Plus, X, FileImage, Loader2 } from 'lucide-react';
import { WorkspaceDocumentTab } from '../state/workspaceDocuments';
import { useI18n } from '../i18n/useI18n';

export interface DocumentTabsBarProps {
  tabs: WorkspaceDocumentTab[];
  activeTabId: string;
  activeDocName: string;
  activeDocWidth: number;
  activeDocHeight: number;
  activeHasUnsaved: boolean;
  savingProgressByTabId?: Record<string, number>;
  accentColor: string;
  surfaceColor?: string;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: () => void;
}

export const DocumentTabsBar: React.FC<DocumentTabsBarProps> = ({
  tabs,
  activeTabId,
  activeDocName,
  activeDocWidth,
  activeDocHeight,
  activeHasUnsaved,
  savingProgressByTabId,
  accentColor,
  surfaceColor,
  onSelectTab,
  onCloseTab,
  onNewTab,
}) => {
  const { t } = useI18n();
  return (
    <div
      data-testid="document-tabs-bar"
      style={{ backgroundColor: surfaceColor || 'var(--camaleon-surface)' }}
      className="h-8 bg-neutral-950/95 border-b border-neutral-800 px-2 flex items-center gap-1 overflow-x-auto select-none shrink-0 z-[80]"
    >
      <div className="flex items-center gap-1 min-w-0">
        {tabs.map(tab => {
          const isActive = tab.tabId === activeTabId;
          const displayName = isActive ? activeDocName : tab.doc.name;
          const displayW = isActive ? activeDocWidth : tab.doc.width;
          const displayH = isActive ? activeDocHeight : tab.doc.height;
          const hasUnsaved = isActive ? activeHasUnsaved : tab.historyState.hasUnsavedChanges;
          const savingPct = savingProgressByTabId?.[tab.tabId];
          const isSaving = typeof savingPct === 'number';

          return (
            <div
              key={tab.tabId}
              role="tab"
              aria-selected={isActive}
              data-testid={`doc-tab-${tab.tabId}`}
              data-active={isActive ? 'true' : 'false'}
              data-has-unsaved={hasUnsaved ? 'true' : 'false'}
              data-saving={isSaving ? 'true' : 'false'}
              onClick={() => {
                if (!isActive) onSelectTab(tab.tabId);
              }}
              style={
                isActive
                  ? {
                      borderBottomColor: accentColor || 'var(--camaleon-accent)',
                    }
                  : undefined
              }
              className={`group flex items-center gap-1.5 h-7 px-2.5 rounded-t-md border-b-2 text-[11px] cursor-pointer transition max-w-[250px] shrink-0 ${
                isActive
                  ? 'bg-neutral-900 text-neutral-100 font-medium border-x border-t border-neutral-800/90'
                  : 'bg-neutral-950/70 text-neutral-400 hover:text-neutral-200 hover:bg-neutral-900/60 border-b-transparent'
              }`}
              title={`${displayName} (${displayW}×${displayH} px)${isSaving ? ` · ${t.tabs.saving} ${savingPct}%` : ''}`}
            >
              <FileImage
                className="w-3 h-3 shrink-0"
                style={{ color: isActive ? accentColor || 'var(--camaleon-accent)' : undefined }}
              />
              <span className="truncate max-w-[125px]">{displayName || t.tabs.untitled}</span>
              <span className="text-[11px] text-neutral-500 font-mono hidden sm:inline shrink-0">
                {displayW}×{displayH}
              </span>
              {isSaving && (
                <span
                  data-testid={`doc-tab-saving-${tab.tabId}`}
                  className="inline-flex items-center gap-1 text-[11px] font-mono font-medium shrink-0"
                  style={{ color: accentColor || 'var(--camaleon-accent)' }}
                  title={`${t.tabs.savingFile} (${savingPct}%)`}
                >
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                  <span>{savingPct}%</span>
                </span>
              )}
              {hasUnsaved && (
                <span
                  title={t.tabs.unsaved}
                  className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                />
              )}
              {tabs.length > 1 && (
                <button
                  type="button"
                  data-testid={`close-doc-tab-${tab.tabId}`}
                  aria-label={`${t.tabs.closeTab} ${displayName}`}
                  onClick={e => {
                    e.stopPropagation();
                    onCloseTab(tab.tabId);
                  }}
                  className="p-0.5 rounded text-neutral-500 hover:text-white hover:bg-neutral-700/70 transition opacity-75 group-hover:opacity-100 shrink-0"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        data-testid="new-doc-tab-btn"
        onClick={onNewTab}
        aria-label={t.tabs.newTab}
        title={t.tabs.newTabTitle}
        className="flex items-center justify-center w-6 h-6 rounded hover:bg-neutral-800 text-neutral-400 hover:text-white transition shrink-0 ml-0.5 cursor-pointer"
      >
        <Plus className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
