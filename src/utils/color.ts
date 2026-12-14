/**
 * Color manipulation and format utilities
 */

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number; // 0 - 255
}

export function hexToRgba(hex: string, alpha: number = 255): RGBA {
  let clean = hex.replace('#', '').trim();
  if (clean.length === 3) {
    clean = clean.split('').map(c => c + c).join('');
  }
  if (clean.length === 6) {
    const num = parseInt(clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255,
      a: alpha,
    };
  }
  if (clean.length === 8) {
    const num = parseInt(clean, 16);
    return {
      r: (num >> 24) & 255,
      g: (num >> 16) & 255,
      b: (num >> 8) & 255,
      a: num & 255,
    };
  }
  return { r: 0, g: 0, b: 0, a: alpha };
}

export function rgbaToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbaToString(r: number, g: number, b: number, a: number = 1): string {
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/**
 * Calculates Euclidean color distance between two RGBA colors (normalized 0 to 441.67)
 */
export function colorDistance(c1: RGBA, c2: RGBA): number {
  const dr = c1.r - c2.r;
  const dg = c1.g - c2.g;
  const db = c1.b - c2.b;
  const da = c1.a - c2.a;
  return Math.sqrt(dr * dr + dg * dg + db * db + (da * da) * 0.5);
}

/**
 * Checks if two colors match within a tolerance threshold (0 - 100 scale)
 */
export function matchesWithTolerance(c1: RGBA, c2: RGBA, tolerancePercent: number): boolean {
  // Max possible distance ~ 442
  const maxDistance = 442;
  const allowedDistance = (tolerancePercent / 100) * maxDistance;
  return colorDistance(c1, c2) <= allowedDistance;
}

/**
 * Maps continuous document coordinates to valid integer pixel coordinates inside [0..width-1, 0..height-1].
 * Returns null when the coordinate lies strictly outside the document artboard.
 */
export function clampSampleCoords(
  x: number,
  y: number,
  width: number,
  height: number
): { x: number; y: number } | null {
  if (width <= 0 || height <= 0) return null;
  if (x < 0 || y < 0 || x > width || y > height) return null;
  return {
    x: Math.max(0, Math.min(width - 1, Math.floor(x))),
    y: Math.max(0, Math.min(height - 1, Math.floor(y))),
  };
}

/**
 * Converts a sampled composite RGBA pixel to hex, returning null for 100% transparent pixels
 * so empty transparency never masquerades as #000000.
 */
export function samplePixelHexFromRgba(r: number, g: number, b: number, a: number): string | null {
  if (a <= 0) return null;
  return rgbaToHex(r, g, b);
}

