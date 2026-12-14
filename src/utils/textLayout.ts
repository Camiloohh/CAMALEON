export type TextBoxMode = 'point' | 'box';

export interface TextLayoutOptions {
  textMode?: TextBoxMode;
  maxWidth: number;
  fontSize: number;
  lineHeight?: number;
  letterSpacing?: number;
  wordSpacing?: number;
}

export interface TextLayoutResult {
  lines: string[];
  lineHeightPx: number;
  halfLeading: number;
  maxLineWidth: number;
  totalHeight: number;
}

/**
 * Wraps text strictly inside `maxWidth` in `'box'` mode (splitting oversized tokens if needed),
 * or preserves explicit newlines only in `'point'` mode.
 * Supports optional extra character/word tracking adjustments when `measureFn` does not already apply them.
 */
export function measureTextWithSpacing(
  line: string,
  measureRawWidth: (text: string) => number,
  letterSpacing = 0,
  wordSpacing = 0,
  rawIncludesCssSpacing = false
): number {
  const baseW = measureRawWidth(line);
  if (rawIncludesCssSpacing || line.length === 0) {
    return baseW;
  }
  const chars = Array.from(line);
  const letterExtra = letterSpacing * Math.max(0, chars.length - 1);
  let spaceCount = 0;
  for (let i = 0; i < chars.length; i++) {
    if (chars[i] === ' ') spaceCount += 1;
  }
  const wordExtra = wordSpacing * spaceCount;
  return Math.max(0, baseW + letterExtra + wordExtra);
}

/**
 * Splits a single oversized word into chunks that fit within `maxWidth`.
 */
function breakLongToken(
  token: string,
  maxWidth: number,
  measureWidth: (text: string) => number
): string[] {
  const chars = Array.from(token);
  if (chars.length <= 1) return [token];
  const out: string[] = [];
  let current = '';
  for (let i = 0; i < chars.length; i++) {
    const candidate = current + chars[i];
    if (measureWidth(candidate) > maxWidth && current.length > 0) {
      out.push(current);
      current = chars[i];
    } else {
      current = candidate;
    }
  }
  if (current) out.push(current);
  return out.length > 0 ? out : [token];
}

export function layoutTextLines(
  text: string,
  measureWidth: (text: string) => number,
  options: TextLayoutOptions
): TextLayoutResult {
  const mode: TextBoxMode = options.textMode ?? 'box';
  const fontSize = Math.max(1, options.fontSize || 24);
  const lineHeightMultiplier = options.lineHeight !== undefined && Number.isFinite(options.lineHeight)
    ? Math.max(0.5, options.lineHeight)
    : 1.25;
  const lineHeightPx = fontSize * lineHeightMultiplier;
  const halfLeading = (lineHeightPx - fontSize) / 2;
  const maxW = Math.max(8, options.maxWidth || 20);

  const paragraphs = (text || '').split('\n');
  const lines: string[] = [];

  if (mode === 'point') {
    for (const para of paragraphs) {
      lines.push(para);
    }
  } else {
    for (const para of paragraphs) {
      if (!para) {
        lines.push('');
        continue;
      }
      const words = para.split(' ');
      let currentLine = '';

      for (let i = 0; i < words.length; i++) {
        const word = words[i];
        const testLine = currentLine ? `${currentLine} ${word}` : word;
        if (measureWidth(testLine) > maxW && currentLine) {
          lines.push(currentLine);
          if (measureWidth(word) > maxW) {
            const chunks = breakLongToken(word, maxW, measureWidth);
            for (let c = 0; c < chunks.length - 1; c++) {
              lines.push(chunks[c]);
            }
            currentLine = chunks[chunks.length - 1];
          } else {
            currentLine = word;
          }
        } else if (!currentLine && measureWidth(word) > maxW) {
          const chunks = breakLongToken(word, maxW, measureWidth);
          for (let c = 0; c < chunks.length - 1; c++) {
            lines.push(chunks[c]);
          }
          currentLine = chunks[chunks.length - 1];
        } else {
          currentLine = testLine;
        }
      }
      lines.push(currentLine);
    }
  }

  let maxLineWidth = 0;
  for (const l of lines) {
    const w = measureWidth(l);
    if (w > maxLineWidth) maxLineWidth = w;
  }

  return {
    lines: lines.length > 0 ? lines : [''],
    lineHeightPx,
    halfLeading,
    maxLineWidth,
    totalHeight: Math.max(lineHeightPx, Math.max(1, lines.length) * lineHeightPx),
  };
}

let cachedMeasureCtx: CanvasRenderingContext2D | null = null;
function getMeasureCtx(): CanvasRenderingContext2D | null {
  if (cachedMeasureCtx) return cachedMeasureCtx;
  if (typeof globalThis.document === 'undefined') return null;
  const canvas = globalThis.document.createElement('canvas');
  cachedMeasureCtx = canvas.getContext('2d');
  return cachedMeasureCtx;
}

export interface TextBoundingBoxInput {
  text?: string;
  textMode?: TextBoxMode;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string;
  lineHeight?: number;
  letterSpacing?: number;
  wordSpacing?: number;
  textAlign?: 'left' | 'center' | 'right';
}

export interface TextBoundingBoxResult {
  x: number;
  y: number;
  width: number;
  height: number;
  lines: string[];
  lineHeightPx: number;
  halfLeading: number;
}

const HORIZONTAL_BREATHING_PAD = 6;
const VERTICAL_GLYPH_PAD = 2;

function measureLineVisualWidth(
  ctx: CanvasRenderingContext2D,
  line: string,
  supportsCanvasLetterSpacing: boolean,
  supportsCanvasWordSpacing: boolean,
  letterSpacing: number,
  wordSpacing: number
): number {
  const base = measureTextWithSpacing(
    line,
    s => ctx.measureText(s).width,
    supportsCanvasLetterSpacing ? 0 : letterSpacing,
    supportsCanvasWordSpacing ? 0 : wordSpacing,
    supportsCanvasLetterSpacing && supportsCanvasWordSpacing
  );
  if (!line) return base;
  const metrics = ctx.measureText(line);
  const glyphSpan = (metrics.actualBoundingBoxLeft ?? 0) + (metrics.actualBoundingBoxRight ?? 0);
  // actualBoundingBox* doesn't always include manual fallback spacing, so take max when spacing is 0
  if (letterSpacing === 0 && wordSpacing === 0 && Number.isFinite(glyphSpan)) {
    return Math.max(base, glyphSpan);
  }
  return base;
}

/**
 * Computes the snug bounding box (`x`, `y`, `width`, `height`) for a text object based on its
 * rendered lines and glyph metrics.
 *
 * - When `constrainWidth` is false (default): updates BOTH width (sides) and height (bottom)
 *   so adding/removing lines or widening/shortening text keeps the bounding box snug around all
 *   glyphs while preserving `textAlign` visual anchor (`left`, `center`, `right`).
 * - When `constrainWidth` is true (explicitly sized paragraph box): wraps words within `obj.width`
 *   (expanding `width` only if an unbroken line exceeds it) and updates `height` dynamically to match
 *   all wrapped rows.
 */
export function computeTextBoundingBox(
  obj: TextBoundingBoxInput,
  options?: { constrainWidth?: boolean }
): TextBoundingBoxResult {
  const fontSize = Math.max(1, obj.fontSize || 24);
  const lineHeight =
    obj.lineHeight !== undefined && Number.isFinite(obj.lineHeight)
      ? Math.max(0.5, obj.lineHeight)
      : 1.25;
  const constrainWidth = options?.constrainWidth ?? obj.textMode === 'box';
  const letterSpacing = obj.letterSpacing ?? 0;
  const wordSpacing = obj.wordSpacing ?? 0;
  const origX = Number.isFinite(obj.x) ? (obj.x as number) : 0;
  const origY = Number.isFinite(obj.y) ? (obj.y as number) : 0;
  const origWidth = Math.max(20, obj.width || 20);
  const minWidth = Math.max(24, Math.ceil(fontSize * 0.65));
  const layoutMode: TextBoxMode = constrainWidth ? 'box' : 'point';

  const ctx = getMeasureCtx();
  let layout: TextLayoutResult;
  let lastGlyphDescent = fontSize * 1.1;

  if (!ctx) {
    layout = layoutTextLines(
      obj.text || '',
      str =>
        measureTextWithSpacing(
          str,
          s => s.length * fontSize * 0.56,
          letterSpacing,
          wordSpacing,
          false
        ),
      {
        textMode: layoutMode,
        maxWidth: origWidth,
        fontSize,
        lineHeight,
        letterSpacing,
        wordSpacing,
      }
    );
  } else {
    ctx.save();
    ctx.font = `${obj.fontWeight || '400'} ${fontSize}px ${obj.fontFamily || 'Inter, sans-serif'}`;
    ctx.textBaseline = 'top';
    const supportsCanvasLetterSpacing = 'letterSpacing' in ctx;
    const supportsCanvasWordSpacing = 'wordSpacing' in ctx;
    if (supportsCanvasLetterSpacing) {
      (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${letterSpacing}px`;
    }
    if (supportsCanvasWordSpacing) {
      (ctx as CanvasRenderingContext2D & { wordSpacing?: string }).wordSpacing = `${wordSpacing}px`;
    }

    layout = layoutTextLines(
      obj.text || '',
      str =>
        measureLineVisualWidth(
          ctx,
          str,
          supportsCanvasLetterSpacing,
          supportsCanvasWordSpacing,
          letterSpacing,
          wordSpacing
        ),
      {
        textMode: layoutMode,
        maxWidth: origWidth,
        fontSize,
        lineHeight,
        letterSpacing,
        wordSpacing,
      }
    );

    const lastLineText = layout.lines[layout.lines.length - 1] || '';
    const sampleMetrics = ctx.measureText(lastLineText.length > 0 ? lastLineText : 'Mg');
    if (
      typeof sampleMetrics.actualBoundingBoxDescent === 'number' &&
      Number.isFinite(sampleMetrics.actualBoundingBoxDescent) &&
      sampleMetrics.actualBoundingBoxDescent > 0
    ) {
      lastGlyphDescent = Math.max(fontSize, sampleMetrics.actualBoundingBoxDescent);
    }
    ctx.restore();
  }

  const lastRowBottom =
    layout.halfLeading +
    Math.max(0, layout.lines.length - 1) * layout.lineHeightPx +
    lastGlyphDescent +
    VERTICAL_GLYPH_PAD;

  const computedHeight = Math.max(
    Math.ceil(layout.lineHeightPx),
    Math.ceil(layout.totalHeight),
    Math.ceil(lastRowBottom)
  );

  const naturalFittedWidth = Math.max(
    minWidth,
    Math.ceil(layout.maxLineWidth + HORIZONTAL_BREATHING_PAD)
  );

  const nextWidth = constrainWidth
    ? Math.max(origWidth, naturalFittedWidth)
    : naturalFittedWidth;

  let nextX = origX;
  if (!constrainWidth && obj.width !== undefined && Number.isFinite(obj.width)) {
    if (obj.textAlign === 'center') {
      const center = origX + obj.width / 2;
      nextX = Math.round(center - nextWidth / 2);
    } else if (obj.textAlign === 'right') {
      const rightEdge = origX + obj.width;
      nextX = Math.round(rightEdge - nextWidth);
    }
  }

  return {
    x: nextX,
    y: origY,
    width: Math.round(nextWidth),
    height: computedHeight,
    lines: layout.lines,
    lineHeightPx: layout.lineHeightPx,
    halfLeading: layout.halfLeading,
  };
}

/**
 * Measures the required bounding height for a text object given its width and typography settings,
 * matching Canvas 2D text wrapping metrics (`renderVectorObjectToContext`).
 */
export function measureBoxTextHeight(obj: {
  text?: string;
  textMode?: TextBoxMode;
  width?: number;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: string;
  lineHeight?: number;
  letterSpacing?: number;
  wordSpacing?: number;
}): number {
  return computeTextBoundingBox(obj, {
    constrainWidth: (obj.textMode ?? 'box') === 'box',
  }).height;
}
