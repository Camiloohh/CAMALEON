import React, { useRef } from 'react';
import { Minus, Plus } from 'lucide-react';
import { computeSteppedNumber, formatSteppedValueString } from './numberStepperUtils';
import { useI18n } from '../../i18n/useI18n';

export interface NumberStepperProps {
  value: number | string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onValueChange?: (value: number) => void;
  onStep?: (value: number, delta: -1 | 1) => void;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  size?: 'xs' | 'sm' | 'md';
  unit?: string;
  disabled?: boolean;
  readOnly?: boolean;
  required?: boolean;
  id?: string;
  name?: string;
  placeholder?: string;
  title?: string;
  ariaLabel?: string;
  'aria-label'?: string;
  dataTestId?: string;
  'data-testid'?: string;
  className?: string;
  inputClassName?: string;
  onFocus?: (e: React.FocusEvent<HTMLInputElement>) => void;
  onBlur?: (e: React.FocusEvent<HTMLInputElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onClick?: (e: React.MouseEvent<HTMLInputElement>) => void;
}

const SIZE_STYLES: Record<
  NonNullable<NumberStepperProps['size']>,
  {
    container: string;
    btn: string;
    icon: string;
    input: string;
    unit: string;
  }
> = {
  xs: {
    container: 'h-6 text-[11px]',
    btn: 'w-[18px]',
    icon: 'w-2.5 h-2.5',
    input: 'px-1 text-[11px]',
    unit: 'text-[10px] pr-1',
  },
  sm: {
    container: 'h-7 text-xs',
    btn: 'w-6',
    icon: 'w-3 h-3',
    input: 'px-1.5 text-xs',
    unit: 'text-[10px] pr-1.5',
  },
  md: {
    container: 'h-8 text-xs',
    btn: 'w-7',
    icon: 'w-3 h-3',
    input: 'px-2 text-xs',
    unit: 'text-[11px] pr-2',
  },
};

export const NumberStepper: React.FC<NumberStepperProps> = ({
  value,
  onChange,
  onValueChange,
  onStep,
  min,
  max,
  step = 1,
  size = 'sm',
  unit,
  disabled = false,
  readOnly = false,
  required = false,
  id,
  name,
  placeholder,
  title,
  ariaLabel,
  'aria-label': ariaLabelAttr,
  dataTestId,
  'data-testid': dataTestIdAttr,
  className = '',
  inputClassName = '',
  onFocus,
  onBlur,
  onKeyDown,
  onClick,
}) => {
  const { tr } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const styles = SIZE_STYLES[size];
  const resolvedAriaLabel = ariaLabelAttr ?? ariaLabel;
  const resolvedTestId = dataTestIdAttr ?? dataTestId;

  const numericValue = value === '' ? NaN : Number(value);
  const minNum = min !== undefined && min !== '' ? Number(min) : undefined;
  const maxNum = max !== undefined && max !== '' ? Number(max) : undefined;
  const isAtMin =
    minNum !== undefined && Number.isFinite(minNum) && Number.isFinite(numericValue) && numericValue <= minNum;
  const isAtMax =
    maxNum !== undefined && Number.isFinite(maxNum) && Number.isFinite(numericValue) && numericValue >= maxNum;

  const handleStep = (delta: -1 | 1, e: React.MouseEvent<HTMLButtonElement>) => {
    if (disabled || readOnly) return;
    const multiplier = e.shiftKey ? 10 : 1;
    const nextNum = computeSteppedNumber(value, delta, {
      min,
      max,
      step,
      multiplier,
    });
    const nextStr = formatSteppedValueString(nextNum, step);

    onValueChange?.(nextNum);
    if (onChange) {
      const targetProxy = {
        value: nextStr,
        valueAsNumber: nextNum,
        id: id ?? '',
        name: name ?? '',
        blur: () => inputRef.current?.blur(),
        focus: () => inputRef.current?.focus(),
        select: () => inputRef.current?.select(),
      };
      onChange({
        target: targetProxy,
        currentTarget: targetProxy,
      } as unknown as React.ChangeEvent<HTMLInputElement>);
    }
    onStep?.(nextNum, delta);
  };

  return (
    <div
      title={title}
      data-testid={resolvedTestId ? `${resolvedTestId}-stepper` : undefined}
      className={`group inline-flex items-stretch rounded-full overflow-hidden border bg-neutral-800/85 border-neutral-600/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors hover:border-neutral-500 focus-within:border-[var(--camaleon-accent)] focus-within:shadow-[0_0_0_1px_color-mix(in_srgb,var(--camaleon-accent)_22%,transparent)] ${
        disabled ? 'opacity-45 cursor-not-allowed pointer-events-none' : ''
      } ${styles.container} ${className}`}
    >
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled || readOnly || isAtMin}
        aria-label={resolvedAriaLabel ? tr(`Disminuir ${resolvedAriaLabel}`, `Decrease ${resolvedAriaLabel}`) : tr('Disminuir valor', 'Decrease value')}
        data-testid={resolvedTestId ? `${resolvedTestId}-dec` : undefined}
        onMouseDown={e => e.preventDefault()}
        onClick={e => handleStep(-1, e)}
        className={`${styles.btn} shrink-0 flex items-center justify-center border-r border-neutral-700/80 text-neutral-300 hover:text-neutral-100 hover:bg-neutral-700/55 active:bg-neutral-700/80 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent`}
      >
        <Minus className={`${styles.icon} stroke-[1.9]`} />
      </button>

      <div className="flex-1 min-w-0 flex items-center justify-center">
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          readOnly={readOnly}
          required={required}
          placeholder={placeholder}
          aria-label={resolvedAriaLabel}
          data-testid={resolvedTestId}
          onChange={e => {
            onChange?.(e);
            if (onValueChange) {
              const parsed = Number(e.target.value);
              if (e.target.value !== '' && Number.isFinite(parsed)) {
                onValueChange(parsed);
              }
            }
          }}
          onFocus={onFocus}
          onBlur={onBlur}
          onKeyDown={onKeyDown}
          onClick={onClick}
          className={`w-full h-full min-w-0 bg-transparent text-center font-mono tabular-nums font-medium text-neutral-100 placeholder:text-neutral-500 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${styles.input} ${inputClassName}`}
        />
        {unit && (
          <span className={`font-mono text-neutral-400 select-none pointer-events-none shrink-0 ${styles.unit}`}>
            {unit}
          </span>
        )}
      </div>

      <button
        type="button"
        tabIndex={-1}
        disabled={disabled || readOnly || isAtMax}
        aria-label={resolvedAriaLabel ? tr(`Aumentar ${resolvedAriaLabel}`, `Increase ${resolvedAriaLabel}`) : tr('Aumentar valor', 'Increase value')}
        data-testid={resolvedTestId ? `${resolvedTestId}-inc` : undefined}
        onMouseDown={e => e.preventDefault()}
        onClick={e => handleStep(1, e)}
        className={`${styles.btn} shrink-0 flex items-center justify-center border-l border-neutral-700/80 text-neutral-300 hover:text-neutral-100 hover:bg-neutral-700/55 active:bg-neutral-700/80 transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent`}
      >
        <Plus className={`${styles.icon} stroke-[1.9]`} />
      </button>
    </div>
  );
};
