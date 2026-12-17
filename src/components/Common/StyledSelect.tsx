import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface StyledSelectOption<T extends string = string> {
  value: T;
  label: string;
  dotColor?: string;
  swatchColor?: string;
  disabled?: boolean;
  hint?: string;
  group?: string;
}

export interface StyledSelectProps<T extends string = string> {
  value: T;
  options: ReadonlyArray<StyledSelectOption<T>>;
  onChange: (value: T) => void;
  id?: string;
  ariaLabel?: string;
  testId?: string;
  disabled?: boolean;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  minMenuWidth?: number;
  placeholder?: string;
  title?: string;
}

export function StyledSelect<T extends string = string>({
  value,
  options,
  onChange,
  id,
  ariaLabel,
  testId,
  disabled = false,
  size = 'sm',
  className = '',
  minMenuWidth,
  placeholder = 'Seleccionar...',
  title,
}: StyledSelectProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number }>({
    top: -9999,
    left: -9999,
    width: 180,
  });

  const listboxId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = useMemo(
    () => options.find(o => o.value === value),
    [options, value]
  );

  const computeMenuPosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const width = Math.max(rect.width, minMenuWidth ?? 168);
    const estHeight = Math.min(310, Math.max(88, options.length * 30 + 16));
    const spaceBelow = window.innerHeight - rect.bottom - 10;
    const spaceAbove = rect.top - 10;
    const openUpward = spaceBelow < Math.min(estHeight, 210) && spaceAbove > spaceBelow;
    const top = openUpward
      ? Math.max(8, rect.top - Math.min(estHeight, spaceAbove) - 5)
      : Math.min(window.innerHeight - 96, rect.bottom + 5);
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left));
    return { top, left, width };
  }, [minMenuWidth, options.length]);

  const updateMenuPosition = useCallback(() => {
    const pos = computeMenuPosition();
    if (pos) setMenuPos(pos);
  }, [computeMenuPosition]);

  useEffect(() => {
    if (!isOpen) return;
    const selectedIndex = options.findIndex(o => o.value === value && !o.disabled);
    setHighlightedIdx(selectedIndex >= 0 ? selectedIndex : options.findIndex(o => !o.disabled));
  }, [isOpen, options, value]);

  useLayoutEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();
  }, [isOpen, updateMenuPosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (ev: MouseEvent | PointerEvent) => {
      const target = ev.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        ev.stopImmediatePropagation?.();
        setIsOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault();
        const enabledIndices = options
          .map((opt, idx) => (opt.disabled ? -1 : idx))
          .filter(idx => idx !== -1);
        if (enabledIndices.length === 0) return;

        setHighlightedIdx(prev => {
          const pos = enabledIndices.indexOf(prev);
          if (pos === -1) return enabledIndices[0];
          const nextPos =
            ev.key === 'ArrowDown'
              ? (pos + 1) % enabledIndices.length
              : (pos - 1 + enabledIndices.length) % enabledIndices.length;
          return enabledIndices[nextPos];
        });
        return;
      }
      if (ev.key === 'Enter' || ev.key === ' ') {
        if (menuRef.current?.contains(document.activeElement) || document.activeElement === triggerRef.current) {
          ev.preventDefault();
          const opt = options[highlightedIdx];
          if (opt && !opt.disabled) {
            onChange(opt.value);
            setIsOpen(false);
            triggerRef.current?.focus();
          }
        }
      }
    };

    const handleReposition = () => updateMenuPosition();

    window.addEventListener('pointerdown', handleOutside, true);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('pointerdown', handleOutside, true);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, options, highlightedIdx, onChange, updateMenuPosition]);

  const handleSelectOption = (opt: StyledSelectOption<T>) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  // Group options if any option specifies a group, preserving order
  const hasGroups = useMemo(() => options.some(o => Boolean(o.group)), [options]);

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        title={title}
        data-testid={testId}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        onClick={() => {
          if (disabled) return;
          if (!isOpen) {
            const pos = computeMenuPosition();
            if (pos) setMenuPos(pos);
          }
          setIsOpen(prev => !prev);
        }}
        className={`group flex items-center justify-between gap-2 rounded-md border transition select-none cursor-pointer focus:outline-none disabled:opacity-45 disabled:cursor-not-allowed ${
          size === 'xs'
            ? 'h-6 px-2 text-[11px]'
            : size === 'sm'
            ? 'h-7 px-2.5 text-[11px]'
            : 'h-8 px-3 text-xs'
        } ${
          isOpen
            ? 'bg-neutral-900 border-[var(--camaleon-accent)] text-neutral-100 shadow-[0_0_0_1px_color-mix(in_srgb,var(--camaleon-accent)_25%,transparent)]'
            : 'bg-neutral-800/90 border-neutral-700/90 text-neutral-100 hover:bg-neutral-800 hover:border-neutral-500'
        } ${className}`}
      >
        <span className="flex items-center gap-1.5 min-w-0">
          {selectedOption?.swatchColor && (
            <span
              className="w-3 h-3 rounded-sm border border-neutral-600 shrink-0 shadow-inner"
              style={{ backgroundColor: selectedOption.swatchColor }}
            />
          )}
          {selectedOption?.dotColor && !selectedOption?.swatchColor && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: selectedOption.dotColor }}
            />
          )}
          <span className="truncate font-medium">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 text-neutral-400 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-[var(--camaleon-accent)]' : 'group-hover:text-neutral-200'
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel}
            data-testid={testId ? `${testId}-menu` : undefined}
            data-floating-window="true"
            onPointerDown={e => e.stopPropagation()}
            onMouseDown={e => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
              zIndex: 99999,
            }}
            className="rounded-lg bg-neutral-900/98 border border-neutral-700/90 shadow-[0_18px_44px_-8px_rgba(0,0,0,0.85)] backdrop-blur-md py-1 max-h-[300px] overflow-y-auto custom-scrollbar text-[11px] text-neutral-200 select-none"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightedIdx;
              const prevGroup = idx > 0 ? options[idx - 1].group : undefined;
              const showGroupHeader = hasGroups && opt.group && opt.group !== prevGroup;

              return (
                <React.Fragment key={opt.value}>
                  {showGroupHeader && (
                    <div
                      className={`px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 ${
                        idx > 0 ? 'mt-1 pt-1.5 border-t border-neutral-800/90' : ''
                      }`}
                    >
                      {opt.group}
                    </div>
                  )}
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    data-testid={testId ? `${testId}-option-${opt.value}` : undefined}
                    onMouseEnter={() => {
                      if (!opt.disabled) setHighlightedIdx(idx);
                    }}
                    onClick={() => handleSelectOption(opt)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors ${
                      opt.disabled
                        ? 'text-neutral-600 cursor-not-allowed'
                        : isSelected
                        ? 'bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] font-semibold cursor-pointer'
                        : isHighlighted
                        ? 'bg-neutral-800/90 text-white cursor-pointer'
                        : 'text-neutral-200 hover:bg-neutral-800/80 hover:text-white cursor-pointer'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {opt.swatchColor && (
                        <span
                          className="w-3.5 h-3.5 rounded-sm border border-neutral-600/80 shrink-0 shadow-inner"
                          style={{ backgroundColor: opt.swatchColor }}
                        />
                      )}
                      {opt.dotColor && !opt.swatchColor && (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: opt.dotColor }}
                        />
                      )}
                      <span className="truncate">{opt.label}</span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      {opt.hint && (
                        <span className="text-[11px] font-mono text-neutral-500">{opt.hint}</span>
                      )}
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />
                      )}
                    </span>
                  </button>
                </React.Fragment>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
