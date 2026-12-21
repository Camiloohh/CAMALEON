import React, { useState } from 'react';
import {
  Magnet,
  Maximize2,
  Grid,
  Layers,
  Sparkles,
  Sliders,
  RotateCcw,
  X,
  Check,
  Eye,
  Info,
  Trash2,
  GripHorizontal,
} from 'lucide-react';
import { SnapConfig, DEFAULT_SNAP_CONFIG } from '../../utils/snapping';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { RangeSlider } from '../Common/RangeSlider';
import { useI18n } from '../../i18n/useI18n';

interface SnapSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  snapConfig: SnapConfig;
  onSaveSnapConfig: (config: SnapConfig) => void;
  onClearActiveGuides?: () => void;
}

export const SnapSettingsModal: React.FC<SnapSettingsModalProps> = ({
  isOpen,
  onClose,
  snapConfig,
  onSaveSnapConfig,
  onClearActiveGuides,
}) => {
  const { tr } = useI18n();
  const [localConfig, setLocalConfig] = useState<SnapConfig>({ ...snapConfig });

  if (!isOpen) return null;

  const handleToggle = (key: keyof SnapConfig) => {
    setLocalConfig(prev => {
      const updated = { ...prev, [key]: !prev[key] };
      onSaveSnapConfig(updated);
      return updated;
    });
  };

  const handleChange = <K extends keyof SnapConfig>(key: K, value: SnapConfig[K]) => {
    setLocalConfig(prev => {
      const updated = { ...prev, [key]: value };
      onSaveSnapConfig(updated);
      return updated;
    });
  };

  const handleReset = () => {
    setLocalConfig({ ...DEFAULT_SNAP_CONFIG });
    onSaveSnapConfig({ ...DEFAULT_SNAP_CONFIG });
  };

  const COLOR_PALETTE = [
    { name: tr('Magenta Photoshop', 'Photoshop Magenta'), hex: '#ec4899' },
    { name: tr('Camaleón Lima', 'Chameleon Lime'), hex: '#90de4d' },
    { name: tr('Cian Neón', 'Neon Cyan'), hex: '#06b6d4' },
    { name: tr('Azul Eléctrico', 'Electric Blue'), hex: '#3b82f6' },
    { name: tr('Ámbar Intenso', 'Deep Amber'), hex: '#f59e0b' },
  ];

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[200]"
      maxWidthClass="max-w-xl"
      extraCardClass="rounded-2xl flex flex-col max-h-[90vh]"
      testId="snap-settings-modal"
    >
      {/* Modal Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950/60 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-3">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-9 h-9 rounded-xl bg-[var(--camaleon-accent)]/15 border border-[var(--camaleon-accent)]/30 flex items-center justify-center text-[var(--camaleon-accent)]">
            <Magnet className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white tracking-wide">
              {tr('Ajuste Inteligente (Snap) y Guías', 'Smart Snapping & Guides')}
            </h2>
            <p className="text-xs text-neutral-400">
              {tr(
                'Alineación precisa, distribución uniforme y guías inteligentes al estilo Photoshop',
                'Precision alignment, equal spacing, and Photoshop-style smart guides'
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar ajustes de ajuste inteligente', 'Close snapping settings')}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
          title={tr('Cerrar ventana', 'Close window')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6 text-sm">
          {/* 1. Master Snap Switch */}
          <div className="bg-neutral-800/60 border border-neutral-700/60 rounded-xl p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center transition ${
                  localConfig.enabled
                    ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold shadow-md'
                    : 'bg-neutral-700/50 text-neutral-400'
                }`}
              >
                <Magnet className="w-5 h-5" />
              </div>
              <div>
                <div className="font-semibold text-white flex items-center gap-2">
                  <span>{tr('Ajustar Automáticamente (Snap Master)', 'Snap Automatically (Master)')}</span>
                  <span className="text-[11px] font-mono bg-neutral-700 px-1.5 py-0.5 rounded text-neutral-300">
                    Ctrl + ;
                  </span>
                </div>
                <div className="text-xs text-neutral-400">
                  {tr(
                    'Imanta los objetos a los bordes y centros durante el movimiento y la transformación',
                    'Magnetically snaps objects to edges and centers while moving and transforming'
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={localConfig.enabled}
              aria-label={tr('Activar o desactivar ajuste automático', 'Toggle auto snapping')}
              onClick={() => handleToggle('enabled')}
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                localConfig.enabled ? 'bg-[var(--camaleon-accent)]' : 'bg-neutral-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                  localConfig.enabled ? 'translate-x-6 bg-[var(--camaleon-accent-contrast)]' : 'translate-x-1 bg-white'
                }`}
              />
            </button>
          </div>

          {/* 2. Referencias de Ajuste (Snap To Targets) */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              <span>{tr('Referencias de Ajuste (Ajustar a)', 'Snap Targets (Snap To)')}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Lienzo */}
              <label
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition select-none ${
                  localConfig.snapToCanvas
                    ? 'bg-[var(--camaleon-accent)]/10 border-[var(--camaleon-accent)]/40 text-white'
                    : 'bg-neutral-800/40 border-neutral-700/50 text-neutral-300 hover:bg-neutral-800/70'
                }`}
              >
                <input
                  type="checkbox"
                  checked={localConfig.snapToCanvas}
                  onChange={() => handleToggle('snapToCanvas')}
                  className="sr-only"
                />
                <div
                  className={`w-4 h-4 mt-0.5 rounded flex items-center justify-center border transition ${
                    localConfig.snapToCanvas
                      ? 'bg-[var(--camaleon-accent)] border-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)]'
                      : 'border-neutral-500 bg-neutral-800'
                  }`}
                >
                  {localConfig.snapToCanvas && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
                <div>
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <Maximize2 className="w-3 h-3 text-[var(--camaleon-accent)]" />
                    <span>{tr('Lienzo (Canvas)', 'Canvas')}</span>
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 leading-snug">
                    {tr(
                      'Bordes perimetrales y centros horizontal / vertical del lienzo.',
                      'Outer edges and horizontal / vertical centers of the canvas.'
                    )}
                  </div>
                </div>
              </label>

              {/* Objetos y Capas */}
              <label
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition select-none ${
                  localConfig.snapToObjects
                    ? 'bg-[var(--camaleon-accent)]/10 border-[var(--camaleon-accent)]/40 text-white'
                    : 'bg-neutral-800/40 border-neutral-700/50 text-neutral-300 hover:bg-neutral-800/70'
                }`}
              >
                <input
                  type="checkbox"
                  checked={localConfig.snapToObjects}
                  onChange={() => handleToggle('snapToObjects')}
                  className="sr-only"
                />
                <div
                  className={`w-4 h-4 mt-0.5 rounded flex items-center justify-center border transition ${
                    localConfig.snapToObjects
                      ? 'bg-[var(--camaleon-accent)] border-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)]'
                      : 'border-neutral-500 bg-neutral-800'
                  }`}
                >
                  {localConfig.snapToObjects && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
                <div>
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <Layers className="w-3 h-3 text-[var(--camaleon-accent)]" />
                    <span>{tr('Objetos y Capas', 'Objects & Layers')}</span>
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 leading-snug">
                    {tr(
                      'Bordes exteriores, esquinas y centro de otras formas y capas.',
                      'Outer edges, corners, and centers of other shapes and layers.'
                    )}
                  </div>
                </div>
              </label>

              {/* Distribución Inteligente */}
              <label
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition select-none ${
                  localConfig.equalSpacing
                    ? 'bg-[var(--camaleon-accent)]/10 border-[var(--camaleon-accent)]/40 text-white'
                    : 'bg-neutral-800/40 border-neutral-700/50 text-neutral-300 hover:bg-neutral-800/70'
                }`}
              >
                <input
                  type="checkbox"
                  checked={localConfig.equalSpacing}
                  onChange={() => handleToggle('equalSpacing')}
                  className="sr-only"
                />
                <div
                  className={`w-4 h-4 mt-0.5 rounded flex items-center justify-center border transition ${
                    localConfig.equalSpacing
                      ? 'bg-[var(--camaleon-accent)] border-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)]'
                      : 'border-neutral-500 bg-neutral-800'
                  }`}
                >
                  {localConfig.equalSpacing && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
                <div>
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <Sparkles className="w-3 h-3 text-[var(--camaleon-accent)]" />
                    <span>{tr('Distribución Inteligente', 'Equal Spacing')}</span>
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 leading-snug">
                    {tr(
                      'Detecta patrones de espaciado igual entre objetos duplicados.',
                      'Detects equal spacing patterns between duplicated objects.'
                    )}
                  </div>
                </div>
              </label>

              {/* Cuadrícula */}
              <label
                className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition select-none ${
                  localConfig.snapToGrid
                    ? 'bg-[var(--camaleon-accent)]/10 border-[var(--camaleon-accent)]/40 text-white'
                    : 'bg-neutral-800/40 border-neutral-700/50 text-neutral-300 hover:bg-neutral-800/70'
                }`}
              >
                <input
                  type="checkbox"
                  checked={localConfig.snapToGrid}
                  onChange={() => handleToggle('snapToGrid')}
                  className="sr-only"
                />
                <div
                  className={`w-4 h-4 mt-0.5 rounded flex items-center justify-center border transition ${
                    localConfig.snapToGrid
                      ? 'bg-[var(--camaleon-accent)] border-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)]'
                      : 'border-neutral-500 bg-neutral-800'
                  }`}
                >
                  {localConfig.snapToGrid && <Check className="w-3 h-3 stroke-[3]" />}
                </div>
                <div>
                  <div className="text-xs font-semibold flex items-center gap-1.5">
                    <Grid className="w-3 h-3 text-[var(--camaleon-accent)]" />
                    <span>{tr('Cuadrícula (Grid)', 'Grid')}</span>
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-0.5 leading-snug">
                    {tr('Ajustar a las líneas de la cuadrícula del documento.', 'Snap to the document grid lines.')}
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* 3. Guías Inteligentes y Apariencia */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-2">
              <Eye className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              <span>{tr('Guías Inteligentes y Visualización', 'Smart Guides & Display')}</span>
            </div>

            <div className="bg-neutral-800/40 border border-neutral-700/60 rounded-xl p-3.5 space-y-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-semibold text-white flex items-center gap-2">
                    <span>{tr('Mostrar Guías Inteligentes', 'Show Smart Guides')}</span>
                    <span className="text-[11px] font-mono bg-neutral-700 px-1.5 py-0.5 rounded text-neutral-300">
                      Ctrl + U
                    </span>
                  </div>
                  <div className="text-[11px] text-neutral-400">
                    {tr(
                      'Líneas magenta e indicadores de distancia durante el arrastre',
                      'Magenta lines and distance readouts while dragging'
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={localConfig.smartGuides}
                  aria-label={tr('Mostrar guías inteligentes', 'Show smart guides')}
                  onClick={() => handleToggle('smartGuides')}
                  className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                    localConfig.smartGuides ? 'bg-[var(--camaleon-accent)]' : 'bg-neutral-700'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
                      localConfig.smartGuides ? 'translate-x-4 bg-[var(--camaleon-accent-contrast)]' : 'translate-x-1 bg-white'
                    }`}
                  />
                </button>
              </div>

              {/* Color de las guías */}
              <div className="border-t border-neutral-700/60 pt-3 flex items-center justify-between">
                <span className="text-xs text-neutral-300">{tr('Color de líneas guía:', 'Guide line color:')}</span>
                <div className="flex items-center gap-2">
                  {COLOR_PALETTE.map(col => (
                    <button
                      key={col.hex}
                      onClick={() => handleChange('guideColor', col.hex)}
                      className={`w-6 h-6 rounded-full border-2 transition ${
                        localConfig.guideColor === col.hex
                          ? 'border-white scale-110 shadow-lg'
                          : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: col.hex }}
                      title={col.name}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 4. Tolerancia y Cuadrícula */}
          <div className="space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-neutral-400 flex items-center gap-2">
              <Sliders className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              <span>{tr('Tolerancia y Cuadrícula', 'Tolerance & Grid')}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Tolerancia */}
              <div className="bg-neutral-800/40 border border-neutral-700/60 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-neutral-300 font-medium">{tr('Tolerancia de Snap:', 'Snap Tolerance:')}</span>
                  <span className="text-xs font-mono font-bold text-[var(--camaleon-accent)]">
                    {localConfig.tolerance} px
                  </span>
                </div>
                <RangeSlider
                  min={2}
                  max={30}
                  value={localConfig.tolerance}
                  onChange={e => handleChange('tolerance', Number(e.target.value))}
                  unit=" px"
                  size="sm"
                  aria-label={tr('Tolerancia de Snap', 'Snap Tolerance')}
                />
                <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
                  <span>{tr('2 px (Estricto)', '2 px (Tight)')}</span>
                  <span>{tr('8 px (Normal)', '8 px (Normal)')}</span>
                  <span>{tr('30 px (Amplio)', '30 px (Wide)')}</span>
                </div>
              </div>

              {/* Tamaño de Cuadrícula */}
              <div className="bg-neutral-800/40 border border-neutral-700/60 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-neutral-300 font-medium">{tr('Paso de Cuadrícula:', 'Grid Step:')}</span>
                  <span className="text-xs font-mono font-bold text-[var(--camaleon-accent)]">
                    {localConfig.gridSize} px
                  </span>
                </div>
                <RangeSlider
                  min={5}
                  max={100}
                  step={5}
                  value={localConfig.gridSize}
                  onChange={e => handleChange('gridSize', Number(e.target.value))}
                  unit=" px"
                  size="sm"
                  aria-label={tr('Paso de Cuadrícula', 'Grid Step')}
                />
                <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
                  <span>5 px</span>
                  <span>20 px</span>
                  <span>100 px</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick tips */}
          <div className="bg-neutral-950/60 border border-neutral-800 rounded-xl p-3 flex items-start gap-2.5 text-xs text-neutral-400">
            <Info className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <span className="text-neutral-200 font-medium">{tr('Consejos de uso:', 'Quick tips:')}</span>{' '}
              {tr('Puedes alternar rápidamente el ajuste inteligente con ', 'Quickly toggle snapping with ')}
              <kbd className="font-mono bg-neutral-800 px-1 py-0.5 rounded text-white">Ctrl + ;</kbd>
              {tr(' y las guías inteligentes con ', ' and smart guides with ')}
              <kbd className="font-mono bg-neutral-800 px-1 py-0.5 rounded text-white">Ctrl + U</kbd>.{' '}
              {tr('Para omitir temporalmente el snap durante un arrastre, mantén presionado ', 'To temporarily bypass snapping while dragging, hold ')}
              <kbd className="font-mono bg-neutral-800 px-1 py-0.5 rounded text-white">Ctrl</kbd>.
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-neutral-800 bg-neutral-950/60 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              onClick={handleReset}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-neutral-400 hover:text-white hover:bg-neutral-800 transition flex items-center gap-1.5"
              title={tr('Restablecer valores predeterminados', 'Restore defaults')}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{tr('Valores por defecto', 'Defaults')}</span>
            </button>

            {onClearActiveGuides && (
              <button
                onClick={() => {
                  onClearActiveGuides();
                  onClose();
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-neutral-400 hover:text-white hover:bg-neutral-800 transition flex items-center gap-1.5"
                title={tr('Limpiar guías visibles', 'Clear visible guides')}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{tr('Limpiar guías', 'Clear guides')}</span>
              </button>
            )}
          </div>

          <button
            onClick={onClose}
            className="px-5 py-2 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-bold text-xs rounded-xl transition shadow-md"
          >
            {tr('Aceptar', 'Done')}
          </button>
        </div>
    </DraggableFloatingWindow>
  );
};
