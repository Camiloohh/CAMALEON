export function clampSliderValue(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return Number.isFinite(min) ? min : 0;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return Math.max(lo, Math.min(hi, value));
}

export function computeSliderPercent(value: number, min: number, max: number): number {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max === min) return 0;
  const clamped = clampSliderValue(value, min, max);
  const pct = ((clamped - min) / (max - min)) * 100;
  return Math.max(0, Math.min(100, pct));
}

/**
 * Computes the horizontal pixel offset from pure percentage `pct%` so a tooltip or
 * indicator aligns with the exact visual center of a circular range thumb of diameter `thumbSizePx`.
 */
export function computeThumbCenterOffsetPx(percent: number, thumbSizePx: number = 14): number {
  const safePct = Math.max(0, Math.min(100, Number.isFinite(percent) ? percent : 0));
  const safeThumb = Math.max(0, Number.isFinite(thumbSizePx) ? thumbSizePx : 0);
  return ((50 - safePct) / 100) * safeThumb;
}

export function getStepDecimals(step?: number): number {
  if (!step || !Number.isFinite(step) || step <= 0) return 0;
  const asStr = step.toString();
  if (asStr.includes('e-')) {
    const exp = parseInt(asStr.split('e-')[1] || '0', 10);
    return Number.isFinite(exp) ? Math.min(4, Math.max(0, exp)) : 0;
  }
  const dotIdx = asStr.indexOf('.');
  if (dotIdx === -1) return 0;
  return Math.min(4, asStr.length - dotIdx - 1);
}

export function formatSliderTooltipValue(
  value: number,
  options?: {
    step?: number;
    unit?: string;
    formatValue?: (val: number) => string;
  }
): string {
  if (options?.formatValue) {
    return options.formatValue(value);
  }
  const safeVal = Number.isFinite(value) ? value : 0;
  const decimals = getStepDecimals(options?.step);
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(safeVal * factor) / factor;
  const numStr = decimals > 0 ? Number(rounded.toFixed(decimals)).toString() : String(Math.round(rounded));

  const unit = options?.unit?.trim();
  if (!unit) return numStr;
  if (unit === '%' || unit === '°' || unit === 'x' || unit === '×') {
    return `${numStr}${unit}`;
  }
  return `${numStr} ${unit}`;
}
