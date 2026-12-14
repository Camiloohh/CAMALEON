import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BlendMode,
  CropBox,
  CustomFont,
  Layer,
  MarqueeProportionMode,
  PenToolType,
  SelectionMode,
  SelectionToolSettings,
  ShapeType,
  ToolType,
  VectorObject,
} from '../types/editor';
import type {
  GradientLayerData,
  GradientPreset,
  GradientShapeType,
  GradientToolSettings,
} from '../types/gradient';
import {
  GRADIENT_SHAPE_LABELS,
  buildGradientCssPreview,
  clampNum,
} from '../utils/gradientEngine';
import { GradientEditorControl } from './RightPanel/GradientEditorControl';
import { FontPickerDropdown } from './Common/FontPickerDropdown';
import { FontWeightDropdown } from './Common/FontWeightDropdown';
import { RangeSlider } from './Common/RangeSlider';
import { SnapConfig } from '../utils/snapping';
import { isPenDraftingTool, isPenTool, isSelectionTool } from '../constants/shortcuts';
import { useEditorUiSelector } from '../state/editorUiStore';
import { BrushPreset } from '../types/brushes';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeftRight,
  ChevronDown,
  FlipHorizontal,
  FlipVertical,
  Magnet,
  Paintbrush,
  Trash2,
  Check,
  X,
  Crop,
  Upload,
  SlidersHorizontal,
  RotateCw,
  RotateCcw,
  Sparkles,
  ScanSearch,
} from 'lucide-react';

export interface ToolSettings {
  brushSize: number;
  brushHardness: number;
  brushOpacity: number;
  brushFlow: number;
  brushSmoothing: number;
  activeBrushId: string;
  brushColor: string;
  fillTolerance: number;
  shapeFill: string;
  shapeStroke: string;
  shapeStrokeWidth: number;
  shapeLineCap?: 'round' | 'square';
  shapeSides: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  textAlign: 'left' | 'center' | 'right';
  textColor: string;
  letterSpacing?: number;
  lineHeight?: number;
  wordSpacing?: number;
  textMode?: 'point' | 'box';
  cloneAligned?: boolean;
  cloneSampleAllLayers?: boolean;
  healingMode?: 'spot' | 'sampled';
  penFreeformSmoothing?: number;
  penAutoCloseFreeform?: boolean;
}

interface CompactSliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  testId?: string;
  leadingIcon?: React.ReactNode;
  onChange: (val: number) => void;
}

const CompactSliderControl: React.FC<CompactSliderControlProps> = ({
  label,
  value,
  min,
  max,
  unit,
  testId,
  leadingIcon,
  onChange,
}) => {
  const [controlMode, setControlMode] = useState<'idle' | 'editing' | 'popover'>('idle');
  const isOpen = controlMode === 'popover';
  const isEditing = controlMode === 'editing';
  const [draft, setDraft] = useState(String(Math.round(value)));
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraft(String(Math.round(value)));
    }
  }, [value, isEditing]);

  useEffect(() => {
    if (!isOpen) return;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      setPopoverPos({
        top: rect.bottom + 6,
        left: Math.max(8, Math.min(window.innerWidth - 208, rect.left)),
      });
    };
    updatePosition();

    const handleDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setControlMode('idle');
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setControlMode('idle');
    };

    window.addEventListener('mousedown', handleDown);
    window.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePosition);
    return () => {
      window.removeEventListener('mousedown', handleDown);
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePosition);
    };
  }, [isOpen]);

  const commitDraft = () => {
    const parsed = parseFloat(draft.replace(',', '.'));
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, Math.round(parsed)));
      onChange(clamped);
      setDraft(String(clamped));
    } else {
      setDraft(String(Math.round(value)));
    }
    setControlMode(prev => (prev === 'editing' ? 'idle' : prev));
  };

  return (
    <div ref={triggerRef} className="flex items-center gap-1 shrink-0">
      {leadingIcon}
      <span className="text-[11px] text-neutral-400">{label}:</span>

      <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden focus-within:border-[var(--camaleon-accent)]">
        <input
          type="text"
          inputMode="numeric"
          data-testid={testId}
          aria-label={label}
          value={isEditing ? draft : String(Math.round(value))}
          onFocus={e => {
            setControlMode('editing');
            setDraft(String(Math.round(value)));
            e.target.select();
          }}
          onChange={e => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              commitDraft();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              setDraft(String(Math.round(value)));
              setControlMode('idle');
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              const step = e.shiftKey ? 10 : 1;
              const next = Math.max(min, Math.min(max, Math.round(value) + step));
              onChange(next);
              setDraft(String(next));
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              const step = e.shiftKey ? 10 : 1;
              const next = Math.max(min, Math.min(max, Math.round(value) - step));
              onChange(next);
              setDraft(String(next));
            }
          }}
          className="w-8 px-1 py-0.5 bg-transparent text-[11px] font-mono text-neutral-100 text-right focus:outline-none"
        />
        <span className="text-[11px] font-mono text-neutral-500 pr-1 select-none">{unit}</span>
        <button
          type="button"
          data-testid={testId ? `${testId}-toggle` : undefined}
          aria-expanded={isOpen}
          aria-label={`Desplegar control deslizante de ${label}`}
          onClick={() => setControlMode(m => (m === 'popover' ? 'idle' : 'popover'))}
          className={`px-1 py-1 border-l border-neutral-700/80 text-neutral-400 hover:text-white hover:bg-neutral-700/70 transition ${
            isOpen ? 'bg-neutral-700 text-[var(--camaleon-accent)]' : ''
          }`}
          title={`Desplegar control deslizante de ${label}`}
        >
          <ChevronDown className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {isOpen &&
        popoverPos &&
        createPortal(
          <div
            ref={popoverRef}
            data-testid={testId ? `${testId}-popover` : undefined}
            style={{ top: popoverPos.top, left: popoverPos.left }}
            className="fixed z-[140] w-52 bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl p-2.5 space-y-2 text-xs text-neutral-200"
          >
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-neutral-300">{label}</span>
              <span className="font-mono text-[var(--camaleon-accent)] font-semibold">
                {Math.round(value)}
                {unit}
              </span>
            </div>
            <RangeSlider
              min={min}
              max={max}
              value={value}
              unit={unit}
              onValueChange={val => onChange(val)}
            />
            <div className="flex items-center justify-between text-[11px] font-mono text-neutral-500">
              <button
                type="button"
                onClick={() => onChange(min)}
                className="hover:text-white transition"
              >
                {min}
                {unit}
              </button>
              <button
                type="button"
                onClick={() => onChange(Math.round((min + max) / 2))}
                className="hover:text-white transition"
              >
                {Math.round((min + max) / 2)}
                {unit}
              </button>
              <button
                type="button"
                onClick={() => onChange(max)}
                className="hover:text-white transition"
              >
                {max}
                {unit}
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

const HardnessPreviewIcon: React.FC<{ hardness: number }> = ({ hardness }) => {
  const h = Math.max(0, Math.min(100, hardness));
  // Match evaluateHardnessAlpha core stop and softer low-hardness fade
  const coreStop = Math.round(h * 0.85);
  const midStop = Math.round(coreStop + (100 - coreStop) * 0.48);
  const midAlpha = (0.2 + 0.55 * (h / 100)).toFixed(2);
  return (
    <div
      data-testid="hardness-preview-icon"
      title={`Vista previa de dureza: ${Math.round(h)}%`}
      className="w-5 h-5 rounded border border-neutral-700 bg-neutral-950 flex items-center justify-center shrink-0 overflow-hidden"
    >
      <div
        className="w-4 h-4 rounded-full"
        style={{
          background: `radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(255,255,255,0.96) ${coreStop}%, rgba(255,255,255,${midAlpha}) ${midStop}%, rgba(255,255,255,0) 100%)`,
        }}
      />
    </div>
  );
};

interface ToolOptionsBarProps {
  activeTool: ToolType;
  settings: ToolSettings;
  onUpdateSettings: (settings: Partial<ToolSettings>) => void;
  activeShape: ShapeType;
  onSelectShape: (shape: ShapeType) => void;
  selectedVectorObject?: VectorObject | null;
  onDeleteSelectedObject?: () => void;
  cropBox?: CropBox;
  onUpdateCropBox?: (updates: Partial<CropBox>) => void;
  onApplyCrop?: () => void;
  onCancelCrop?: () => void;
  onFlipHorizontal?: () => void;
  onFlipVertical?: () => void;
  customFonts?: CustomFont[];
  onOpenFontsModal?: () => void;
  onInstallFontFile?: (file: File) => Promise<void>;
  activeBrushPreset?: BrushPreset;
  onOpenBrushesPanel?: () => void;
  isEditingMask?: boolean;
  maskForegroundColor?: string;
  onMaskForegroundColorChange?: (color: string) => void;
  selectionSettings?: SelectionToolSettings;
  onUpdateSelectionSettings?: (updates: Partial<SelectionToolSettings>) => void;
  hasSelection?: boolean;
  onInvertSelection?: () => void;
  onDeselect?: () => void;
  onOpenModifySelection?: () => void;
  viewRotation?: number;
  onViewRotationChange?: (deg: number) => void;
  viewFlipH?: boolean;
  onToggleFlipView?: () => void;
  onResetViewTransform?: () => void;
  onAiDetectObjects?: () => void;
  onAiRemoveSelectedObject?: () => void;
  detectedObjectsCount?: number;
  onClearDetectedObjects?: () => void;
  isAiBusy?: boolean;
  gradientSettings?: GradientToolSettings;
  onUpdateGradientSettings?: (
    updater:
      | Partial<GradientToolSettings>
      | ((prev: GradientToolSettings) => GradientToolSettings)
  ) => void;
  activeGradientLayer?: Layer | null;
  onUpdateActiveGradientLayer?: (
    layerId: string,
    nextData: GradientLayerData,
    opts?: { opacity?: number; blendMode?: BlendMode; actionName?: string | null }
  ) => void;
  onApplyGradientTool?: () => void;
  onResetGradientTool?: () => void;
  gradientPresets?: GradientPreset[];
  onSaveGradientPreset?: (name: string, data: GradientLayerData) => GradientPreset | void;
  onRenameGradientPreset?: (id: string, newName: string) => void;
  onDuplicateGradientPreset?: (preset: GradientPreset) => GradientPreset | void;
  onDeleteGradientPreset?: (id: string) => void;
  cloneSourceAnchor?: { docX: number; docY: number } | null;
  onClearCloneSource?: () => void;
  onUpdateSelectedVectorObject?: (
    id: string,
    updates: Partial<VectorObject>,
    actionName?: string | null
  ) => void;
  snapConfig?: SnapConfig;
  onUpdateSnapConfig?: (partial: Partial<SnapConfig>) => void;
  onSelectTool?: (tool: ToolType) => void;
  onConvertPathToSelection?: () => void;
}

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

const GRADIENT_BLEND_MODES: Array<{ id: BlendMode; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'multiply', label: 'Multiplicar' },
  { id: 'screen', label: 'Trama' },
  { id: 'overlay', label: 'Superponer' },
  { id: 'darken', label: 'Oscurecer' },
  { id: 'lighten', label: 'Aclarar' },
  { id: 'color-dodge', label: 'Sobreexp. color' },
  { id: 'color-burn', label: 'Subexp. color' },
  { id: 'hard-light', label: 'Luz fuerte' },
  { id: 'soft-light', label: 'Luz suave' },
  { id: 'difference', label: 'Diferencia' },
  { id: 'exclusion', label: 'Exclusión' },
];

export const ToolOptionsBar: React.FC<ToolOptionsBarProps> = React.memo(({
  activeTool,
  settings,
  onUpdateSettings,
  activeShape,
  onSelectShape,
  selectedVectorObject,
  onDeleteSelectedObject,
  cropBox,
  onUpdateCropBox,
  onApplyCrop,
  onCancelCrop,
  onFlipHorizontal,
  onFlipVertical,
  customFonts,
  onOpenFontsModal,
  onInstallFontFile: _onInstallFontFile,
  activeBrushPreset,
  onOpenBrushesPanel,
  isEditingMask = false,
  maskForegroundColor = '#000000',
  onMaskForegroundColorChange,
  selectionSettings,
  onUpdateSelectionSettings,
  hasSelection = false,
  onInvertSelection,
  onDeselect,
  onOpenModifySelection,
  viewRotation = 0,
  onViewRotationChange,
  viewFlipH = false,
  onToggleFlipView,
  onResetViewTransform,
  onAiDetectObjects,
  onAiRemoveSelectedObject,
  detectedObjectsCount = 0,
  onClearDetectedObjects,
  isAiBusy = false,
  gradientSettings,
  onUpdateGradientSettings,
  activeGradientLayer,
  onUpdateActiveGradientLayer,
  onApplyGradientTool,
  onResetGradientTool,
  gradientPresets = [],
  onSaveGradientPreset,
  onRenameGradientPreset,
  onDuplicateGradientPreset,
  onDeleteGradientPreset,
  cloneSourceAnchor,
  onClearCloneSource,
  onUpdateSelectedVectorObject,
  snapConfig,
  onUpdateSnapConfig,
  onSelectTool,
  onConvertPathToSelection,
}) => {
  const penDraft = useEditorUiSelector(s => s.penDraft);
  const dispatchPenAction = (action: 'undo' | 'close' | 'finish' | 'cancel') => {
    window.dispatchEvent(new CustomEvent('camaleon:pen-action', { detail: { action } }));
  };

  const [isGradientPopoverOpen, setIsGradientPopoverOpen] = useState(false);
  const [gradientPopoverPos, setGradientPopoverPos] = useState<{ top: number; left: number } | null>(
    null
  );
  const gradientTriggerRef = useRef<HTMLButtonElement>(null);
  const gradientPopoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (activeTool !== 'gradient' && isGradientPopoverOpen) {
      setIsGradientPopoverOpen(false);
    }
  }, [activeTool, isGradientPopoverOpen]);

  useEffect(() => {
    if (!isGradientPopoverOpen) return;
    const updatePos = () => {
      const rect = gradientTriggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      setGradientPopoverPos({
        top: rect.bottom + 6,
        left: Math.max(8, Math.min(window.innerWidth - 360, rect.left)),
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
  return (
    <div className="h-9 border-b border-neutral-800 bg-neutral-900/95 text-neutral-300 px-3 flex items-center gap-3 text-xs select-none z-10 shrink-0 overflow-x-auto">
      {/* Selection Tools Options (Select Brush, Lasso, Polygonal Lasso, Magnetic Lasso) */}
      {isSelectionTool(activeTool) && selectionSettings && onUpdateSelectionSettings && (
        <div className="flex items-center gap-2.5 shrink-0" data-testid="selection-options-bar">
          {/* Selection Combine Modes */}
          <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
            {(
              [
                { id: 'new', label: 'Nueva', title: 'Nueva selección' },
                { id: 'add', label: 'Añadir', title: 'Añadir a selección (Shift)' },
                { id: 'subtract', label: 'Restar', title: 'Restar de selección (Alt)' },
                { id: 'intersect', label: 'Intersecar', title: 'Intersecar con selección (Shift+Alt)' },
              ] as Array<{ id: SelectionMode; label: string; title: string }>
            ).map(m => {
              const active = selectionSettings.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`sel-mode-${m.id}`}
                  onClick={() => onUpdateSelectionSettings({ mode: m.id })}
                  title={m.title}
                  className={`px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                    active
                      ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                      : 'text-neutral-300 hover:text-white hover:bg-neutral-700/60'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="h-4 w-px bg-neutral-800 shrink-0" />

          {activeTool === 'select-brush' && (
            <>
              <CompactSliderControl
                label="Tamaño"
                testId="sel-brush-size-input"
                value={selectionSettings.brushSize}
                min={1}
                max={500}
                unit="px"
                onChange={val => onUpdateSelectionSettings({ brushSize: val })}
              />
              <CompactSliderControl
                label="Dureza"
                testId="sel-brush-hardness-input"
                value={selectionSettings.brushHardness}
                min={0}
                max={100}
                unit="%"
                leadingIcon={<HardnessPreviewIcon hardness={selectionSettings.brushHardness} />}
                onChange={val => onUpdateSelectionSettings({ brushHardness: val })}
              />
            </>
          )}

          {activeTool !== 'select-brush' && (
            <>
              <CompactSliderControl
                label="Desvanecer"
                testId="sel-feather-input"
                value={selectionSettings.feather}
                min={0}
                max={100}
                unit="px"
                onChange={val => onUpdateSelectionSettings({ feather: val })}
              />
              <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectionSettings.antialias}
                  onChange={e => onUpdateSelectionSettings({ antialias: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--camaleon-accent)] rounded cursor-pointer"
                />
                <span>Suavizado</span>
              </label>
            </>
          )}

          {(activeTool === 'marquee-rect' || activeTool === 'marquee-ellipse') && (
            <>
              <div className="h-4 w-px bg-neutral-800 shrink-0" />
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[11px] text-neutral-400">Proporción:</span>
                <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
                  {(
                    [
                      { id: 'free', label: 'Libre', title: 'Proporción libre (Shift bloquea 1:1)' },
                      { id: '1:1', label: '1:1', title: 'Cuadrado o círculo perfecto' },
                      { id: 'fixed-size', label: 'Tamaño fijo', title: 'Aplicar rectángulo o elipse de tamaño fijo al hacer clic' },
                    ] as Array<{ id: MarqueeProportionMode; label: string; title: string }>
                  ).map(opt => {
                    const currentMode = selectionSettings.marqueeMode ?? 'free';
                    const isActive = currentMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`marquee-mode-${opt.id}`}
                        onClick={() => onUpdateSelectionSettings({ marqueeMode: opt.id })}
                        title={opt.title}
                        className={`px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                          isActive
                            ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-700/60'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(selectionSettings.marqueeMode ?? 'free') === 'fixed-size' && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <label className="flex items-center gap-1 text-[11px] text-neutral-400">
                    <span>An:</span>
                    <input
                      type="number"
                      min={1}
                      max={16000}
                      data-testid="marquee-width-input"
                      aria-label="Ancho fijo de marco en píxeles"
                      value={selectionSettings.marqueeWidth ?? 200}
                      onChange={e =>
                        onUpdateSelectionSettings({
                          marqueeWidth: Math.max(1, Math.min(16000, Math.round(Number(e.target.value) || 1))),
                        })
                      }
                      className="w-16 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-neutral-100 font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[11px] text-neutral-400">
                    <span>Al:</span>
                    <input
                      type="number"
                      min={1}
                      max={16000}
                      data-testid="marquee-height-input"
                      aria-label="Alto fijo de marco en píxeles"
                      value={selectionSettings.marqueeHeight ?? 200}
                      onChange={e =>
                        onUpdateSelectionSettings({
                          marqueeHeight: Math.max(1, Math.min(16000, Math.round(Number(e.target.value) || 1))),
                        })
                      }
                      className="w-16 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-neutral-100 font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
                    />
                  </label>
                </div>
              )}
            </>
          )}

          {activeTool === 'magic-wand' && (
            <>
              <div className="h-4 w-px bg-neutral-800 shrink-0" />
              <CompactSliderControl
                label="Tolerancia"
                testId="wand-tolerance-input"
                value={selectionSettings.wandTolerance ?? 32}
                min={0}
                max={255}
                unit=""
                onChange={val => onUpdateSelectionSettings({ wandTolerance: val })}
              />
              <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  data-testid="wand-contiguous-checkbox"
                  checked={selectionSettings.wandContiguous ?? true}
                  onChange={e => onUpdateSelectionSettings({ wandContiguous: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--camaleon-accent)] rounded cursor-pointer"
                />
                <span>Contiguo</span>
              </label>
              <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  data-testid="wand-sample-all-checkbox"
                  checked={selectionSettings.wandSampleAllLayers ?? false}
                  onChange={e => onUpdateSelectionSettings({ wandSampleAllLayers: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[var(--camaleon-accent)] rounded cursor-pointer"
                />
                <span>Todas las capas</span>
              </label>
            </>
          )}

          {activeTool === 'magnetic-lasso' && (
            <>
              <div className="h-4 w-px bg-neutral-800 shrink-0" />
              <CompactSliderControl
                label="Anchura"
                testId="magnetic-width-input"
                value={selectionSettings.magneticWidth}
                min={1}
                max={64}
                unit="px"
                onChange={val => onUpdateSelectionSettings({ magneticWidth: val })}
              />
              <CompactSliderControl
                label="Contraste"
                testId="magnetic-contrast-input"
                value={selectionSettings.magneticContrast}
                min={1}
                max={100}
                unit="%"
                onChange={val => onUpdateSelectionSettings({ magneticContrast: val })}
              />
              <CompactSliderControl
                label="Frecuencia"
                testId="magnetic-frequency-input"
                value={selectionSettings.magneticFrequency}
                min={10}
                max={100}
                unit="%"
                onChange={val => onUpdateSelectionSettings({ magneticFrequency: val })}
              />
            </>
          )}

          {activeTool === 'ai-select' && (
            <>
              <div className="h-4 w-px bg-neutral-800 shrink-0" />
              <button
                type="button"
                data-testid="ai-detect-objects-btn"
                disabled={isAiBusy}
                onClick={onAiDetectObjects}
                className="flex items-center gap-1.5 px-2.5 py-1 bg-[var(--camaleon-accent)]/15 hover:bg-[var(--camaleon-accent)]/25 border border-[var(--camaleon-accent)]/45 rounded text-[11px] text-[var(--camaleon-accent)] font-semibold disabled:opacity-50 transition cursor-pointer"
                title="Detectar automáticamente objetos visibles en el lienzo (YOLOS ~9.5 MB)"
              >
                <ScanSearch className="w-3.5 h-3.5" />
                <span>Detectar Objetos</span>
              </button>
              {detectedObjectsCount > 0 && (
                <button
                  type="button"
                  data-testid="ai-clear-detected-btn"
                  onClick={onClearDetectedObjects}
                  className="flex items-center gap-1 px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-300 cursor-pointer"
                  title="Ocultar regiones detectadas"
                >
                  <X className="w-3 h-3" />
                  <span>Limpiar ({detectedObjectsCount})</span>
                </button>
              )}
              <span className="text-[11px] text-neutral-400 hidden lg:inline">
                Arrastra una zona o haz clic sobre un objeto para enmarcar su figura (IA)
              </span>
            </>
          )}

          {hasSelection && (
            <>
              <div className="h-4 w-px bg-neutral-800 shrink-0" />
              <button
                type="button"
                data-testid="sel-bar-ai-inpaint-btn"
                disabled={isAiBusy}
                onClick={onAiRemoveSelectedObject}
                className="flex items-center gap-1 px-2.5 py-1 bg-[var(--camaleon-accent)] hover:brightness-110 disabled:opacity-50 rounded text-[11px] text-[var(--camaleon-accent-contrast)] font-bold shadow cursor-pointer"
                title="Eliminar objeto seleccionado y reconstruir fondo localmente con LaMa ONNX"
              >
                <Sparkles className="w-3 h-3" />
                <span>Eliminar con IA (LaMa)</span>
              </button>
              <button
                type="button"
                data-testid="sel-bar-invert-btn"
                onClick={onInvertSelection}
                className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-200 cursor-pointer"
                title="Invertir selección (Ctrl+Shift+I)"
              >
                Invertir
              </button>
              <button
                type="button"
                data-testid="sel-bar-modify-btn"
                onClick={onOpenModifySelection}
                className="flex items-center gap-1 px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-200 cursor-pointer"
                title="Expandir, contraer, suavizar o desvanecer"
              >
                <SlidersHorizontal className="w-3 h-3 text-[var(--camaleon-accent)]" />
                <span>Modificar...</span>
              </button>
              <button
                type="button"
                data-testid="sel-bar-deselect-btn"
                onClick={onDeselect}
                className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-300 hover:text-white cursor-pointer"
                title="Deseleccionar (Ctrl+D)"
              >
                Deseleccionar
              </button>
            </>
          )}
        </div>
      )}
      {/* Brush / Eraser / Clone Stamp / Healing Brush options */}
      {(activeTool === 'brush' ||
        activeTool === 'eraser' ||
        activeTool === 'clone-stamp' ||
        activeTool === 'healing-brush') && (
        <div className="flex items-center gap-2.5 shrink-0">
          {(activeTool === 'brush' || activeTool === 'eraser') && (
            <>
              {/* Active Brush Preset Selector Button */}
              <button
                type="button"
                onClick={onOpenBrushesPanel}
                data-testid="open-brushes-panel-btn"
                className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-neutral-800/90 hover:bg-neutral-700 border border-neutral-700/80 text-[11px] text-neutral-200 transition shrink-0"
                title="Abrir panel de Pinceles Personalizados"
              >
                <Paintbrush className="w-3 h-3 text-[var(--camaleon-accent)]" />
                <span className="max-w-[115px] truncate">{activeBrushPreset?.name || 'Redondo Suave'}</span>
                <ChevronDown className="w-3 h-3 text-neutral-400" />
              </button>

              <div className="h-4 w-px bg-neutral-800 shrink-0" />
            </>
          )}

          {activeTool === 'healing-brush' && (
            <>
              <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
                {(
                  [
                    { id: 'spot', label: 'Puntual', title: 'Corrección puntual automática del entorno' },
                    { id: 'sampled', label: 'Con origen', title: 'Transferir textura desde origen (Alt+Clic)' },
                  ] as const
                ).map(mode => {
                  const active = (settings.healingMode ?? 'spot') === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      data-testid={`healing-mode-${mode.id}`}
                      onClick={() => onUpdateSettings({ healingMode: mode.id })}
                      title={mode.title}
                      className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
                        active
                          ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold'
                          : 'text-neutral-400 hover:text-white'
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>
              <div className="h-4 w-px bg-neutral-800 shrink-0" />
            </>
          )}

          <CompactSliderControl
            label="Tamaño"
            testId="brush-size-input"
            value={settings.brushSize}
            min={1}
            max={500}
            unit="px"
            onChange={val => onUpdateSettings({ brushSize: val })}
          />

          <CompactSliderControl
            label="Dureza"
            testId="brush-hardness-input"
            value={settings.brushHardness}
            min={0}
            max={100}
            unit="%"
            leadingIcon={<HardnessPreviewIcon hardness={settings.brushHardness} />}
            onChange={val => onUpdateSettings({ brushHardness: val })}
          />

          <CompactSliderControl
            label="Opacidad"
            testId="brush-opacity-input"
            value={settings.brushOpacity}
            min={1}
            max={100}
            unit="%"
            onChange={val => onUpdateSettings({ brushOpacity: val })}
          />

          <CompactSliderControl
            label="Flujo"
            testId="brush-flow-input"
            value={settings.brushFlow ?? 100}
            min={1}
            max={100}
            unit="%"
            onChange={val => onUpdateSettings({ brushFlow: val })}
          />

          {(activeTool === 'brush' || activeTool === 'eraser') && (
            <CompactSliderControl
              label="Suavizar"
              testId="brush-smoothing-input"
              value={settings.brushSmoothing ?? 35}
              min={0}
              max={100}
              unit="%"
              onChange={val => onUpdateSettings({ brushSmoothing: val })}
            />
          )}

          {(activeTool === 'clone-stamp' || activeTool === 'healing-brush') && (
            <>
              {(activeTool === 'clone-stamp' || (settings.healingMode ?? 'spot') === 'sampled') && (
                <button
                  type="button"
                  data-testid="retouch-aligned-toggle"
                  onClick={() => onUpdateSettings({ cloneAligned: !(settings.cloneAligned ?? true) })}
                  className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                    (settings.cloneAligned ?? true)
                      ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)] font-medium'
                      : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
                  }`}
                  title="Mantener desplazamiento relativo del origen entre trazos"
                >
                  Alineado
                </button>
              )}

              <div className="flex items-center gap-1 pl-2 border-l border-neutral-800">
                <span className="text-[11px] text-neutral-400">Muestreo:</span>
                <select
                  data-testid="retouch-sample-layers-select"
                  value={settings.cloneSampleAllLayers ? 'all' : 'current'}
                  onChange={e => onUpdateSettings({ cloneSampleAllLayers: e.target.value === 'all' })}
                  className="px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white"
                >
                  <option value="current">Capa actual</option>
                  <option value="all">Todas las capas</option>
                </select>
              </div>

              {(activeTool === 'clone-stamp' || (settings.healingMode ?? 'spot') === 'sampled') && (
                <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
                  {cloneSourceAnchor ? (
                    <span
                      data-testid="clone-source-badge"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-950/50 border border-cyan-500/40 text-cyan-200 font-mono text-[11px]"
                    >
                      <span>
                        Origen: {Math.round(cloneSourceAnchor.docX)}, {Math.round(cloneSourceAnchor.docY)}
                      </span>
                      {onClearCloneSource && (
                        <button
                          type="button"
                          onClick={onClearCloneSource}
                          aria-label="Limpiar punto de origen de clonación"
                          title="Limpiar punto de origen"
                          className="text-cyan-300 hover:text-white ml-0.5 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ) : (
                    <span
                      data-testid="clone-source-hint"
                      className="text-[11px] text-amber-300/90 font-medium"
                    >
                      Alt+Clic para fijar origen
                    </span>
                  )}
                </div>
              )}
            </>
          )}

          {activeTool === 'brush' && !isEditingMask && (
            <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800 shrink-0">
              <span className="text-[11px] text-neutral-400">Color:</span>
              <input
                type="color"
                value={settings.brushColor}
                onChange={e => onUpdateSettings({ brushColor: e.target.value })}
                className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
              />
              <span className="font-mono text-[11px] text-neutral-300 uppercase">{settings.brushColor}</span>
            </div>
          )}

          {isEditingMask && (
            <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800 shrink-0">
              <span className="text-[11px] text-neutral-400 font-medium">Máscara:</span>
              <button
                type="button"
                onClick={() =>
                  onMaskForegroundColorChange?.(
                    maskForegroundColor.toLowerCase() === '#000000' ? '#ffffff' : '#000000'
                  )
                }
                style={{ backgroundColor: activeTool === 'eraser' ? '#ffffff' : maskForegroundColor }}
                className="w-4 h-4 rounded border border-neutral-500 shrink-0"
                title="Alternar negro (ocultar) / blanco (revelar)"
                aria-label="Color activo de máscara"
              />
              <span className="font-mono text-[11px] text-neutral-300 uppercase">
                {activeTool === 'eraser' ? 'REVELAR' : maskForegroundColor.toLowerCase() === '#000000' ? 'OCULTAR' : maskForegroundColor}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Fill bucket options */}
      {activeTool === 'fill' && (
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-neutral-400">
              {isEditingMask ? 'Gris de Máscara:' : 'Color de Relleno:'}
            </span>
            {isEditingMask ? (
              <button
                type="button"
                onClick={() =>
                  onMaskForegroundColorChange?.(
                    maskForegroundColor.toLowerCase() === '#000000' ? '#ffffff' : '#000000'
                  )
                }
                style={{ backgroundColor: maskForegroundColor }}
                className="w-6 h-6 rounded border border-neutral-500"
                title="Alternar Negro / Blanco"
              />
            ) : (
              <input
                type="color"
                value={settings.brushColor}
                onChange={e => onUpdateSettings({ brushColor: e.target.value })}
                className="w-6 h-6 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
              />
            )}
            <span className="font-mono text-[11px] text-neutral-300 uppercase">
              {isEditingMask ? maskForegroundColor : settings.brushColor}
            </span>
          </div>

          <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
            <span className="text-[11px] text-neutral-400">Tolerancia:</span>
            <RangeSlider
              size="sm"
              min={0}
              max={100}
              value={settings.fillTolerance}
              unit="%"
              onValueChange={val => onUpdateSettings({ fillTolerance: val })}
              className="w-20"
            />
            <span className="font-mono text-[11px] text-neutral-200 w-8">{settings.fillTolerance}%</span>
          </div>
        </div>
      )}

      {/* Eyedropper options */}
      {activeTool === 'eyedropper' && (() => {
        const activeSampleHex = isEditingMask ? maskForegroundColor : settings.brushColor;
        return (
          <div className="flex items-center gap-2 shrink-0" data-testid="eyedropper-options">
            <span className="text-[11px] text-neutral-400">Color actual:</span>
            <div
              data-testid="eyedropper-current-swatch"
              className="w-5 h-5 rounded border border-neutral-700"
              style={{ backgroundColor: activeSampleHex }}
            />
            <span
              data-testid="eyedropper-current-hex"
              className="font-mono text-[11px] text-neutral-200 uppercase"
            >
              {activeSampleHex}
            </span>
          </div>
        );
      })()}

      {/* Pen / Shape options */}
      {(isPenTool(activeTool) || activeTool === 'shape') && (
        <div className="flex items-center gap-2.5 shrink-0">
          {isPenTool(activeTool) && (
            <div className="flex items-center gap-1 pr-2 border-r border-neutral-800">
              {(
                [
                  { id: 'pen', label: 'Pluma' },
                  { id: 'pen-freeform', label: 'Forma libre' },
                  { id: 'pen-curvature', label: 'Curvatura' },
                  { id: 'pen-add-point', label: '+ Ancla' },
                  { id: 'pen-delete-point', label: '- Ancla' },
                  { id: 'pen-convert-point', label: 'Convertir' },
                ] as Array<{ id: PenToolType; label: string }>
              ).map(pt => (
                <button
                  key={pt.id}
                  type="button"
                  data-testid={`options-pen-${pt.id}`}
                  onClick={() => onSelectTool?.(pt.id)}
                  className={`px-2 py-0.5 rounded text-[11px] transition cursor-pointer ${
                    activeTool === pt.id
                      ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                      : 'bg-neutral-800 text-neutral-400 hover:text-white'
                  }`}
                >
                  {pt.label}
                </button>
              ))}
            </div>
          )}

          {activeTool === 'shape' && (
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'rect', label: 'Rectángulo' },
                  { id: 'ellipse', label: 'Elipse' },
                  { id: 'triangle', label: 'Triángulo' },
                  { id: 'star', label: 'Estrella' },
                  { id: 'polygon', label: 'Polígono' },
                  { id: 'line', label: 'Línea' },
                ] as const
              ).map(st => (
                <button
                  key={st.id}
                  data-shape-type={st.id}
                  onClick={() => onSelectShape(st.id)}
                  className={`px-2 py-0.5 rounded text-[11px] transition cursor-pointer ${
                    activeShape === st.id
                      ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                      : 'bg-neutral-800 text-neutral-400 hover:text-white'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          )}

          {(isPenTool(activeTool) || activeShape !== 'line') && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-neutral-400">Relleno:</span>
              <input
                type="color"
                value={settings.shapeFill === 'none' ? '#ffffff' : settings.shapeFill}
                onChange={e => {
                  const nextFill = e.target.value;
                  onUpdateSettings({ shapeFill: nextFill });
                  if (isPenTool(activeTool) && selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                    onUpdateSelectedVectorObject(selectedVectorObject.id, { fill: nextFill }, 'Cambiar relleno de trazado');
                  }
                }}
                className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
              />
              <button
                type="button"
                onClick={() => {
                  const nextFill = settings.shapeFill === 'none' ? '#90de4d' : 'none';
                  onUpdateSettings({ shapeFill: nextFill });
                  if (isPenTool(activeTool) && selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                    onUpdateSelectedVectorObject(selectedVectorObject.id, { fill: nextFill }, 'Alternar relleno de trazado');
                  }
                }}
                className={`px-1.5 py-0.5 rounded text-[11px] border cursor-pointer ${
                  settings.shapeFill === 'none'
                    ? 'border-red-500/50 text-red-400 bg-red-950/30'
                    : 'border-neutral-700 text-neutral-400 hover:text-white'
                }`}
              >
                {settings.shapeFill === 'none' ? 'Sin Relleno' : 'Sólido'}
              </button>
            </div>
          )}

          {activeTool === 'shape' && activeShape === 'line' ? (
            <>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-neutral-400">Color:</span>
                <input
                  type="color"
                  aria-label="Color de línea"
                  value={settings.shapeStroke === 'none' ? '#000000' : settings.shapeStroke}
                  onChange={e => onUpdateSettings({ shapeStroke: e.target.value })}
                  className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
                />
              </div>

              <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
                <span className="text-[11px] text-neutral-400">Grosor:</span>
                <input
                  type="number"
                  aria-label="Grosor de línea"
                  data-testid="shape-line-thickness-input"
                  min="1"
                  max="100"
                  value={Math.max(1, settings.shapeStrokeWidth || 2)}
                  onChange={e => {
                    const nextW = Math.max(1, Math.min(100, Number(e.target.value) || 1));
                    onUpdateSettings({ shapeStrokeWidth: nextW });
                  }}
                  className="w-12 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
                />
                <span className="text-[11px] text-neutral-500">px</span>
              </div>

              <div className="flex items-center gap-1 pl-2 border-l border-neutral-800">
                <span className="text-[11px] text-neutral-400 mr-0.5">Puntas:</span>
                <button
                  type="button"
                  data-testid="shape-line-cap-round"
                  onClick={() => onUpdateSettings({ shapeLineCap: 'round' })}
                  className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                    (settings.shapeLineCap || 'round') === 'round'
                      ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                      : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
                  }`}
                >
                  Redondas
                </button>
                <button
                  type="button"
                  data-testid="shape-line-cap-square"
                  onClick={() => onUpdateSettings({ shapeLineCap: 'square' })}
                  className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                    settings.shapeLineCap === 'square'
                      ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                      : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
                  }`}
                >
                  Cuadradas
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
              <span className="text-[11px] text-neutral-400">Contorno:</span>
              <input
                type="color"
                value={settings.shapeStroke}
                onChange={e => {
                  const nextStroke = e.target.value;
                  onUpdateSettings({ shapeStroke: nextStroke });
                  if (isPenTool(activeTool) && selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                    onUpdateSelectedVectorObject(selectedVectorObject.id, { stroke: nextStroke }, 'Color de contorno');
                  }
                }}
                className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
              />
              <input
                type="number"
                min="0"
                max="50"
                value={settings.shapeStrokeWidth}
                onChange={e => {
                  const nextW = Number(e.target.value);
                  onUpdateSettings({ shapeStrokeWidth: nextW });
                  if (isPenTool(activeTool) && selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                    onUpdateSelectedVectorObject(selectedVectorObject.id, { strokeWidth: nextW }, 'Grosor de contorno');
                  }
                }}
                className="w-12 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
              />
              <span className="text-[11px] text-neutral-500">px</span>
            </div>
          )}

          {isPenTool(activeTool) && (
            <div className="flex items-center gap-1 pl-2 border-l border-neutral-800">
              <span className="text-[11px] text-neutral-400 mr-0.5">Puntas:</span>
              <button
                type="button"
                data-testid="pen-line-cap-round"
                onClick={() => {
                  onUpdateSettings({ shapeLineCap: 'round' });
                  if (selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                    onUpdateSelectedVectorObject(selectedVectorObject.id, { strokeLinecap: 'round' }, 'Puntas redondas');
                  }
                }}
                className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                  (settings.shapeLineCap || 'round') === 'round'
                    ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                    : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
                }`}
              >
                Redondas
              </button>
              <button
                type="button"
                data-testid="pen-line-cap-square"
                onClick={() => {
                  onUpdateSettings({ shapeLineCap: 'square' });
                  if (selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                    onUpdateSelectedVectorObject(selectedVectorObject.id, { strokeLinecap: 'square' }, 'Puntas cuadradas');
                  }
                }}
                className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                  settings.shapeLineCap === 'square'
                    ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                    : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
                }`}
              >
                Cuadradas
              </button>
            </div>
          )}

          {activeTool === 'pen-freeform' && (
            <div className="flex items-center gap-2 pl-2 border-l border-neutral-800">
              <CompactSliderControl
                label="Suavizado"
                testId="pen-freeform-smoothing"
                value={settings.penFreeformSmoothing ?? 4}
                min={1}
                max={10}
                unit=""
                onChange={val => onUpdateSettings({ penFreeformSmoothing: val })}
              />
              <label className="flex items-center gap-1 text-[11px] text-neutral-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  data-testid="pen-freeform-autoclose"
                  checked={Boolean(settings.penAutoCloseFreeform)}
                  onChange={e => onUpdateSettings({ penAutoCloseFreeform: e.target.checked })}
                  className="accent-[var(--camaleon-accent)] cursor-pointer"
                />
                <span>Auto-cerrar</span>
              </label>
            </div>
          )}

          {(activeShape === 'star' || activeShape === 'polygon') && activeTool === 'shape' && (
            <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
              <span className="text-[11px] text-neutral-400">Lados / Puntas:</span>
              <input
                type="number"
                min="3"
                max="24"
                value={settings.shapeSides}
                onChange={e => onUpdateSettings({ shapeSides: Number(e.target.value) })}
                className="w-12 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
              />
            </div>
          )}

          {isPenDraftingTool(activeTool) && penDraft.pointCount > 0 && (
            <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
              <span className="text-[11px] font-mono text-neutral-400">
                {penDraft.pointCount} pt{penDraft.pointCount === 1 ? '' : 's'}
              </span>
              <button
                type="button"
                data-testid="pen-draft-undo-btn"
                onClick={() => dispatchPenAction('undo')}
                className="px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded text-[11px] cursor-pointer transition"
                title="Quitar último punto de ancla (Retroceso)"
              >
                Deshacer punto
              </button>
              {penDraft.pointCount >= 3 && (
                <button
                  type="button"
                  data-testid="pen-draft-close-btn"
                  onClick={() => dispatchPenAction('close')}
                  className="px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-[var(--camaleon-accent)] border border-[var(--camaleon-accent)]/40 rounded text-[11px] font-medium cursor-pointer transition"
                  title="Cerrar el trazado uniendo el último nodo con el primero"
                >
                  Cerrar
                </button>
              )}
              <button
                type="button"
                data-testid="pen-draft-finish-btn"
                onClick={() => dispatchPenAction('finish')}
                className="flex items-center gap-1 px-2.5 py-0.5 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-bold rounded text-[11px] cursor-pointer transition"
                title="Finalizar trazado abierto (Enter)"
              >
                <Check className="w-3 h-3 stroke-[2.5]" />
                <span>Finalizar</span>
              </button>
              <button
                type="button"
                data-testid="pen-draft-cancel-btn"
                onClick={() => dispatchPenAction('cancel')}
                className="px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white rounded text-[11px] cursor-pointer transition"
                title="Cancelar borrador de trazado (Esc)"
              >
                Cancelar
              </button>
            </div>
          )}

          {isPenTool(activeTool) &&
            selectedVectorObject &&
            (selectedVectorObject.type === 'path' ||
              (selectedVectorObject.type === 'shape' && selectedVectorObject.shapeType !== 'line')) &&
            onConvertPathToSelection && (
              <div className="pl-2 border-l border-neutral-800">
                <button
                  type="button"
                  data-testid="pen-make-selection-btn"
                  onClick={onConvertPathToSelection}
                  className="flex items-center gap-1 px-2.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 border border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)] rounded text-[11px] font-medium cursor-pointer transition"
                  title="Convertir el trazado seleccionado en una selección activa"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Hacer selección</span>
                </button>
              </div>
            )}
        </div>
      )}

      {/* Text options */}
      {activeTool === 'text' && (
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-neutral-400">Fuente:</span>
            <FontPickerDropdown
              variant="compact"
              testId="header-font-picker"
              value={
                selectedVectorObject?.type === 'text'
                  ? selectedVectorObject.fontFamily || settings.fontFamily
                  : settings.fontFamily
              }
              onChange={fontFamily => {
                onUpdateSettings({ fontFamily });
                if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
                  onUpdateSelectedVectorObject(
                    selectedVectorObject.id,
                    { fontFamily },
                    'Cambiar Tipografía'
                  );
                }
              }}
              customFonts={customFonts}
              onOpenFontsModal={onOpenFontsModal}
            />

            <button
              type="button"
              data-testid="header-fonts-install-btn"
              onClick={() => onOpenFontsModal?.()}
              className="flex items-center gap-1 px-2.5 py-0.5 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded text-[11px] font-bold transition shrink-0 cursor-pointer"
              title="Instalar y gestionar fuentes"
            >
              <Upload className="w-3 h-3 stroke-[2.5]" />
              <span>Instalar</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 pl-1.5 border-l border-neutral-800">
            <span className="text-[11px] text-neutral-400">Peso:</span>
            <FontWeightDropdown
              variant="compact"
              testId="header-font-weight-picker"
              fontFamily={
                selectedVectorObject?.type === 'text'
                  ? selectedVectorObject.fontFamily || settings.fontFamily
                  : settings.fontFamily
              }
              value={
                selectedVectorObject?.type === 'text'
                  ? selectedVectorObject.fontWeight || settings.fontWeight
                  : settings.fontWeight
              }
              onChange={fontWeight => {
                onUpdateSettings({ fontWeight });
                if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
                  onUpdateSelectedVectorObject(
                    selectedVectorObject.id,
                    { fontWeight },
                    'Cambiar Peso Tipográfico'
                  );
                }
              }}
            />
          </div>

          <div className="flex items-center gap-1 pl-1.5 border-l border-neutral-800">
            <span className="text-[11px] text-neutral-400">Tamaño:</span>
            <input
              type="number"
              min="8"
              max="300"
              value={
                selectedVectorObject?.type === 'text'
                  ? selectedVectorObject.fontSize || settings.fontSize
                  : settings.fontSize
              }
              onChange={e => {
                const fontSize = Math.max(8, Number(e.target.value));
                onUpdateSettings({ fontSize });
                if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
                  onUpdateSelectedVectorObject(
                    selectedVectorObject.id,
                    { fontSize },
                    'Cambiar Tamaño de Fuente'
                  );
                }
              }}
              className="w-14 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
            />
            <span className="text-[11px] text-neutral-500">px</span>
          </div>

          <div className="flex items-center gap-1.5 pl-1.5 border-l border-neutral-800">
            <span className="text-[11px] text-neutral-400">Color:</span>
            <input
              type="color"
              value={
                selectedVectorObject?.type === 'text' && selectedVectorObject.fill !== 'none'
                  ? selectedVectorObject.fill
                  : settings.textColor
              }
              onChange={e => {
                const textColor = e.target.value;
                onUpdateSettings({ textColor });
                if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
                  onUpdateSelectedVectorObject(
                    selectedVectorObject.id,
                    { fill: textColor },
                    'Color de Texto'
                  );
                }
              }}
              className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
              title="Color de texto"
            />
          </div>

          <div className="flex items-center bg-neutral-800 rounded p-0.5">
            {(['left', 'center', 'right'] as const).map(align => {
              const currentAlign =
                selectedVectorObject?.type === 'text'
                  ? selectedVectorObject.textAlign || 'left'
                  : settings.textAlign;
              return (
                <button
                  key={align}
                  type="button"
                  aria-label={`Alinear texto a la ${align === 'left' ? 'izquierda' : align === 'center' ? 'centro' : 'derecha'}`}
                  aria-pressed={currentAlign === align}
                  onClick={() => {
                    onUpdateSettings({ textAlign: align });
                    if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
                      onUpdateSelectedVectorObject(
                        selectedVectorObject.id,
                        { textAlign: align },
                        'Alinear Texto'
                      );
                    }
                  }}
                  className={`p-1 rounded ${
                    currentAlign === align ? 'bg-neutral-700 text-white' : 'text-neutral-400 hover:text-white'
                  }`}
                  title={`Alinear a la ${align === 'left' ? 'izquierda' : align === 'center' ? 'centro' : 'derecha'}`}
                >
                  {align === 'left' && <AlignLeft className="w-3.5 h-3.5" />}
                  {align === 'center' && <AlignCenter className="w-3.5 h-3.5" />}
                  {align === 'right' && <AlignRight className="w-3.5 h-3.5" />}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 pl-2 border-l border-neutral-800" title="Tracking / Interletrado (px)">
            <span className="text-[11px] text-neutral-400">Tracking:</span>
            <input
              type="number"
              data-testid="text-tracking-input"
              min="-10"
              max="50"
              value={
                selectedVectorObject?.type === 'text'
                  ? selectedVectorObject.letterSpacing ?? 0
                  : settings.letterSpacing ?? 0
              }
              onChange={e => {
                const val = Number(e.target.value);
                onUpdateSettings({ letterSpacing: val });
                if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
                  onUpdateSelectedVectorObject(selectedVectorObject.id, { letterSpacing: val }, 'Ajustar Tracking');
                }
              }}
              className="w-12 px-1 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
            />
            <span className="text-[11px] text-neutral-500">px</span>
          </div>

          <div className="flex items-center gap-1 pl-2 border-l border-neutral-800" title="Interlineado (multiplicador de renglón)">
            <span className="text-[11px] text-neutral-400">Interlineado:</span>
            <input
              type="number"
              data-testid="text-line-height-input"
              min="0.6"
              max="3"
              step="0.05"
              value={
                selectedVectorObject?.type === 'text'
                  ? selectedVectorObject.lineHeight ?? 1.25
                  : settings.lineHeight ?? 1.25
              }
              onChange={e => {
                const val = Number(e.target.value);
                onUpdateSettings({ lineHeight: val });
                if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
                  onUpdateSelectedVectorObject(selectedVectorObject.id, { lineHeight: val }, 'Ajustar Interlineado');
                }
              }}
              className="w-14 px-1 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
            />
            <span className="text-[11px] text-neutral-500">×</span>
          </div>

          <div className="flex items-center gap-1 pl-2 border-l border-neutral-800" title="Espaciado entre palabras en px">
            <span className="text-[11px] text-neutral-400">Palabras:</span>
            <input
              type="number"
              min="0"
              max="50"
              value={
                selectedVectorObject?.type === 'text'
                  ? selectedVectorObject.wordSpacing ?? 0
                  : settings.wordSpacing ?? 0
              }
              onChange={e => {
                const val = Number(e.target.value);
                onUpdateSettings({ wordSpacing: val });
                if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
                  onUpdateSelectedVectorObject(selectedVectorObject.id, { wordSpacing: val }, 'Ajustar Espaciado');
                }
              }}
              className="w-12 px-1 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
            />
            <span className="text-[11px] text-neutral-500">px</span>
          </div>
        </div>
      )}

      {/* Select / Move options */}
      {activeTool === 'select' && (
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onFlipHorizontal}
            className="flex items-center gap-1 px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded text-[11px]"
            title="Voltear horizontalmente"
          >
            <FlipHorizontal className="w-3.5 h-3.5" />
            <span>Voltear H</span>
          </button>

          <button
            onClick={onFlipVertical}
            className="flex items-center gap-1 px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded text-[11px]"
            title="Voltear verticalmente"
          >
            <FlipVertical className="w-3.5 h-3.5" />
            <span>Voltear V</span>
          </button>

          {selectedVectorObject && (
            <button
              onClick={onDeleteSelectedObject}
              className="flex items-center gap-1 px-2 py-0.5 bg-red-950/40 hover:bg-red-900 border border-red-800 text-red-300 rounded text-[11px]"
              title="Eliminar objeto vectorial seleccionado"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar Objeto</span>
            </button>
          )}
        </div>
      )}

      {/* Direct Select (Node editing) options */}
      {activeTool === 'direct-select' && (
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[11px] text-[var(--camaleon-accent)] font-semibold">Selección Directa (A)</span>
          <span className="text-[11px] text-neutral-400">
            Arrastra puntos de ancla o tiradores · Tecla <kbd className="px-1 py-0.5 bg-neutral-800 rounded border border-neutral-700 text-neutral-300 font-mono text-[11px]">Supr</kbd> para quitar nodo
          </span>
          {selectedVectorObject && (
            <button
              onClick={onDeleteSelectedObject}
              className="flex items-center gap-1 px-2 py-0.5 bg-red-950/40 hover:bg-red-900 border border-red-800 text-red-300 rounded text-[11px]"
              title="Eliminar trazado vectorial"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar Trazado</span>
            </button>
          )}
        </div>
      )}

      {/* Crop options with Resolution & Aspect Ratio controls */}
      {activeTool === 'crop' && (
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5 text-[var(--camaleon-accent)] font-semibold text-[11px]">
            <Crop className="w-3.5 h-3.5" />
            <span>Recorte:</span>
          </div>

          {/* Aspect ratio presets */}
          <div className="flex items-center gap-1">
            <span className="text-[11px] text-neutral-400">Proporción:</span>
            <select
              value={cropBox?.aspectRatio || 'free'}
              onChange={e => {
                const raw = e.target.value;
                const ratio: NonNullable<CropBox['aspectRatio']> =
                  raw === '1:1' ||
                  raw === '16:9' ||
                  raw === '4:3' ||
                  raw === '9:16' ||
                  raw === 'original'
                    ? raw
                    : 'free';
                if (!cropBox || !onUpdateCropBox) return;
                let newW = cropBox.width;
                let newH = cropBox.height;
                if (ratio === '1:1') {
                  const size = Math.min(newW, newH);
                  newW = size;
                  newH = size;
                } else if (ratio === '16:9') {
                  newH = Math.round(newW * (9 / 16));
                } else if (ratio === '4:3') {
                  newH = Math.round(newW * (3 / 4));
                } else if (ratio === '9:16') {
                  newH = Math.round(newW * (16 / 9));
                }
                onUpdateCropBox({ aspectRatio: ratio, width: newW, height: newH });
              }}
              className="bg-neutral-800 border border-neutral-700 text-white rounded px-2 py-0.5 text-[11px] focus:outline-none focus:border-[var(--camaleon-accent)]"
            >
              <option value="free">Libre (Personalizada)</option>
              <option value="1:1">1:1 (Cuadrado)</option>
              <option value="16:9">16:9 (Panorámico)</option>
              <option value="4:3">4:3 (Estándar)</option>
              <option value="9:16">9:16 (Vertical / Stories)</option>
            </select>
          </div>

          {/* Specific Resolution Inputs (Width x Height px) */}
          <div className="flex items-center gap-2 pl-2 border-l border-neutral-800">
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-neutral-400">Ancho:</span>
              <input
                type="number"
                min="20"
                max="10000"
                value={cropBox ? Math.round(cropBox.width) : 800}
                onChange={e => {
                  const w = Math.max(20, Number(e.target.value));
                  if (!cropBox || !onUpdateCropBox) return;
                  let h = cropBox.height;
                  if (cropBox.aspectRatio === '1:1') h = w;
                  else if (cropBox.aspectRatio === '16:9') h = Math.round(w * (9 / 16));
                  else if (cropBox.aspectRatio === '4:3') h = Math.round(w * (3 / 4));
                  else if (cropBox.aspectRatio === '9:16') h = Math.round(w * (16 / 9));
                  onUpdateCropBox({ width: w, height: h });
                }}
                className="w-16 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono text-center focus:border-[var(--camaleon-accent)] focus:outline-none"
              />
              <span className="text-[11px] text-neutral-500">px</span>
            </div>

            <span className="text-neutral-500 text-[11px]">×</span>

            <div className="flex items-center gap-1">
              <span className="text-[11px] text-neutral-400">Alto:</span>
              <input
                type="number"
                min="20"
                max="10000"
                value={cropBox ? Math.round(cropBox.height) : 600}
                onChange={e => {
                  const h = Math.max(20, Number(e.target.value));
                  if (!cropBox || !onUpdateCropBox) return;
                  let w = cropBox.width;
                  if (cropBox.aspectRatio === '1:1') w = h;
                  else if (cropBox.aspectRatio === '16:9') w = Math.round(h * (16 / 9));
                  else if (cropBox.aspectRatio === '4:3') w = Math.round(h * (4 / 3));
                  else if (cropBox.aspectRatio === '9:16') w = Math.round(h * (9 / 16));
                  onUpdateCropBox({ width: w, height: h });
                }}
                className="w-16 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono text-center focus:border-[var(--camaleon-accent)] focus:outline-none"
              />
              <span className="text-[11px] text-neutral-500">px</span>
            </div>
          </div>

          {/* Quick preset buttons */}
          <div className="flex items-center gap-1 pl-1">
            <button
              onClick={() => onUpdateCropBox?.({ width: 1080, height: 1080, aspectRatio: '1:1' })}
              className="px-1.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
              title="Resolución 1080x1080 (Cuadrado)"
            >
              1080²
            </button>
            <button
              onClick={() => onUpdateCropBox?.({ width: 1920, height: 1080, aspectRatio: '16:9' })}
              className="px-1.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
              title="Resolución 1920x1080 (FHD)"
            >
              1920×1080
            </button>
            <button
              onClick={() => onUpdateCropBox?.({ width: 1080, height: 1920, aspectRatio: '9:16' })}
              className="px-1.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
              title="Resolución 1080x1920 (Vertical)"
            >
              1080×1920
            </button>
          </div>

          {/* Smart Snap toggle */}
          {onUpdateSnapConfig && (
            <div className="flex items-center gap-1 pl-2 border-l border-neutral-800">
              <button
                type="button"
                data-testid="crop-snap-toggle"
                onClick={() => {
                  const active = Boolean(snapConfig?.enabled ?? true);
                  onUpdateSnapConfig(
                    active
                      ? { enabled: false }
                      : { enabled: true, snapToCanvas: true }
                  );
                }}
                className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition cursor-pointer ${
                  (snapConfig?.enabled ?? true)
                    ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)]'
                    : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-neutral-200'
                }`}
                title="Ajustar recorte automáticamente a los bordes del lienzo, guías y objetos (Ctrl para omitir)"
              >
                <Magnet className="w-3.5 h-3.5" />
                <span>Ajustar</span>
              </button>
            </div>
          )}

          {/* Action buttons: Apply Crop and Cancel */}
          <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
            <button
              onClick={onApplyCrop}
              className="flex items-center gap-1 px-3 py-1 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-bold rounded text-[11px] shadow-sm transition active:scale-95"
              title="Confirmar y recortar el lienzo"
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Aplicar Recorte</span>
            </button>
            <button
              onClick={onCancelCrop}
              className="flex items-center gap-1 px-2.5 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white rounded text-[11px] transition"
              title="Cancelar modo de recorte"
            >
              <X className="w-3.5 h-3.5" />
              <span>Cancelar</span>
            </button>
          </div>
        </div>
      )}

      {/* Canvas View Rotation tool options */}
      {activeTool === 'rotate-view' && (
        <div className="flex items-center gap-2.5 shrink-0" data-testid="rotate-view-options">
          <div className="flex items-center gap-1.5 text-[var(--camaleon-accent)] font-semibold text-[11px]">
            <RotateCw className="w-3.5 h-3.5" />
            <span>Rotar Lienzo</span>
          </div>

          <div className="h-4 w-px bg-neutral-800 shrink-0" />

          <CompactSliderControl
            label="Ángulo"
            testId="view-rotation-input"
            value={viewRotation}
            min={-180}
            max={180}
            unit="°"
            onChange={val => onViewRotationChange?.(val)}
          />

          <div className="flex items-center gap-1">
            {[-90, -45, 0, 45, 90].map(preset => {
              const isCur = Math.round(viewRotation) === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  data-testid={`view-rot-preset-${preset}`}
                  onClick={() => onViewRotationChange?.(preset)}
                  className={`px-1.5 py-0.5 rounded text-[11px] font-mono transition cursor-pointer ${
                    isCur
                      ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                      : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white'
                  }`}
                  title={`Rotar vista a ${preset > 0 ? `+${preset}` : preset}°`}
                >
                  {preset > 0 ? `+${preset}°` : `${preset}°`}
                </button>
              );
            })}
          </div>

          <div className="h-4 w-px bg-neutral-800 shrink-0" />

          <button
            type="button"
            data-testid="tool-flip-view-btn"
            onClick={() => onToggleFlipView?.()}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
              viewFlipH
                ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                : 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-300 hover:text-white'
            }`}
            title="Flipear vista horizontalmente (temporal)"
          >
            <FlipHorizontal className="w-3.5 h-3.5" />
            <span>Flipear Vista</span>
          </button>

          <button
            type="button"
            data-testid="tool-reset-view-btn"
            onClick={() => onResetViewTransform?.()}
            disabled={Math.abs(viewRotation) < 0.01 && !viewFlipH}
            className="flex items-center gap-1 px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed border border-neutral-700 text-neutral-200 rounded text-[11px] transition cursor-pointer"
            title="Restaurar rotación y volteo de vista (0°)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar vista</span>
          </button>

          <span className="hidden xl:inline text-[11px] text-neutral-500 pl-1">
            Arrastra para rotar · Shift ajusta a 15° · Doble clic restaura 0°
          </span>
        </div>
      )}

      {/* Gradient Tool options */}
      {activeTool === 'gradient' &&
        gradientSettings &&
        onUpdateGradientSettings &&
        (() => {
          const isEditingGradientLayer =
            !isEditingMask &&
            activeGradientLayer?.type === 'gradient' &&
            Boolean(activeGradientLayer.gradientData);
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
            actionName?: string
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
            <div className="flex items-center gap-2 shrink-0" data-testid="gradient-options-bar">
              {/* Gradient Swatch + Editor Popover Trigger */}
              <button
                ref={gradientTriggerRef}
                type="button"
                data-testid="gradient-options-swatch"
                aria-expanded={isGradientPopoverOpen}
                aria-label="Abrir editor de colores, transparencias y presets de degradado"
                onClick={() => setIsGradientPopoverOpen(v => !v)}
                className={`flex items-center gap-1.5 px-1.5 py-0.5 rounded border transition cursor-pointer ${
                  isGradientPopoverOpen
                    ? 'border-[var(--camaleon-accent)] bg-neutral-800'
                    : 'border-neutral-700 bg-neutral-800/80 hover:border-neutral-500'
                }`}
                title="Abrir editor de colores, transparencias y presets"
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

              {isGradientPopoverOpen &&
                gradientPopoverPos &&
                createPortal(
                  <div
                    ref={gradientPopoverRef}
                    data-testid="gradient-editor-popover"
                    style={{ top: gradientPopoverPos.top, left: gradientPopoverPos.left }}
                    className="fixed z-[150] w-[344px] max-h-[82vh] overflow-y-auto bg-neutral-900 border border-neutral-700 rounded-lg shadow-2xl p-3 text-xs text-neutral-200"
                  >
                    <GradientEditorControl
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
                <span className="text-[11px] text-neutral-400">Forma:</span>
                <select
                  aria-label="Tipo de degradado"
                  data-testid="gradient-shape-select"
                  value={effData.shape}
                  onChange={e => {
                    const shape = e.target.value as GradientShapeType;
                    updateGradientData(
                      { ...effData, shape },
                      `Forma Degradado (${GRADIENT_SHAPE_LABELS[shape]})`
                    );
                  }}
                  className="px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
                >
                  {GRADIENT_SHAPES_ORDER.map(s => (
                    <option key={s} value={s}>
                      {GRADIENT_SHAPE_LABELS[s]}
                    </option>
                  ))}
                </select>
              </div>

              {/* Mode Toggle: Suave vs Bandas */}
              <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
                <button
                  type="button"
                  data-testid="gradient-mode-smooth"
                  onClick={() => updateGradientData({ ...effData, mode: 'smooth' }, 'Modo Suave')}
                  className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
                    effData.mode === 'smooth'
                      ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  Suave
                </button>
                <button
                  type="button"
                  data-testid="gradient-mode-bands"
                  onClick={() => updateGradientData({ ...effData, mode: 'bands' }, 'Modo Bandas')}
                  className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
                    effData.mode === 'bands'
                      ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                      : 'text-neutral-300 hover:text-white'
                  }`}
                >
                  Bandas
                </button>
              </div>

              {effData.mode === 'bands' && (
                <>
                  <CompactSliderControl
                    label="Bandas"
                    testId="gradient-bands-input"
                    value={effData.bandCount}
                    min={2}
                    max={64}
                    unit=""
                    onChange={val =>
                      updateGradientData({ ...effData, bandCount: val }, 'Bandas de degradado')
                    }
                  />
                  <CompactSliderControl
                    label="Dureza"
                    testId="gradient-band-hardness-input"
                    value={effData.bandHardness}
                    min={0}
                    max={100}
                    unit="%"
                    onChange={val =>
                      updateGradientData({ ...effData, bandHardness: val }, 'Dureza de bandas')
                    }
                  />
                </>
              )}

              {effData.shape === 'star' && (
                <CompactSliderControl
                  label="Puntas"
                  testId="gradient-star-points-input"
                  value={effData.starPoints}
                  min={3}
                  max={24}
                  unit=""
                  onChange={val =>
                    updateGradientData({ ...effData, starPoints: val }, 'Puntas estrella')
                  }
                />
              )}

              {effData.shape === 'rectangular' && (
                <CompactSliderControl
                  label="Radio"
                  testId="gradient-rect-radius-input"
                  value={effData.rectCornerRadius}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={val =>
                    updateGradientData({ ...effData, rectCornerRadius: val }, 'Redondeo esquinas')
                  }
                />
              )}

              {/* Global Opacity */}
              <CompactSliderControl
                label="Opacidad"
                testId="gradient-opacity-input"
                value={effOpacityPct}
                min={1}
                max={100}
                unit="%"
                onChange={val => updateOpacityAndBlend(val, undefined, 'Opacidad de Degradado')}
              />

              {/* Blend Mode */}
              <select
                aria-label="Modo de fusión de degradado"
                data-testid="gradient-blend-select"
                value={effBlendMode}
                onChange={e =>
                  updateOpacityAndBlend(
                    undefined,
                    e.target.value as BlendMode,
                    'Modo de fusión de Degradado'
                  )
                }
                className="px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
              >
                {GRADIENT_BLEND_MODES.map(b => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>

              {/* Reverse */}
              <button
                type="button"
                data-testid="gradient-reverse-btn"
                onClick={() =>
                  updateGradientData({ ...effData, reverse: !effData.reverse }, 'Invertir degradado')
                }
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                  effData.reverse
                    ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                    : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
                }`}
                title="Invertir dirección del degradado"
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span>Invertir</span>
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
                title="Alternar interpolación perceptual OKLab / RGB"
              >
                {effData.interpolation === 'oklab' ? 'OKLab' : 'RGB'}
              </button>

              {/* Dithering */}
              <button
                type="button"
                data-testid="gradient-dither-btn"
                onClick={() =>
                  updateGradientData(
                    { ...effData, dithering: !effData.dithering },
                    'Tramado de degradado'
                  )
                }
                className={`px-1.5 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                  effData.dithering
                    ? 'bg-neutral-700 border-neutral-500 text-white'
                    : 'bg-neutral-900 border-neutral-800 text-neutral-500 hover:text-neutral-300'
                }`}
                title="Suavizado y tramado (Dithering)"
              >
                Tramado
              </button>

              {/* Clip To Shape */}
              <button
                type="button"
                data-testid="gradient-clip-btn"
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
                title="Recortar degradado al contorno de la forma (transparencia fuera)"
              >
                Recortar
              </button>

              {/* Target Mode: Layer vs Rasterize */}
              <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
                <button
                  type="button"
                  data-testid="gradient-target-layer"
                  onClick={() => onUpdateGradientSettings({ targetMode: 'layer' })}
                  className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
                    gradientSettings.targetMode === 'layer'
                      ? 'bg-neutral-700 text-white font-semibold'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Crear / editar capa de degradado no destructiva"
                >
                  Capa
                </button>
                <button
                  type="button"
                  data-testid="gradient-target-raster"
                  onClick={() => onUpdateGradientSettings({ targetMode: 'raster' })}
                  className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
                    gradientSettings.targetMode === 'raster'
                      ? 'bg-neutral-700 text-white font-semibold'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                  title="Aplicar directamente sobre la capa rasterizada o máscara activa"
                >
                  En capa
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
                      ? 'Aplicar degradado sobre la máscara activa'
                      : gradientSettings.targetMode === 'raster'
                      ? 'Aplicar degradado sobre la capa activa'
                      : 'Crear capa de degradado con estos ajustes'
                  }
                >
                  <Check className="w-3 h-3 stroke-[2.5]" />
                  <span>{isEditingGradientLayer ? 'Nueva' : 'Aplicar'}</span>
                </button>
              )}

              {onResetGradientTool && (
                <button
                  type="button"
                  data-testid="gradient-reset-btn"
                  onClick={onResetGradientTool}
                  className="p-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 hover:text-white transition cursor-pointer"
                  title="Restablecer degradado"
                  aria-label="Restablecer degradado"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })()}
    </div>
  );
});
