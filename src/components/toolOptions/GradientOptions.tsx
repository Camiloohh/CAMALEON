import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BlendMode } from '../../types/editor';
import type { GradientLayerData, GradientShapeType } from '../../types/gradient';
import { GRADIENT_SHAPE_LABELS, buildGradientCssPreview, clampNum } from '../../utils/gradientEngine';
import { GradientEditorControl } from '../RightPanel/GradientEditorControl';
import { ArrowLeftRight, ChevronDown, Check, RotateCcw } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { CompactSliderControl } from './CompactSliderControl';
import { StyledSelect } from '../Common/StyledSelect';
import { useI18n } from '../../i18n/useI18n';
import { getLocalizedBlendModeLabel } from '../../i18n/domainLabels';

const GRADIENT_SHAPES_ORDER: GradientShapeType[] = [
  'linear',
  'radial',
  'angular',
  'reflected',
  'diamond',
  'star',
  'heart',
  'rectangular',
];

import { BLEND_MODE_OPTIONS_ES } from '../../utils/blendModes';

const GRADIENT_BLEND_MODES: Array<{ id: BlendMode; label: string }> = BLEND_MODE_OPTIONS_ES.map(m => ({
  id: m.id,
  label: m.label,
}));

type Props = Pick<ToolOptionsBarProps,
  'isEditingMask' | 'gradientSettings' | 'onUpdateGradientSettings'
  | 'gradientLayerLocked' | 'activeGradientLayer' | 'onUpdateActiveGradientLayer' | 'onApplyGradientTool'
  | 'onResetGradientTool' | 'gradientPresets' | 'onSaveGradientPreset'
  | 'onRenameGradientPreset' | 'onDuplicateGradientPreset' | 'onDeleteGradientPreset'
>;

export function GradientOptions({
  isEditingMask = false,
  gradientSettings,
  onUpdateGradientSettings,
  activeGradientLayer,
  gradientLayerLocked,
  onUpdateActiveGradientLayer,
  onApplyGradientTool,
  onResetGradientTool,
  gradientPresets = [],
  onSaveGradientPreset,
  onRenameGradientPreset,
  onDuplicateGradientPreset,
  onDeleteGradientPreset,
}: Props) {
  const { locale, tr } = useI18n();
  const shapeLabel = (s: GradientShapeType) => {
    switch (s) {
      case 'linear': return tr('Lineal', 'Linear');
      case 'radial': return tr('Radial', 'Radial');
      case 'angular': return tr('Angular', 'Angular');
      case 'reflected': return tr('Reflejado', 'Reflected');
      case 'diamond': return tr('Diamante', 'Diamond');
      case 'star': return tr('Estrella', 'Star');
      case 'heart': return tr('Corazón', 'Heart');
      case 'rectangular': return tr('Rectangular', 'Rectangular');
      default: return GRADIENT_SHAPE_LABELS[s];
    }
  };
  const [isGradientPopoverOpen, setIsGradientPopoverOpen] = useState(false);
  const [gradientPopoverPos, setGradientPopoverPos] = useState<{ top: number; left: number } | null>(
    null
  );
  const gradientTriggerRef = useRef<HTMLButtonElement>(null);
  const gradientPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isGradientPopoverOpen) return;
    const updatePos = () => {
      const rect = gradientTriggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setGradientPopoverPos({
        top: rect.bottom + 6,
        left: Math.max(8, Math.min(window.innerWidth - 352, rect.left)),
      });
    };
    updatePos();
    const handleDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (gradientTriggerRef.current?.contains(t) || gradientPopoverRef.current?.contains(t)) return;
      setIsGradientPopoverOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsGradientPopoverOpen(false);
    };
    window.addEventListener('mousedown', handleDown);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePos);
    return () => {
      window.removeEventListener('mousedown', handleDown);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePos);
    };
  }, [isGradientPopoverOpen]);

  if (!gradientSettings || !onUpdateGradientSettings) return null;
  const isEditingGradientLayer =
    !isEditingMask && gradientSettings.targetMode === 'layer' &&
    activeGradientLayer?.type === 'gradient' &&
    Boolean(activeGradientLayer.gradientData);
  const locked = Boolean(isEditingGradientLayer && gradientLayerLocked);
  const effData = isEditingGradientLayer
    ? activeGradientLayer!.gradientData!
    : gradientSettings.data;
  const effOpacityPct = isEditingGradientLayer
    ? Math.round((activeGradientLayer!.opacity ?? 1) * 100)
    : gradientSettings.globalOpacity;
  const effBlendMode = isEditingGradientLayer
    ? activeGradientLayer!.blendMode
    : gradientSettings.blendMode;

  const updateGradientData = (nextData: GradientLayerData, actionName?: string | null) => {
    if (isEditingGradientLayer && activeGradientLayer && onUpdateActiveGradientLayer) {
      onUpdateActiveGradientLayer(activeGradientLayer.id, nextData, { actionName });
    }
    onUpdateGradientSettings(prev => ({ ...prev, data: nextData }));
  };

  const updateOpacityAndBlend = (
    nextOpacityPct?: number,
    nextBlend?: BlendMode,
    actionName?: string | null
  ) => {
    if (isEditingGradientLayer && activeGradientLayer && onUpdateActiveGradientLayer) {
      onUpdateActiveGradientLayer(activeGradientLayer.id, effData, {
        opacity: nextOpacityPct !== undefined ? clampNum(nextOpacityPct, 1, 100) / 100 : undefined,
        blendMode: nextBlend,
        actionName,
      });
    }
    onUpdateGradientSettings(prev => ({
      ...prev,
      ...(nextOpacityPct !== undefined
        ? { globalOpacity: clampNum(nextOpacityPct, 1, 100) }
        : {}),
      ...(nextBlend !== undefined ? { blendMode: nextBlend } : {}),
    }));
  };

  return (
    <div className="flex flex-wrap items-center gap-1 w-full min-w-0" data-testid="gradient-options-bar">
      <fieldset disabled={locked} className="flex flex-wrap items-center gap-1 min-w-0 disabled:opacity-60">
      {/* Gradient Swatch + Editor Popover Trigger */}
      <button
        ref={gradientTriggerRef}
        type="button"
        data-testid="gradient-options-swatch"
        aria-expanded={isGradientPopoverOpen}
        aria-label={tr('Abrir editor de colores, transparencias y presets de degradado', 'Open gradient color, opacity, and preset editor')}
        onClick={() => setIsGradientPopoverOpen(v => !v)}
        className={`flex items-center gap-1.5 px-1.5 py-0.5 rounded border transition cursor-pointer ${
          isGradientPopoverOpen
            ? 'border-[var(--camaleon-accent)] bg-neutral-800'
            : 'border-neutral-700 bg-neutral-800/80 hover:border-neutral-500'
        }`}
        title={tr('Abrir editor de colores, transparencias y presets', 'Open color, opacity, and preset editor')}
      >
        <span
          className="w-16 h-4 rounded-xs border border-neutral-600 block overflow-hidden"
          style={{
            backgroundImage: `${buildGradientCssPreview(effData, 24)}, linear-gradient(45deg, #27272a 25%, transparent 25%), linear-gradient(-45deg, #27272a 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #27272a 75%), linear-gradient(-45deg, transparent 75%, #27272a 75%)`,
            backgroundSize: '100% 100%, 8px 8px, 8px 8px, 8px 8px, 8px 8px',
            backgroundPosition: '0 0, 0 0, 0 4px, 4px -4px, -4px 0',
          }}
        />
        <ChevronDown
          className={`w-3 h-3 text-neutral-400 transition-transform ${
            isGradientPopoverOpen ? 'rotate-180 text-[var(--camaleon-accent)]' : ''
          }`}
        />
      </button>

      {isGradientPopoverOpen && !locked &&
        gradientPopoverPos &&
        createPortal(
          <div
            ref={gradientPopoverRef}
            data-testid="gradient-editor-popover"
            style={{ top: gradientPopoverPos.top, left: gradientPopoverPos.left, maxHeight: `calc(100dvh - ${gradientPopoverPos.top + 8}px)` }}
            className="fixed z-[150] w-[344px] max-w-[calc(100vw-16px)] overflow-y-auto bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl p-3 text-xs text-neutral-200"
          >
            <GradientEditorControl
              key={isEditingGradientLayer ? activeGradientLayer!.id : "tool"}
              compact
              showClipToggle
              data={effData}
              onChange={updateGradientData}
              presets={gradientPresets}
              onSavePreset={onSaveGradientPreset}
              onRenamePreset={onRenameGradientPreset}
              onDuplicatePreset={onDuplicateGradientPreset}
              onDeletePreset={onDeleteGradientPreset}
            />
          </div>,
          document.body
        )}

      {/* Shape Type Selector */}
      <div className="flex items-center gap-1">
        <StyledSelect<GradientShapeType>
          ariaLabel={tr('Tipo de degradado', 'Gradient style')}
          testId="gradient-shape-select"
          size="xs"
          disabled={locked}
          value={effData.shape}
          onChange={shape => {
            updateGradientData(
              { ...effData, shape },
              `Forma Degradado (${GRADIENT_SHAPE_LABELS[shape]})`
            );
          }}
          minMenuWidth={145}
          className="w-[106px]"
          options={GRADIENT_SHAPES_ORDER.map(s => ({
            value: s,
            label: shapeLabel(s),
          }))}
        />
      </div>

      {/* Mode Toggle: Suave vs Bandas */}
      <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
        <button
          type="button"
          data-testid="gradient-mode-smooth"
          aria-pressed={effData.mode === 'smooth'}
          onClick={() => updateGradientData({ ...effData, mode: 'smooth' }, 'Modo Suave')}
          className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
            effData.mode === 'smooth'
              ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
              : 'text-neutral-300 hover:text-white'
          }`}
        >
          {tr('Suave', 'Smooth')}
        </button>
        <button
          type="button"
          data-testid="gradient-mode-bands"
          aria-pressed={effData.mode === 'bands'}
          onClick={() => updateGradientData({ ...effData, mode: 'bands' }, 'Modo Bandas')}
          className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
            effData.mode === 'bands'
              ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
              : 'text-neutral-300 hover:text-white'
          }`}
        >
          {tr('Bandas', 'Bands')}
        </button>
      </div>

      {effData.mode === 'bands' && (
        <>
          <CompactSliderControl
            label={tr('Bandas', 'Bands')}
            testId="gradient-bands-input"
            value={effData.bandCount}
            min={2}
            max={64}
            unit=""
            onPreview={val => updateGradientData({ ...effData, bandCount: val }, null)}
            onChange={val =>
              updateGradientData({ ...effData, bandCount: val }, 'Bandas de degradado')
            }
          />
          <CompactSliderControl
            label={tr('Dureza', 'Hardness')}
            testId="gradient-band-hardness-input"
            value={effData.bandHardness}
            min={0}
            max={100}
            unit="%"
            onPreview={val => updateGradientData({ ...effData, bandHardness: val }, null)}
            onChange={val =>
              updateGradientData({ ...effData, bandHardness: val }, 'Dureza de bandas')
            }
          />
        </>
      )}

      {effData.shape === 'star' && (
        <CompactSliderControl
          label={tr('Puntas', 'Points')}
          testId="gradient-star-points-input"
          value={effData.starPoints}
          min={3}
          max={24}
          unit=""
          onPreview={val => updateGradientData({ ...effData, starPoints: val }, null)}
          onChange={val =>
            updateGradientData({ ...effData, starPoints: val }, 'Puntas estrella')
          }
        />
      )}

      {effData.shape === 'rectangular' && (
        <CompactSliderControl
          label={tr('Radio', 'Radius')}
          testId="gradient-rect-radius-input"
          value={effData.rectCornerRadius}
          min={0}
          max={100}
          unit="%"
          onPreview={val => updateGradientData({ ...effData, rectCornerRadius: val }, null)}
          onChange={val =>
            updateGradientData({ ...effData, rectCornerRadius: val }, 'Redondeo esquinas')
          }
        />
      )}

      {/* Global Opacity */}
      <CompactSliderControl
        label={tr('Opacidad', 'Opacity')}
        testId="gradient-opacity-input"
        value={effOpacityPct}
        min={1}
        max={100}
        unit="%"
        onPreview={val => updateOpacityAndBlend(val, undefined, null)}
        onChange={val => updateOpacityAndBlend(val, undefined, 'Opacidad de Degradado')}
      />

      {/* Blend Mode */}
      <StyledSelect<BlendMode>
        ariaLabel={tr('Modo de fusión de degradado', 'Gradient blend mode')}
        testId="gradient-blend-select"
        size="xs"
        disabled={locked}
        value={effBlendMode}
        onChange={nextBlend =>
          updateOpacityAndBlend(
            undefined,
            nextBlend,
            'Modo de fusión de Degradado'
          )
        }
        minMenuWidth={155}
        className="w-[108px]"
        options={GRADIENT_BLEND_MODES.map(b => ({
          value: b.id,
          label: getLocalizedBlendModeLabel(b.id, b.label, locale),
        }))}
      />

      {/* Reverse */}
      <button
        type="button"
        data-testid="gradient-reverse-btn"
        aria-pressed={effData.reverse}
        onClick={() =>
          updateGradientData({ ...effData, reverse: !effData.reverse }, 'Invertir degradado')
        }
        className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] border transition cursor-pointer ${
          effData.reverse
            ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
            : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
        }`}
        title={tr('Invertir dirección del degradado', 'Reverse gradient direction')}
      >
        <ArrowLeftRight className="w-3 h-3" />
        <span>{tr('Invertir', 'Reverse')}</span>
      </button>

      {/* Interpolation */}
      <button
        type="button"
        data-testid="gradient-interp-btn"
        onClick={() =>
          updateGradientData(
            {
              ...effData,
              interpolation: effData.interpolation === 'oklab' ? 'rgb' : 'oklab',
            },
            'Cambiar interpolación de degradado'
          )
        }
        className="px-1.5 py-0.5 rounded text-[11px] font-mono bg-neutral-800 border border-neutral-700 text-neutral-200 hover:border-neutral-500 transition cursor-pointer"
        title={tr('Alternar interpolación perceptual OKLab / RGB', 'Toggle OKLab / RGB perceptual interpolation')}
      >
        {effData.interpolation === 'oklab' ? 'OKLab' : 'RGB'}
      </button>

      {/* Dithering */}
      <button
        type="button"
        data-testid="gradient-dither-btn"
        disabled={effData.mode === 'bands'}
        aria-pressed={effData.mode === 'smooth' && effData.dithering}
        onClick={() =>
          updateGradientData(
            { ...effData, dithering: !effData.dithering },
            'Tramado de degradado'
          )
        }
        className={`px-1.5 py-0.5 rounded text-[11px] border transition cursor-pointer ${
          effData.mode === 'smooth' && effData.dithering
            ? 'bg-neutral-700 border-neutral-500 text-white'
            : 'bg-neutral-900 border-neutral-800 text-neutral-500 hover:text-neutral-300'
        }`}
        title={effData.mode === 'bands' ? tr('Disponible en modo Suave', 'Available in Smooth mode') : tr('Suavizado y tramado', 'Dithering and smoothing')}
      >
        {tr('Tramado', 'Dither')}
      </button>

      {/* Clip To Shape */}
      <button
        type="button"
        data-testid="gradient-clip-btn"
        aria-pressed={effData.clipToShape}
        onClick={() =>
          updateGradientData(
            { ...effData, clipToShape: !effData.clipToShape },
            'Recortar a forma'
          )
        }
        className={`px-1.5 py-0.5 rounded text-[11px] border transition cursor-pointer ${
          effData.clipToShape
            ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
            : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
        }`}
        title={tr('Recortar degradado al contorno de la forma (transparencia fuera)', 'Clip gradient to shape boundary (transparent outside)')}
      >
        {tr('Recortar', 'Clip')}
      </button>

      </fieldset>
      <div className="flex items-center gap-1 shrink-0">
      {/* Target Mode: Layer vs Rasterize */}
      <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
        {!isEditingMask && <button
          type="button"
          data-testid="gradient-target-layer"
          aria-pressed={gradientSettings.targetMode === 'layer'}
          onClick={() => onUpdateGradientSettings({ targetMode: 'layer' })}
          className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
            gradientSettings.targetMode === 'layer'
              ? 'bg-neutral-700 text-white font-semibold'
              : 'text-neutral-400 hover:text-white'
          }`}
          title={tr('Crear / editar capa de degradado no destructiva', 'Create / edit non-destructive gradient layer')}
        >
          {tr('Capa', 'Layer')}
        </button>}
        <button
          type="button"
          data-testid="gradient-target-raster"
          disabled={isEditingMask}
          aria-pressed={isEditingMask || gradientSettings.targetMode === 'raster'}
          onClick={() => onUpdateGradientSettings({
            targetMode: 'raster', data: effData, globalOpacity: effOpacityPct, blendMode: effBlendMode,
          })}
          className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
            isEditingMask || gradientSettings.targetMode === 'raster'
              ? 'bg-neutral-700 text-white font-semibold'
              : 'text-neutral-400 hover:text-white'
          }`}
          title={tr('Aplicar directamente sobre la capa rasterizada o máscara activa', 'Apply directly onto active raster layer or mask')}
        >
          {isEditingMask ? tr('Máscara', 'Mask') : tr('En capa', 'On layer')}
        </button>
      </div>

      {/* Quick Apply / Reset */}
      {onApplyGradientTool && (
        <button
          type="button"
          data-testid="gradient-apply-btn"
          onClick={onApplyGradientTool}
          className="flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-semibold text-[11px] transition cursor-pointer"
          title={
            isEditingMask
              ? tr('Aplicar degradado sobre la máscara activa', 'Apply gradient onto active mask')
              : gradientSettings.targetMode === 'raster'
              ? tr('Aplicar degradado sobre la capa activa', 'Apply gradient onto active layer')
              : tr('Crear capa de degradado con estos ajustes', 'Create gradient layer with these settings')
          }
        >
          <Check className="w-3 h-3 stroke-[2.5]" />
          <span>{isEditingGradientLayer ? tr('Nueva', 'New') : tr('Aplicar', 'Apply')}</span>
        </button>
      )}

      {onResetGradientTool && (
        <button
          type="button"
          data-testid="gradient-reset-btn"
          disabled={locked}
          onClick={onResetGradientTool}
          className="p-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 hover:text-white transition cursor-pointer"
          title={tr('Restablecer degradado', 'Reset gradient')}
          aria-label={tr('Restablecer degradado', 'Reset gradient')}
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      )}
      </div>
    </div>
  );
}
