/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FolderGit2,
  Globe,
  GripHorizontal,
  LayoutPanelLeft,
  Package,
  Play,
  Plus,
  Puzzle,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  COMMUNITY_PLUGIN_CATALOG,
  type CommunityPluginCatalogEntry,
  type CommunityPluginCategory,
} from '../../plugins/communityCatalog';
import { PERMISSION_DESCRIPTORS } from '../../plugins/manifest';
import {
  createPluginCplugBlob,
  createStarterPluginZipBlob,
} from '../../plugins/starterTemplates';
import type {
  InstalledPluginRecord,
  ParsedPluginPackage,
  PluginLogEntry,
  PluginPermission,
  PluginRuntimeEntry,
} from '../../plugins/types';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { useI18n } from '../../i18n/useI18n';

interface PluginsModalProps {
  isOpen: boolean;
  onClose: () => void;
  installedPlugins: InstalledPluginRecord[];
  runtimeMap: Map<string, PluginRuntimeEntry>;
  pluginLogsById: Record<string, PluginLogEntry[]>;
  pendingPackage: ParsedPluginPackage | null;
  isBusy: boolean;
  onStagePluginFile: (file: File) => Promise<{ ok: true } | { ok: false; error: string }>;
  onStagePluginUrl: (url: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  onStageStarterPlugin: () => void;
  onStageStarterStudioPack: () => void;
  onStageCatalogPlugin: (catalogId: string) => void;
  onCancelPendingPackage: () => void;
  onConfirmInstall: (approvedPermissions: PluginPermission[]) => Promise<void>;
  onTogglePluginEnabled: (pluginId: string, enabled: boolean) => Promise<void>;
  onUninstallPlugin: (pluginId: string) => Promise<void>;
  onClearPluginLogs: (pluginId: string) => void;
  onRunFilter: (pluginId: string, filterId: string) => void;
  onRunCommand: (pluginId: string, commandId: string) => Promise<void>;
  onOpenPanel: (pluginId: string, panelId: string) => void;
}

type ModalTab = 'installed' | 'directory' | 'contribute';

const RISK_LABEL: Record<'low' | 'medium' | 'high', { es: string; en: string; className: string }> = {
  low: { es: 'Acceso básico', en: 'Basic access', className: 'text-emerald-400' },
  medium: { es: 'Edición de documento', en: 'Document editing', className: 'text-amber-400' },
  high: { es: 'Red externa', en: 'External network', className: 'text-red-400' },
};

const DIRECTORY_CATEGORIES: Array<{ id: CommunityPluginCategory; es: string; en: string }> = [
  { id: 'all', es: 'Todos', en: 'All' },
  { id: 'filters', es: 'Filtros', en: 'Filters' },
  { id: 'panels', es: 'Paneles', en: 'Panels' },
  { id: 'exporters', es: 'Exportadores', en: 'Exporters' },
];

const CLI_VALIDATE_CMD = 'npm run plugin:validate -- examples/plugins/halftone-raster';
const CLI_PACK_CMD = 'npm run plugin:pack -- examples/plugins/halftone-raster';

function matchesDirectoryCategory(
  entry: CommunityPluginCatalogEntry,
  category: CommunityPluginCategory
): boolean {
  if (category === 'all') return true;
  if (category === 'filters') return (entry.manifest.contributes.filters?.length ?? 0) > 0;
  if (category === 'panels') return (entry.manifest.contributes.panels?.length ?? 0) > 0;
  if (category === 'exporters') return (entry.manifest.contributes.exporters?.length ?? 0) > 0;
  return true;
}

export const PluginsModal: React.FC<PluginsModalProps> = ({
  isOpen,
  onClose,
  installedPlugins,
  runtimeMap,
  pluginLogsById,
  pendingPackage,
  isBusy,
  onStagePluginFile,
  onStagePluginUrl,
  onStageStarterPlugin,
  onStageStarterStudioPack,
  onStageCatalogPlugin,
  onCancelPendingPackage,
  onConfirmInstall,
  onTogglePluginEnabled,
  onUninstallPlugin,
  onClearPluginLogs,
  onRunFilter,
  onRunCommand,
  onOpenPanel,
}) => {
  const { tr } = useI18n();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activeTab, setActiveTab] = useState<ModalTab>('installed');
  const [searchQuery, setSearchQuery] = useState('');
  const [directorySearch, setDirectorySearch] = useState('');
  const [directoryCategory, setDirectoryCategory] = useState<CommunityPluginCategory>('all');
  const [parseError, setParseError] = useState<string | null>(null);
  const [approvedPerms, setApprovedPerms] = useState<PluginPermission[]>([]);
  const [showUrlBar, setShowUrlBar] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [expandedLogsById, setExpandedLogsById] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingPackage) {
      setApprovedPerms([]);
      return;
    }
    setApprovedPerms([...pendingPackage.manifest.permissions]);
  }, [pendingPackage]);

  useEffect(() => {
    if (!isOpen) {
      setParseError(null);
      setSearchQuery('');
      setDirectorySearch('');
      setDirectoryCategory('all');
      setShowUrlBar(false);
      setRemoteUrl('');
      setCopiedKey(null);
    }
  }, [isOpen]);

  const installedIdVersionMap = useMemo(() => {
    const map = new Map<string, InstalledPluginRecord>();
    for (const p of installedPlugins) {
      map.set(p.id, p);
    }
    return map;
  }, [installedPlugins]);

  const filteredPlugins = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return installedPlugins;
    return installedPlugins.filter(
      p =>
        p.manifest.name.toLowerCase().includes(q) ||
        p.manifest.author.toLowerCase().includes(q) ||
        p.manifest.description.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
    );
  }, [installedPlugins, searchQuery]);

  const filteredDirectory = useMemo(() => {
    const q = directorySearch.trim().toLowerCase();
    return COMMUNITY_PLUGIN_CATALOG.filter(entry => {
      if (!matchesDirectoryCategory(entry, directoryCategory)) return false;
      if (!q) return true;
      return (
        entry.manifest.name.toLowerCase().includes(q) ||
        entry.manifest.description.toLowerCase().includes(q) ||
        entry.manifest.author.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q)
      );
    });
  }, [directoryCategory, directorySearch]);

  if (!isOpen) return null;

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParseError(null);
    const res = await onStagePluginFile(file);
    if (!res.ok) {
      setParseError(res.error);
    }
  };

  const handleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setParseError(null);
    const res = await onStagePluginUrl(remoteUrl);
    if (!res.ok) {
      setParseError(res.error);
      return;
    }
    setShowUrlBar(false);
    setRemoteUrl('');
  };

  const handleDownloadTemplateZip = async () => {
    const blob = await createStarterPluginZipBlob();
    downloadBlob(blob, 'camaleon-plugin-sdk-v2.zip');
  };

  const handleExportPluginCplug = async (
    manifest: InstalledPluginRecord['manifest'],
    sourceCode: string
  ) => {
    const blob = await createPluginCplugBlob(manifest, sourceCode);
    downloadBlob(blob, `${manifest.id}-${manifest.version}.cplug`);
  };

  const handleCopySnippet = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey(prev => (prev === key ? null : prev));
      }, 1600);
    } catch {
      // ignore clipboard errors in restricted contexts
    }
  };

  const togglePendingPerm = (perm: PluginPermission) => {
    setApprovedPerms(prev =>
      prev.includes(perm) ? prev.filter(p => p !== perm) : [...prev, perm]
    );
  };

  const toggleLogsDrawer = (pluginId: string) => {
    setExpandedLogsById(prev => ({
      ...prev,
      [pluginId]: !prev[pluginId],
    }));
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[140]"
      maxWidthClass="max-w-2xl"
      testId="plugins-manager-modal"
      ariaModal
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-neutral-900 border border-neutral-700 flex items-center justify-center shrink-0">
            <Puzzle className="w-4 h-4 text-[var(--camaleon-accent)]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
              <h2 className="text-sm font-semibold text-white truncate">
                {tr('Gestor de Plugins (SDK v2)', 'Plugin Manager (SDK v2)')}
              </h2>
            </div>
            <p className="text-[11px] text-neutral-400 truncate">
              {tr('Ecosistema open-source en Web Worker aislado · almacenamiento local', 'Open-source ecosystem in isolated Web Worker · local storage')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          data-testid="plugins-modal-close-btn"
          aria-label={tr('Cerrar Gestor de Plugins', 'Close Plugin Manager')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Navigation Tabs & Action Toolbar */}
      <div className="px-5 py-3 border-b border-neutral-800/90 bg-neutral-900/50 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Segmented Workspace Tabs */}
          <div
            role="tablist"
            aria-label={tr('Secciones de plugins', 'Plugin sections')}
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-neutral-950 border border-neutral-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'installed'}
              data-testid="plugins-tab-installed"
              onClick={() => setActiveTab('installed')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap tabular-nums ${
                activeTab === 'installed'
                  ? 'bg-neutral-800 text-white'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {tr(`Instalados (${installedPlugins.length})`, `Installed (${installedPlugins.length})`)}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'directory'}
              data-testid="plugins-tab-directory"
              onClick={() => setActiveTab('directory')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeTab === 'directory'
                  ? 'bg-neutral-800 text-white'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <FolderGit2 className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              <span>{tr('Directorio Open Source', 'Open Source Directory')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'contribute'}
              data-testid="plugins-tab-contribute"
              onClick={() => setActiveTab('contribute')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                activeTab === 'contribute'
                  ? 'bg-neutral-800 text-white'
                  : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 text-sky-400" />
              <span>{tr('Contribuir', 'Contribute')}</span>
            </button>
          </div>

          <button
            type="button"
            data-testid="plugin-download-template-btn"
            onClick={() => void handleDownloadTemplateZip()}
            className="px-2.5 py-1.5 rounded-md bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 hover:text-white text-[11px] font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
            title={tr('Descargar plantilla SDK v2 (.zip) con definiciones TypeScript .d.ts', 'Download SDK v2 template (.zip) with TypeScript .d.ts definitions')}
          >
            <Download className="w-3.5 h-3.5 text-neutral-400" />
            <span>{tr('Plantilla SDK (.zip)', 'SDK Template (.zip)')}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,.cplug,.js"
            onChange={handleFileChange}
            className="hidden"
            data-testid="plugin-file-input"
          />
          <button
            type="button"
            disabled={isBusy}
            data-testid="plugin-upload-btn"
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-1.5 rounded-md bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{tr('Archivo (.zip / .cplug / .js)', 'File (.zip / .cplug / .js)')}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            data-testid="plugin-url-toggle-btn"
            onClick={() => {
              setParseError(null);
              setShowUrlBar(prev => !prev);
            }}
            className={`px-2.5 py-1.5 rounded-md border text-xs font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
              showUrlBar
                ? 'bg-neutral-800 border-[var(--camaleon-accent)]/60 text-white'
                : 'bg-neutral-900 hover:bg-neutral-800 border-neutral-700 text-neutral-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-sky-400" />
            <span>HTTPS URL</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            data-testid="plugin-install-starter-btn"
            onClick={() => {
              setParseError(null);
              onStageStarterPlugin();
            }}
            className="px-2.5 py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-100 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
            <span>{tr('Kit Duotono', 'Duotone Kit')}</span>
          </button>

          <button
            type="button"
            disabled={isBusy}
            data-testid="plugin-install-studio-pack-btn"
            onClick={() => {
              setParseError(null);
              onStageStarterStudioPack();
            }}
            className="px-2.5 py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-100 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <LayoutPanelLeft className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
            <span>{tr('Kit Paleta y Exportador', 'Palette & Exporter Kit')}</span>
          </button>
        </div>

        {showUrlBar && (
          <form
            onSubmit={e => void handleUrlSubmit(e)}
            className="flex items-center gap-2 pt-1"
            data-testid="plugin-url-form"
          >
            <input
              type="url"
              value={remoteUrl}
              onChange={e => setRemoteUrl(e.target.value)}
              placeholder={tr('https://ejemplo.org/mi-plugin.cplug (HTTPS directo a .zip, .cplug o .js)', 'https://example.org/my-plugin.cplug (direct HTTPS to .zip, .cplug or .js)')}
              aria-label={tr('URL HTTPS del plugin', 'Plugin HTTPS URL')}
              data-testid="plugin-url-input"
              className="flex-1 h-8 px-3 rounded-md bg-neutral-950 border border-neutral-700 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
            <button
              type="submit"
              disabled={isBusy || !remoteUrl.trim()}
              data-testid="plugin-url-submit-btn"
              className="px-3 h-8 rounded-md bg-neutral-800 hover:bg-neutral-700 border border-neutral-600 text-xs font-medium text-white transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {isBusy ? tr('Descargando...', 'Downloading...') : tr('Cargar URL', 'Load URL')}
            </button>
          </form>
        )}
      </div>

      {/* Scrollable Body */}
      <div className="p-5 space-y-4 max-h-[62vh] overflow-y-auto text-xs">
        {parseError && (
          <div
            role="alert"
            data-testid="plugin-parse-error"
            className="flex items-start gap-2.5 p-3 rounded-lg bg-red-950/40 border border-red-700/50 text-red-100"
          >
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-0.5">
              <p className="font-semibold text-red-200">{tr('No se pudo cargar el plugin', 'Could not load plugin')}</p>
              <p className="text-[11px] text-red-200/90">{parseError}</p>
            </div>
            <button
              type="button"
              onClick={() => setParseError(null)}
              aria-label={tr('Ocultar error', 'Dismiss error')}
              className="text-red-300 hover:text-white p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Explicit Permission Review Step */}
        {pendingPackage && (
          <section
            data-testid="plugin-permission-review"
            className="rounded-lg border border-[var(--camaleon-accent)]/50 bg-neutral-950/90 p-4 space-y-3.5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <ShieldCheck className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold text-white">
                    {tr('Revisar permisos antes de instalar:', 'Review permissions before installing:')} {pendingPackage.manifest.name}
                  </h3>
                  <p className="text-[11px] text-neutral-400 mt-0.5 font-mono tabular-nums">
                    {pendingPackage.manifest.id} · v{pendingPackage.manifest.version} · API v
                    {pendingPackage.manifest.apiVersion} · {pendingPackage.manifest.author}
                  </p>
                  {pendingPackage.sourceUrl && (
                    <p className="text-[10px] text-sky-400/90 font-mono truncate mt-0.5">
                      {tr('Origen:', 'Source:')} {pendingPackage.sourceUrl}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onCancelPendingPackage}
                aria-label={tr('Cancelar instalación pendiente', 'Cancel pending installation')}
                className="p-1 rounded text-neutral-400 hover:text-white hover:bg-neutral-800"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="text-[11px] text-neutral-300 leading-relaxed">
              {pendingPackage.manifest.description}
            </p>

            <div className="border border-neutral-800 rounded-md divide-y divide-neutral-800/80 bg-neutral-900/50">
              {pendingPackage.manifest.permissions.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-neutral-400">
                  {tr('Este plugin no solicita permisos especiales del lienzo ni de red.', 'This plugin does not request special canvas or network permissions.')}
                </div>
              ) : (
                pendingPackage.manifest.permissions.map(perm => {
                  const info = PERMISSION_DESCRIPTORS[perm];
                  const risk = RISK_LABEL[info.risk];
                  const checked = approvedPerms.includes(perm);
                  return (
                    <label
                      key={perm}
                      className="flex items-start gap-2.5 px-3 py-2 cursor-pointer hover:bg-neutral-800/40 transition"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePendingPerm(perm)}
                        data-testid={`perm-checkbox-${perm}`}
                        className="mt-0.5 accent-[var(--camaleon-accent)] cursor-pointer"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-neutral-100">{info.label}</span>
                          <span className={`text-[11px] font-medium shrink-0 ${risk.className}`}>
                            {tr(risk.es, risk.en)}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-400 mt-0.5">{info.description}</p>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[11px] text-neutral-400 tabular-nums font-mono">
                {pendingPackage.manifest.contributes.filters?.length ?? 0} {tr('filtros', 'filters')} ·{' '}
                {pendingPackage.manifest.contributes.commands?.length ?? 0} {tr('comandos', 'commands')} ·{' '}
                {pendingPackage.manifest.contributes.panels?.length ?? 0} {tr('paneles', 'panels')} ·{' '}
                {pendingPackage.manifest.contributes.exporters?.length ?? 0} {tr('exportadores', 'exporters')}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onCancelPendingPackage}
                  className="px-3 py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs transition cursor-pointer"
                >
                  {tr('Cancelar', 'Cancel')}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  data-testid="confirm-plugin-install-btn"
                  onClick={async () => {
                    await onConfirmInstall(approvedPerms);
                    setActiveTab('installed');
                  }}
                  className="px-3.5 py-1.5 rounded-md bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  {tr('Aprobar e instalar', 'Approve & install')}
                </button>
              </div>
            </div>
          </section>
        )}

        {/* TAB 1: INSTALLED PLUGINS */}
        {activeTab === 'installed' && (
          <>
            {installedPlugins.length > 1 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={tr('Buscar plugins por nombre, autor o ID...', 'Search plugins by name, author, or ID...')}
                  aria-label={tr('Buscar plugins instalados', 'Search installed plugins')}
                  className="w-full h-8 pl-8 pr-3 rounded-md bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
              </div>
            )}

            {installedPlugins.length === 0 && !pendingPackage ? (
              <div
                data-testid="plugins-empty-state"
                className="rounded-lg border border-neutral-800 bg-neutral-950/60 p-6 text-center space-y-3"
              >
                <div className="w-10 h-10 rounded-lg bg-neutral-900 border border-neutral-800 flex items-center justify-center mx-auto">
                  <FileCode2 className="w-5 h-5 text-neutral-400" />
                </div>
                <div className="space-y-1 max-w-md mx-auto">
                  <p className="text-xs font-semibold text-white">
                    {tr('Todavía no hay plugins instalados', 'No plugins installed yet')}
                  </p>
                  <p className="text-[11px] text-neutral-400 leading-relaxed">
                    {tr('Explora el Directorio Open Source integrado, importa paquetes ', 'Browse the built-in Open Source Directory, import ')}
                    <span className="font-mono text-neutral-300">.cplug</span>,{' '}
                    <span className="font-mono text-neutral-300">.zip</span> {tr('o', 'or')}{' '}
                    <span className="font-mono text-neutral-300">.js</span>
                    {tr(', o instala desde URL HTTPS.', ' packages, or install from an HTTPS URL.')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('directory')}
                    className="px-3 py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-100 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <FolderGit2 className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>{tr('Explorar Directorio Open Source', 'Browse Open Source Directory')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-100 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{tr('Cargar archivo', 'Load file')}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5" data-testid="installed-plugins-list">
                {filteredPlugins.map(plugin => {
                  const rt = runtimeMap.get(plugin.id);
                  const filters = plugin.manifest.contributes.filters ?? [];
                  const commands = plugin.manifest.contributes.commands ?? [];
                  const panels = plugin.manifest.contributes.panels ?? [];
                  const exporters = plugin.manifest.contributes.exporters ?? [];
                  const logs = pluginLogsById[plugin.id] ?? [];
                  const isLogsExpanded = Boolean(expandedLogsById[plugin.id]);
                  const hasRuntimeError = plugin.enabled && rt?.status === 'error';

                  return (
                    <div
                      key={plugin.id}
                      data-testid={`plugin-row-${plugin.id}`}
                      className="rounded-lg border border-neutral-800 bg-neutral-950/75 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-xs font-semibold text-white">
                              {plugin.manifest.name}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                              v{plugin.manifest.version} · {plugin.manifest.author}
                            </span>
                          </div>
                          <p className="text-[11px] text-neutral-400 leading-relaxed">
                            {plugin.manifest.description}
                          </p>
                          <p className="text-[11px] text-neutral-500 font-mono tabular-nums">
                            {filters.length} {tr('filtros', 'filters')} · {commands.length} {tr('comandos', 'commands')} · {panels.length}{' '}
                            {tr('paneles', 'panels')} · {exporters.length} {tr('exportadores', 'exporters')} ·{' '}
                            {plugin.approvedPermissions.length} {tr('permisos', 'permissions')}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid={`plugin-export-cplug-${plugin.id}`}
                            aria-label={tr(`Exportar ${plugin.manifest.name} como .cplug`, `Export ${plugin.manifest.name} as .cplug`)}
                            onClick={() =>
                              void handleExportPluginCplug(plugin.manifest, plugin.sourceCode)
                            }
                            className="p-1.5 rounded-md bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-400 hover:text-white transition cursor-pointer"
                            title={tr('Empaquetar y descargar .cplug', 'Package and download .cplug')}
                          >
                            <Package className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid={`plugin-toggle-${plugin.id}`}
                            aria-pressed={plugin.enabled}
                            onClick={() => void onTogglePluginEnabled(plugin.id, !plugin.enabled)}
                            className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
                              plugin.enabled
                                ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)] hover:bg-[var(--camaleon-accent)]/25'
                                : 'bg-neutral-900 border-neutral-700 text-neutral-400 hover:text-neutral-200'
                            }`}
                          >
                            {plugin.enabled ? tr('Activo', 'Enabled') : tr('Desactivado', 'Disabled')}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid={`plugin-uninstall-${plugin.id}`}
                            aria-label={tr(`Desinstalar ${plugin.manifest.name}`, `Uninstall ${plugin.manifest.name}`)}
                            onClick={() => void onUninstallPlugin(plugin.id)}
                            className="p-1.5 rounded-md bg-neutral-900 hover:bg-red-950/60 border border-neutral-800 hover:border-red-700/60 text-neutral-400 hover:text-red-300 transition cursor-pointer"
                            title={tr('Desinstalar plugin', 'Uninstall plugin')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {hasRuntimeError && (
                        <div className="p-2 rounded bg-red-950/40 border border-red-700/40 text-[11px] text-red-200">
                          {tr('Error en sandbox:', 'Sandbox error:')} {rt.errorMessage || tr('Fallo al iniciar Worker.', 'Failed to start Worker.')}
                        </div>
                      )}

                      {plugin.enabled &&
                        !hasRuntimeError &&
                        (filters.length > 0 || commands.length > 0 || panels.length > 0) && (
                          <div className="pt-2 border-t border-neutral-800/80 flex flex-wrap items-center gap-1.5">
                            {filters.map(f => (
                              <button
                                key={f.id}
                                type="button"
                                data-testid={`plugin-quick-filter-${plugin.id}-${f.id}`}
                                onClick={() => {
                                  onClose();
                                  onRunFilter(plugin.id, f.id);
                                }}
                                className="px-2.5 py-1 rounded bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-[11px] text-neutral-200 hover:text-white inline-flex items-center gap-1.5 transition cursor-pointer"
                              >
                                <Play className="w-3 h-3 text-[var(--camaleon-accent)]" />
                                <span>{f.name}</span>
                              </button>
                            ))}
                            {commands.map(c => (
                              <button
                                key={c.id}
                                type="button"
                                data-testid={`plugin-quick-cmd-${plugin.id}-${c.id}`}
                                onClick={() => {
                                  onClose();
                                  void onRunCommand(plugin.id, c.id);
                                }}
                                className="px-2.5 py-1 rounded bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-[11px] text-neutral-200 hover:text-white inline-flex items-center gap-1.5 transition cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3 text-sky-400" />
                                <span>{c.name}</span>
                              </button>
                            ))}
                            {panels.map(p => (
                              <button
                                key={p.id}
                                type="button"
                                data-testid={`plugin-quick-panel-${plugin.id}-${p.id}`}
                                onClick={() => {
                                  onClose();
                                  onOpenPanel(plugin.id, p.id);
                                }}
                                className="px-2.5 py-1 rounded bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-[11px] text-neutral-200 hover:text-white inline-flex items-center gap-1.5 transition cursor-pointer"
                              >
                                <LayoutPanelLeft className="w-3 h-3 text-[var(--camaleon-accent)]" />
                                <span>{p.name}</span>
                              </button>
                            ))}
                          </div>
                        )}

                      {plugin.enabled && !hasRuntimeError && exporters.length > 0 && (
                        <p className="text-[11px] text-neutral-400">
                          {tr('Formatos en Exportar:', 'Export formats:')}{' '}
                          <span className="font-mono text-neutral-300">
                            {exporters.map(ex => `${ex.shortLabel} (.${ex.extension})`).join(' · ')}
                          </span>
                        </p>
                      )}

                      {/* SDK Live Log Drawer */}
                      <div className="pt-1.5 border-t border-neutral-800/60">
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            data-testid={`plugin-logs-toggle-${plugin.id}`}
                            onClick={() => toggleLogsDrawer(plugin.id)}
                            className="inline-flex items-center gap-1.5 text-[11px] text-neutral-400 hover:text-neutral-200 transition cursor-pointer"
                          >
                            {isLogsExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                            <Terminal className="w-3 h-3" />
                            <span className="tabular-nums">{tr(`Registro SDK (${logs.length})`, `SDK Log (${logs.length})`)}</span>
                          </button>

                          {isLogsExpanded && logs.length > 0 && (
                            <button
                              type="button"
                              data-testid={`plugin-logs-clear-${plugin.id}`}
                              onClick={() => onClearPluginLogs(plugin.id)}
                              className="text-[11px] text-neutral-500 hover:text-neutral-200 transition cursor-pointer"
                            >
                              {tr('Limpiar', 'Clear')}
                            </button>
                          )}
                        </div>

                        {isLogsExpanded && (
                          <div
                            data-testid={`plugin-logs-list-${plugin.id}`}
                            className="mt-2 rounded border border-neutral-800 bg-neutral-950 p-2 max-h-32 overflow-y-auto font-mono text-[11px] space-y-1"
                          >
                            {logs.length === 0 ? (
                              <p className="text-neutral-500">
                                {tr('Sin mensajes registrados. Usa camaleon.log(...) dentro del plugin.', 'No messages logged. Use camaleon.log(...) inside the plugin.')}
                              </p>
                            ) : (
                              logs.map(entry => (
                                <div
                                  key={entry.id}
                                  className={`flex items-baseline gap-2 leading-snug ${
                                    entry.level === 'error' ? 'text-red-300' : 'text-neutral-300'
                                  }`}
                                >
                                  <span className="text-[10px] text-neutral-500 shrink-0 tabular-nums">
                                    {new Date(entry.timestamp).toLocaleTimeString()}
                                  </span>
                                  <span className="break-all">{entry.message}</span>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* TAB 2: OPEN-SOURCE COMMUNITY DIRECTORY */}
        {activeTab === 'directory' && (
          <div className="space-y-3" data-testid="plugins-directory-view">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={directorySearch}
                  onChange={e => setDirectorySearch(e.target.value)}
                  placeholder={tr('Filtrar directorio por nombre, función o autor...', 'Filter directory by name, feature, or author...')}
                  aria-label={tr('Buscar en el directorio open source', 'Search the open source directory')}
                  data-testid="directory-search-input"
                  className="w-full h-8 pl-8 pr-3 rounded-md bg-neutral-950 border border-neutral-800 text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
              </div>

              <div className="inline-flex items-center gap-1 p-0.5 rounded-md bg-neutral-950 border border-neutral-800">
                {DIRECTORY_CATEGORIES.map(cat => (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`directory-filter-${cat.id}`}
                    onClick={() => setDirectoryCategory(cat.id)}
                    className={`px-2 py-1 rounded text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
                      directoryCategory === cat.id
                        ? 'bg-neutral-800 text-white'
                        : 'text-neutral-400 hover:text-neutral-200'
                    }`}
                  >
                    {tr(cat.es, cat.en)}
                  </button>
                ))}
              </div>
            </div>

            {filteredDirectory.length === 0 ? (
              <div className="rounded-lg border border-neutral-800 bg-neutral-950/60 p-5 text-center text-[11px] text-neutral-400">
                {tr('Ningún plugin coincide con el filtro actual.', 'No plugins match the current filter.')}
              </div>
            ) : (
              <div className="divide-y divide-neutral-800 border border-neutral-800 rounded-lg bg-neutral-950/75">
                {filteredDirectory.map(entry => {
                  const installed = installedIdVersionMap.get(entry.id);
                  const filtersCount = entry.manifest.contributes.filters?.length ?? 0;
                  const commandsCount = entry.manifest.contributes.commands?.length ?? 0;
                  const panelsCount = entry.manifest.contributes.panels?.length ?? 0;
                  const exportersCount = entry.manifest.contributes.exporters?.length ?? 0;

                  return (
                    <div
                      key={entry.id}
                      data-testid={`directory-card-${entry.id}`}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-xs font-semibold text-white">
                            {entry.manifest.name}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                            {entry.license} · v{entry.manifest.version} · API v
                            {entry.manifest.apiVersion} · {entry.manifest.author}
                          </span>
                        </div>
                        <p className="text-[11px] text-neutral-300 leading-relaxed">
                          {entry.manifest.description}
                        </p>
                        <p className="text-[11px] font-mono tabular-nums text-neutral-500">
                          {entry.categoryTag} · {filtersCount} {tr('filtros', 'filters')} · {commandsCount} {tr('comandos', 'commands')} ·{' '}
                          {panelsCount} {tr('paneles', 'panels')} · {exportersCount} {tr('exportadores', 'exporters')} · {tr('Permisos:', 'Permissions:')}{' '}
                          {entry.manifest.permissions.join(', ') || tr('ninguno', 'none')}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 sm:pt-0.5">
                        <button
                          type="button"
                          data-testid={`directory-download-${entry.id}`}
                          onClick={() =>
                            void handleExportPluginCplug(entry.manifest, entry.sourceCode)
                          }
                          className="px-2.5 py-1.5 rounded-md bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 hover:text-white text-[11px] font-medium inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                          title={tr('Descargar paquete .cplug listo para compartir', 'Download shareable .cplug package')}
                        >
                          <Download className="w-3 h-3" />
                          <span>.cplug</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          data-testid={`directory-install-${entry.id}`}
                          onClick={() => {
                            setParseError(null);
                            onStageCatalogPlugin(entry.id);
                          }}
                          className={`px-3 py-1.5 rounded-md text-[11px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                            installed
                              ? 'bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200'
                              : 'bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)]'
                          }`}
                        >
                          {installed ? tr('Reinstalar', 'Reinstall') : tr('Instalar...', 'Install...')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: CONTRIBUTOR WORKFLOW & CLI */}
        {activeTab === 'contribute' && (
          <div className="space-y-4 text-[11px]" data-testid="plugins-contribute-view">
            <div className="space-y-1">
              <h3 className="text-xs font-semibold text-white">
                {tr('Flujo para Desarrolladores y Contribuciones Open Source', 'Developer Workflow & Open Source Contributions')}
              </h3>
              <p className="text-neutral-400 leading-relaxed">
                {tr(
                  'Todo plugin se ejecuta en un Web Worker aislado y pasa por validación de manifiesto, límites de tamaño (1 MB JS / 5 MB paquete) y aprobación explícita de permisos antes de acceder al documento.',
                  'Every plugin runs in an isolated Web Worker and goes through manifest validation, size limits (1 MB JS / 5 MB package), and explicit permission approval before accessing the document.'
                )}
              </p>
            </div>

            <div className="border border-neutral-800 rounded-lg divide-y divide-neutral-800 bg-neutral-950/70">
              <div className="p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-neutral-200">
                    {tr('01. Validar manifiesto y sintaxis sin ejecutar código', '01. Validate manifest and syntax without executing code')}
                  </span>
                  <button
                    type="button"
                    data-testid="copy-cli-validate-btn"
                    onClick={() => void handleCopySnippet('validate', CLI_VALIDATE_CMD)}
                    className="px-2 py-0.5 rounded bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'validate' ? (
                      <Check className="w-3 h-3 text-[var(--camaleon-accent)]" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === 'validate' ? tr('Copiado', 'Copied') : tr('Copiar', 'Copy')}</span>
                  </button>
                </div>
                <pre className="p-2 rounded bg-neutral-900/80 border border-neutral-800/80 font-mono text-[11px] text-neutral-200 overflow-x-auto">
                  {CLI_VALIDATE_CMD}
                </pre>
              </div>

              <div className="p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-neutral-200">
                    {tr('02. Empaquetar a archivo .cplug con checksum SHA-256', '02. Package into .cplug with SHA-256 checksum')}
                  </span>
                  <button
                    type="button"
                    data-testid="copy-cli-pack-btn"
                    onClick={() => void handleCopySnippet('pack', CLI_PACK_CMD)}
                    className="px-2 py-0.5 rounded bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === 'pack' ? (
                      <Check className="w-3 h-3 text-[var(--camaleon-accent)]" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{copiedKey === 'pack' ? tr('Copiado', 'Copied') : tr('Copiar', 'Copy')}</span>
                  </button>
                </div>
                <pre className="p-2 rounded bg-neutral-900/80 border border-neutral-800/80 font-mono text-[11px] text-neutral-200 overflow-x-auto">
                  {CLI_PACK_CMD}
                </pre>
              </div>

              <div className="p-3 space-y-1">
                <p className="font-semibold text-neutral-200">
                  {tr('03. Documentación, plantillas y publicación comunitaria', '03. Documentation, templates & community publishing')}
                </p>
                <p className="text-neutral-400 leading-relaxed">
                  {tr('Consulta ', 'Check ')}
                  <span className="font-mono text-neutral-300">docs/PLUGIN_SDK.md</span> {tr('y', 'and')}{' '}
                  <span className="font-mono text-neutral-300">CONTRIBUTING.md</span>{' '}
                  {tr('en el repositorio. Puedes usar el botón ', 'in the repository. You can use the ')}
                  <span className="text-neutral-200 font-medium">{tr('Plantilla SDK (.zip)', 'SDK Template (.zip)')}</span>{' '}
                  {tr('para iniciar con definiciones ', 'button to start with full ')}
                  <span className="font-mono text-neutral-300">.d.ts</span>{' '}
                  {tr('completas y ejemplos reales listos para modificar.', 'definitions and real examples ready to modify.')}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-5 py-3 border-t border-neutral-800 bg-neutral-950/80 text-[11px] text-neutral-400">
        <span className="tabular-nums">
          {tr(
            `${installedPlugins.filter(p => p.enabled).length} de ${installedPlugins.length} plugins activos · ${COMMUNITY_PLUGIN_CATALOG.length} disponibles en directorio`,
            `${installedPlugins.filter(p => p.enabled).length} of ${installedPlugins.length} plugins enabled · ${COMMUNITY_PLUGIN_CATALOG.length} available in directory`
          )}
        </span>
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-xs font-medium transition cursor-pointer"
        >
          {tr('Cerrar', 'Close')}
        </button>
      </div>
    </DraggableFloatingWindow>
  );
};
