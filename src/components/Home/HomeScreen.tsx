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

const sections = [
  { id: 'recent', name: 'Inicio', title: 'Proyectos recientes', icon: House },
  { id: 'favorites', name: 'Favoritos', title: 'Favoritos', icon: Star },
  { id: 'drafts', name: 'Borradores', title: 'Borradores', icon: History },
] as const;
const categories = [
  { value: 'featured', label: 'Destacados' },
  { value: 'social', label: 'Redes sociales' },
  { value: 'web', label: 'Pantallas' },
  { value: 'print', label: 'Impresión' },
  { value: 'photo', label: 'Fotografía' },
] as const;
const sortOptions = [
  { value: 'recent', label: 'Más recientes' },
  { value: 'name', label: 'Nombre (A–Z)' },
  { value: 'old', label: 'Más antiguos' },
] as const;
const imageTypes = '.jpg,.jpeg,.png,.webp,.gif,.avif,.bmp,.tif,.tiff,.exr';

function loadFavorites(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]');
    if (Array.isArray(stored)) return stored.filter(key => typeof key === 'string');
  } catch { /* Local storage may be disabled. */ }
  return [];
}

function QuickStart({ onNew }: Pick<HomeProps, 'onNew'>) {
  const [category, setCategory] = useState<string>('featured');
  const presets = category === 'featured'
    ? DOCUMENT_PRESETS.filter(p => p.featuredOrder).sort((a, b) => (a.featuredOrder ?? 0) - (b.featuredOrder ?? 0))
    : DOCUMENT_PRESETS.filter(p => p.category === category);
  return (
    <section className="home-quick">
      <div className="home-heading">
        <h2>Creación rápida</h2>
        <StyledSelect value={category} options={categories} onChange={setCategory}
          ariaLabel="Categoría de formatos" className="home-select" size="md" testId="home-category" />
      </div>
      <div className="home-presets">
        {presets.map(p => (
          <button key={p.name} onClick={() => onNew(p)} title={p.name}>
            <span className="home-format" aria-hidden="true">
              <span style={{ aspectRatio: p.width / p.height, width: p.width >= p.height ? '2em' : 'auto',
                height: p.height > p.width ? '2em' : 'auto' }} />
            </span>
            <span className="home-meta">
              <strong>{p.shortName}</strong>
              <small>{p.width} × {p.height} {p.unit}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function StarterTemplates({ onOpenTemplate }: { onOpenTemplate: (id: string) => void }) {
  return (
    <section className="home-templates" data-testid="home-templates">
      <div className="home-heading">
        <h2>Plantillas de proyecto</h2>
      </div>
      <div className="home-templates-grid">
        {PROJECT_STARTER_TEMPLATES.map(tpl => (
          <button
            key={tpl.id}
            type="button"
            className="home-template-card"
            data-testid={`home-template-${tpl.id}`}
            onClick={() => onOpenTemplate(tpl.id)}
            title={`${tpl.name} · ${tpl.subtitle}`}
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
              <strong>{tpl.name}</strong>
              <small>{tpl.width} × {tpl.height} · {tpl.colorLabel}</small>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function HomeScreen({ projects, workspace, modalOpen, onNew, onOpenTemplate, onReturn, onSettings, onError }: HomeProps) {
  const { recentProjects, recoveryDrafts } = projects;
  const { tabs, activeTabId } = workspace;
  const [section, setSection] = useState<typeof sections[number]>(sections[0]);
  const [favorites, setFavorites] = useState(loadFavorites);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<string>('recent');
  const [list, setList] = useState(false);
  const { handles, reopen } = useRecentFiles(recentProjects, onError);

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
      onError('Formato no compatible. Elige un proyecto CAMI, un PSD o una imagen.');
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
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'es', { numeric: true })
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
        if (e.dataTransfer.files.length > 1) onError('Abre un archivo a la vez.');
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
        <nav aria-label="Proyectos">
          {sections.map(item => (
            <button key={item.id} aria-current={section.id === item.id ? 'page' : undefined}
              onClick={() => { setSection(item); setSearch(''); scroll.current?.scrollTo(0, 0); }}>
              <item.icon />{item.name}
              {item.id === 'drafts' && recoveryDrafts.length > 0 && <small>{recoveryDrafts.length}</small>}
            </button>
          ))}
        </nav>
        {tabs.length > 0 && (
          <details open>
            <summary><ChevronDown />Abiertos ({tabs.length})</summary>
            {tabs.map(tab => (
              <button key={tab.tabId} onClick={() => onReturn(tab.tabId)} title={tab.doc.name}>
                <FileImage /><span>{tab.doc.name}</span>{tab.historyState.hasUnsavedChanges && <i title="Sin guardar" />}
              </button>
            ))}
          </details>
        )}
        <div className="home-footer">
          {tabs.length ? <button title="Volver al editor" onClick={() => onReturn(activeTabId)}><ArrowLeft />Volver al editor</button>
            : <button title="Abrir ejemplo" data-testid="home-example" onClick={workspace.openExample}><Shapes />Abrir ejemplo</button>}
          <button onClick={onSettings} title="Configuración"><Settings2 />Configuración</button>
        </div>
      </aside>
      <main ref={scroll}>
        <div className="home-content">
          <header>
            <HomeArtwork />
            <div className="home-intro">
              <h1>¿Qué vas a crear?</h1>
              <div className="home-actions">
                <button onClick={() => onNew()}><Plus />Nuevo proyecto</button>
                <button ref={openButton} onClick={pick}><FolderOpen />Abrir archivo</button>
              </div>
            </div>
          </header>
          {section.id === 'recent' && (
            <>
              <QuickStart onNew={onNew} />
              <StarterTemplates onOpenTemplate={id => (onOpenTemplate ? onOpenTemplate(id) : workspace.openStarterTemplate(id))} />
            </>
          )}
          <section className="home-projects">
            <div className="home-heading">
              <h2>{section.title}</h2>
              {entries.length > 0 && (
                <div className="home-tools">
                  <label><Search /><input type="search" placeholder="Buscar" aria-label="Buscar proyectos"
                    value={search} onChange={e => setSearch(e.target.value)} />
                    {search && <button aria-label="Limpiar búsqueda" onClick={() => setSearch('')}><X /></button>}
                  </label>
                  <StyledSelect value={sort} options={sortOptions} onChange={setSort} className="home-select"
                    size="md" ariaLabel="Ordenar proyectos" testId="home-order" />
                  <div role="group" aria-label="Vista">
                    <button aria-pressed={!list} aria-label="Cuadrícula" title="Cuadrícula" onClick={() => setList(false)}><LayoutGrid /></button>
                    <button aria-pressed={list} aria-label="Lista" title="Lista" onClick={() => setList(true)}><List /></button>
                  </div>
                </div>
              )}
            </div>
            {results.length ? (
              <div className={list ? 'home-list' : 'home-grid'}>
                {results.map(item => {
                  const key = item.docId || item.id;
                  const favorite = favorites.includes(key);
                  const tab = tabs.find(t => item.sessionId === makeWorkspaceTabRecoverySessionId(getTabRecoverySessionId(), t.tabId))
                    ?? tabs.find(t => t.doc.id === item.docId);
                  const draft = recoveryDrafts.find(d => d.sessionId === item.sessionId);
                  const handle = 'fileKey' in item && item.fileKey ? handles.get(item.fileKey) : undefined;
                  const status = tab ? 'Abierto' : draft ? 'Borrador' : handle ? 'Abrir .cami' : 'Volver a elegir archivo';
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
                        <time>{new Date(item.updatedAt).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' })}</time>
                      </button>
                      {!drafts && <button className="home-star" aria-label={favorite ? 'Quitar de favoritos' : 'Añadir a favoritos'}
                        aria-pressed={favorite} onClick={() => toggleFavorite(key)}><Star /></button>}
                    </article>
                  );
                })}
              </div>
            ) : section.id === 'recent' && !entries.length ? (
              <button className="home-empty" onClick={pick}>
                <span><ImagePlus /></span>
                <strong>Arrastra un archivo aquí</strong>
                <small>CAMI · PSD · PNG · JPG · WebP</small>
              </button>
            ) : (
              <div className="home-empty"><span>{search ? <Search /> : drafts ? <History /> : <Star />}</span>
                {search ? 'Sin resultados' : drafts ? 'No hay borradores' : 'Aún no tienes favoritos'}
              </div>
            )}
          </section>
        </div>
      </main>
      {dragging && <div className="home-drop"><Files />Suelta el archivo para abrirlo</div>}
    </div>
  );
}
