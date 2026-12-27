import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GripHorizontal, RotateCcw, Sparkles, X } from 'lucide-react';
import { BlendMode, Layer } from '../../types/editor';
import {
  LayerStylesConfig, SurfaceEffect, SURFACE_EFFECTS,
  StrokePosition,
  cloneLayerStyles,
  createDefaultLayerStyles,
  hasAnyLayerStyleConfigured,
  normalizeLayerStyles,
} from '../../utils/layerStyles';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { RangeSlider } from '../Common/RangeSlider';
import { StyledSelect } from '../Common/StyledSelect';
import { NumberStepper } from '../Common/NumberStepper';
import { useI18n } from '../../i18n/useI18n';
import { getLocalizedBlendModeLabel } from '../../i18n/domainLabels';
import { BLEND_MODE_OPTIONS_ES } from '../../utils/blendModes';

type StyleTabKey = SurfaceEffect | 'dropShadow' | 'outerGlow' | 'innerGlow' | 'stroke';

const STYLE_TABS: Array<{ key: StyleTabKey; es: string; en: string; hintEs: string; hintEn: string }> = [
  { key: 'bevel', es: 'Bisel interior', en: 'Inner Bevel', hintEs: 'Relieve', hintEn: 'Relief' },
  { key: 'innerShadow', es: 'Sombra interior', en: 'Inner Shadow', hintEs: 'Profundidad', hintEn: 'Depth' },
  { key: 'satin', es: 'Satinado', en: 'Satin', hintEs: 'Reflejos', hintEn: 'Reflections' },
  { key: 'gradientOverlay', es: 'Superposición de degradado', en: 'Gradient Overlay', hintEs: 'Bandas', hintEn: 'Bands' },
  { key: 'dropShadow', es: 'Sombra paralela', en: 'Drop Shadow', hintEs: 'Sombra', hintEn: 'Shadow' },
  { key: 'outerGlow', es: 'Resplandor exterior', en: 'Outer Glow', hintEs: 'Halo exterior', hintEn: 'Outer halo' },
  { key: 'innerGlow', es: 'Resplandor interior', en: 'Inner Glow', hintEs: 'Halo interior', hintEn: 'Inner halo' },
  { key: 'stroke', es: 'Trazo', en: 'Stroke', hintEs: 'Contorno', hintEn: 'Outline' },
];

const COLOR_SWATCHES = ['#000000', '#ffffff', '#90de4d', '#38bdf8', '#f59e0b', '#ef4444'];

const STROKE_POSITIONS: Array<{ id: StrokePosition; es: string; en: string }> = [
  { id: 'outside', es: 'Exterior', en: 'Outside' },
  { id: 'center', es: 'Centro', en: 'Center' },
  { id: 'inside', es: 'Interior', en: 'Inside' },
];

interface LayerStylesModalProps {
  isOpen: boolean;
  layer: Layer | undefined;
  onClose: () => void;
  onPreviewLayerStyles: (layerId: string, styles: LayerStylesConfig | undefined) => void;
  onCommitLayerStyles: (layerId: string, styles: LayerStylesConfig | undefined) => void;
}

function resolveInitialTab(styles: LayerStylesConfig): StyleTabKey {
  for (const k of SURFACE_EFFECTS) if (styles[k]?.enabled) return k;
  if (styles.dropShadow.enabled) return 'dropShadow';
  if (styles.outerGlow.enabled) return 'outerGlow';
  if (styles.innerGlow.enabled) return 'innerGlow';
  if (styles.stroke.enabled) return 'stroke';
  return 'dropShadow';
}

export const LayerStylesModal: React.FC<LayerStylesModalProps> = ({
  isOpen,
  layer,
  onClose,
  onPreviewLayerStyles,
  onCommitLayerStyles,
}) => {
  const { locale, tr } = useI18n();
  const [draft, setDraft] = useState<LayerStylesConfig>(() => createDefaultLayerStyles());
  const draftRef = useRef<LayerStylesConfig>(draft);
  draftRef.current = draft;
  const [activeTab, setActiveTab] = useState<StyleTabKey>('dropShadow');
  const initialSnapshotRef = useRef<LayerStylesConfig | undefined>(undefined);
  const openedLayerIdRef = useRef<string | null>(null);
  const angleDialRef = useRef<SVGSVGElement | null>(null);
  const isDraggingDialRef = useRef(false);

  useEffect(() => {
    if (!isOpen || !layer) {
      openedLayerIdRef.current = null;
      return;
    }
    if (openedLayerIdRef.current !== layer.id) {
      openedLayerIdRef.current = layer.id;
      initialSnapshotRef.current = layer.layerStyles ? cloneLayerStyles(layer.layerStyles) : undefined;
      const base = layer.layerStyles
        ? normalizeLayerStyles(layer.layerStyles)
        : createDefaultLayerStyles();
      draftRef.current = base;
      setDraft(base);
      setActiveTab(resolveInitialTab(base));
    }
  }, [isOpen, layer]);

  const applyDraft = useCallback(
    (updater: (prev: LayerStylesConfig) => LayerStylesConfig) => {
      if (!layer) return;
      const next = normalizeLayerStyles(updater(draftRef.current));
      draftRef.current = next;
      setDraft(next);
      onPreviewLayerStyles(
        layer.id,
        hasAnyLayerStyleConfigured(next) ? next : undefined
      );
    },
    [layer, onPreviewLayerStyles]
  );

  const handleCancel = useCallback(() => {
    if (layer) {
      onPreviewLayerStyles(layer.id, initialSnapshotRef.current);
    }
    onClose();
  }, [layer, onClose, onPreviewLayerStyles]);

  const handleReset = useCallback(() => {
    const fresh = createDefaultLayerStyles();
    draftRef.current = fresh;
    setDraft(fresh);
    if (layer) {
      onPreviewLayerStyles(layer.id, undefined);
    }
  }, [layer, onPreviewLayerStyles]);

  const handleAccept = useCallback(() => {
    if (layer) {
      const latest = draftRef.current;
      onCommitLayerStyles(
        layer.id,
        hasAnyLayerStyleConfigured(latest) ? latest : undefined
      );
    }
    onClose();
  }, [layer, onClose, onCommitLayerStyles]);

  const updateAngleFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const svg = angleDialRef.current;
      if (!svg) return;
      const rect = svg.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      // Match computeLayerStyleAngleOffset convention: angle 0 = right (+X, 0), 90 = top (0, -Y)
      const deg = Math.round((Math.atan2(-dy, dx) * 180) / Math.PI);
      applyDraft(prev => ({
        ...prev,
        dropShadow: { ...prev.dropShadow, enabled: true, angle: deg },
      }));
    },
    [applyDraft]
  );

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!isDraggingDialRef.current) return;
      updateAngleFromPointer(e.clientX, e.clientY);
    };
    const onUp = () => {
      isDraggingDialRef.current = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [updateAngleFromPointer]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        handleCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, handleCancel]);

  if (!isOpen || !layer) return null;

  const currentEffect = draft[activeTab];
  const dialRad = (draft.dropShadow.angle * Math.PI) / 180;
  const knobX = 24 + Math.cos(dialRad) * 16;
  const knobY = 24 - Math.sin(dialRad) * 16;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen && Boolean(layer)}
      zIndexClass="z-[135]"
      maxWidthClass="max-w-2xl"
      testId="layer-styles-modal"
      ariaLabelledBy="layer-styles-modal-title"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/75 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <Sparkles className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0" />
          <h2 id="layer-styles-modal-title" className="text-sm font-semibold text-neutral-100 truncate">
            {tr('Estilos de capa', 'Layer Styles')} — {layer.name}
          </h2>
        </div>
        <button
          type="button"
          onClick={handleCancel}
          aria-label={tr('Cerrar estilos de capa', 'Close layer styles')}
          className="p-1 text-neutral-400 hover:text-white rounded hover:bg-neutral-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body: Left Effect List + Right Inspector */}
      <div className="grid grid-cols-1 sm:grid-cols-[210px_1fr] min-h-[340px] max-h-[70vh]">
        {/* Left Sidebar */}
        <div className="border-b sm:border-b-0 sm:border-r border-neutral-800 bg-neutral-950/50 p-2.5 flex flex-col gap-1.5 overflow-y-auto min-h-0">
          <label className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-neutral-900 border border-neutral-800 cursor-pointer text-xs text-neutral-200">
            <input
              type="checkbox"
              data-testid="layer-styles-master-toggle"
              checked={draft.enabled}
              onChange={e =>
                applyDraft(prev => ({ ...prev, enabled: e.target.checked }))
              }
              className="accent-[var(--camaleon-accent)] rounded"
            />
            <span className="font-medium">{tr('Efectos visibles', 'Effects visible')}</span>
          </label>

          <div className="my-0.5 border-t border-neutral-800/80" />

          <div className="space-y-1">
            {STYLE_TABS.map(tab => {
              const eff = draft[tab.key];
              const isSelected = activeTab === tab.key;
              return (
                <div
                  key={tab.key}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded-md border transition ${
                    isSelected
                      ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/70 text-white'
                      : 'bg-neutral-900/50 border-neutral-800/80 text-neutral-300 hover:bg-neutral-800/70'
                  }`}
                >
                  <input
                    type="checkbox"
                    data-testid={`style-enable-${tab.key}`}
                    aria-label={tr(`Activar ${tab.es}`, `Enable ${tab.en}`)}
                    checked={eff.enabled}
                    onChange={e => {
                      const nextEnabled = e.target.checked;
                      setActiveTab(tab.key);
                      applyDraft(prev => ({
                        ...prev,
                        enabled: nextEnabled ? true : prev.enabled,
                        [tab.key]: { ...prev[tab.key], enabled: nextEnabled },
                      }));
                    }}
                    className="accent-[var(--camaleon-accent)] shrink-0 cursor-pointer"
                  />
                  <button
                    type="button"
                    data-testid={`style-tab-${tab.key}`}
                    onClick={() => setActiveTab(tab.key)}
                    className="flex-1 text-left text-xs font-medium truncate cursor-pointer"
                  >
                    {tr(tab.es, tab.en)}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Inspector */}
        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
            <div>
              <div className="text-sm font-semibold text-white">
                {(() => {
                  const found = STYLE_TABS.find(t => t.key === activeTab);
                  return found ? tr(found.es, found.en) : '';
                })()}
              </div>
              <div className="text-[11px] text-neutral-400">
                {(() => {
                  const found = STYLE_TABS.find(t => t.key === activeTab);
                  return found ? `${tr(found.hintEs, found.hintEn)} — ${tr('Vista previa en vivo', 'Live preview')}` : '';
                })()}
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-xs text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={currentEffect.enabled}
                onChange={e =>
                  applyDraft(prev => ({
                    ...prev,
                    enabled: e.target.checked ? true : prev.enabled,
                    [activeTab]: { ...prev[activeTab], enabled: e.target.checked },
                  }))
                }
                className="accent-[var(--camaleon-accent)]"
              />
              <span>{tr('Activo', 'Enabled')}</span>
            </label>
          </div>

          {/* Color & Blend Mode Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-neutral-300">Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  data-testid="style-color-picker"
                  aria-label={tr('Color del efecto', 'Effect color')}
                  value={currentEffect.color}
                  onChange={e =>
                    applyDraft(prev => ({
                      ...prev,
                      [activeTab]: { ...prev[activeTab], enabled: true, color: e.target.value },
                    }))
                  }
                  className="w-8 h-7 rounded border border-neutral-700 bg-neutral-950 cursor-pointer shrink-0"
                />
                <input
                  type="text"
                  data-testid="style-color-hex"
                  aria-label={tr('Código hexadecimal de color', 'Hex color code')}
                  value={currentEffect.color}
                  onChange={e => {
                    const val = e.target.value;
                    if (/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
                      applyDraft(prev => ({
                        ...prev,
                        [activeTab]: { ...prev[activeTab], enabled: true, color: val.trim() },
                      }));
                    }
                  }}
                  onBlur={e => {
                    const val = e.target.value.trim();
                    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(val)) {
                      applyDraft(prev => ({
                        ...prev,
                        [activeTab]: { ...prev[activeTab], enabled: true, color: val },
                      }));
                    }
                  }}
                  className="w-24 bg-neutral-950 border border-neutral-700 rounded px-2 py-1 font-mono text-[11px] text-neutral-100"
                />
              </div>
              <div className="flex items-center gap-1 pt-0.5">
                {COLOR_SWATCHES.map(hex => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={tr(`Usar color ${hex}`, `Use color ${hex}`)}
                    onClick={() =>
                      applyDraft(prev => ({
                        ...prev,
                        [activeTab]: { ...prev[activeTab], enabled: true, color: hex },
                      }))
                    }
                    style={{ backgroundColor: hex }}
                    className={`w-4 h-4 rounded-sm border transition cursor-pointer ${
                      currentEffect.color.toLowerCase() === hex
                        ? 'border-white ring-1 ring-[var(--camaleon-accent)]'
                        : 'border-neutral-600 hover:border-neutral-300'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="style-blend-mode"
                className="block text-[11px] font-medium text-neutral-300"
              >
                {tr('Modo de fusión', 'Blend mode')}
              </label>
              <StyledSelect<BlendMode>
                id="style-blend-mode"
                ariaLabel={tr('Modo de fusión', 'Blend mode')}
                testId="style-blend-mode"
                size="md"
                value={currentEffect.blendMode}
                onChange={blendMode =>
                  applyDraft(prev => ({
                    ...prev,
                    [activeTab]: {
                      ...prev[activeTab],
                      enabled: true,
                      blendMode,
                    },
                  }))
                }
                className="w-full"
                options={BLEND_MODE_OPTIONS_ES.map(opt => ({
                  value: opt.id,
                  label: getLocalizedBlendModeLabel(opt.id, opt.label, locale),
                }))}
              />
            </div>
          </div>

          {/* Opacity */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="style-opacity" className="font-medium text-neutral-300">
                {tr('Opacidad', 'Opacity')}
              </label>
              <span className="font-mono text-neutral-200">{Math.round(currentEffect.opacity)}%</span>
            </div>
            <RangeSlider
              id="style-opacity"
              data-testid="style-opacity-slider"
              min={0}
              max={100}
              value={currentEffect.opacity}
              onChange={e =>
                applyDraft(prev => ({
                  ...prev,
                  [activeTab]: {
                    ...prev[activeTab],
                    enabled: true,
                    opacity: Number(e.target.value),
                  },
                }))
              }
              unit="%"
              size="sm"
              aria-label={tr('Opacidad', 'Opacity')}
            />
          </div>

          {SURFACE_EFFECTS.map(key => {
            if (key !== activeTab) return null;
            const effect = draft[key];
            const update = (patch: Partial<typeof effect>) => applyDraft(prev => ({
              ...prev, enabled: true, [key]: { ...prev[key], enabled: true, ...patch },
            }));
            const slider = (name: 'size' | 'distance' | 'angle' | 'depth' | 'choke', label: string, min: number, max: number, unit: string) =>
              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span>{label}</span>
                  <NumberStepper size="xs" dataTestId={`style-${key}-${name}`} ariaLabel={label}
                    min={min} max={max} value={effect[name]} unit={unit} className="w-[110px]"
                    onChange={e => update({ [name]: Number(e.target.value) })} />
                </div>
                <RangeSlider min={min} max={max} unit={unit} value={effect[name]} size="sm"
                  aria-label={label} onValueChange={v => update({ [name]: v })} />
              </div>;
            const gradient = key === 'gradientOverlay';
            return <div key={key} className="space-y-3" data-testid={'style-controls-' + key}>
              {gradient && <label className="flex gap-3 items-center">{tr('Color final', 'End color')}
                <input type="color" value={effect.endColor} onChange={e => update({ endColor: e.target.value })} /></label>}
              {slider('angle', tr('Ángulo', 'Angle'), -180, 180, '°')}
              {slider('size', gradient ? tr('Período', 'Period') : tr('Tamaño', 'Size'), 1, gradient ? 4096 : 200, 'px')}
              {key === 'bevel' ? slider('depth', tr('Profundidad', 'Depth'), 0, 1000, '%')
                : slider('distance', gradient ? tr('Fase', 'Phase') : tr('Distancia', 'Distance'), gradient ? -4096 : 0, gradient ? 4096 : 200, 'px')}
              {key === 'innerShadow' && slider('choke', tr('Retracción', 'Choke'), 0, 100, '%')}
              {(key === 'satin' || key === 'bevel') && <label className="flex items-center gap-2">
                <input type="checkbox" checked={effect.double} onChange={e => update({ double: e.target.checked })} />
                {tr('Contorno doble', 'Double contour')}
              </label>}
            </div>;
          })}
          {/* Drop Shadow Specific Controls */}
          {activeTab === 'dropShadow' && (
            <div className="space-y-3 pt-1 border-t border-neutral-800/80">
              <div className="flex items-center gap-4">
                <div className="space-y-1">
                  <span className="block text-[11px] font-medium text-neutral-300">{tr('Ángulo', 'Angle')}</span>
                  <div className="flex items-center gap-2.5">
                    <svg
                      ref={angleDialRef}
                      data-testid="drop-shadow-angle-dial"
                      viewBox="0 0 48 48"
                      className="w-12 h-12 shrink-0 cursor-crosshair select-none"
                      onPointerDown={e => {
                        e.preventDefault();
                        isDraggingDialRef.current = true;
                        updateAngleFromPointer(e.clientX, e.clientY);
                      }}
                    >
                      <circle
                        cx={24}
                        cy={24}
                        r={20}
                        fill="#171717"
                        stroke="#404040"
                        strokeWidth={1.5}
                      />
                      <line
                        x1={24}
                        y1={24}
                        x2={knobX}
                        y2={knobY}
                        stroke="var(--camaleon-accent)"
                        strokeWidth={2}
                        strokeLinecap="round"
                      />
                      <circle cx={24} cy={24} r={2.5} fill="#a3a3a3" />
                      <circle cx={knobX} cy={knobY} r={3.5} fill="var(--camaleon-accent)" />
                    </svg>
                    <NumberStepper
                      size="sm"
                      dataTestId="drop-shadow-angle-input"
                      ariaLabel={tr('Ángulo de sombra', 'Shadow angle')}
                      min={-180}
                      max={180}
                      unit="°"
                      value={Math.round(draft.dropShadow.angle)}
                      onChange={e =>
                        applyDraft(prev => ({
                          ...prev,
                          dropShadow: {
                            ...prev.dropShadow,
                            enabled: true,
                            angle: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="w-[104px]"
                    />
                  </div>
                </div>

                <div className="flex-1 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="ds-distance" className="font-medium text-neutral-300">
                      {tr('Distancia', 'Distance')}
                    </label>
                    <span className="font-mono text-neutral-200">{Math.round(draft.dropShadow.distance)} px</span>
                  </div>
                  <RangeSlider
                    id="ds-distance"
                    data-testid="drop-shadow-distance-slider"
                    min={0}
                    max={200}
                    value={draft.dropShadow.distance}
                    unit=" px"
                    size="sm"
                    onValueChange={val =>
                      applyDraft(prev => ({
                        ...prev,
                        dropShadow: {
                          ...prev.dropShadow,
                          enabled: true,
                          distance: val,
                        },
                      }))
                    }
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="ds-spread" className="font-medium text-neutral-300">
                      {tr('Extensión', 'Spread')}
                    </label>
                    <span className="font-mono text-neutral-200">{Math.round(draft.dropShadow.spread)}%</span>
                  </div>
                  <RangeSlider
                    id="ds-spread"
                    data-testid="drop-shadow-spread-slider"
                    min={0}
                    max={100}
                    value={draft.dropShadow.spread}
                    unit="%"
                    size="sm"
                    onValueChange={val =>
                      applyDraft(prev => ({
                        ...prev,
                        dropShadow: {
                          ...prev.dropShadow,
                          enabled: true,
                          spread: val,
                        },
                      }))
                    }
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="ds-size" className="font-medium text-neutral-300">
                      {tr('Tamaño', 'Size')}
                    </label>
                    <span className="font-mono text-neutral-200">{Math.round(draft.dropShadow.size)} px</span>
                  </div>
                  <RangeSlider
                    id="ds-size"
                    data-testid="drop-shadow-size-slider"
                    min={0}
                    max={150}
                    value={draft.dropShadow.size}
                    unit=" px"
                    size="sm"
                    onValueChange={val =>
                      applyDraft(prev => ({
                        ...prev,
                        dropShadow: {
                          ...prev.dropShadow,
                          enabled: true,
                          size: val,
                        },
                      }))
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {/* Outer Glow / Inner Glow Specific Controls */}
          {(activeTab === 'outerGlow' || activeTab === 'innerGlow') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-neutral-800/80">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor="glow-spread" className="font-medium text-neutral-300">
                    {tr('Extensión', 'Spread')}
                  </label>
                  <span className="font-mono text-neutral-200">
                    {Math.round(draft[activeTab].spread)}%
                  </span>
                </div>
                <RangeSlider
                  id="glow-spread"
                  data-testid="glow-spread-slider"
                  min={0}
                  max={100}
                  value={draft[activeTab].spread}
                  unit="%"
                  size="sm"
                  onValueChange={val =>
                    applyDraft(prev => ({
                      ...prev,
                      [activeTab]: {
                        ...prev[activeTab],
                        enabled: true,
                        spread: val,
                      },
                    }))
                  }
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor="glow-size" className="font-medium text-neutral-300">
                    {tr('Tamaño', 'Size')}
                  </label>
                  <span className="font-mono text-neutral-200">
                    {Math.round(draft[activeTab].size)} px
                  </span>
                </div>
                <RangeSlider
                  id="glow-size"
                  data-testid="glow-size-slider"
                  min={0}
                  max={150}
                  value={draft[activeTab].size}
                  unit=" px"
                  size="sm"
                  onValueChange={val =>
                    applyDraft(prev => ({
                      ...prev,
                      [activeTab]: {
                        ...prev[activeTab],
                        enabled: true,
                        size: val,
                      },
                    }))
                  }
                />
              </div>
            </div>
          )}

          {/* Stroke Specific Controls */}
          {activeTab === 'stroke' && (
            <div className="space-y-3 pt-1 border-t border-neutral-800/80">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <label htmlFor="stroke-size" className="font-medium text-neutral-300">
                    {tr('Tamaño del trazo', 'Stroke size')}
                  </label>
                  <span className="font-mono text-neutral-200">{Math.round(draft.stroke.size)} px</span>
                </div>
                <RangeSlider
                  id="stroke-size"
                  data-testid="stroke-size-slider"
                  min={1}
                  max={100}
                  value={draft.stroke.size}
                  unit=" px"
                  size="sm"
                  onValueChange={val =>
                    applyDraft(prev => ({
                      ...prev,
                      stroke: {
                        ...prev.stroke,
                        enabled: true,
                        size: val,
                      },
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-neutral-300">{tr('Posición', 'Position')}</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {STROKE_POSITIONS.map(pos => (
                    <button
                      key={pos.id}
                      type="button"
                      data-testid={`stroke-pos-${pos.id}`}
                      onClick={() =>
                        applyDraft(prev => ({
                          ...prev,
                          stroke: { ...prev.stroke, enabled: true, position: pos.id },
                        }))
                      }
                      className={`py-1.5 rounded-md border text-xs font-medium transition cursor-pointer ${
                        draft.stroke.position === pos.id
                          ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)]'
                          : 'bg-neutral-950 border-neutral-800 text-neutral-300 hover:bg-neutral-800'
                      }`}
                    >
                      {tr(pos.es, pos.en)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-4 py-3 border-t border-neutral-800 bg-neutral-950/75 text-xs">
        <button
          type="button"
          data-testid="layer-styles-reset-btn"
          onClick={handleReset}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-neutral-700 text-neutral-300 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{tr('Restablecer', 'Reset')}</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="layer-styles-cancel-btn"
            onClick={handleCancel}
            className="px-3 py-1.5 rounded-md border border-neutral-700 text-neutral-300 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          <button
            type="button"
            data-testid="layer-styles-accept-btn"
            onClick={handleAccept}
            className="px-4 py-1.5 rounded-md bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-semibold transition cursor-pointer"
          >
            {tr('Aceptar', 'Apply')}
          </button>
        </div>
      </div>
    </DraggableFloatingWindow>
  );
};
