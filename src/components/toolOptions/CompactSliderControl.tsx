import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RangeSlider } from '../Common/RangeSlider';
import { ChevronDown } from 'lucide-react';

interface CompactSliderControlProps {
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  testId?: string;
  leadingIcon?: React.ReactNode;
  onPreview?: (val: number) => void;
  onChange: (val: number) => void;
}

export const CompactSliderControl: React.FC<CompactSliderControlProps> = ({
  label,
  value,
  min,
  max,
  unit,
  testId,
  leadingIcon,
  onPreview,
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

  const cancelDraft = useRef(false);
  const commitDraft = () => {
    if (cancelDraft.current) {
      cancelDraft.current = false;
      setControlMode('idle');
      return;
    }
    const parsed = Number(draft.replace(',', '.'));
    if (draft.trim() && Number.isFinite(parsed)) {
      const clamped = Math.max(min, Math.min(max, Math.round(parsed)));
      if (clamped !== value) onChange(clamped);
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
              e.preventDefault();
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              cancelDraft.current = true;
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
              aria-label={label}
              onValueChange={onPreview ?? onChange}
              onValueCommit={onPreview ? onChange : undefined}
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
