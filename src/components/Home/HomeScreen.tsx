import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft, ChevronDown, FileImage, Files, FolderOpen, History, House, ImagePlus,
  LayoutGrid, List, Plus, Search, Settings2, Shapes, Star, X,
} from 'lucide-react';
import type { useWorkspaceDocuments } from '../../hooks/useWorkspaceDocuments';
import type { useProjectLifecycle } from '../../hooks/useProjectLifecycle';
import type { DocumentPreset } from '../../types/editor';
import { DOCUMENT_PRESETS } from '../../constants/presets';
import { PROJECT_STARTER_TEMPLATES } from '../../constants/starterTemplates';
import { isCamaleonProjectFileName, pickOpenLocalProjectOrPsd, type LocalFileHandle } from '../../utils/localFileAccess';
import { getTabRecoverySessionId, makeWorkspaceTabRecoverySessionId } from '../../utils/projectRecovery';
import { isSafeThumbnailDataUrl } from '../../utils/project/binary';
import { useRecentFiles } from '../../hooks/useRecentFiles';
import { FAVORITES_KEY } from '../../utils/recentProjects';
import { StyledSelect } from '../Common/StyledSelect';
import { HomeArtwork } from './HomeArtwork';
import { otherLanguage, pages } from '../../i18n/site';
import { useI18n } from '../../i18n/useI18n';
import {
  getLocalizedDocumentPreset,
  getLocalizedPresetCategory,
  getLocalizedStarterTemplate,
} from '../../i18n/domainLabels';
import './home.css';

interface HomeProps {
  projects: ReturnType<typeof useProjectLifecycle>;
  workspace: ReturnType<typeof useWorkspaceDocuments>;
  modalOpen: boolean;
  onNew: (preset?: DocumentPreset, image?: File) => void;
  onOpenTemplate?: (templateId: string) => void;
  onReturn: (id: string) => void;
  onSettings: () => void;
  onError: (message: string) => void;
}

const sectionDefs = [
  { id: 'recent', icon: House },
  { id: 'favorites', icon: Star },
  { id: 'drafts', icon: History },
] as const;

const categoryValues = ['featured', 'social', 'web', 'print', 'photo'] as const;
const imageTypes = '.jpg,.jpeg,.png,.webp,.gif,.avif,.bmp,.tif,.tiff,.exr';

function loadFavorites(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
    if (Array.isArray(stored)) return stored.filter(key => typeof key === 'string');
  } catch { /* Local storage may be disabled. */ }
  return [];
}

function QuickStart({ onNew }: Pick<HomeProps, 'onNew'>) {
  const { tr, locale } = useI18n();
  const [category, setCategory] = useState<string>('featured');
  const categories = categoryValues.map(value => ({
    value,
    label: getLocalizedPresetCategory(
      value,
      value === 'featured' ? 'Destacados'
        : value === 'social' ? 'Redes sociales'
        : value === 'web' ? 'Pantallas'
        : value === 'print' ? 'Impresión'
        : 'Fotografía',
      locale
    ),
  }));
  const presets = category === 'featured'
    ? DOCUMENT_PRESETS.filter(p => p.featuredOrder).sort((a, b) => (a.featuredOrder ?? 0) - (b.featuredOrder ?? 0))
    : DOCUMENT_PRESETS.filter(p => p.category === category);
  return (
    <section className="home-quick">
      <div className="home-heading">
        <h2>{tr('Creación rápida', 'Quick start')}</h2>
        <StyledSelect value={category} options={categories} onChange={setCategory}
          ariaLabel={tr('Categoría de formatos', 'Format category')} className="home-select" size="md" testId="home-category" />
      </div>
      <div className="home-presets">
        {presets.map(p => {
          const localizedPreset = getLocalizedDocumentPreset(p, locale);
          return (
            <button key={p.name} onClick={() => onNew(p)} title={localizedPreset.name}>
              <span className="home-format" aria-hidden="true">
                <span style={{ aspectRatio: p.width / p.height, width: p.width >= p.height ? '2em' : 'auto',
                  height: p.height > p.width ? '2em' : 'auto' }} />
              </span>
              <span className="home-meta">
                <strong>{localizedPreset.shortName}</strong>
                <small>{p.width} × {p.height} {p.unit}</small>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function StarterTemplates({ onOpenTemplate }: { onOpenTemplate: (id: string) => void }) {
  const { tr, locale } = useI18n();
  return (
    <section className="home-templates" data-testid="home-templates">
      <div className="home-heading">
        <h2>{tr('Plantillas de proyecto', 'Project templates')}</h2>
      </div>
      <div className="home-templates-grid">
        {PROJECT_STARTER_TEMPLATES.map(tpl => {
          const localized = getLocalizedStarterTemplate(tpl, locale);
          return (
            <button
              key={tpl.id}
              type="button"
              className="home-template-card"
              data-testid={`home-template-${tpl.id}`}
              onClick={() => onOpenTemplate(tpl.id)}
              title={`${localized.name} · ${localized.subtitle}`}
            >
              <span
                className="home-template-swatch"
                style={{ ['--tpl-accent' as string]: tpl.accentColor }}
                aria-hidden="true"
              >
                <span />
                <i />
              </span>
              <span className="home-meta">
                <strong>{localized.name}</strong>
                <small>{tpl.width} × {tpl.height} · {tpl.colorLabel}</small>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function HomeScreen({ projects, workspace, modalOpen, onNew, onOpenTemplate, onReturn, onSettings, onError }: HomeProps) {
  const { t, tr, locale, setLocale } = useI18n();
  const page = pages[locale];
  const other = otherLanguage(locale);
  const { recentProjects, recoveryDrafts } = projects;
  const { tabs, activeTabId } = workspace;
  const [sectionId, setSectionId] = useState<'recent' | 'favorites' | 'drafts'>('recent');
  const [favorites, setFavorites] = useState(loadFavorites);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<string>('recent');
  const [list, setList] = useState(false);
  const { handles, reopen } = useRecentFiles(recentProjects, onError);

  const sections = sectionDefs.map(s => ({
    ...s,
    name: s.id === 'recent' ? t.nav.home : s.id === 'favorites' ? tr('Favoritos', 'Favorites') : tr('Borradores', 'Drafts'),
    title: s.id === 'recent' ? tr('Proyectos recientes', 'Recent projects') : s.id === 'favorites' ? tr('Favoritos', 'Favorites') : tr('Borradores', 'Drafts'),
  }));
  const section = sections.find(s => s.id === sectionId) ?? sections[0];
  const sortOptions = [
    { value: 'recent', label: tr('Más recientes', 'Most recent') },
    { value: 'name', label: tr('Nombre (A–Z)', 'Name (A–Z)') },
    { value: 'old', label: tr('Más antiguos', 'Oldest first') },
  ];

  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const scroll = useRef<HTMLElement>(null);

  const openFile = (file: File, handle?: LocalFileHandle | null) => {
    if (isCamaleonProjectFileName(file.name) || /\.psd$/i.test(file.name)) {
      projects.handleRequestOpenProjectFile(file, handle);
    } else if (imageTypes.split(',').some(ext => file.name.toLowerCase().endsWith(ext))) {
      onNew(undefined, file);
    } else {
      onError(tr('Formato no compatible. Elige un proyecto CAMI, un PSD o una imagen.', 'Unsupported format. Choose a CAMI project, PSD, or image file.'));
    }
  };
  const [loadingExample, setLoadingExample] = useState(false);
  const exampleRequest = useRef<AbortController | null>(null);
  useEffect(() => () => exampleRequest.current?.abort(), []);

  const openNeobot = async () => {
    if (exampleRequest.current) return;
    const request = new AbortController();
    exampleRequest.current = request;
    setLoadingExample(true);
    try {
      const response = await fetch('/examples/NEOBOT.psd', { signal: request.signal });
      if (!response.ok) throw new Error(String(response.status));
      const blob = await response.blob();
      if (!request.signal.aborted) {
        openFile(new File([blob], 'NEOBOT.psd', { type: 'image/vnd.adobe.photoshop' }));
      }
    } catch {
      if (!request.signal.aborted) onError(tr('No se pudo descargar NEOBOT.', 'Could not download NEOBOT.'));
    } finally {
      exampleRequest.current = null;
      if (!request.signal.aborted) setLoadingExample(false);
    }
  };

  const reopenProject = async (handle: LocalFileHandle) => {
    const file = await reopen(handle);
    if (file && input.current) openFile(file, handle);
  };

  const pick = async () => {
    const result = await pickOpenLocalProjectOrPsd(undefined, true);
    if (result.status === 'ok') openFile(result.file, result.handle);
    if (result.status === 'unsupported') input.current?.click();
  };
  useEffect(() => {
    if (modalOpen) return;
    function shortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== 'o' && key !== 'n') return;
      event.preventDefault();
      if (key === 'o') openButton.current?.click();
      else onNew();
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, [modalOpen, onNew]);

  const toggleFavorite = (id: string) => {
    const saved = favorites.filter(f => recentProjects.some(item => (item.docId || item.id) === f));
    const next = saved.includes(id) ? saved.filter(f => f !== id) : [...saved, id];
    setFavorites(next);
    try { localStorage.setItem(FAVORITES_KEY, JSON.stringify(next)); } catch { /* Session only. */ }
  };

  const drafts = section.id === 'drafts';
  const seen = new Set<string>();
  const entries = drafts ? recoveryDrafts.map(draft => {
    const recent = recentProjects.find(r => r.sessionId === draft.sessionId);
    return { ...draft, id: draft.sessionId, name: draft.documentName, docId: undefined,
      thumbnailDataUrl: recent?.thumbnailDataUrl };
  }) : recentProjects.filter(item => {
    const id = item.docId || item.id;
    if (seen.has(id)) return false;
    seen.add(id);
    return section.id !== 'favorites' || favorites.includes(id);
  });
  const results = entries.filter(r => r.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, locale === 'en' ? 'en' : 'es', { numeric: true })
      : sort === 'old' ? a.updatedAt - b.updatedAt : b.updatedAt - a.updatedAt);

  return (
    <div className="home-screen" data-testid="home-screen" inert={modalOpen}
      onDragOver={e => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDragging(true);
      }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDragEnd={() => setDragging(false)}
      onDrop={e => {
        e.preventDefault();
        setDragging(false);
        if (e.dataTransfer.files.length > 1) onError(tr('Abre un archivo a la vez.', 'Open one file at a time.'));
        else if (e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]);
      }}>
      <input hidden ref={input} type="file" data-testid="home-file" accept={'.cami,.camaleon,.psd,' + imageTypes}
        onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) openFile(file);
        }} />
      <aside>
        <div className="home-brand"><span aria-hidden="true" />Camaleon</div>
        <nav aria-label={tr('Proyectos', 'Projects')}>
          {sections.map(item => (
            <button key={item.id} aria-current={section.id === item.id ? 'page' : undefined}
              onClick={() => { setSectionId(item.id); setSearch(''); scroll.current?.scrollTo(0, 0); }}>
              <item.icon />{item.name}
              {item.id === 'drafts' && recoveryDrafts.length > 0 && <small>{recoveryDrafts.length}</small>}
            </button>
          ))}
        </nav>
        {tabs.length > 0 && (
          <details open>
            <summary><ChevronDown />{tr('Abiertos', 'Open')} ({tabs.length})</summary>
            {tabs.map(tab => (
              <button key={tab.tabId} onClick={() => onReturn(tab.tabId)} title={tab.doc.name}>
                <FileImage /><span>{tab.doc.name}</span>{tab.historyState.hasUnsavedChanges && <i title={tr('Sin guardar', 'Unsaved')} />}
              </button>
            ))}
          </details>
        )}
        <div className="home-footer">
          <button aria-label={tr('Abrir ejemplo', 'Open example')} data-testid="home-neobot" onClick={openNeobot} disabled={loadingExample}
            title={tr('Abrir ejemplo · NEOBOT (PSD)', 'Open example · NEOBOT (PSD)')}>
            <FileImage /><span>{loadingExample ? tr('Descargando…', 'Downloading…') : tr('Abrir ejemplo', 'Open example')}
              <small className="home-example-info">NEOBOT · PSD · 10.8 MiB</small>
            </span>
          </button>
          {tabs.length ? (
            <button title={tr('Volver al editor', 'Back to editor')} onClick={() => onReturn(activeTabId)}>
              <ArrowLeft />{tr('Volver al editor', 'Back to editor')}
            </button>
          ) : (
            <button title={tr('Demo básica', 'Basic demo')} data-testid="home-example" onClick={workspace.openExample}>
              <Shapes />{tr('Demo básica', 'Basic demo')}
            </button>
          )}
          <button onClick={onSettings} title={t.nav.settings}><Settings2 />{t.nav.settings}</button>
        </div>
      </aside>
      <main ref={scroll}>
        <div className="home-content">
          <header>
            <HomeArtwork />
            <div className="home-intro">
              <h1>{page.heading}</h1>
              <div className="home-actions">
                <button onClick={() => onNew()}><Plus />{tr('Nuevo proyecto', 'New project')}</button>
                <button ref={openButton} onClick={pick}><FolderOpen />{tr('Abrir archivo', 'Open file')}</button>
              </div>
            </div>
          </header>
          {section.id === 'recent' && (
            <>
              <QuickStart onNew={onNew} />
              <StarterTemplates onOpenTemplate={id => (onOpenTemplate ? onOpenTemplate(id) : workspace.openStarterTemplate(id))} />
            </>
          )}
          <section className="home-projects" data-nosnippet="">
            <div className="home-heading">
              <h2>{section.title}</h2>
              {entries.length > 0 && (
                <div className="home-tools">
                  <label><Search /><input type="search" placeholder={t.common.search} aria-label={tr('Buscar proyectos', 'Search projects')}
                    value={search} onChange={e => setSearch(e.target.value)} />
                    {search && <button aria-label={tr('Limpiar búsqueda', 'Clear search')} onClick={() => setSearch('')}><X /></button>}
                  </label>
                  <StyledSelect value={sort} options={sortOptions} onChange={setSort} className="home-select"
                    size="md" ariaLabel={tr('Ordenar proyectos', 'Sort projects')} testId="home-order" />
                  <div role="group" aria-label={tr('Vista', 'View')}>
                    <button aria-pressed={!list} aria-label={tr('Cuadrícula', 'Grid')} title={tr('Cuadrícula', 'Grid')} onClick={() => setList(false)}><LayoutGrid /></button>
                    <button aria-pressed={list} aria-label={tr('Lista', 'List')} title={tr('Lista', 'List')} onClick={() => setList(true)}><List /></button>
                  </div>
                </div>
              )}
            </div>
            {results.length ? (
              <div className={list ? 'home-list' : 'home-grid'}>
                {results.map(item => {
                  const key = item.docId || item.id;
                  const favorite = favorites.includes(key);
                  const tab = tabs.find(wsTab => item.sessionId === makeWorkspaceTabRecoverySessionId(getTabRecoverySessionId(), wsTab.tabId))
                    ?? tabs.find(wsTab => wsTab.doc.id === item.docId);
                  const draft = recoveryDrafts.find(d => d.sessionId === item.sessionId);
                  const handle = 'fileKey' in item && item.fileKey ? handles.get(item.fileKey) : undefined;
                  const status = tab
                    ? tr('Abierto', 'Open')
                    : draft
                    ? tr('Borrador', 'Draft')
                    : handle
                    ? tr('Abrir .cami', 'Open .cami')
                    : tr('Volver a elegir archivo', 'Locate file again');
                  return (
                    <article key={key} data-testid="home-project">
                      <button title={item.name + ' · ' + status} onClick={() => {
                        if (tab) onReturn(tab.tabId);
                        else if (draft) void projects.handleOpenRecoveryDraftSession(draft.sessionId);
                        else if (handle) void reopenProject(handle);
                        else void pick();
                      }}>
                        <span className="home-preview">
                          {isSafeThumbnailDataUrl(item.thumbnailDataUrl) ? <img src={item.thumbnailDataUrl} alt="" /> : <FileImage />}
                        </span>
                        <span className="home-meta">
                          <strong>{tab?.doc.name || item.name}</strong>
                          <small>{tab?.doc.width ?? item.width} × {tab?.doc.height ?? item.height} px</small>
                        </span>
                        <span className="home-status">{status}</span>
                        <time>{new Date(item.updatedAt).toLocaleDateString(locale === 'en' ? 'en-US' : 'es-CO', { day: 'numeric', month: 'short', year: 'numeric' })}</time>
                      </button>
                      {!drafts && (
                        <button
                          className="home-star"
                          aria-label={favorite ? tr('Quitar de favoritos', 'Remove from favorites') : tr('Añadir a favoritos', 'Add to favorites')}
                          aria-pressed={favorite}
                          onClick={() => toggleFavorite(key)}
                        >
                          <Star />
                        </button>
                      )}
                    </article>
                  );
                })}
              </div>
            ) : section.id === 'recent' && !entries.length ? (
              <button className="home-empty" onClick={pick}>
                <span><ImagePlus /></span>
                <strong>{tr('Arrastra un archivo aquí', 'Drop a file here')}</strong>
                <small>CAMI · PSD · PNG · JPG · WebP</small>
              </button>
            ) : (
              <div className="home-empty"><span>{search ? <Search /> : drafts ? <History /> : <Star />}</span>
                {search
                  ? tr('Sin resultados', 'No results')
                  : drafts
                  ? tr('No hay borradores', 'No recovery drafts')
                  : tr('Aún no tienes favoritos', 'No favorites yet')}
              </div>
            )}
          </section>
          <footer className="home-guide">
            <details>
              <summary><ChevronDown />{page.guide}</summary>
              <dl>
                {page.tips.map(([label, tip]) => (
                  <div key={label}><dt>{label}</dt><dd>{tip}</dd></div>
                ))}
              </dl>
            </details>
            <a href={pages[other].path} hrefLang={other} lang={other}
              onClick={event => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                setLocale(other);
              }}>
              {pages[other].language}
            </a>
          </footer>
        </div>
      </main>
      {dragging && <div className="home-drop"><Files />{tr('Suelta el archivo para abrirlo', 'Drop the file to open it')}</div>}
    </div>
  );
}
