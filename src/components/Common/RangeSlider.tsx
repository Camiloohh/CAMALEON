import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  clampSliderValue,
  computeSliderPercent,
  computeThumbCenterOffsetPx,
  formatSliderTooltipValue,
} from '../../utils/sliderUtils';
import { getContrastTextForHex } from '../../constants/theme';
import { setSliderAdjusting } from '../../state/editorUiStore';

export interface RangeSliderProps {
  id?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  disabled?: boolean;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onValueChange?: (val: number) => void;
  /** Once per changed pointer or keyboard gesture, including loss of focus. */
  onValueCommit?: (val: number) => void;
  onPointerDown?: React.PointerEventHandler<HTMLInputElement>;
  onPointerUp?: React.PointerEventHandler<HTMLInputElement>;
  onMouseDown?: React.MouseEventHandler<HTMLInputElement>;
  onMouseUp?: React.MouseEventHandler<HTMLInputElement>;
  onTouchEnd?: React.TouchEventHandler<HTMLInputElement>;
  onKeyUp?: React.KeyboardEventHandler<HTMLInputElement>;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  unit?: string;
  formatValue?: (val: number) => string;
  showTooltip?: boolean;
  size?: 'sm' | 'md';
  /** Custom CSS background for the track (e.g. rainbow hue or grayscale gradient). */
  trackBackground?: string;
  /** Hide the accent-colored progress fill (useful for rainbow/spectrum bars). */
  hideFill?: boolean;
  /** Override active accent color (defaults to CSS var --camaleon-accent). */
  accentColor?: string;
  className?: string;
  title?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'data-testid'?: string;
}

export const RangeSlider: React.FC<RangeSliderProps> = ({
  id,
  value,
  min,
  max,
  step = 1,
  disabled = false,
  onChange,
  onValueChange,
  onValueCommit,
  onPointerDown,
  onPointerUp,
  onMouseDown,
  onMouseUp,
  onTouchEnd,
  onKeyUp,
  onBlur,
  unit,
  formatValue,
  showTooltip = true,
  size = 'md',
  trackBackground,
  hideFill = false,
  accentColor,
  className = '',
  title,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'data-testid': dataTestId,
}) => {
  const pending = useRef<number | null>(null);
  function commitValue() {
    const next = pending.current;
    pending.current = null;
    if (next !== null) onValueCommit?.(next);
  }
  const trackWrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isHovered, setIsHovered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [tooltipCoords, setTooltipCoords] = useState<{ left: number; top: number } | null>(null);

  const clampedValue = clampSliderValue(value, min, max);
  const percent = computeSliderPercent(clampedValue, min, max);
  const thumbDiameter = size === 'sm' ? 12 : 15;
  const thumbOffsetPx = computeThumbCenterOffsetPx(percent, thumbDiameter);
  const isTooltipVisible = showTooltip && !disabled && (isHovered || isDragging || isFocused);

  const updateTooltipPosition = useCallback(() => {
    const el = trackWrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const travelWidth = Math.max(0, rect.width - thumbDiameter);
    const thumbCenterX = rect.left + (percent / 100) * travelWidth + thumbDiameter / 2;
    const clampedX = Math.max(24, Math.min(window.innerWidth - 24, thumbCenterX));
    const topY = rect.top - 4;
    setTooltipCoords({ left: clampedX, top: topY });
  }, [percent, thumbDiameter]);

  useLayoutEffect(() => {
    if (!isTooltipVisible) return;
    updateTooltipPosition();
  }, [isTooltipVisible, percent, updateTooltipPosition]);

  useEffect(() => {
    if (!isTooltipVisible) return;
    const handleReposition = () => updateTooltipPosition();
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [isTooltipVisible, updateTooltipPosition]);

  useEffect(() => {
    if (!isDragging) return;
    setSliderAdjusting(true);
    const stopDrag = () => setIsDragging(false);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    window.addEventListener('mouseup', stopDrag);
    return () => {
      setSliderAdjusting(false);
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
      window.removeEventListener('mouseup', stopDrag);
    };
  }, [isDragging]);

  const formattedLabel = formatSliderTooltipValue(clampedValue, {
    step,
    unit,
    formatValue,
  });

  const activeAccent = accentColor || 'var(--camaleon-accent, #90de4d)';
  const tooltipTextColor = accentColor
    ? getContrastTextForHex(accentColor)
    : 'var(--camaleon-accent-contrast, #0a0a0a)';
  const trackHeightClass = trackBackground
    ? 'h-2.5'
    : size === 'sm'
    ? 'h-[5px]'
    : 'h-[6px]';

  const tooltipPortal =
    isTooltipVisible && tooltipCoords && typeof document !== 'undefined'
      ? createPortal(
          <div
            data-slider-tooltip="true"
            data-testid={dataTestId ? `${dataTestId}-tooltip` : undefined}
            aria-hidden="true"
            style={{
              position: 'fixed',
              left: tooltipCoords.left,
              top: tooltipCoords.top,
              transform: 'translate(-50%, -100%)',
              zIndex: 9999,
            }}
            className="pointer-events-none select-none flex flex-col items-center animate-in fade-in zoom-in-95 duration-100"
          >
            {/* Teardrop / Pin Bubble */}
            <div
              style={{
                backgroundColor: activeAccent,
                color: tooltipTextColor,
                boxShadow: '0 6px 16px rgba(0, 0, 0, 0.42)',
              }}
              className="relative min-w-[30px] h-[28px] px-2 rounded-full flex items-center justify-center font-sans text-[11px] font-bold tabular-nums leading-none tracking-tight"
            >
              <span className="relative z-10">{formattedLabel}</span>
            </div>
            {/* Seamless downward teardrop pointer */}
            <svg
              width="14"
              height="7"
              viewBox="0 0 14 7"
              className="-mt-[3px] shrink-0 drop-shadow-sm"
              style={{ color: activeAccent }}
            >
              <path
                d="M0 0 C3.5 0, 5.5 3.5, 7 7 C8.5 3.5, 10.5 0, 14 0 Z"
                fill="currentColor"
              />
            </svg>
          </div>,
          document.body
        )
      : null;

  return (
    <div
      ref={trackWrapRef}
      className={`relative flex items-center select-none ${
        size === 'sm' ? 'h-5' : 'h-6'
      } ${disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'} ${className}`}
      onMouseEnter={() => {
        setIsHovered(true);
        updateTooltipPosition();
      }}
      onMouseMove={() => {
        if (!isHovered) setIsHovered(true);
        updateTooltipPosition();
      }}
      onMouseLeave={() => setIsHovered(false)}
      title={title}
    >
      {/* Visual Track */}
      <div
        className={`relative w-full ${trackHeightClass} rounded-full overflow-hidden pointer-events-none ${
          trackBackground && trackBackground !== 'transparent'
            ? 'border border-neutral-700/70 shadow-inner'
            : ''
        }`}
        style={{
          background:
            trackBackground || 'var(--camaleon-slider-track, rgba(255, 255, 255, 0.14))',
        }}
      >
        {!hideFill && !trackBackground && (
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{
              width: `calc(${percent}% + ${thumbOffsetPx}px)`,
              backgroundColor: activeAccent,
            }}
          />
        )}
      </div>

      {/* Visual Circular White Thumb with Accent Ring */}
      <div
        aria-hidden="true"
        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full bg-white pointer-events-none transition-transform duration-100 ${
          isDragging
            ? 'scale-110 shadow-[0_0_0_4px_rgba(255,255,255,0.14),0_2px_6px_rgba(0,0,0,0.55)]'
            : isHovered || isFocused
            ? 'scale-105 shadow-[0_2px_6px_rgba(0,0,0,0.5)]'
            : 'shadow-[0_1px_4px_rgba(0,0,0,0.45)]'
        }`}
        style={{
          width: thumbDiameter,
          height: thumbDiameter,
          left: `calc(${percent}% + ${thumbOffsetPx}px)`,
          border: `2.5px solid ${activeAccent}`,
        }}
      />

      {/* Native Accessible Input Overlay */}
      <input
        ref={inputRef}
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={clampedValue}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-testid={dataTestId}
        onChange={e => {
          if (onValueCommit) pending.current = e.currentTarget.valueAsNumber;
          onChange?.(e);
          onValueChange?.(Number(e.target.value));
          updateTooltipPosition();
        }}
        onPointerDown={e => {
          if (!disabled) setIsDragging(true);
          updateTooltipPosition();
          onPointerDown?.(e);
        }}
        onPointerUp={e => {
          setIsDragging(false);
          commitValue();
          onPointerUp?.(e);
        }}
        onPointerCancel={commitValue}
        onMouseDown={e => {
          if (!disabled) setIsDragging(true);
          onMouseDown?.(e);
        }}
        onMouseUp={e => {
          setIsDragging(false);
          onMouseUp?.(e);
        }}
        onTouchEnd={e => {
          setIsDragging(false);
          onTouchEnd?.(e);
        }}
        onKeyUp={e => {
          updateTooltipPosition();
          commitValue();
          onKeyUp?.(e);
        }}
        onFocus={e => {
          let focusVisible = false;
          try {
            focusVisible = Boolean(e.currentTarget.matches?.(':focus-visible'));
          } catch {
            focusVisible = false;
          }
          setIsFocused(focusVisible);
          if (focusVisible) updateTooltipPosition();
        }}
        onBlur={e => {
          setIsFocused(false);
          setIsDragging(false);
          commitValue();
          onBlur?.(e);
        }}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed m-0 p-0 z-10"
      />

      {tooltipPortal}
    </div>
  );
};
