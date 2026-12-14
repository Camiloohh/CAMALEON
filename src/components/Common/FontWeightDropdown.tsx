import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import {
  ensureFontFamilyLoaded,
  FONT_WEIGHT_OPTIONS,
  getFontWeightOption,
  normalizeFontWeight,
} from '../../utils/fonts';

export interface FontWeightDropdownProps {
  value: string;
  onChange: (weight: string) => void;
  fontFamily?: string;
  variant?: 'compact' | 'full';
  testId?: string;
}

export const FontWeightDropdown: React.FC<FontWeightDropdownProps> = ({
  value,
  onChange,
  fontFamily = 'Inter, sans-serif',
  variant = 'full',
  testId = 'font-weight-dropdown',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<{
    top: number;
    left: number;
    width: number;
  }>({ top: 0, left: 0, width: 236 });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const normalizedValue = useMemo(() => normalizeFontWeight(value), [value]);
  const activeOption = useMemo(() => getFontWeightOption(normalizedValue), [normalizedValue]);

  const updatePanelPosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const panelWidth = Math.max(228, Math.min(268, Math.max(rect.width, 236)));
    const estHeight = 365;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 250 && spaceAbove > spaceBelow;
    const top = openUpward
      ? Math.max(8, rect.top - Math.min(estHeight, spaceAbove) - 6)
      : Math.min(window.innerHeight - 240, rect.bottom + 6);
    const left = Math.max(8, Math.min(window.innerWidth - panelWidth - 8, rect.left));
    setPanelPos({ top, left, width: panelWidth });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePanelPosition();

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
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen]);

  const handleSelectWeight = (weightVal: string) => {
    ensureFontFamilyLoaded(fontFamily, weightVal);
    onChange(weightVal);
    setIsOpen(false);
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-testid={testId}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(prev => !prev)}
        className={`group flex items-center justify-between gap-1.5 rounded-md border transition select-none cursor-pointer ${
          variant === 'compact'
            ? 'h-6 px-2 min-w-[146px] bg-neutral-800/90 text-[11px]'
            : 'w-full px-2.5 py-1.5 bg-neutral-800/90 text-xs'
        } ${
          isOpen
            ? 'border-[var(--camaleon-accent)] bg-neutral-800 text-white shadow-[0_0_0_1px_color-mix(in_srgb,var(--camaleon-accent)_25%,transparent)]'
            : 'border-neutral-700 hover:border-neutral-500 text-neutral-100'
        }`}
        title={`Peso tipográfico: ${activeOption.label} (${activeOption.value})`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`shrink-0 rounded bg-neutral-900/90 border border-neutral-700/80 text-[var(--camaleon-accent)] flex items-center justify-center leading-none ${
              variant === 'compact' ? 'w-5 h-4 text-[11px]' : 'w-6 h-5 text-[11px]'
            }`}
            style={{ fontFamily, fontWeight: Number(activeOption.value) }}
          >
            Aa
          </span>
          <span
            className="truncate text-left text-neutral-100"
            style={{ fontWeight: Number(activeOption.value) }}
          >
            {activeOption.label}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[11px] font-mono px-1 py-0.5 rounded bg-neutral-900/80 text-neutral-400 border border-neutral-700/60">
            {activeOption.value}
          </span>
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
            <div className="px-3 py-2 border-b border-neutral-800 bg-neutral-950/75 flex items-center justify-between text-[11px]">
              <span className="font-semibold uppercase tracking-wider text-neutral-300">
                Peso tipográfico
              </span>
              <span className="font-mono text-[var(--camaleon-accent)]">{activeOption.value}</span>
            </div>

            <div className="max-h-[410px] overflow-y-auto p-1.5 space-y-0.5 custom-scrollbar">
              {FONT_WEIGHT_OPTIONS.map(option => {
                const isSelected = normalizedValue === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-testid={`${testId}-option-${option.value}`}
                    onMouseEnter={() => ensureFontFamilyLoaded(fontFamily, option.value)}
                    onClick={() => handleSelectWeight(option.value)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-left transition cursor-pointer border ${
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
                        style={{ fontFamily, fontWeight: Number(option.value) }}
                      >
                        Aa
                      </span>
                      <div className="min-w-0">
                        <div
                          className="text-[12.5px] leading-tight truncate text-neutral-100"
                          style={{ fontFamily, fontWeight: Number(option.value) }}
                        >
                          {option.label}
                        </div>
                        <div className="text-[11px] text-neutral-500">
                          {option.englishName}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] font-mono text-neutral-400">
                        {option.value}
                      </span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
