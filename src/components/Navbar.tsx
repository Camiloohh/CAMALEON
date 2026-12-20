import React, { useState } from 'react';
import { useI18n } from '../i18n/useI18n';
import { DEFAULT_KEYBOARD_SHORTCUTS } from '../constants/shortcuts';
import { Download, Settings, Split } from 'lucide-react';
import { MenuBar } from './navbar/Menu';
import { EditorMenus } from './navbar/EditorMenus';
import { PWAInstallButton } from './PWAStatusControls';
import { FileMenu } from './navbar/FileMenu';
import type { NavbarProps } from './navbar/types';

export const Navbar: React.FC<NavbarProps> = React.memo((props) => {
  const { document, onUpdateDocumentName, hasUnsavedChanges, onHome, linkedFileName,
    onOpenSettingsModal, mirror, onToggleMirror, accentColor = 'var(--camaleon-accent)',
    surfaceColor, onOpenExportModal, shortcuts: sc = DEFAULT_KEYBOARD_SHORTCUTS } = props;
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const { t } = useI18n();

  return (
    <header
      data-active-menu={activeMenu || 'none'}
      style={{ backgroundColor: surfaceColor || 'var(--camaleon-surface)' }}
      className="h-12 border-b border-neutral-800 bg-neutral-950 text-neutral-200 px-3 flex items-center justify-between select-none z-[100] shrink-0 relative transition-colors duration-200"
    >
      {/* Left: Branding & App Menus */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center pr-1">
          <button type="button" onClick={onHome} aria-label={t.nav.home} title={t.nav.home}
            className="rounded cursor-pointer hover:opacity-80 focus-visible:outline-2">
            <span aria-hidden="true" className="block w-[52px] h-10 shrink-0 transition-colors"
            style={{
              backgroundColor: accentColor,
              WebkitMaskImage: 'url(/assets/aistudio/CAMALEON_LOGO_4f905c44.svg)',
              maskImage: 'url(/assets/aistudio/CAMALEON_LOGO_4f905c44.svg)',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
              WebkitMaskSize: '66px 66px',
              maskSize: '66px 66px',
              WebkitMaskPosition: '-5.8px -16.7px',
              maskPosition: '-5.8px -16.7px',
            }}
            />
          </button>
        </div>

        <div className="h-4 w-px bg-neutral-800" />

        <MenuBar active={activeMenu} setActive={setActiveMenu}>
          <FileMenu {...props} saveKey={sc.save.toUpperCase()} />
          <EditorMenus options={props} />
          <button
            data-testid="navbar-settings-btn"
            onClick={() => { setActiveMenu(null); onOpenSettingsModal(); }}
            className="px-2.5 py-1 rounded hover:bg-neutral-800 text-neutral-300 hover:text-white transition flex items-center gap-1.5 focus-visible:outline-2"
            title={t.nav.settings}
          >
            <Settings className="w-3.5 h-3.5 text-neutral-400" />
            <span>{t.nav.settings}</span>
          </button>
        </MenuBar>
      </div>

      {/* Center: Document Name + Disk Link + Unsaved Marker */}
      <div className="hidden md:flex items-center gap-1.5 min-w-0">
        <input
          type="text"
          data-testid="header-document-name"
          aria-label="Nombre del proyecto"
          value={document.name}
          onChange={e => onUpdateDocumentName(e.target.value)}
          className="text-xs font-medium text-neutral-200 bg-transparent hover:bg-neutral-900 focus:bg-neutral-900 border border-transparent focus:border-neutral-700 rounded px-2 py-0.5 focus:outline-none transition min-w-[90px] max-w-[240px] truncate"
          title={
            linkedFileName
              ? `Archivo local vinculado: ${linkedFileName}`
              : document.name || 'Haz clic para renombrar el proyecto'
          }
        />
        {linkedFileName && (
          <span
            data-testid="linked-file-indicator"
            title={`Guardado directo en disco: ${linkedFileName}`}
            className="text-[11px] font-mono text-teal-400/90 bg-teal-950/50 border border-teal-800/60 px-1.5 py-0.5 rounded truncate max-w-[140px]"
          >
            {linkedFileName}
          </span>
        )}
        {hasUnsavedChanges && (
          <span
            data-testid="unsaved-indicator"
            title="Cambios sin guardar"
            className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
          />
        )}
      </div>

      {/* Right: Workspace controls */}
      <div className="flex items-center gap-2">
        {/* Mirror Mode Toggle */}
        <button
          onClick={onToggleMirror}
          style={
            mirror.enabled
              ? {
                  backgroundColor: `color-mix(in srgb, ${accentColor} 18%, transparent)`,
                  borderColor: accentColor,
                  color: 'var(--camaleon-text)',
                  boxShadow: `0 2px 10px color-mix(in srgb, ${accentColor} 22%, transparent)`,
                }
              : undefined
          }
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition border ${
            mirror.enabled
              ? 'font-semibold'
              : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700'
          }`}
          title={`Espejo (${sc.mirror.toUpperCase()})`}
        >
          <Split
            className="w-3.5 h-3.5"
            style={{ color: mirror.enabled ? accentColor : undefined }}
          />
          <span className="hidden sm:inline">{t.nav.mirror}</span>
        </button>

        {/* Ko-fi Donate Button */}
        <a
          href="https://ko-fi.com/T3S02CFG1E"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="header-donate-btn"
          title="Apoyar a Camaleon Studio en Ko-fi"
          aria-label="Donar en Ko-fi"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#f20000] hover:bg-[#d60000] active:brightness-90 text-white font-bold text-xs transition shadow-sm shrink-0"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-3.5 h-3.5 shrink-0"
            fill="none"
          >
            <path
              d="M4 7.5A1.5 1.5 0 0 1 5.5 6h10.75a1.5 1.5 0 0 1 1.5 1.5v1.25h.75a3.25 3.25 0 0 1 0 6.5h-.92A5.5 5.5 0 0 1 12.25 19H9.5A5.5 5.5 0 0 1 4 13.5v-6Z"
              fill="currentColor"
            />
            <path
              d="M17.75 10.5v3h.75a1.5 1.5 0 0 0 0-3h-.75Z"
              fill="#f20000"
            />
            <path
              d="M10.88 15.1c-1.52-1.15-2.63-2.16-2.63-3.35 0-.86.67-1.5 1.48-1.5.5 0 .92.25 1.15.63.23-.38.65-.63 1.15-.63.81 0 1.47.64 1.47 1.5 0 1.19-1.1 2.2-2.62 3.35Z"
              fill="#f20000"
            />
          </svg>
          <span>{t.nav.donate}</span>
        </a>

        {/* PWA Install button (visible when browser reports installable or iOS) */}
        <PWAInstallButton accentColor={accentColor} />

        {/* Export Button */}
        <button
          data-testid="navbar-export-btn"
          onClick={onOpenExportModal}
          style={{
            backgroundColor: accentColor,
            boxShadow: `0 2px 10px color-mix(in srgb, ${accentColor} 28%, transparent)`,
          }}
          className="flex items-center gap-1.5 px-3 py-1 text-[var(--camaleon-accent-contrast)] font-bold text-xs rounded transition hover:brightness-110 active:brightness-90 cursor-pointer focus-visible:outline-2"
        >
          <Download className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>{t.nav.export}</span>
        </button>
      </div>
    </header>
  );
});
