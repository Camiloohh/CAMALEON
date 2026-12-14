import { LengthUnit } from '../types/editor';

export type DocumentOrientation = 'landscape' | 'portrait';

/**
 * Safe recursive-descent arithmetic parser for dimension inputs.
 * Supports +, -, *, / (plus ×, ÷, x multiplication shorthand, comma decimals, and parentheses).
 * Returns null if the expression is empty, malformed, divides by zero, or non-finite.
 */
export function evaluateMathExpression(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Normalize common visual operators & Spanish decimal commas
  const normalized = trimmed
    .replace(/,/g, '.')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/(\d|\))\s*[xX]\s*(?=\d|\()/g, '$1*')
    .replace(/\s+/g, '');

  if (!/^[0-9+\-*/().]+$/.test(normalized)) {
    return null;
  }

  let pos = 0;

  const parseExpression = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;

    while (pos < normalized.length && (normalized[pos] === '+' || normalized[pos] === '-')) {
      const op = normalized[pos++];
      const right = parseTerm();
      if (right === null) return null;
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;

    while (pos < normalized.length && (normalized[pos] === '*' || normalized[pos] === '/')) {
      const op = normalized[pos++];
      const right = parseFactor();
      if (right === null) return null;
      if (op === '/') {
        if (Math.abs(right) < 1e-12) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    if (pos >= normalized.length) return null;

    if (normalized[pos] === '+') {
      pos++;
      return parseFactor();
    }
    if (normalized[pos] === '-') {
      pos++;
      const val = parseFactor();
      return val === null ? null : -val;
    }
    if (normalized[pos] === '(') {
      pos++;
      const inner = parseExpression();
      if (inner === null || normalized[pos] !== ')') return null;
      pos++;
      return inner;
    }

    const start = pos;
    let dotCount = 0;
    while (pos < normalized.length && ((normalized[pos] >= '0' && normalized[pos] <= '9') || normalized[pos] === '.')) {
      if (normalized[pos] === '.') dotCount++;
      pos++;
    }
    if (pos === start || dotCount > 1) return null;

    const numStr = normalized.slice(start, pos);
    if (numStr === '.') return null;
    const parsed = Number(numStr);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const result = parseExpression();
  if (result === null || pos !== normalized.length || !Number.isFinite(result)) {
    return null;
  }
  return result;
}

/**
 * Evaluates a user-entered dimension expression and clamps/formats it for the active length unit.
 * Returns null if the expression is invalid or non-positive.
 */
export function evaluateDimensionInput(raw: string, unit: LengthUnit): number | null {
  const val = evaluateMathExpression(raw);
  if (val === null || val <= 0) return null;

  if (unit === 'px') {
    return Math.max(10, Math.min(10000, Math.round(val)));
  }
  return Math.max(0.1, Math.min(10000, Number(val.toFixed(2))));
}

/**
 * Resolves document orientation ('portrait' when height > width, otherwise 'landscape').
 */
export function resolveDocumentOrientation(width: number, height: number): DocumentOrientation {
  return height > width ? 'portrait' : 'landscape';
}

/**
 * Swaps width & height when switching to an orientation that disagrees with current proportions.
 */
export function applyOrientationToDimensions(
  width: number,
  height: number,
  target: DocumentOrientation
): { width: number; height: number } {
  if (target === 'portrait' && width > height) {
    return { width: height, height: width };
  }
  if (target === 'landscape' && height > width) {
    return { width: height, height: width };
  }
  return { width, height };
}
