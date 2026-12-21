import React, { useState, useEffect } from 'react';
import {
  Palette,
  X,
  Plus,
  Trash2,
  RotateCcw,
  Check,
  Sparkles,
  Edit3,
  GripHorizontal,
} from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import {
  ColorPaletteConfig,
  DEFAULT_PALETTES,
  PALETTE_PRESET_OPTIONS,
  normalizeHexColor,
} from '../../constants/palettes';
import { useI18n } from '../../i18n/useI18n';

interface PaletteCustomizerModalProps {
  isOpen: boolean;
  onClose: () => void;
  palettes: ColorPaletteConfig[];
  currentColor: string;
  onSavePalettes: (updated: ColorPaletteConfig[]) => void;
}

export const PaletteCustomizerModal: React.FC<PaletteCustomizerModalProps> = ({
  isOpen,
  onClose,
  palettes,
  currentColor,
  onSavePalettes,
}) => {
  const { tr } = useI18n();
  const [draftPalettes, setDraftPalettes] = useState<ColorPaletteConfig[]>(() =>
    palettes.map(p => ({ ...p, colors: [...p.colors] }))
  );
  const [selectedPaletteId, setSelectedPaletteId] = useState<'camaleon' | 'grayscale' | 'creative'>(
    'camaleon'
  );
  const [selectedSwatchIndex, setSelectedSwatchIndex] = useState<number>(0);
  const [hexDraft, setHexDraft] = useState<string>('#90de4d');

  useEffect(() => {
    if (isOpen) {
      const cloned = palettes.map(p => ({ ...p, colors: [...p.colors] }));
      setDraftPalettes(cloned);
      setSelectedPaletteId('camaleon');
      setSelectedSwatchIndex(0);
      setHexDraft((cloned[0]?.colors[0] || '#90de4d').toUpperCase());
    }
  }, [isOpen, palettes]);

  const activePalette =
    draftPalettes.find(p => p.id === selectedPaletteId) || draftPalettes[0];

  useEffect(() => {
    if (!activePalette) return;
    const clampedIdx = Math.max(0, Math.min(selectedSwatchIndex, activePalette.colors.length - 1));
    if (clampedIdx !== selectedSwatchIndex) {
      setSelectedSwatchIndex(clampedIdx);
    }
    const c = activePalette.colors[clampedIdx] || '#90de4d';
    setHexDraft(c.toUpperCase());
  }, [activePalette, selectedSwatchIndex]);

  if (!isOpen || !activePalette) return null;

  const updateActivePalette = (updater: (p: ColorPaletteConfig) => ColorPaletteConfig) => {
    setDraftPalettes(prev =>
      prev.map(p => (p.id === activePalette.id ? updater(p) : p))
    );
  };

  const handleRenamePalette = (name: string) => {
    updateActivePalette(p => ({ ...p, name }));
  };

  const handleUpdateSwatchColor = (index: number, color: string) => {
    const normalized = normalizeHexColor(color);
    if (!normalized) return;
    updateActivePalette(p => ({
      ...p,
      colors: p.colors.map((c, idx) => (idx === index ? normalized : c)),
    }));
    setHexDraft(normalized.toUpperCase());
  };

  const handleAddSwatch = (colorToAdd: string = currentColor || '#90de4d') => {
    const normalized = normalizeHexColor(colorToAdd) || '#90de4d';
    if (activePalette.colors.length >= 48) return;
    const nextIdx = activePalette.colors.length;
    updateActivePalette(p => ({
      ...p,
      colors: [...p.colors, normalized],
    }));
    setSelectedSwatchIndex(nextIdx);
    setHexDraft(normalized.toUpperCase());
  };

  const handleRemoveSwatch = (index: number) => {
    if (activePalette.colors.length <= 1) return;
    updateActivePalette(p => ({
      ...p,
      colors: p.colors.filter((_, idx) => idx !== index),
    }));
    setSelectedSwatchIndex(prev => Math.max(0, prev >= index ? prev - 1 : prev));
  };

  const handleApplyPreset = (presetColors: string[], presetLabel?: string) => {
    updateActivePalette(p => ({
      ...p,
      colors: [...presetColors],
    }));
    setSelectedSwatchIndex(0);
    if (presetColors[0]) {
      setHexDraft(presetColors[0].toUpperCase());
    }
    void presetLabel;
  };

  const handleResetAllDefaults = () => {
    const defaults = DEFAULT_PALETTES.map(p => ({ ...p, colors: [...p.colors] }));
    setDraftPalettes(defaults);
    setSelectedSwatchIndex(0);
    const activeDef = defaults.find(p => p.id === selectedPaletteId) || defaults[0];
    setHexDraft((activeDef.colors[0] || '#90de4d').toUpperCase());
  };

  const handleSave = () => {
    const cleaned = draftPalettes.map((p, idx) => ({
      ...p,
      name: p.name.trim() || DEFAULT_PALETTES[idx].name,
    }));
    onSavePalettes(cleaned);
    onClose();
  };

  const selectedColor = activePalette.colors[selectedSwatchIndex] || '#90de4d';

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[200]"
      maxWidthClass="max-w-2xl"
      extraCardClass="rounded-2xl flex flex-col max-h-[90vh]"
      testId="palette-customizer-modal"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950/70 shrink-0 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-3">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-9 h-9 rounded-xl bg-[var(--camaleon-accent)]/15 border border-[var(--camaleon-accent)]/30 flex items-center justify-center text-[var(--camaleon-accent)]">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white tracking-wide">
              {tr('Personalizar Paletas de Color', 'Customize Color Palettes')}
            </h2>
            <p className="text-xs text-neutral-400">
              {tr(
                'Edita nombres, colores o aplica paletas predefinidas sin afectar el historial del documento',
                'Edit names, colors, or apply preset palettes without affecting document history'
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
          aria-label={tr('Cerrar personalizador de paletas', 'Close palette customizer')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

        {/* Palette Selector Tabs (the 3 editable palettes) */}
        <div className="px-6 pt-4 pb-3 border-b border-neutral-800/80 bg-neutral-950/30 grid grid-cols-3 gap-2 shrink-0">
          {draftPalettes.map((pal, idx) => {
            const isActive = pal.id === activePalette.id;
            const fallbackName = DEFAULT_PALETTES[idx].name;
            return (
              <button
                key={pal.id}
                type="button"
                onClick={() => {
                  setSelectedPaletteId(pal.id);
                  setSelectedSwatchIndex(0);
                }}
                className={`text-left p-2.5 rounded-xl border transition ${
                  isActive
                    ? 'bg-neutral-800 border-[var(--camaleon-accent)] ring-1 ring-[var(--camaleon-accent)]/40 shadow-sm'
                    : 'bg-neutral-900/70 border-neutral-800 hover:border-neutral-700 hover:bg-neutral-800/50'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1.5">
                  <span className="text-xs font-semibold text-white truncate">
                    {pal.name.trim() || fallbackName}
                  </span>
                  <span className="text-[11px] font-mono text-neutral-400 shrink-0">
                    {pal.colors.length}
                  </span>
                </div>
                <div className="flex h-2 rounded overflow-hidden border border-neutral-700/60">
                  {pal.colors.slice(0, 8).map((c, cIdx) => (
                    <div key={cIdx} style={{ backgroundColor: c }} className="flex-1 h-full" />
                  ))}
                </div>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5 text-xs">
          {/* Palette Name Editor */}
          <div className="bg-neutral-950/60 p-3.5 rounded-xl border border-neutral-800 space-y-2">
            <label
              htmlFor="palette-name-input"
              className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-300"
            >
              <Edit3 className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              {tr('Nombre de la paleta', 'Palette name')}
            </label>
            <input
              id="palette-name-input"
              type="text"
              maxLength={40}
              value={activePalette.name}
              onChange={e => handleRenamePalette(e.target.value)}
              placeholder={tr('Escribe un nombre personalizado...', 'Enter a custom name...')}
              className="w-full px-3 py-2 bg-neutral-900 border border-neutral-700 rounded-lg text-sm text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>

          {/* Swatches Interactive Grid & Selected Swatch Color Editor */}
          <div className="bg-neutral-950/60 p-3.5 rounded-xl border border-neutral-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-300">
                {tr('Colores de la paleta', 'Palette colors')} ({activePalette.colors.length}/48)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAddSwatch(currentColor)}
                  disabled={activePalette.colors.length >= 48}
                  className="px-2.5 py-1 rounded-md bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] border border-[var(--camaleon-accent)]/30 hover:bg-[var(--camaleon-accent)]/25 transition font-medium flex items-center gap-1 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{tr('Agregar color', 'Add color')}</span>
                </button>
              </div>
            </div>

            {/* Swatches grid */}
            <div className="grid grid-cols-8 sm:grid-cols-12 gap-1.5">
              {activePalette.colors.map((color, idx) => {
                const isSelected = idx === selectedSwatchIndex;
                return (
                  <div key={`${idx}_${color}`} className="relative group">
                    <button
                      type="button"
                      onClick={() => setSelectedSwatchIndex(idx)}
                      style={{ backgroundColor: color }}
                      aria-label={tr(`Editar muestra ${idx + 1} (${color})`, `Edit swatch ${idx + 1} (${color})`)}
                      className={`w-full h-7 rounded-md border transition ${
                        isSelected
                          ? 'ring-2 ring-[var(--camaleon-accent)] border-white scale-105 z-10'
                          : 'border-neutral-700 hover:scale-105'
                      }`}
                    />
                    {activePalette.colors.length > 1 && (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          handleRemoveSwatch(idx);
                        }}
                        aria-label={tr(`Eliminar color ${color}`, `Remove color ${color}`)}
                        title={tr('Eliminar este color', 'Remove this color')}
                        className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-neutral-950 border border-neutral-600 text-neutral-300 hover:bg-red-600 hover:text-white hover:border-red-500 hidden group-hover:flex items-center justify-center shadow"
                      >
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Selected Swatch Controls */}
            <div className="pt-3 border-t border-neutral-800/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <label className="relative w-9 h-9 rounded-lg border border-neutral-700 cursor-pointer overflow-hidden shrink-0 hover:border-[var(--camaleon-accent)] transition">
                  <input
                    type="color"
                    aria-label={tr('Selector visual del color seleccionado', 'Visual color picker for selected swatch')}
                    value={selectedColor}
                    onChange={e => handleUpdateSwatchColor(selectedSwatchIndex, e.target.value)}
                    className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                  />
                  <div style={{ backgroundColor: selectedColor }} className="w-full h-full" />
                </label>

                <div className="flex items-center gap-1 bg-neutral-900 border border-neutral-700 rounded-lg px-2 py-1">
                  <span className="text-neutral-500 font-mono">#</span>
                  <input
                    type="text"
                    aria-label={tr('Código HEX de la muestra seleccionada', 'HEX code for selected swatch')}
                    value={hexDraft.replace('#', '')}
                    onChange={e => {
                      const clean = e.target.value.replace(/[^0-9a-fA-F]/g, '').slice(0, 6).toUpperCase();
                      setHexDraft(`#${clean}`);
                      if (clean.length === 6) {
                        handleUpdateSwatchColor(selectedSwatchIndex, `#${clean}`);
                      }
                    }}
                    className="w-16 bg-transparent text-white font-mono text-xs focus:outline-none uppercase"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleUpdateSwatchColor(selectedSwatchIndex, currentColor || '#90de4d')}
                  className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 transition flex items-center gap-1.5"
                >
                  <span
                    style={{ backgroundColor: currentColor }}
                    className="w-3 h-3 rounded-sm border border-white/30"
                  />
                  <span>{tr('Usar color actual', 'Use current color')}</span>
                </button>
                {activePalette.colors.length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleRemoveSwatch(selectedSwatchIndex)}
                    className="px-2.5 py-1.5 rounded-lg bg-red-950/40 hover:bg-red-900/60 text-red-300 border border-red-800/50 transition flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{tr('Quitar', 'Remove')}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Predefined Palette Presets */}
          <div className="bg-neutral-950/60 p-3.5 rounded-xl border border-neutral-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-neutral-300">
                <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                {tr('Opciones Predefinidas', 'Preset Options')}
              </span>
              <span className="text-[11px] text-neutral-500">
                {tr('Aplica un conjunto a', 'Apply a set to')} "{activePalette.name.trim() || tr('esta paleta', 'this palette')}"
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PALETTE_PRESET_OPTIONS.map(preset => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyPreset(preset.colors, preset.label)}
                  className="text-left p-2.5 rounded-lg bg-neutral-900/90 hover:bg-neutral-800 border border-neutral-800 hover:border-[var(--camaleon-accent)]/60 transition space-y-1.5 group"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-neutral-100 group-hover:text-[var(--camaleon-accent)] transition">
                      {preset.label}
                    </span>
                    <span className="text-[11px] font-mono text-neutral-500">
                      {preset.colors.length} {tr('tonos', 'tones')}
                    </span>
                  </div>
                  <div className="flex h-2.5 rounded overflow-hidden border border-neutral-700/70">
                    {preset.colors.slice(0, 12).map((c, idx) => (
                      <div key={idx} style={{ backgroundColor: c }} className="flex-1 h-full" />
                    ))}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-neutral-800 bg-neutral-950/80 flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            onClick={handleResetAllDefaults}
            className="px-3 py-1.5 rounded-lg text-xs text-neutral-400 hover:text-white hover:bg-neutral-800 border border-neutral-800 transition flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{tr('Restaurar originales', 'Restore defaults')}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg text-xs text-neutral-300 hover:text-white bg-neutral-800 hover:bg-neutral-700 transition"
            >
              {tr('Cancelar', 'Cancel')}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] hover:brightness-110 transition flex items-center gap-1.5 shadow-sm"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{tr('Guardar cambios', 'Save changes')}</span>
            </button>
          </div>
        </div>
    </DraggableFloatingWindow>
  );
};
