export function countStepDecimals(step?: number | string): number {
  if (step === undefined || step === null || step === 'any') return 0;
  const num = typeof step === 'number' ? step : Number(step);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const str = String(num);
  if (str.includes('e-') || str.includes('E-')) {
    const [, expPart] = str.toLowerCase().split('e-');
    const exp = Number(expPart);
    return Number.isFinite(exp) ? Math.min(8, Math.max(0, exp)) : 0;
  }
  const dotIdx = str.indexOf('.');
  return dotIdx === -1 ? 0 : Math.min(8, str.length - dotIdx - 1);
}

export function roundToStepPrecision(value: number, step?: number | string): number {
  if (!Number.isFinite(value)) return 0;
  const decimals = countStepDecimals(step);
  if (decimals === 0) return Math.round(value * 1e6) / 1e6;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function clampNumberBounds(
  value: number,
  min?: number | string,
  max?: number | string
): number {
  let next = value;
  const minNum = min !== undefined && min !== '' ? Number(min) : undefined;
  const maxNum = max !== undefined && max !== '' ? Number(max) : undefined;
  if (minNum !== undefined && Number.isFinite(minNum)) {
    next = Math.max(minNum, next);
  }
  if (maxNum !== undefined && Number.isFinite(maxNum)) {
    next = Math.min(maxNum, next);
  }
  return next;
}

export function computeSteppedNumber(
  currentValue: string | number | undefined,
  delta: -1 | 1,
  options?: {
    min?: number | string;
    max?: number | string;
    step?: number | string;
    multiplier?: number;
    fallback?: number;
  }
): number {
  const stepRaw =
    options?.step !== undefined && options.step !== 'any' && options.step !== ''
      ? Number(options.step)
      : 1;
  const effectiveStep = Number.isFinite(stepRaw) && stepRaw > 0 ? stepRaw : 1;
  const mult = options?.multiplier && Number.isFinite(options.multiplier) ? options.multiplier : 1;

  const parsedCurrent =
    currentValue !== undefined && currentValue !== '' ? Number(currentValue) : NaN;
  const minNum =
    options?.min !== undefined && options.min !== '' ? Number(options.min) : undefined;
  const fallbackBase =
    options?.fallback !== undefined && Number.isFinite(options.fallback)
      ? options.fallback
      : minNum !== undefined && Number.isFinite(minNum)
      ? minNum
      : 0;
  const base = Number.isFinite(parsedCurrent) ? parsedCurrent : fallbackBase;

  const rawNext = base + delta * effectiveStep * mult;
  const rounded = roundToStepPrecision(rawNext, effectiveStep);
  const clamped = clampNumberBounds(rounded, options?.min, options?.max);
  return roundToStepPrecision(clamped, effectiveStep);
}

export function formatSteppedValueString(value: number, step?: number | string): string {
  const rounded = roundToStepPrecision(value, step);
  if (Object.is(rounded, -0)) return '0';
  return String(rounded);
}
