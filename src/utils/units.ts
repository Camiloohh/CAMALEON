import { LengthUnit } from '../types/editor';

/**
 * 1 inch = 25.4 mm = 2.54 cm
 */
const MM_PER_INCH = 25.4;
const CM_PER_INCH = 2.54;

/**
 * Converts a length from a specified unit into pixels at the target DPI.
 */
export function unitToPixels(value: number, unit: LengthUnit, dpi: number = 72): number {
  if (value <= 0) return 0;
  switch (unit) {
    case 'px':
      return Math.round(value);
    case 'in':
      return Math.round(value * dpi);
    case 'cm':
      return Math.round((value / CM_PER_INCH) * dpi);
    case 'mm':
      return Math.round((value / MM_PER_INCH) * dpi);
    default:
      return Math.round(value);
  }
}

/**
 * Converts a pixel count to a specified physical unit at the target DPI.
 */
export function pixelsToUnit(pixels: number, unit: LengthUnit, dpi: number = 72): number {
  if (pixels <= 0) return 0;
  if (dpi <= 0) dpi = 72;
  switch (unit) {
    case 'px':
      return pixels;
    case 'in':
      return Number((pixels / dpi).toFixed(2));
    case 'cm':
      return Number(((pixels / dpi) * CM_PER_INCH).toFixed(2));
    case 'mm':
      return Number(((pixels / dpi) * MM_PER_INCH).toFixed(1));
    default:
      return pixels;
  }
}

/**
 * Formats a pixel measurement for human display with physical units (e.g. "1200 x 800 px (10.16 x 6.77 cm @ 300 DPI)")
 */
export function formatPhysicalDimensions(
  widthPx: number,
  heightPx: number,
  unit: LengthUnit,
  dpi: number
): string {
  const w = pixelsToUnit(widthPx, unit, dpi);
  const h = pixelsToUnit(heightPx, unit, dpi);
  return `${w} × ${h} ${unit}`;
}
