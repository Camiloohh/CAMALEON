import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, Sparkles, Type, Upload, X } from 'lucide-react';
import { CustomFont } from '../../types/editor';
import {
  DEFAULT_SYSTEM_FONTS,
  ensureFontFamilyLoaded,
  extractPrimaryFontName,
  FONT_CATEGORY_LABELS,
  FontCategory,
  loadAllSystemGoogleFontsOnDemand,
} from '../../utils/fonts';

export interface FontPickerDropdownProps {
  value: string;
  onChange: (fontFamily: string) => void;
  customFonts?: CustomFont[];
  onOpenFontsModal?: () => void;
  onInstallClick?: () => void;
  variant?: 'compact' | 'full';
  testId?: string;
}

type CategoryFilter = 'all' | 'custom' | FontCategory;

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: 'all', label: 'Todas' },
  { id: 'sans-serif', label: 'Sans' },
  { id: 'serif', label: 'Serif' },
  { id: 'display', label: 'Display' },
  { id: 'monospace', label: 'Mono' },
  { id: 'script', label: 'Script' },
];

export const FontPickerDropdown: React.FC<FontPickerDropdownProps> = ({
  value,
  onChange,
  customFonts = [],
  onOpenFontsModal,
  onInstallClick,
  variant = 'full',
  testId = 'font-picker-dropdown',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [panelPos, setPanelPos] = useState<{
    top: number;
    left: number;
    width: number;
    openUpward: boolean;
  }>({ top: 0, left: 0, width: 320, openUpward: false });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const normalizedValue = value || DEFAULT_SYSTEM_FONTS[0].family;

  const activeFontInfo = useMemo(() => {
    const matchedCustom = customFonts.find(
      f => `'${f.name}', sans-serif` === normalizedValue || f.name.toLowerCase() === extractPrimaryFontName(normalizedValue).toLowerCase()
    );
    if (matchedCustom) {
      return {
        name: matchedCustom.name,
        family: `'${matchedCustom.name}', sans-serif`,
        badge: matchedCustom.format.toUpperCase(),
        isCustom: true,
      };
    }
    const matchedSystem = DEFAULT_SYSTEM_FONTS.find(
      f =>
        f.family === normalizedValue ||
        f.name.toLowerCase() === extractPrimaryFontName(normalizedValue).toLowerCase()
    );
    if (matchedSystem) {
      return {
        name: matchedSystem.name,
        family: matchedSystem.family,
        badge: FONT_CATEGORY_LABELS[matchedSystem.category],
        isCustom: false,
      };
    }
    return {
      name: extractPrimaryFontName(normalizedValue) || 'Inter',
      family: normalizedValue,
      badge: 'Fuente',
      isCustom: false,
    };
  }, [customFonts, normalizedValue]);

  const updatePanelPosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const panelWidth = Math.max(310, Math.min(350, Math.max(rect.width, 320)));
    const estHeight = 400;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 280 && spaceAbove > spaceBelow;
    const top = openUpward
      ? Math.max(8, rect.top - Math.min(estHeight, spaceAbove) - 6)
      : Math.min(window.innerHeight - 260, rect.bottom + 6);
    const left = Math.max(8, Math.min(window.innerWidth - panelWidth - 8, rect.left));
    setPanelPos({ top, left, width: panelWidth, openUpward });
  };

  useEffect(() => {
    if (!isOpen) return;
    loadAllSystemGoogleFontsOnDemand();
    updatePanelPosition();
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 10);

    const handleOutside = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        setIsOpen(false);
      }
    };
    const handleReposition = () => updatePanelPosition();

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen]);

  const filteredCustom = useMemo(() => {
    if (category !== 'all' && category !== 'custom') return [];
    const q = searchQuery.trim().toLowerCase();
    return customFonts.filter(f => !q || f.name.toLowerCase().includes(q));
  }, [category, customFonts, searchQuery]);

  const filteredSystem = useMemo(() => {
    if (category === 'custom') return [];
    const q = searchQuery.trim().toLowerCase();
    return DEFAULT_SYSTEM_FONTS.filter(f => {
      if (category !== 'all' && f.category !== category) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        FONT_CATEGORY_LABELS[f.category].toLowerCase().includes(q)
      );
    });
  }, [category, searchQuery]);

  const handleSelectFont = (family: string) => {
    ensureFontFamilyLoaded(family);
    onChange(family);
    setIsOpen(false);
  };

  const totalMatches = filteredCustom.length + filteredSystem.length;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid={testId}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(prev => !prev)}
        className={`group flex items-center justify-between gap-2 rounded-md border transition select-none cursor-pointer ${
          variant === 'compact'
            ? 'h-6 px-2 w-[184px] bg-neutral-800/90 text-[11px]'
            : 'w-full px-2.5 py-1.5 bg-neutral-800/90 text-xs'
        } ${
          isOpen
            ? 'border-[var(--camaleon-accent)] bg-neutral-800 text-white shadow-[0_0_0_1px_color-mix(in_srgb,var(--camaleon-accent)_25%,transparent)]'
            : 'border-neutral-700 hover:border-neutral-500 text-neutral-100'
        }`}
        title={`Tipografía activa: ${activeFontInfo.name}`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`shrink-0 rounded bg-neutral-900/90 border border-neutral-700/80 text-[var(--camaleon-accent)] flex items-center justify-center leading-none ${
              variant === 'compact' ? 'w-5 h-4 text-[11px]' : 'w-6 h-5 text-[11px]'
            }`}
            style={{ fontFamily: activeFontInfo.family }}
          >
            Aa
          </span>
          <span
            className="truncate text-left font-medium text-neutral-100"
            style={{ fontFamily: activeFontInfo.family }}
          >
            {activeFontInfo.name}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {variant === 'full' && (
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-neutral-900/80 text-neutral-400 border border-neutral-700/60">
              {activeFontInfo.badge}
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-neutral-400 group-hover:text-white transition-transform ${
              isOpen ? 'rotate-180 text-[var(--camaleon-accent)]' : ''
            }`}
          />
        </div>
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={panelRef}
            data-testid={`${testId}-popover`}
            role="listbox"
            onPointerDown={e => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: panelPos.top,
              left: panelPos.left,
              width: panelPos.width,
              zIndex: 9999,
            }}
            className="rounded-xl bg-neutral-900/98 border border-neutral-700/90 shadow-[0_22px_50px_-10px_rgba(0,0,0,0.85)] backdrop-blur-xl overflow-hidden text-neutral-200 select-none"
          >
            {/* Header & Search */}
            <div className="p-2.5 border-b border-neutral-800 bg-neutral-950/75 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-neutral-400">
                <span className="font-semibold uppercase tracking-wider text-neutral-300 flex items-center gap-1">
                  <Type className="w-3 h-3 text-[var(--camaleon-accent)]" />
                  <span>Tipografía</span>
                </span>
                <span className="font-mono text-neutral-400">
                  {DEFAULT_SYSTEM_FONTS.length} predeterminadas
                  {customFonts.length > 0 ? ` + ${customFonts.length} custom` : ''}
                </span>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  data-testid={`${testId}-search`}
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder={`Buscar entre ${DEFAULT_SYSTEM_FONTS.length} fuentes...`}
                  className="w-full pl-8 pr-7 py-1.5 bg-neutral-800/90 border border-neutral-700 rounded-lg text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Category filter tabs */}
              <div className="flex items-center gap-1 flex-wrap">
                {CATEGORY_TABS.map(tab => {
                  const isActive = category === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-testid={`${testId}-cat-${tab.id}`}
                      onClick={() => setCategory(tab.id)}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer ${
                        isActive
                          ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold'
                          : 'bg-neutral-800/80 text-neutral-400 hover:text-white hover:bg-neutral-700/80'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
                {customFonts.length > 0 && (
                  <button
                    type="button"
                    data-testid={`${testId}-cat-custom`}
                    onClick={() => setCategory('custom')}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium transition cursor-pointer flex items-center gap-1 ${
                      category === 'custom'
                        ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold'
                        : 'bg-neutral-800/80 text-amber-300 hover:bg-neutral-700/80'
                    }`}
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    <span>Mías ({customFonts.length})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Fonts List */}
            <div className="max-h-[290px] overflow-y-auto p-1.5 space-y-0.5 custom-scrollbar">
              {filteredCustom.length > 0 && (
                <div className="pb-1.5 mb-1 border-b border-neutral-800/80">
                  <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-amber-400/90">
                    Fuentes Instaladas ({filteredCustom.length})
                  </div>
                  {filteredCustom.map(font => {
                    const fontFam = `'${font.name}', sans-serif`;
                    const isSelected =
                      normalizedValue === fontFam ||
                      extractPrimaryFontName(normalizedValue).toLowerCase() ===
                        font.name.toLowerCase();
                    return (
                      <button
                        key={font.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-testid={`${testId}-option-custom-${font.id}`}
                        onClick={() => handleSelectFont(fontFam)}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition cursor-pointer border ${
                          isSelected
                            ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/50 text-white'
                            : 'border-transparent hover:bg-neutral-800/80 text-neutral-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-7 h-7 rounded-md bg-neutral-950/90 border border-neutral-800 flex items-center justify-center text-sm text-amber-300 shrink-0"
                            style={{ fontFamily: fontFam }}
                          >
                            Aa
                          </span>
                          <div className="min-w-0">
                            <div
                              className="text-[13px] leading-tight truncate text-white"
                              style={{ fontFamily: fontFam }}
                            >
                              {font.name}
                            </div>
                            <div className="text-[11px] text-neutral-500">
                              Personalizada · {font.format.toUpperCase()}
                            </div>
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {filteredSystem.length > 0 && (
                <div>
                  {category === 'all' && filteredCustom.length > 0 && (
                    <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                      Predeterminadas ({filteredSystem.length})
                    </div>
                  )}
                  {filteredSystem.map(font => {
                    const isSelected =
                      normalizedValue === font.family ||
                      extractPrimaryFontName(normalizedValue).toLowerCase() ===
                        font.name.toLowerCase();
                    return (
                      <button
                        key={font.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-testid={`${testId}-option-${font.id}`}
                        onMouseEnter={() => ensureFontFamilyLoaded(font.family)}
                        onClick={() => handleSelectFont(font.family)}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition cursor-pointer border ${
                          isSelected
                            ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/50 text-white'
                            : 'border-transparent hover:bg-neutral-800/80 text-neutral-200'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-7 h-7 rounded-md border flex items-center justify-center text-sm shrink-0 ${
                              isSelected
                                ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)]'
                                : 'bg-neutral-950/90 border-neutral-800 text-neutral-300'
                            }`}
                            style={{ fontFamily: font.family }}
                          >
                            Aa
                          </span>
                          <div className="min-w-0">
                            <div
                              className="text-[13px] leading-tight truncate text-neutral-100"
                              style={{ fontFamily: font.family }}
                            >
                              {font.name}
                            </div>
                            <div className="text-[11px] text-neutral-500">
                              {FONT_CATEGORY_LABELS[font.category]}
                            </div>
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {totalMatches === 0 && (
                <div className="py-8 text-center text-xs text-neutral-500">
                  No se encontraron fuentes para &ldquo;{searchQuery}&rdquo;
                </div>
              )}
            </div>

            {/* Footer Actions */}
            {(onInstallClick || onOpenFontsModal) && (
              <div className="px-2.5 py-2 border-t border-neutral-800 bg-neutral-950/80 flex items-center justify-between gap-2">
                {onInstallClick && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onInstallClick();
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] text-[11px] font-bold transition cursor-pointer"
                  >
                    <Upload className="w-3 h-3 stroke-[2.5]" />
                    <span>+ Instalar fuente</span>
                  </button>
                )}
                {onOpenFontsModal && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onOpenFontsModal();
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-[11px] font-medium transition cursor-pointer ml-auto"
                  >
                    <Type className="w-3 h-3 text-[var(--camaleon-accent)]" />
                    <span>Gestionar</span>
                  </button>
                )}
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};
