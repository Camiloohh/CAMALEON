export interface PdfPageDimensions {
  widthPt: number;
  heightPt: number;
  orientation: 'landscape' | 'portrait';
}

export interface PdfPrintPageLayout {
  trimWidthPt: number;
  trimHeightPt: number;
  bleedPt: number;
  markMarginPt: number;
  trimOffsetXPt: number;
  trimOffsetYPt: number;
  pageWidthPt: number;
  pageHeightPt: number;
  orientation: 'landscape' | 'portrait';
}

/**
 * Computes PDF trim page size in PostScript points (72 pt/in) from pixel dimensions and DPI.
 */
export function computePdfPageDimensions(
  widthPx: number,
  heightPx: number,
  dpi: number
): PdfPageDimensions {
  const safeDpi = Math.max(36, Math.min(2400, Number.isFinite(dpi) && dpi > 0 ? dpi : 150));
  const safeW = Math.max(1, Math.round(widthPx));
  const safeH = Math.max(1, Math.round(heightPx));
  const widthPt = Math.max(1, (safeW / safeDpi) * 72);
  const heightPt = Math.max(1, (safeH / safeDpi) * 72);
  return {
    widthPt,
    heightPt,
    orientation: widthPt >= heightPt ? 'landscape' : 'portrait',
  };
}

/**
 * Computes full print PDF layout in points accounting for bleed (mm) and crop/trim mark margins.
 */
export function computePdfPrintPageLayout(
  widthPx: number,
  heightPx: number,
  dpi: number,
  bleedMm: number = 0,
  includeCropMarks: boolean = false
): PdfPrintPageLayout {
  const trim = computePdfPageDimensions(widthPx, heightPx, dpi);
  const safeBleedMm = Math.max(0, Math.min(25, Number.isFinite(bleedMm) ? bleedMm : 0));
  const bleedPt = (safeBleedMm / 25.4) * 72;
  const markMarginPt = includeCropMarks ? 18 : 0; // 18pt (~6.35mm) safe outer zone for registration crop marks
  const trimOffsetXPt = bleedPt + markMarginPt;
  const trimOffsetYPt = bleedPt + markMarginPt;
  const pageWidthPt = trim.widthPt + trimOffsetXPt * 2;
  const pageHeightPt = trim.heightPt + trimOffsetYPt * 2;
  return {
    trimWidthPt: trim.widthPt,
    trimHeightPt: trim.heightPt,
    bleedPt,
    markMarginPt,
    trimOffsetXPt,
    trimOffsetYPt,
    pageWidthPt,
    pageHeightPt,
    orientation: pageWidthPt >= pageHeightPt ? 'landscape' : 'portrait',
  };
}

export type PdfExportMode = 'vector-hybrid' | 'raster';
