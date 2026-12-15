/**
 * Print-ready Hybrid Vector + Raster PDF exporter using jsPDF + Camaleon's color-managed compositor.
 * Supports true vector shapes & selectable text, physical bleed margins (mm), PostScript crop/trim marks,
 * and DeviceCMYK / DeviceRGB output formatting.
 */
import type { GState as GStateClass, jsPDF } from 'jspdf';
import type { BezierPoint, DocumentSettings, Layer, VectorObject } from '../types/editor';
import type { SurfaceStore } from '../engine/SurfaceStore';
import type {
  BlendColorPolicy,
  ColorProfileId,
  RenderingIntent,
} from './colorManagement/types';
import { exportDocumentToBlobWithColorManagement } from '../engine/DocumentExporter';
import {
  buildRoundedPolygonSvgPath,
  buildRoundedRectSvgPath,
  getShapeVertices,
  resolveRectCornerRadii,
  resolveShapeVertexRadii,
} from './shapeGeometry';
import { isLayerEffectivelyVisible } from './layerVisibility';
import { hasAnyLayerStyleConfigured } from './layerStyles';
import { isDocumentBackgroundFillLayer, getEffectiveDocumentBackgroundColor } from './svgExporter';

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

export interface PdfExportOptions {
  includeBackground?: boolean;
  pdfMode?: PdfExportMode;
  bleedMm?: number;
  includeCropMarks?: boolean;
  cmykColorMode?: boolean;
  compress?: boolean;
  compressionMode?: 'lossless' | 'jpeg';
  quality?: number; // 1..100 when compressionMode === 'jpeg'
  workingProfile?: ColorProfileId;
  workingProfileName?: string;
  workingIccBytes?: Uint8Array;
  outputProfile?: ColorProfileId;
  outputProfileName?: string;
  customOutputIccBytes?: Uint8Array;
  convertToSrgb?: boolean;
  intent?: RenderingIntent;
  blackPointCompensation?: boolean;
  blendColorPolicy?: BlendColorPolicy;
}

export interface PdfExportResult {
  blob: Blob;
  outOfGamutPct: number;
  effectiveOutputProfileName: string;
  pageDimensionsPt: PdfPageDimensions;
  layoutPt: PdfPrintPageLayout;
  vectorLayersEmitted: number;
  rasterBatchesEmitted: number;
}

function parseHexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#000000').trim().replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  return [
    parseInt(clean.slice(0, 2) || '00', 16) || 0,
    parseInt(clean.slice(2, 4) || '00', 16) || 0,
    parseInt(clean.slice(4, 6) || '00', 16) || 0,
  ];
}

export function rgbToNormalizedCmyk(
  r255: number,
  g255: number,
  b255: number
): [number, number, number, number] {
  const r = Math.max(0, Math.min(1, r255 / 255));
  const g = Math.max(0, Math.min(1, g255 / 255));
  const b = Math.max(0, Math.min(1, b255 / 255));
  const k = 1 - Math.max(r, g, b);
  if (k >= 0.9999) return [0, 0, 0, 1];
  const inv = 1 - k;
  const c = (1 - r - k) / inv;
  const m = (1 - g - k) / inv;
  const y = (1 - b - k) / inv;
  return [
    Number(c.toFixed(4)),
    Number(m.toFixed(4)),
    Number(y.toFixed(4)),
    Number(k.toFixed(4)),
  ];
}

function applyPdfFillColor(pdf: jsPDF, hex: string, useCmyk: boolean): void {
  const [r, g, b] = parseHexToRgb(hex);
  if (useCmyk) {
    const [c, m, y, k] = rgbToNormalizedCmyk(r, g, b);
    pdf.setFillColor(c, m, y, k);
  } else {
    pdf.setFillColor(r, g, b);
  }
}

function applyPdfDrawColor(pdf: jsPDF, hex: string, useCmyk: boolean): void {
  const [r, g, b] = parseHexToRgb(hex);
  if (useCmyk) {
    const [c, m, y, k] = rgbToNormalizedCmyk(r, g, b);
    pdf.setDrawColor(c, m, y, k);
  } else {
    pdf.setDrawColor(r, g, b);
  }
}

function applyPdfTextColor(pdf: jsPDF, hex: string, _useCmyk: boolean): void {
  const [r, g, b] = parseHexToRgb(hex);
  pdf.setTextColor(r, g, b);
}

export function isLayerEligibleForPdfVector(layer: Layer): boolean {
  if (!layer.visible || layer.opacity <= 0) return false;
  if (layer.type !== 'vector' && layer.type !== 'text' && layer.type !== 'shape') return false;
  if (layer.blendMode !== 'normal') return false;
  if (layer.mask || layer.clippingMask || layer.svgDataUrl) return false;
  if (layer.smartFilters && layer.smartFilters.some(f => f.enabled)) return false;
  if (hasAnyLayerStyleConfigured(layer.layerStyles)) return false;
  if (!layer.objects || layer.objects.length === 0) return false;
  if (Math.abs(layer.rotation || 0) > 0.01) return false;
  if (Math.abs((layer.scaleX ?? 1) - 1) > 0.01 || Math.abs((layer.scaleY ?? 1) - 1) > 0.01) {
    return false;
  }
  return layer.objects.every(
    o =>
      Math.abs(o.rotation || 0) <= 0.01 &&
      !o.strokeDash?.length &&
      !(o.type === 'path' && !o.points?.length && o.d)
  );
}

/**
 * Converts an SVG elliptical/circular arc command (x1,y1 -> rx,ry,xRot,largeArc,sweep -> x2,y2)
 * into 1..4 cubic Bezier curve segments in user space.
 */
function emitSvgArcAsCubicBeziers(
  pdf: jsPDF,
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  angleDeg: number,
  largeArcFlag: number,
  sweepFlag: number,
  x2: number,
  y2: number,
  toPtX: (x: number) => number,
  toPtY: (y: number) => number
): void {
  if (Math.hypot(x2 - x1, y2 - y1) < 1e-5) return;
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx < 1e-5 || ry < 1e-5) {
    pdf.lineTo(toPtX(x2), toPtY(y2));
    return;
  }

  const phi = (angleDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) * 0.5;
  const dy2 = (y1 - y2) * 0.5;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const rxSq = rx * rx;
  const rySq = ry * ry;
  const x1pSq = x1p * x1p;
  const y1pSq = y1p * y1p;

  const lambda = x1pSq / rxSq + y1pSq / rySq;
  if (lambda > 1) {
    const scale = Math.sqrt(lambda);
    rx *= scale;
    ry *= scale;
  }

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const num = Math.max(0, rx2 * ry2 - rx2 * y1pSq - ry2 * x1pSq);
  const den = rx2 * y1pSq + ry2 * x1pSq;
  const factor = den > 1e-12 ? Math.sqrt(num / den) : 0;
  const sign = largeArcFlag === sweepFlag ? -1 : 1;

  const cxp = sign * factor * ((rx * y1p) / ry);
  const cyp = sign * factor * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) * 0.5;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) * 0.5;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ratio = len > 1e-12 ? Math.max(-1, Math.min(1, dot / len)) : 1;
    const ang = Math.acos(ratio);
    return ux * vy - uy * vx < 0 ? -ang : ang;
  };

  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry
  );
  if (!sweepFlag && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweepFlag && dTheta < 0) dTheta += Math.PI * 2;

  const segCount = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segCount;
  const alpha = (4 / 3) * Math.tan(delta / 4);

  const mapEllipsePoint = (t: number): [number, number] => {
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    return [cx + cosPhi * ex - sinPhi * ey, cy + sinPhi * ex + cosPhi * ey];
  };
  const mapEllipseDeriv = (t: number): [number, number] => {
    const dx = -rx * Math.sin(t);
    const dy = ry * Math.cos(t);
    return [cosPhi * dx - sinPhi * dy, sinPhi * dx + cosPhi * dy];
  };

  for (let s = 0; s < segCount; s++) {
    const t0 = theta1 + s * delta;
    const t1 = t0 + delta;
    const [p0x, p0y] = mapEllipsePoint(t0);
    const [d0x, d0y] = mapEllipseDeriv(t0);
    const [p1x, p1y] = mapEllipsePoint(t1);
    const [d1x, d1y] = mapEllipseDeriv(t1);

    const c1x = p0x + alpha * d0x;
    const c1y = p0y + alpha * d0y;
    const c2x = p1x - alpha * d1x;
    const c2y = p1y - alpha * d1y;
    pdf.curveTo(
      toPtX(c1x),
      toPtY(c1y),
      toPtX(c2x),
      toPtY(c2y),
      toPtX(p1x),
      toPtY(p1y)
    );
  }
}

/**
 * Parses an SVG M/L/Q/C/A/Z path string emitted by shapeGeometry into jsPDF vector calls.
 */
function traceSvgPathInPdf(
  pdf: jsPDF,
  pathD: string,
  oxPt: number,
  oyPt: number,
  sx: number,
  sy: number
): boolean {
  const tokens = pathD.match(/[MLQCAZmlqcaz]|[-+]?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?/gi);
  if (!tokens || tokens.length === 0) return false;

  let i = 0;
  let curX = 0;
  let curY = 0;
  let cmd = 'M';
  let hasClosed = false;

  const num = () => Number(tokens[i++]);
  const toPtX = (x: number) => oxPt + x * sx;
  const toPtY = (y: number) => oyPt + y * sy;

  while (i < tokens.length) {
    const tk = tokens[i];
    if (/^[MLQCAZ]$/i.test(tk)) {
      cmd = tk;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        pdf.close();
        hasClosed = true;
      }
      continue;
    }

    if (cmd === 'M') {
      curX = num();
      curY = num();
      pdf.moveTo(toPtX(curX), toPtY(curY));
      cmd = 'L';
    } else if (cmd === 'L') {
      curX = num();
      curY = num();
      pdf.lineTo(toPtX(curX), toPtY(curY));
    } else if (cmd === 'Q') {
      const qx = num();
      const qy = num();
      const ex = num();
      const ey = num();
      const c1x = curX + (2 / 3) * (qx - curX);
      const c1y = curY + (2 / 3) * (qy - curY);
      const c2x = ex + (2 / 3) * (qx - ex);
      const c2y = ey + (2 / 3) * (qy - ey);
      pdf.curveTo(
        toPtX(c1x),
        toPtY(c1y),
        toPtX(c2x),
        toPtY(c2y),
        toPtX(ex),
        toPtY(ey)
      );
      curX = ex;
      curY = ey;
    } else if (cmd === 'C') {
      const x1 = num();
      const y1 = num();
      const x2 = num();
      const y2 = num();
      const ex = num();
      const ey = num();
      pdf.curveTo(
        toPtX(x1),
        toPtY(y1),
        toPtX(x2),
        toPtY(y2),
        toPtX(ex),
        toPtY(ey)
      );
      curX = ex;
      curY = ey;
    } else if (cmd === 'A') {
      const rx = num();
      const ry = num();
      const xRot = num();
      const largeArc = num();
      const sweep = num();
      const ex = num();
      const ey = num();
      emitSvgArcAsCubicBeziers(
        pdf,
        curX,
        curY,
        rx,
        ry,
        xRot,
        largeArc,
        sweep,
        ex,
        ey,
        toPtX,
        toPtY
      );
      curX = ex;
      curY = ey;
    } else {
      i++;
    }
  }
  return hasClosed;
}

function drawVectorObjectToPdf(
  pdf: jsPDF,
  obj: VectorObject,
  layerOffsetX: number,
  layerOffsetY: number,
  layerOpacity: number,
  trimOffsetXPt: number,
  trimOffsetYPt: number,
  scaleX: number,
  scaleY: number,
  useCmyk: boolean,
  GStateCtor: typeof GStateClass
): void {
  const effectiveOpacity = Math.max(0, Math.min(1, layerOpacity * (obj.opacity ?? 1)));
  if (effectiveOpacity <= 0.001) return;

  pdf.saveGraphicsState();
  if (effectiveOpacity < 0.999) {
    pdf.setGState(new GStateCtor({ opacity: effectiveOpacity }));
  }

  const oxPt = trimOffsetXPt + layerOffsetX * scaleX;
  const oyPt = trimOffsetYPt + layerOffsetY * scaleY;

  if (obj.type === 'text') {
    const content = obj.text ?? '';
    if (content.trim().length > 0) {
      const fontSizePt = Math.max(4, (obj.fontSize || 24) * scaleY);
      const familyLower = (obj.fontFamily || '').toLowerCase();
      const pdfFont =
        familyLower.includes('serif') && !familyLower.includes('sans')
          ? 'times'
          : familyLower.includes('mono') || familyLower.includes('courier')
            ? 'courier'
            : 'helvetica';
      const isBold = obj.fontWeight === 'bold' || Number(obj.fontWeight) >= 600;
      const isItalic = obj.fontStyle === 'italic';
      const fontStyle =
        isBold && isItalic ? 'bolditalic' : isBold ? 'bold' : isItalic ? 'italic' : 'normal';
      pdf.setFont(pdfFont, fontStyle);
      pdf.setFontSize(fontSizePt);
      applyPdfTextColor(pdf, obj.fill || '#000000', useCmyk);

      const align =
        obj.textAlign === 'center' ? 'center' : obj.textAlign === 'right' ? 'right' : 'left';
      const boxW = (obj.width || 0) * scaleX;
      const textX =
        align === 'center'
          ? oxPt + obj.x * scaleX + boxW / 2
          : align === 'right'
            ? oxPt + obj.x * scaleX + boxW
            : oxPt + obj.x * scaleX;
      const lineHeightFactor = Math.max(0.8, obj.lineHeight || 1.25);
      const textY = oyPt + obj.y * scaleY + fontSizePt * 0.85;
      const lines = content.split(/\r?\n/);
      pdf.text(lines, textX, textY, {
        align,
        lineHeightFactor,
        baseline: 'alphabetic',
      });
    }
    pdf.restoreGraphicsState();
    return;
  }

  const isLineShape = obj.type === 'shape' && obj.shapeType === 'line';
  const hasFill = Boolean(obj.fill && obj.fill !== 'transparent' && obj.fill !== 'none' && !isLineShape);
  const strokeWidthPx = obj.strokeWidth ?? 0;
  const hasStroke = Boolean(
    obj.stroke && obj.stroke !== 'transparent' && obj.stroke !== 'none' && strokeWidthPx > 0
  );
  if (!hasFill && !hasStroke) {
    pdf.restoreGraphicsState();
    return;
  }

  if (hasFill && obj.fill) {
    applyPdfFillColor(pdf, obj.fill, useCmyk);
  }
  if (hasStroke && obj.stroke) {
    applyPdfDrawColor(pdf, obj.stroke, useCmyk);
    pdf.setLineWidth(Math.max(0.15, strokeWidthPx * ((scaleX + scaleY) * 0.5)));
    pdf.setLineCap(
      obj.strokeLinecap === 'square'
        ? 'square'
        : obj.strokeLinecap === 'butt'
          ? 'butt'
          : 'round'
    );
  }

  const styleFlag = hasFill && hasStroke ? 'FD' : hasFill ? 'F' : 'S';

  if (obj.type === 'shape') {
    const shapeType = obj.shapeType || 'rect';
    if (shapeType === 'rect') {
      const xPt = oxPt + obj.x * scaleX;
      const yPt = oyPt + obj.y * scaleY;
      const wPt = (obj.width || 0) * scaleX;
      const hPt = (obj.height || 0) * scaleY;
      const cr = resolveRectCornerRadii(obj);
      const hasIndividualCorners =
        cr.nw !== cr.ne || cr.ne !== cr.se || cr.se !== cr.sw;
      if (hasIndividualCorners) {
        const pathD = buildRoundedRectSvgPath(obj.x, obj.y, obj.width || 0, obj.height || 0, cr);
        traceSvgPathInPdf(pdf, pathD, oxPt, oyPt, scaleX, scaleY);
        if (hasFill && hasStroke) pdf.fillStroke();
        else if (hasFill) pdf.fill();
        else pdf.stroke();
      } else if (cr.nw > 0.1) {
        pdf.roundedRect(xPt, yPt, wPt, hPt, cr.nw * scaleX, cr.nw * scaleY, styleFlag);
      } else {
        pdf.rect(xPt, yPt, wPt, hPt, styleFlag);
      }
    } else if (shapeType === 'ellipse') {
      const rx = ((obj.width || 0) * 0.5) * scaleX;
      const ry = ((obj.height || 0) * 0.5) * scaleY;
      const cx = oxPt + (obj.x + (obj.width || 0) * 0.5) * scaleX;
      const cy = oyPt + (obj.y + (obj.height || 0) * 0.5) * scaleY;
      pdf.ellipse(cx, cy, rx, ry, styleFlag);
    } else if (shapeType === 'line') {
      const x1 = oxPt + obj.x * scaleX;
      const y1 = oyPt + (obj.lineFlipped ? obj.y + (obj.height || 0) : obj.y) * scaleY;
      const x2 = oxPt + (obj.x + (obj.width || 0)) * scaleX;
      const y2 = oyPt + (obj.lineFlipped ? obj.y : obj.y + (obj.height || 0)) * scaleY;
      if (hasStroke) {
        pdf.moveTo(x1, y1);
        pdf.lineTo(x2, y2);
        pdf.stroke();
      }
    } else if (shapeType === 'triangle' || shapeType === 'polygon' || shapeType === 'star') {
      const pts = getShapeVertices(
        shapeType,
        obj.x,
        obj.y,
        obj.width || 0,
        obj.height || 0,
        obj.sides
      );
      if (pts.length >= 2) {
        const vertexRadii = resolveShapeVertexRadii({
          shapeType,
          width: obj.width || 0,
          height: obj.height || 0,
          sides: obj.sides,
          cornerRadius: obj.cornerRadius,
          innerCornerRadius: obj.innerCornerRadius,
          vertexRadii: obj.vertexRadii,
        });
        const pathD = buildRoundedPolygonSvgPath(pts, vertexRadii);
        traceSvgPathInPdf(pdf, pathD, oxPt, oyPt, scaleX, scaleY);
        if (hasFill && hasStroke) pdf.fillStroke();
        else if (hasFill) pdf.fill();
        else pdf.stroke();
      }
    }
  } else if (obj.type === 'path' && obj.points && obj.points.length >= 2) {
    const pts: BezierPoint[] = obj.points;
    const p0 = pts[0];
    pdf.moveTo(oxPt + p0.x * scaleX, oyPt + p0.y * scaleY);
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      if (prev.handleOut || curr.handleIn) {
        const c1 = prev.handleOut ?? prev;
        const c2 = curr.handleIn ?? curr;
        pdf.curveTo(
          oxPt + c1.x * scaleX,
          oyPt + c1.y * scaleY,
          oxPt + c2.x * scaleX,
          oyPt + c2.y * scaleY,
          oxPt + curr.x * scaleX,
          oyPt + curr.y * scaleY
        );
      } else {
        pdf.lineTo(oxPt + curr.x * scaleX, oyPt + curr.y * scaleY);
      }
    }
    if (obj.closed) {
      const last = pts[pts.length - 1];
      if (last.handleOut || p0.handleIn) {
        const c1 = last.handleOut ?? last;
        const c2 = p0.handleIn ?? p0;
        pdf.curveTo(
          oxPt + c1.x * scaleX,
          oyPt + c1.y * scaleY,
          oxPt + c2.x * scaleX,
          oyPt + c2.y * scaleY,
          oxPt + p0.x * scaleX,
          oyPt + p0.y * scaleY
        );
      }
      pdf.close();
      if (hasFill && hasStroke) pdf.fillStroke();
      else if (hasFill) pdf.fill();
      else pdf.stroke();
    } else if (hasStroke) {
      pdf.stroke();
    }
  }

  pdf.restoreGraphicsState();
}

/**
 * Draws crisp 0.25pt registration crop / trim marks outside the bleed edge around the trim box.
 */
export function drawPdfCropMarks(pdf: jsPDF, layout: PdfPrintPageLayout): void {
  const { trimOffsetXPt, trimOffsetYPt, trimWidthPt, trimHeightPt, bleedPt } = layout;
  const xL = trimOffsetXPt;
  const xR = trimOffsetXPt + trimWidthPt;
  const yT = trimOffsetYPt;
  const yB = trimOffsetYPt + trimHeightPt;
  const gap = Math.max(3, bleedPt + 2);
  const len = 12;

  pdf.saveGraphicsState();
  pdf.setDrawColor(0, 0, 0);
  pdf.setLineWidth(0.25);

  const lines: Array<[number, number, number, number]> = [
    // Top-left
    [xL - gap - len, yT, xL - gap, yT],
    [xL, yT - gap - len, xL, yT - gap],
    // Top-right
    [xR + gap, yT, xR + gap + len, yT],
    [xR, yT - gap - len, xR, yT - gap],
    // Bottom-left
    [xL - gap - len, yB, xL - gap, yB],
    [xL, yB + gap, xL, yB + gap + len],
    // Bottom-right
    [xR + gap, yB, xR + gap + len, yB],
    [xR, yB + gap, xR, yB + gap + len],
  ];

  for (const [x1, y1, x2, y2] of lines) {
    pdf.moveTo(x1, y1);
    pdf.lineTo(x2, y2);
  }
  pdf.stroke();
  pdf.restoreGraphicsState();
}

type PdfBatch =
  | { kind: 'vector'; layer: Layer }
  | { kind: 'raster'; layers: Layer[]; backdrop: boolean };

function needsBackdrop(layer: Layer): boolean {
  return layer.blendMode !== 'normal' ||
    (layer.type === 'adjustment' && layer.adjustmentData?.type !== 'color-fill') ||
    Boolean(layer.smartFilters?.some(f => f.enabled && f.data.type === 'glassmorphism'));
}

function needsGroupCompositing(layer: Layer): boolean {
  if (layer.clippingMask || needsBackdrop(layer)) return true;
  return layer.type === 'group' && (
    layer.opacity !== 1 || Boolean(layer.mask?.enabled) ||
    hasAnyLayerStyleConfigured(layer.layerStyles) ||
    Boolean(layer.smartFilters?.some(f => f.enabled))
  );
}

/** Keep groups and clipping stacks together until we know they can be flattened. */
export function planHybridPdf(layers: Layer[], includeBackground: boolean): PdfBatch[] {
  const byId = new Map(layers.map(layer => [layer.id, layer]));
  const siblings = new Map<string | null, Layer[]>();
  for (const layer of layers) {
    const parent = layer.parentId || null;
    const list = siblings.get(parent) ?? [];
    list.push(layer);
    siblings.set(parent, list);
  }
  const visible = (layer: Layer) => layer.opacity > 0 && isLayerEffectivelyVisible(layer, byId);
  const runs = (parent: string | null) => {
    const result: Layer[][] = [];
    let base: Layer[] | undefined;
    for (const layer of siblings.get(parent) ?? []) {
      // Resolve the clipping base before dropping hidden siblings.
      if (!layer.clippingMask) {
        base = visible(layer) ? [layer] : undefined;
        if (base) result.push(base);
      } else if (base && visible(layer)) {
        base.push(layer);
      }
    }
    return result;
  };
  function collect(layer: Layer, output: Layer[]) {
    output.push(layer);
    if (layer.type !== 'group') return;
    for (const run of runs(layer.id)) {
      for (const child of run) collect(child, output);
    }
  }

  const roots = runs(null);
  // Blending or adjustments need the existing pixels below them. Render that
  // prefix once, leaving independent text above it selectable.
  let backdropEnd = -1;
  roots.forEach(([base], i) => {
    if (needsBackdrop(base)) backdropEnd = i;
  });
  const batches: PdfBatch[] = [];
  const raster = (items: Layer[], backdrop: boolean) => {
    const last = batches.at(-1);
    if (last?.kind === 'raster') last.layers.push(...items);
    else batches.push({ kind: 'raster', layers: items, backdrop });
  };
  roots.forEach((run, i) => {
    if (isDocumentBackgroundFillLayer(run[0]) && (!includeBackground || (i > backdropEnd && run.length === 1))) return;
    const tree: Layer[] = [];
    for (const root of run) collect(root, tree);
    if (i <= backdropEnd || tree.some(needsGroupCompositing)) {
      raster(tree, i <= backdropEnd && includeBackground);
      return;
    }
    for (const layer of tree) {
      if (layer.type === 'group') continue;
      if (isLayerEligibleForPdfVector(layer)) batches.push({ kind: 'vector', layer });
      // Detached leaves must be roots for the document compositor.
      else raster([layer.parentId ? { ...layer, parentId: null } : layer], false);
    }
  });
  return batches;
}

/**
 * Renders the document to a print-ready PDF preserving vector paths & text where lossless,
 * with optional physical bleed (mm), crop marks, and CMYK vector colors.
 */
export async function exportCamaleonToPdfBlob(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: PdfExportOptions = {}
): Promise<PdfExportResult> {
  const useJpeg = options.compressionMode === 'jpeg';
  const pdfMode: PdfExportMode = options.pdfMode ?? 'vector-hybrid';
  const bleedMm = options.bleedMm ?? 0;
  const includeCropMarks = Boolean(options.includeCropMarks);
  const useCmyk = Boolean(options.cmykColorMode);

  const layout = computePdfPrintPageLayout(
    doc.width,
    doc.height,
    doc.dpi,
    bleedMm,
    includeCropMarks
  );
  const trimDims: PdfPageDimensions = {
    widthPt: layout.trimWidthPt,
    heightPt: layout.trimHeightPt,
    orientation: layout.trimWidthPt >= layout.trimHeightPt ? 'landscape' : 'portrait',
  };

  const { GState, jsPDF: JsPdfCtor } = await import('jspdf');
  const pdf = new JsPdfCtor({
    orientation: layout.orientation,
    unit: 'pt',
    format: [layout.pageWidthPt, layout.pageHeightPt],
    compress: options.compress ?? true,
    hotfixes: ['px_scaling'],
  });

  pdf.setProperties({
    title: doc.name || 'Proyecto Camaleon',
    creator: 'Camaleon Studio Print Engine',
  });

  const scaleX = layout.trimWidthPt / Math.max(1, doc.width);
  const scaleY = layout.trimHeightPt / Math.max(1, doc.height);

  // Fill background across full bleed area when background is requested
  const includeBg = options.includeBackground ?? true;
  if (includeBg) {
    const bgHex = getEffectiveDocumentBackgroundColor(doc, layers);
    if (bgHex && bgHex !== 'transparent') {
      applyPdfFillColor(pdf, bgHex, useCmyk);
      pdf.rect(
        layout.markMarginPt,
        layout.markMarginPt,
        layout.trimWidthPt + layout.bleedPt * 2,
        layout.trimHeightPt + layout.bleedPt * 2,
        'F'
      );
    }
  }

  let maxOutOfGamutPct = 0;
  let effectiveProfileName = options.outputProfileName || 'sRGB IEC61966-2.1';
  let vectorLayersEmitted = 0;
  let rasterBatchesEmitted = 0;

  const flushRasterBatch = async (batchLayers: Layer[], withDocBg: boolean) => {
    if (batchLayers.length === 0 && !withDocBg) return;
    const rendered = await exportDocumentToBlobWithColorManagement(doc, batchLayers, store, {
      format: useJpeg && !withDocBg ? 'png' : useJpeg ? 'jpeg' : 'png',
      quality: options.quality ?? 94,
      includeBackground: withDocBg,
      workingProfile: options.workingProfile,
      workingProfileName: options.workingProfileName,
      workingIccBytes: options.workingIccBytes,
      outputProfile: options.outputProfile,
      outputProfileName: options.outputProfileName,
      customOutputIccBytes: options.customOutputIccBytes,
      convertToSrgb: options.convertToSrgb ?? true,
      embedIccProfile: false,
      intent: options.intent,
      blackPointCompensation: options.blackPointCompensation,
      blendColorPolicy: options.blendColorPolicy,
    });
    maxOutOfGamutPct = Math.max(maxOutOfGamutPct, rendered.outOfGamutPct);
    effectiveProfileName = rendered.effectiveOutputProfileName;
    const bytes = new Uint8Array(await rendered.blob.arrayBuffer());
    pdf.addImage(
      bytes,
      useJpeg && withDocBg ? 'JPEG' : 'PNG',
      layout.trimOffsetXPt,
      layout.trimOffsetYPt,
      layout.trimWidthPt,
      layout.trimHeightPt,
      undefined,
      'FAST'
    );
    rasterBatchesEmitted += 1;
  };

  if (pdfMode === 'raster') {
    await flushRasterBatch(layers, includeBg);
  } else {
    for (const batch of planHybridPdf(layers, includeBg)) {
      if (batch.kind === 'raster') {
        await flushRasterBatch(batch.layers, batch.backdrop);
        continue;
      }
      const layer = batch.layer;
      vectorLayersEmitted += 1;
      for (const obj of layer.objects || []) {
        drawVectorObjectToPdf(
          pdf, obj, layer.x || 0, layer.y || 0, layer.opacity,
          layout.trimOffsetXPt, layout.trimOffsetYPt, scaleX, scaleY, useCmyk, GState
        );
      }
    }
  }

  if (includeCropMarks) {
    drawPdfCropMarks(pdf, layout);
  }

  const pdfBlob = pdf.output('blob');
  return {
    blob: pdfBlob,
    outOfGamutPct: maxOutOfGamutPct,
    effectiveOutputProfileName: effectiveProfileName,
    pageDimensionsPt: trimDims,
    layoutPt: layout,
    vectorLayersEmitted,
    rasterBatchesEmitted,
  };
}
