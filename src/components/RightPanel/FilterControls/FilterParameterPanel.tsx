import React, { useEffect, useState } from 'react';
import { BookmarkPlus, Eye, RotateCcw, Split, Trash2 } from 'lucide-react';
import { FilterPresetItem, ProfessionalFilterData, ProfessionalFilterType } from '../../../filters/types';
import {
  deleteUserFilterPreset,
  getPresetsForFilter,
  saveUserFilterPreset,
} from '../../../filters/registry';
import { RangeSlider } from '../../Common/RangeSlider';

interface FilterSliderFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  precision?: number;
  testId?: string;
  onChange: (nextValue: number) => void;
}

export const FilterSliderField: React.FC<FilterSliderFieldProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  precision = 0,
  testId,
  onChange,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(() =>
    precision > 0 ? value.toFixed(precision) : String(Math.round(value))
  );

  useEffect(() => {
    if (!isEditing) {
      setDraft(precision > 0 ? value.toFixed(precision) : String(Math.round(value)));
    }
  }, [value, precision, isEditing]);

  const clampVal = (n: number) => {
    const c = Math.max(min, Math.min(max, n));
    if (precision <= 0 && step >= 1) return Math.round(c);
    const factor = Math.pow(10, Math.max(precision, 2));
    return Math.round(c * factor) / factor;
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-neutral-300 font-medium truncate">{label}</span>
        <div className="flex items-center bg-neutral-900 border border-neutral-700 rounded px-1.5 py-0.5 focus-within:border-[var(--camaleon-accent)] shrink-0">
          <input
            type="number"
            aria-label={label}
            data-testid={testId ? `${testId}-input` : undefined}
            min={min}
            max={max}
            step={step}
            value={isEditing ? draft : precision > 0 ? value.toFixed(precision) : Math.round(value)}
            onFocus={e => {
              setIsEditing(true);
              setDraft(precision > 0 ? value.toFixed(precision) : String(Math.round(value)));
              e.currentTarget.select();
            }}
            onChange={e => {
              setDraft(e.target.value);
              const n = Number(e.target.value);
              if (e.target.value !== '' && Number.isFinite(n)) {
                onChange(clampVal(n));
              }
            }}
            onBlur={() => {
              setIsEditing(false);
              const n = Number(draft);
              if (draft.trim() !== '' && Number.isFinite(n)) {
                onChange(clampVal(n));
              }
            }}
            onKeyDown={e => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            className="w-12 bg-transparent text-white font-mono tabular-nums text-[11px] text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          {unit && (
            <span className="font-mono text-[11px] text-neutral-400 ml-0.5 select-none">
              {unit}
            </span>
          )}
        </div>
      </div>
      <RangeSlider
        aria-label={`${label} (deslizador)`}
        data-testid={testId ? `${testId}-slider` : undefined}
        min={min}
        max={max}
        step={step}
        value={Math.max(min, Math.min(max, value))}
        unit={unit}
        size="sm"
        formatValue={v => (precision > 0 ? v.toFixed(precision) : String(Math.round(v))) + unit}
        onValueChange={val => onChange(clampVal(val))}
      />
    </div>
  );
};

interface FilterSegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface FilterSegmentedControlProps<T extends string> {
  label: string;
  value: T;
  options: FilterSegmentedOption<T>[];
  testIdPrefix?: string;
  onChange: (next: T) => void;
}

export function FilterSegmentedControl<T extends string>({
  label,
  value,
  options,
  testIdPrefix,
  onChange,
}: FilterSegmentedControlProps<T>) {
  return (
    <div className="space-y-1">
      <div className="text-[11px] text-neutral-300 font-medium">{label}</div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
        {options.map(opt => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              data-testid={testIdPrefix ? `${testIdPrefix}-${opt.value}` : undefined}
              onClick={() => onChange(opt.value)}
              className={`px-2 py-1 rounded text-[11px] font-medium border transition cursor-pointer truncate ${
                active
                  ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)]'
                  : 'bg-neutral-900 border-neutral-800 text-neutral-300 hover:bg-neutral-800 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface FilterToolbarHeaderProps<T extends ProfessionalFilterData> {
  filterType: ProfessionalFilterType;
  data: T;
  onApplyPreset: (presetData: ProfessionalFilterData) => void;
  onReset: () => void;
  previewEnabled?: boolean;
  onTogglePreview?: () => void;
  compareOriginal?: boolean;
  onCompareOriginalChange?: (compare: boolean) => void;
}

export function FilterToolbarHeader<T extends ProfessionalFilterData>({
  filterType,
  data,
  onApplyPreset,
  onReset,
  previewEnabled,
  onTogglePreview,
  compareOriginal,
  onCompareOriginalChange,
}: FilterToolbarHeaderProps<T>) {
  const [presets, setPresets] = useState<FilterPresetItem[]>(() => getPresetsForFilter(filterType));
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [presetName, setPresetName] = useState('');

  useEffect(() => {
    setPresets(getPresetsForFilter(filterType));
    setSelectedPresetId('');
    setIsSavingPreset(false);
    setPresetName('');
  }, [filterType]);

  const activePreset = presets.find(p => p.id === selectedPresetId);

  const handleSavePreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    const saved = saveUserFilterPreset(filterType, trimmed, data);
    setPresets(getPresetsForFilter(filterType));
    setSelectedPresetId(saved.id);
    setPresetName('');
    setIsSavingPreset(false);
  };

  return (
    <div className="space-y-2 pb-2.5 border-b border-neutral-800">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        {onTogglePreview && (
          <button
            type="button"
            data-testid="filter-preview-toggle-btn"
            onClick={onTogglePreview}
            className={`px-2 py-1 rounded text-[11px] font-medium border flex items-center gap-1 transition cursor-pointer ${
              previewEnabled !== false
                ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)]'
                : 'bg-neutral-900 border-neutral-700 text-neutral-400 hover:text-white'
            }`}
            title="Activar o desactivar previsualización en vivo"
          >
            <Eye className="w-3 h-3" />
            <span>Previsualizar</span>
          </button>
        )}

        {onCompareOriginalChange && (
          <button
            type="button"
            data-testid="filter-compare-before-after-btn"
            onClick={() => onCompareOriginalChange(!compareOriginal)}
            onPointerDown={() => onCompareOriginalChange(true)}
            onPointerUp={() => onCompareOriginalChange(false)}
            onPointerLeave={() => {
              if (compareOriginal) onCompareOriginalChange(false);
            }}
            className={`px-2 py-1 rounded text-[11px] font-medium border flex items-center gap-1 transition cursor-pointer ${
              compareOriginal
                ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                : 'bg-neutral-900 border-neutral-700 text-neutral-300 hover:bg-neutral-800 hover:text-white'
            }`}
            title="Mantén pulsado para comparar Antes / Después"
          >
            <Split className="w-3 h-3" />
            <span>{compareOriginal ? 'Viendo original' : 'Antes / Después'}</span>
          </button>
        )}

        <button
          type="button"
          data-testid="filter-reset-params-btn"
          onClick={onReset}
          className="px-2 py-1 rounded text-[11px] font-medium bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-300 hover:text-white flex items-center gap-1 transition cursor-pointer ml-auto"
          title="Restablecer parámetros de fábrica"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Restablecer</span>
        </button>
      </div>

      {presets.length > 0 || !isSavingPreset ? (
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Preajustes del filtro"
            data-testid="filter-preset-select"
            value={selectedPresetId}
            onChange={e => {
              const id = e.target.value;
              setSelectedPresetId(id);
              const found = presets.find(p => p.id === id);
              if (found) onApplyPreset(found.data);
            }}
            className="flex-1 min-w-0 px-2 py-1 rounded bg-neutral-900 border border-neutral-700 text-[11px] text-neutral-200 focus:outline-none focus:border-[var(--camaleon-accent)]"
          >
            <option value="">Preajustes...</option>
            {presets.map(p => (
              <option key={p.id} value={p.id}>
                {p.builtIn ? p.name : `★ ${p.name}`}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="filter-save-preset-btn"
            onClick={() => setIsSavingPreset(v => !v)}
            aria-label="Guardar ajuste como preajuste"
            title="Guardar ajuste como preajuste"
            className="p-1.5 rounded bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-300 hover:text-[var(--camaleon-accent)] transition cursor-pointer shrink-0"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
          </button>

          {activePreset && !activePreset.builtIn && (
            <button
              type="button"
              data-testid="filter-delete-preset-btn"
              onClick={() => {
                deleteUserFilterPreset(filterType, activePreset.id);
                setPresets(getPresetsForFilter(filterType));
                setSelectedPresetId('');
              }}
              aria-label={`Eliminar preajuste ${activePreset.name}`}
              title="Eliminar preajuste guardado"
              className="p-1.5 rounded bg-neutral-900 hover:bg-red-950/50 border border-neutral-700 text-neutral-400 hover:text-red-300 transition cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : null}

      {isSavingPreset && (
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            data-testid="filter-preset-name-input"
            value={presetName}
            onChange={e => setPresetName(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') handleSavePreset();
              if (e.key === 'Escape') setIsSavingPreset(false);
            }}
            placeholder="Nombre del preajuste..."
            className="flex-1 min-w-0 px-2 py-1 rounded bg-neutral-900 border border-neutral-700 text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            autoFocus
          />
          <button
            type="button"
            data-testid="filter-preset-confirm-save"
            onClick={handleSavePreset}
            className="px-2 py-1 rounded bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] text-[11px] font-semibold cursor-pointer"
          >
            Guardar
          </button>
        </div>
      )}
    </div>
  );
}
