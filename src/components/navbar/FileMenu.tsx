import React, { useRef } from 'react';
import {
  FilePlus2,
  FolderOpen,
  Save,
  ImagePlus,
  Download,
  Layers,
  Trash2,
  RotateCcw,
  Clock,
} from 'lucide-react';
import { Item, Divider, Menu, useCloseMenu } from './Menu';
import { useRecentFiles } from '../../hooks/useRecentFiles';
import { Submenu } from './Submenu';
import type { NavbarProps } from './types';
import { useI18n } from '../../i18n/useI18n';

export function FileMenu({
  saveKey, onFileError,
  onNewDocument,
  onOpenProjectFile,
  onOpenProjectPicker,
  linkedFileName,
  onSaveProject,
  onSaveProjectAs,
  onSaveProjectCopy,
  onImportFiles,
  onOpenExportModal,
  onOpenPbrBatchExport,
  recentProjects = [],
  recoveryDrafts = [],
  onOpenRecoveryDraft,
  onDiscardDraft,
  onClearRecentProjects,
}: NavbarProps & { saveKey: string }) {
  const closeMenu = useCloseMenu();
  const { t, tr, locale } = useI18n();
  const { handles, reopen } = useRecentFiles(recentProjects, onFileError);
  const projectFileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const openProjectPicker = () => {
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
    if (selectedFiles.length) onImportFiles(selectedFiles);
    e.target.value = '';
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
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/tiff,.svg,.tif,.tiff,.exr,.dng,.raw,.cr2,.nef,.arw,.orf,.rw2"
        onChange={handleImageFileChange}
        className="hidden"
      />
      <Menu id="archivo" label={t.nav.file}>
        <Item label={tr('Nuevo archivo...', 'New file...')} icon={<FilePlus2/>} shortcut="Ctrl+N" onSelect={onNewDocument}/>
        <Item label={tr('Abrir proyecto / PSD...', 'Open project / PSD...')} icon={<FolderOpen/>} shortcut="Ctrl+O" onSelect={openProjectPicker}/>
        <Submenu
          id="recent-projects"
          icon={<Clock className="w-3.5 h-3.5 text-amber-400" />}
          label={tr('Archivos recientes', 'Recent files')}
          count={recentProjects.length}
        >
          <div className="px-3 py-1 flex items-center justify-between">
            <span className="text-[11px] uppercase font-semibold text-neutral-500">
              {tr('Archivos recientes', 'Recent files')}
            </span>
            {recentProjects.length > 0 && onClearRecentProjects && (
              <button
                type="button"
                title={tr('Limpiar recientes y favoritos', 'Clear recent files and favorites')}
                onClick={onClearRecentProjects}
                className="text-[11px] text-neutral-500 hover:text-neutral-300"
              >
                {t.common.clear}
              </button>
            )}
          </div>

          {recentProjects.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-neutral-500 italic">
              {tr('Sin archivos recientes.', 'No recent files.')}
            </div>
          ) : (
            recentProjects.map(item => {
              const handle = item.fileKey ? handles.get(item.fileKey) : undefined;
              const draft = item.sessionId && onOpenRecoveryDraft
                ? recoveryDrafts.find(d => d.sessionId === item.sessionId)
                : undefined;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={async () => {
                    if (draft) {
                      closeMenu();
                      onOpenRecoveryDraft?.(draft.sessionId);
                    } else if (handle) {
                      closeMenu();
                      const file = await reopen(handle);
                      if (file) onOpenProjectFile(file, handle);
                    } else {
                      closeMenu();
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
                      {draft
                        ? tr('Restaurar borrador', 'Restore draft')
                        : handle
                        ? tr('Abrir archivo', 'Open file')
                        : tr('Volver a elegir archivo', 'Locate file again')}
                    </div>
                  </div>
                  <span className="text-[11px] text-neutral-500 shrink-0">
                    {new Date(item.updatedAt).toLocaleDateString(locale === 'en' ? 'en-US' : 'es-ES')}
                  </span>
                </button>
              );
            })
          )}
        </Submenu>

        <Submenu
          id="recovery-files"
          icon={<RotateCcw className="w-3.5 h-3.5 text-emerald-400" />}
          label={tr('Recuperar archivos', 'Recover files')}
          count={recoveryDrafts.length}
        >
          <div className="px-3 py-1 text-[11px] uppercase font-semibold text-emerald-400">
            {tr('Borradores', 'Drafts')} ({recoveryDrafts.length})
          </div>

          {recoveryDrafts.length === 0 ? (
            <div className="px-3 py-2 text-[11px] text-neutral-500 italic">
              {tr('Sin borradores.', 'No recovery drafts.')}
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
                    aria-label={`${tr('Descartar borrador', 'Discard draft')} ${draft.documentName}`}
                    title={tr('Descartar borrador', 'Discard draft')}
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
        <Divider/>
        <Item label={linkedFileName ? tr('Guardar (en disco)', 'Save (to disk)') : tr('Guardar', 'Save')} icon={<Save/>}
          title={linkedFileName || tr('Guardar proyecto .cami', 'Save .cami project')} shortcut={'Ctrl+' + saveKey} onSelect={onSaveProject}/>
        <Item label={tr('Guardar como...', 'Save as...')} shortcut={'Ctrl+Shift+' + saveKey} onSelect={onSaveProjectAs}/>
        <Item label={tr('Guardar una copia', 'Save a copy')} onSelect={onSaveProjectCopy}/>
        <Divider/>
        <Item label={tr('Importar imágenes o SVG como capas...', 'Import images or SVG as layers...')} icon={<ImagePlus/>} onSelect={() => imageInputRef.current?.click()}/>
        <Divider/>
        <Item label={tr('Exportar como...', 'Export as...')} icon={<Download/>} onSelect={onOpenExportModal}/>
        {onOpenPbrBatchExport && <Item testId="menu-archivo-pbr-pack" label={tr('Exportar paquete PBR...', 'Export PBR pack...')}
          icon={<Layers/>} shortcut="ZIP" onSelect={onOpenPbrBatchExport}/>}
      </Menu>
    </>
  );
}
