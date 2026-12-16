import React, { useRef, useState, useEffect } from 'react';
import {
  FilePlus2,
  FolderOpen,
  Save,
  ImagePlus,
  FileCode,
  Download,
  Layers,
  ChevronDown,
  Trash2,
  Type,
  RotateCcw,
  Clock,
} from 'lucide-react';
import { Submenu } from './Submenu';
import type { NavbarProps } from './types';

type FileMenuProps = Pick<NavbarProps,
  'onNewDocument' | 'onOpenProjectFile' | 'onOpenProjectPicker' | 'linkedFileName'
  | 'onSaveProject' | 'onSaveProjectAs' | 'onSaveProjectCopy' | 'onImportImage'
  | 'onImportFiles' | 'onImportSvg' | 'onOpenExportModal' | 'onOpenPbrBatchExport'
  | 'onOpenFontsModal' | 'recentProjects' | 'recoveryDrafts' | 'onOpenRecoveryDraft'
  | 'onDiscardDraft' | 'onClearRecentProjects'
> & {
  activeMenu: string | null;
  toggleMenu: (name: string) => void;
  closeMenu: () => void;
  fileMenuRef: React.RefObject<HTMLDivElement | null>;
  saveShortcut: string;
};

export function FileMenu({
  activeMenu, toggleMenu, closeMenu, fileMenuRef, saveShortcut,
  onNewDocument,
  onOpenProjectFile,
  onOpenProjectPicker,
  linkedFileName,
  onSaveProject,
  onSaveProjectAs,
  onSaveProjectCopy,
  onImportImage,
  onImportFiles,
  onImportSvg,
  onOpenExportModal,
  onOpenPbrBatchExport,
  onOpenFontsModal,
  recentProjects = [],
  recoveryDrafts = [],
  onOpenRecoveryDraft,
  onDiscardDraft,
  onClearRecentProjects,
}: FileMenuProps) {
  const [archivoSubmenu, setArchivoSubmenu] = useState<string | null>(null);
  useEffect(() => {
    if (activeMenu !== 'archivo') setArchivoSubmenu(null);
  }, [activeMenu]);

  const projectFileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const svgInputRef = useRef<HTMLInputElement>(null);
  const openProjectPicker = () => {
    closeMenu();
    const openInput = () => projectFileInputRef.current?.click();
    if (onOpenProjectPicker) onOpenProjectPicker(openInput);
    else openInput();
  };

  const handleProjectFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onOpenProjectFile(file);
      e.target.value = '';
    }
  };

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
    if (selectedFiles.length > 0) {
      if (onImportFiles) {
        onImportFiles(selectedFiles);
      } else {
        for (const f of selectedFiles) {
          onImportImage(f);
        }
      }
      e.target.value = '';
    }
  };

  const handleSvgFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 15 * 1024 * 1024) {
        onImportSvg('');
        e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          onImportSvg(reader.result);
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    }
  };

  return (
    <>
      {/* Hidden file inputs */}
      <input
        ref={projectFileInputRef}
        type="file"
        accept=".cami,.camaleon,.psd,application/zip,image/vnd.adobe.photoshop"
        onChange={handleProjectFileChange}
        className="hidden"
      />
      <input
        ref={imageInputRef}
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.svg"
        onChange={handleImageFileChange}
        className="hidden"
      />
      <input
        ref={svgInputRef}
        type="file"
        accept=".svg,image/svg+xml"
        onChange={handleSvgFileChange}
        className="hidden"
      />

      <div ref={fileMenuRef} className="relative">
        <button
          onClick={() => toggleMenu('archivo')}
          aria-expanded={activeMenu === 'archivo'}
          aria-haspopup="menu"
          className={`px-2.5 py-1 rounded hover:bg-neutral-800 transition flex items-center gap-1 ${
            activeMenu === 'archivo' ? 'bg-neutral-800 text-white font-medium' : 'text-neutral-300'
          }`}
        >
          <span>Archivo</span>
          <ChevronDown className="w-3 h-3 opacity-60" />
        </button>

        {activeMenu === 'archivo' && (
          <div className="absolute left-0 top-full mt-1 w-60 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 z-[110] animate-in fade-in-50 duration-100 text-neutral-200">
            <button
              onClick={() => {
                closeMenu();
                onNewDocument();
              }}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
            >
              <span className="flex items-center gap-2">
                <FilePlus2 className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                <span>Nuevo archivo...</span>
              </span>
              <span className="text-[11px] text-neutral-500 font-mono">Ctrl+N</span>
            </button>

            <button
              onClick={openProjectPicker}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
            >
              <span className="flex items-center gap-2">
                <FolderOpen className="w-3.5 h-3.5 text-blue-400" />
                <span>Abrir proyecto / PSD...</span>
              </span>
              <span className="text-[11px] text-neutral-500 font-mono">Ctrl+O</span>
            </button>

            <Submenu
              id="recent-projects"
              active={archivoSubmenu}
              setActive={setArchivoSubmenu}
              icon={<Clock className="w-3.5 h-3.5 text-amber-400" />}
              label="Archivos recientes"
              count={recentProjects.length}
            >
              <div className="px-3 py-1 flex items-center justify-between">
                <span className="text-[11px] uppercase font-semibold text-neutral-500">
                  Archivos recientes
                </span>
                {recentProjects.length > 0 && onClearRecentProjects && (
                  <button
                    type="button"
                    onClick={onClearRecentProjects}
                    className="text-[11px] text-neutral-500 hover:text-neutral-300"
                  >
                    Limpiar
                  </button>
                )}
              </div>

              {recentProjects.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-neutral-500 italic">
                  Sin archivos recientes registrados aún.
                </div>
              ) : (
                recentProjects.map(item => {
                  const draft = item.sessionId && onOpenRecoveryDraft
                    ? recoveryDrafts.find(d => d.sessionId === item.sessionId)
                    : undefined;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (draft) {
                          closeMenu();
                          onOpenRecoveryDraft?.(draft.sessionId);
                        } else {
                          openProjectPicker();
                        }
                      }}
                      className="w-full px-3 py-1.5 hover:bg-neutral-800 text-left flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] text-neutral-200 truncate">{item.name}</div>
                        <div className="text-[11px] text-neutral-500">
                          {item.width}×{item.height}px · {item.source.toUpperCase()}
                        </div>
                        <div className="text-[11px] text-neutral-300">
                          {draft ? 'Restaurar borrador' : 'Volver a elegir archivo'}
                        </div>
                      </div>
                      <span className="text-[11px] text-neutral-500 shrink-0">
                        {new Date(item.updatedAt).toLocaleDateString()}
                      </span>
                    </button>
                  );
                })
              )}
            </Submenu>

            <Submenu
              id="recovery-files"
              active={archivoSubmenu}
              setActive={setArchivoSubmenu}
              icon={<RotateCcw className="w-3.5 h-3.5 text-emerald-400" />}
              label="Recuperar archivos"
              count={recoveryDrafts.length}
            >
              <div className="px-3 py-1 text-[11px] uppercase font-semibold text-emerald-400">
                Borradores auto-guardados ({recoveryDrafts.length})
              </div>

              {recoveryDrafts.length === 0 ? (
                <div className="px-3 py-2 text-[11px] text-neutral-500 italic">
                  Sin archivos para recuperar disponibles.
                </div>
              ) : (
                recoveryDrafts.map(draft => (
                  <div
                    key={draft.sessionId}
                    className="flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        closeMenu();
                        onOpenRecoveryDraft?.(draft.sessionId);
                      }}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="text-[11px] font-medium text-neutral-100 truncate">
                        {draft.documentName}
                      </div>
                      <div className="text-[11px] text-neutral-400">
                        {draft.width}×{draft.height}px ·{' '}
                        {new Date(draft.updatedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </button>
                    {onDiscardDraft && (
                      <button
                        type="button"
                        aria-label={`Descartar borrador ${draft.documentName}`}
                        title="Descartar borrador"
                        onClick={e => {
                          e.stopPropagation();
                          onDiscardDraft(draft.sessionId);
                        }}
                        className="p-1 text-neutral-500 hover:text-red-400 rounded"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </Submenu>

            <div className="my-1 border-t border-neutral-800" />

            <button
              onClick={() => {
                closeMenu();
                onSaveProject();
              }}
              title={
                linkedFileName
                  ? `Sobrescribir directamente en disco: ${linkedFileName}`
                  : 'Guardar proyecto (.cami)'
              }
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Save className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                <span className="truncate">
                  {linkedFileName ? 'Guardar (en disco)' : 'Guardar'}
                </span>
              </span>
              <span className="text-[11px] text-neutral-500 font-mono shrink-0">{saveShortcut}</span>
            </button>

            <button
              onClick={() => {
                closeMenu();
                onSaveProjectAs();
              }}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
            >
              <span className="flex items-center gap-2 pl-5">
                <span>Guardar como...</span>
              </span>
              <span className="text-[11px] text-neutral-500 font-mono">Ctrl+Shift+S</span>
            </button>

            <button
              onClick={() => {
                closeMenu();
                onSaveProjectCopy();
              }}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
            >
              <span className="flex items-center gap-2 pl-5">
                <span>Guardar una copia</span>
              </span>
            </button>

            <div className="my-1 border-t border-neutral-800" />

            <button
              onClick={() => {
                closeMenu();
                imageInputRef.current?.click();
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
            >
              <ImagePlus className="w-3.5 h-3.5 text-indigo-400" />
              <span>Importar imagen como capa...</span>
            </button>

            <button
              onClick={() => {
                closeMenu();
                svgInputRef.current?.click();
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
            >
              <FileCode className="w-3.5 h-3.5 text-amber-400" />
              <span>Importar SVG vectorial...</span>
            </button>

            <button
              onClick={() => {
                closeMenu();
                onOpenFontsModal?.();
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
            >
              <Type className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              <span>Instalar fuentes personalizadas...</span>
            </button>

            <div className="my-1 border-t border-neutral-800" />

            <button
              onClick={() => {
                closeMenu();
                onOpenExportModal();
              }}
              className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] font-medium text-left"
            >
              <span className="flex items-center gap-2">
                <Download className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                <span>Exportar como...</span>
              </span>
              <span className="text-[11px] font-mono text-[var(--camaleon-accent)]">PNG/PDF/PSD</span>
            </button>

            {onOpenPbrBatchExport && (
              <button
                type="button"
                data-testid="menu-archivo-pbr-pack"
                onClick={() => {
                  closeMenu();
                  onOpenPbrBatchExport();
                }}
                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-neutral-200 text-left"
              >
                <span className="flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-sky-400" />
                  <span>Exportar Pack PBR 3D...</span>
                </span>
                <span className="text-[11px] font-mono text-sky-300">8/16b ZIP</span>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
