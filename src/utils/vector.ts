import { renderPrint } from './printEffect';
import { drawPathText } from './pathText';
import { BezierPoint, Point, VectorObject } from '../types/editor';
import { loadMaskRawCanvas, renderProcessedMaskToDocumentCanvas } from './maskEngine';
import { sanitizeSvgMarkup } from './svgSecurity';
import { layoutTextLines, measureTextWithSpacing } from './textLayout';
import { buildSvgOpenTypeAttrs } from './typographyOpenType';
import {
  buildRoundedPolygonSvgPath,
  buildRoundedRectSvgPath,
  generatePolygonPoints,
  generateStarPoints,
  generateTrianglePoints,
  resolveRectCornerRadii,
  resolveShapeVertexRadii,
  traceRoundedPolygonOnContext,
  traceRoundedRectOnContext,
} from './shapeGeometry';

export { generatePolygonPoints, generateStarPoints };

/**
 * Generates an SVG path 'd' string from an array of BezierPoints
 */
export function bezierPointsToPathString(points: BezierPoint[], closed: boolean = false): string {
  if (!points || points.length === 0) return '';
  const fmt = (n: number) => Math.round(n * 100) / 100;
  let d = `M ${fmt(points[0].x)} ${fmt(points[0].y)}`;

  const appendSegment = (prev: BezierPoint, curr: BezierPoint) => {
    if (prev.handleOut && curr.handleIn) {
      d += ` C ${fmt(prev.handleOut.x)} ${fmt(prev.handleOut.y)}, ${fmt(curr.handleIn.x)} ${fmt(curr.handleIn.y)}, ${fmt(curr.x)} ${fmt(curr.y)}`;
    } else if (prev.handleOut && !curr.handleIn) {
      d += ` C ${fmt(prev.handleOut.x)} ${fmt(prev.handleOut.y)}, ${fmt(curr.x)} ${fmt(curr.y)}, ${fmt(curr.x)} ${fmt(curr.y)}`;
    } else if (!prev.handleOut && curr.handleIn) {
      d += ` C ${fmt(prev.x)} ${fmt(prev.y)}, ${fmt(curr.handleIn.x)} ${fmt(curr.handleIn.y)}, ${fmt(curr.x)} ${fmt(curr.y)}`;
    } else {
      d += ` L ${fmt(curr.x)} ${fmt(curr.y)}`;
    }
  };

  for (let i = 1; i < points.length; i++) {
    appendSegment(points[i - 1], points[i]);
  }

  if (closed && points.length > 2) {
    const last = points[points.length - 1];
    const first = points[0];
    if (last.handleOut || first.handleIn) {
      appendSegment(last, first);
    }
    d += ' Z';
  }

  return d;
}

/**
 * Computes bounding box for a list of Points / Bezier points
 */
export function computeBoundingBox(points: Point[]): { x: number; y: number; width: number; height: number } {
  if (!points || points.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  let minX = points[0].x;
  let maxX = points[0].x;
  let minY = points[0].y;
  let maxY = points[0].y;

  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}



function safeVectorPaintAttr(raw: string | undefined, fallback: string): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (/url\s*\(|javascript:|expression\s*\(|\]\]>/i.test(trimmed)) {
    return 'none';
  }
  return escapeXml(trimmed);
}

function safeFinite(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Converts a VectorObject to a sanitized SVG element string
 */
export function vectorObjectToSvgString(obj: VectorObject): string {
  if (obj.mirrorX || obj.mirrorY) {
    const x = obj.mirrorX ? 2 * safeFinite(obj.x) + safeFinite(obj.width) : 0;
    const y = obj.mirrorY ? 2 * safeFinite(obj.y) + safeFinite(obj.height) : 0;
    const inner = vectorObjectToSvgString({ ...obj, mirrorX: false, mirrorY: false, rotation: -obj.rotation });
    return `<g transform="translate(${x} ${y}) scale(${obj.mirrorX ? -1 : 1} ${obj.mirrorY ? -1 : 1})">${inner}</g>`;
  }
  if (obj.svgMarkup) {
    try {
      const wrapped = sanitizeSvgMarkup(
        `<svg xmlns="http://www.w3.org/2000/svg">${obj.svgMarkup}</svg>`
      ).sanitizedSvg;
      const openEnd = wrapped.indexOf('>');
      const closeStart = wrapped.lastIndexOf('</svg>');
      if (openEnd !== -1 && closeStart > openEnd) {
        return wrapped.slice(openEnd + 1, closeStart).trim();
      }
    } catch {
      return '';
    }
    return '';
  }

  const x = safeFinite(obj.x, 0);
  const y = safeFinite(obj.y, 0);
  const w = Math.max(0, safeFinite(obj.width, 0));
  const h = Math.max(0, safeFinite(obj.height, 0));
  const rot = safeFinite(obj.rotation, 0);
  const fill = obj.fill === 'none' ? 'none' : safeVectorPaintAttr(obj.fill, 'none');
  const stroke = obj.stroke === 'none' ? 'none' : safeVectorPaintAttr(obj.stroke, 'none');
  const strokeWidth = Math.max(0, safeFinite(obj.strokeWidth, 0));
  const opacity = Math.max(0, Math.min(1, safeFinite(obj.opacity, 1)));
  const dashAttr =
    obj.strokeDash && obj.strokeDash.length > 0
      ? ` stroke-dasharray="${obj.strokeDash.map(v => Math.max(0, safeFinite(v, 0))).join(' ')}"`
      : '';
  const lineCapAttr = obj.strokeLinecap
    ? ` stroke-linecap="${escapeXml(obj.strokeLinecap)}"`
    : '';
  const transform = rot
    ? `transform="rotate(${rot} ${x + w / 2} ${y + h / 2})"`
    : '';

  if (obj.type === 'text') {
    const fontSize = Math.max(1, safeFinite(obj.fontSize, 24));
    const fontFamily = escapeXml((obj.fontFamily || 'Inter, sans-serif').replace(/[\r\n\0]/g, ''));
    const fontWeight = escapeXml(String(obj.fontWeight || 'normal'));
    const anchor =
      obj.textAlign === 'center' ? 'middle' : obj.textAlign === 'right' ? 'end' : 'start';
    const letterSpacing = safeFinite(obj.letterSpacing, 0);
    const wordSpacing = safeFinite(obj.wordSpacing, 0);
    const lineHeightMult = Math.max(0.5, safeFinite(obj.lineHeight, 1.25));
    const textMode = obj.textMode === 'box' ? 'box' : 'point';
    const approxMeasure = (s: string) =>
      measureTextWithSpacing(s, (str) => str.length * fontSize * 0.56, letterSpacing, wordSpacing, false);
    const layout = layoutTextLines(obj.text || '', approxMeasure, {
      textMode,
      maxWidth: Math.max(20, w),
      fontSize,
      lineHeight: lineHeightMult,
      letterSpacing,
      wordSpacing,
    });
    const textX = obj.textAlign === 'center' ? x + w / 2 : obj.textAlign === 'right' ? x + w : x;
    const firstY = y + layout.halfLeading + fontSize * 0.88;
    const spacingAttrs = `${letterSpacing ? ` letter-spacing="${letterSpacing}px"` : ''}${wordSpacing ? ` word-spacing="${wordSpacing}px"` : ''}`;
    const openTypeAttrs = buildSvgOpenTypeAttrs(obj);

    if (obj.textPathData && obj.textPathData.trim()) {
      const safePathId = `tp_${String(obj.id).replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      const offsetPct = Math.max(0, Math.min(100, safeFinite(obj.textPathOffset, 0)));
      const escapedPathD = escapeXml(obj.textPathData.trim());
      const content = escapeXml(obj.text || '');
      const tpTransform = transform || `transform="translate(${x} ${y})"`;
      return `<g ${tpTransform} opacity="${opacity}"><defs><path id="${safePathId}" d="${escapedPathD}" fill="none" /></defs><text fill="${fill}" font-size="${fontSize}px" font-family="${fontFamily}" font-weight="${fontWeight}" text-anchor="${anchor}"${spacingAttrs}${openTypeAttrs}><textPath href="#${safePathId}" startOffset="${offsetPct}%">${content}</textPath></text></g>`;
    }

    const tspans = layout.lines
      .map((line, idx) =>
        idx === 0
          ? `<tspan x="${textX}" dy="0">${escapeXml(line || ' ')}</tspan>`
          : `<tspan x="${textX}" dy="${layout.lineHeightPx}">${escapeXml(line || ' ')}</tspan>`
      )
      .join('');
    return `<text x="${textX}" y="${firstY}" fill="${fill}" font-size="${fontSize}px" font-family="${fontFamily}" font-weight="${fontWeight}" text-anchor="${anchor}"${spacingAttrs}${openTypeAttrs} opacity="${opacity}" ${transform}>${tspans}</text>`;
  }

  if (obj.type === 'path') {
    const d = obj.d || (obj.points ? bezierPointsToPathString(obj.points, obj.closed ?? false) : '');
    if (d) {
      const isCompound = (d.match(/Z/gi)?.length ?? 0) > 1;
      const fillRuleAttr = isCompound ? ' fill-rule="evenodd"' : '';
      return `<path d="${escapeXml(d)}" fill="${fill}"${fillRuleAttr} stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${lineCapAttr} opacity="${opacity}" ${transform} />`;
    }
  }

  if (obj.type === 'shape') {
    switch (obj.shapeType) {
      case 'rect': {
        if (obj.cornerRadiiLinked === false && obj.cornerRadii) {
          const d = buildRoundedRectSvgPath(x, y, w, h, resolveRectCornerRadii({ width: w, height: h, cornerRadius: obj.cornerRadius, cornerRadii: obj.cornerRadii, cornerRadiiLinked: false }));
          return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr} opacity="${opacity}" ${transform} />`;
        }
        const rxVal =
          obj.cornerRadius !== undefined
            ? Math.max(0, Math.min(w / 2, h / 2, safeFinite(obj.cornerRadius, 0)))
            : 0;
        return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rxVal}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr} opacity="${opacity}" ${transform} />`;
      }
      case 'ellipse':
        return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr} opacity="${opacity}" ${transform} />`;
      case 'line': {
        const y1 = obj.lineFlipped ? y + h : y;
        const y2 = obj.lineFlipped ? y : y + h;
        const capAttr = lineCapAttr || ' stroke-linecap="butt"';
        return `<line x1="${x}" y1="${y1}" x2="${x + w}" y2="${y2}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr}${capAttr} opacity="${opacity}" ${transform} />`;
      }
      case 'triangle': {
        const pts = generateTrianglePoints(x, y, w, h);
        const vertexRadii = resolveShapeVertexRadii({
          shapeType: 'triangle',
          width: w,
          height: h,
          cornerRadius: obj.cornerRadius,
          vertexRadii: obj.vertexRadii,
        });
        if (vertexRadii.some(r => r > 0.05)) {
          const d = buildRoundedPolygonSvgPath(pts, vertexRadii);
          return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr} opacity="${opacity}" ${transform} />`;
        }
        const ptsStr = pts.map(p => `${p.x},${p.y}`).join(' ');
        return `<polygon points="${ptsStr}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr} opacity="${opacity}" ${transform} />`;
      }
      case 'polygon': {
        const sides = Math.max(3, Math.round(safeFinite(obj.sides, 6)));
        const pts = generatePolygonPoints(x + w / 2, y + h / 2, w / 2, h / 2, sides);
        const vertexRadii = resolveShapeVertexRadii({
          shapeType: 'polygon',
          width: w,
          height: h,
          sides,
          cornerRadius: obj.cornerRadius,
          vertexRadii: obj.vertexRadii,
        });
        if (vertexRadii.some(r => r > 0.05)) {
          const d = buildRoundedPolygonSvgPath(pts, vertexRadii);
          return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr} opacity="${opacity}" ${transform} />`;
        }
        const ptsStr = pts.map(p => `${p.x},${p.y}`).join(' ');
        return `<polygon points="${ptsStr}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr} opacity="${opacity}" ${transform} />`;
      }
      case 'star': {
        const outerX = w / 2;
        const outerY = h / 2;
        const innerX = outerX * 0.45;
        const innerY = outerY * 0.45;
        const sides = Math.max(3, Math.round(safeFinite(obj.sides, 5)));
        const pts = generateStarPoints(x + outerX, y + outerY, outerX, outerY, innerX, innerY, sides);
        const vertexRadii = resolveShapeVertexRadii({
          shapeType: 'star',
          width: w,
          height: h,
          sides,
          cornerRadius: obj.cornerRadius,
          innerCornerRadius: obj.innerCornerRadius,
          vertexRadii: obj.vertexRadii,
        });
        if (vertexRadii.some(r => r > 0.05)) {
          const d = buildRoundedPolygonSvgPath(pts, vertexRadii);
          return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr} opacity="${opacity}" ${transform} />`;
        }
        const ptsStr = pts.map(p => `${p.x},${p.y}`).join(' ');
        return `<polygon points="${ptsStr}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeWidth}"${dashAttr} opacity="${opacity}" ${transform} />`;
      }
    }
  }

  return '';
}

function escapeXml(unsafe: string): string {
  return String(unsafe).replace(/[<>&'"]/g, c => {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}

/**
 * Renders a VectorObject onto a standard 2D canvas context
 */
export function renderVectorObjectToContext(
  ctx: CanvasRenderingContext2D,
  obj: VectorObject,
  offsetX: number = 0,
  offsetY: number = 0
) {
  ctx.save();
  ctx.translate(offsetX, offsetY);
  if(obj.printEffect){
    const surface=renderPrint(obj.printEffect,c=>renderVectorObjectToContext(c,{...obj,printEffect:undefined}));
    if(surface)ctx.drawImage(surface,0,0,obj.printEffect.width,obj.printEffect.height);
    ctx.restore();
    return;
  }
  if (obj.opacity !== undefined && Number.isFinite(obj.opacity)) {
    ctx.globalAlpha *= Math.max(0, Math.min(1, obj.opacity));
  }

  if (obj.rotation || obj.mirrorX || obj.mirrorY) {
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    ctx.translate(cx, cy);
    ctx.rotate(((obj.rotation || 0) * Math.PI) / 180);
    if (obj.mirrorX || obj.mirrorY) ctx.scale(obj.mirrorX ? -1 : 1, obj.mirrorY ? -1 : 1);
    ctx.translate(-cx, -cy);
  }

  if (obj.fill !== 'none') ctx.fillStyle = obj.fill;
  if (obj.stroke !== 'none') {
    ctx.strokeStyle = obj.stroke;
    ctx.lineWidth = obj.strokeWidth;
    if (obj.strokeLinecap) {
      ctx.lineCap = obj.strokeLinecap;
    }
    if (obj.strokeDash && obj.strokeDash.length > 0 && typeof ctx.setLineDash === 'function') {
      ctx.setLineDash(obj.strokeDash);
    }
  }

  // Render raw path string if present (e.g. imported SVGs or compound boolean shapes)
  if (obj.d) {
    const p = new Path2D(obj.d);
    const isCompound = (obj.d.match(/Z/gi)?.length ?? 0) > 1;
    if (obj.fill !== 'none') {
      if (isCompound) ctx.fill(p, 'evenodd');
      else ctx.fill(p);
    }
    if (obj.stroke !== 'none' && obj.strokeWidth > 0) ctx.stroke(p);
  } else if (obj.type === 'shape' && obj.shapeType === 'rect') {
    const radii = resolveRectCornerRadii(obj);
    traceRoundedRectOnContext(ctx, obj.x, obj.y, obj.width, obj.height, radii);
    if (obj.fill !== 'none') ctx.fill();
    if (obj.stroke !== 'none' && obj.strokeWidth > 0) ctx.stroke();
  } else if (obj.type === 'shape' && obj.shapeType === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(obj.x + obj.width / 2, obj.y + obj.height / 2, obj.width / 2, obj.height / 2, 0, 0, Math.PI * 2);
    if (obj.fill !== 'none') ctx.fill();
    if (obj.stroke !== 'none' && obj.strokeWidth > 0) ctx.stroke();
  } else if (obj.type === 'shape' && obj.shapeType === 'triangle') {
    const pts = generateTrianglePoints(obj.x, obj.y, obj.width, obj.height);
    traceRoundedPolygonOnContext(ctx, pts, resolveShapeVertexRadii(obj));
    if (obj.fill !== 'none') ctx.fill();
    if (obj.stroke !== 'none' && obj.strokeWidth > 0) ctx.stroke();
  } else if (obj.type === 'shape' && obj.shapeType === 'star') {
    const outerX = obj.width / 2;
    const outerY = obj.height / 2;
    const innerX = outerX * 0.45;
    const innerY = outerY * 0.45;
    const sides = obj.sides || 5;
    const pts = generateStarPoints(obj.x + outerX, obj.y + outerY, outerX, outerY, innerX, innerY, sides);
    traceRoundedPolygonOnContext(ctx, pts, resolveShapeVertexRadii(obj));
    if (obj.fill !== 'none') ctx.fill();
    if (obj.stroke !== 'none' && obj.strokeWidth > 0) ctx.stroke();
  } else if (obj.type === 'shape' && obj.shapeType === 'polygon') {
    const rx = obj.width / 2;
    const ry = obj.height / 2;
    const sides = obj.sides || 6;
    const pts = generatePolygonPoints(obj.x + rx, obj.y + ry, rx, ry, sides);
    traceRoundedPolygonOnContext(ctx, pts, resolveShapeVertexRadii(obj));
    if (obj.fill !== 'none') ctx.fill();
    if (obj.stroke !== 'none' && obj.strokeWidth > 0) ctx.stroke();
  } else if (obj.type === 'shape' && obj.shapeType === 'line') {
    ctx.lineCap = obj.strokeLinecap || 'butt';
    ctx.beginPath();
    if (obj.lineFlipped) {
      ctx.moveTo(obj.x, obj.y + obj.height);
      ctx.lineTo(obj.x + obj.width, obj.y);
    } else {
      ctx.moveTo(obj.x, obj.y);
      ctx.lineTo(obj.x + obj.width, obj.y + obj.height);
    }
    if (obj.stroke !== 'none' && obj.strokeWidth > 0) ctx.stroke();
  } else if (obj.type === 'path' && obj.points) {
    const p = new Path2D(bezierPointsToPathString(obj.points, obj.closed));
    if (obj.fill !== 'none' && obj.closed) ctx.fill(p);
    if (obj.stroke !== 'none' && obj.strokeWidth > 0) ctx.stroke(p);
  } else if (obj.type === 'text') {
    const fontSize = obj.fontSize || 24;
    ctx.font = `${obj.fontWeight || 'normal'} ${fontSize}px ${obj.fontFamily || 'Inter, sans-serif'}`;
    ctx.fillStyle = obj.fill === 'none' ? '#000000' : obj.fill;
    if (obj.textPathData) {
      drawPathText(ctx, obj);
      ctx.restore();
      return;
    }

    const letterSpacing = obj.letterSpacing ?? 0;
    const wordSpacing = obj.wordSpacing ?? 0;
    const supportsCanvasLetterSpacing = 'letterSpacing' in ctx;
    const supportsCanvasWordSpacing = 'wordSpacing' in ctx;
    if (supportsCanvasLetterSpacing) {
      (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${letterSpacing}px`;
    }
    if (supportsCanvasWordSpacing) {
      (ctx as CanvasRenderingContext2D & { wordSpacing?: string }).wordSpacing = `${wordSpacing}px`;
    }

    const layout = layoutTextLines(
      obj.text || '',
      (str) =>
        measureTextWithSpacing(
          str,
          (s) => ctx.measureText(s).width,
          supportsCanvasLetterSpacing ? 0 : letterSpacing,
          supportsCanvasWordSpacing ? 0 : wordSpacing,
          supportsCanvasLetterSpacing && supportsCanvasWordSpacing
        ),
      {
        textMode: obj.textMode === 'box' ? 'box' : 'point',
        maxWidth: Math.max(20, obj.width),
        fontSize,
        lineHeight: obj.lineHeight,
        letterSpacing,
        wordSpacing,
      }
    );

    ctx.textAlign = obj.textAlign || 'left';
    ctx.textBaseline = 'top';

    let curY = obj.y + layout.halfLeading;
    for (const line of layout.lines) {
      let drawX = obj.x;
      if (obj.textAlign === 'center') drawX = obj.x + obj.width / 2;
      else if (obj.textAlign === 'right') drawX = obj.x + obj.width;

      ctx.fillText(line, drawX, curY);
      curY += layout.lineHeightPx;
    }
  }

  ctx.restore();
}

/**
 * Rasterizes any non-raster layer (text, vector, shape, SVG, or smart object) onto an offscreen
 * document-sized canvas, honoring layer position, size, rotation, objects, and SVG assets.
 */
export function rasterizeLayerToCanvas(
  layer: import('../types/editor').Layer,
  docWidth: number,
  docHeight: number
): Promise<HTMLCanvasElement | null> {
  return new Promise((resolve) => {
    const w = Math.max(1, Math.round(docWidth));
    const h = Math.max(1, Math.round(docHeight));
    const canvas = window.document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      resolve(null);
      return;
    }

    const lx = layer.x || 0;
    const ly = layer.y || 0;
    const lW = layer.width || w;
    const lH = layer.height || h;
    const rotDeg = layer.rotation || 0;

    const withLayerTransform = (drawFn: () => void) => {
      ctx.save();
      if (rotDeg) {
        const cx = lx + lW / 2;
        const cy = ly + lH / 2;
        ctx.translate(cx, cy);
        ctx.rotate((rotDeg * Math.PI) / 180);
        ctx.translate(-cx, -cy);
      }
      drawFn();
      ctx.restore();
    };

    const objects =
      layer.objects && layer.objects.length > 0
        ? layer.objects
        : layer.type === 'smart_object'
        ? layer.smartObjectData?.originalObjects
        : undefined;
    const imageSource =
      layer.imageDataUrl ||
      (layer.type === 'smart_object' ? layer.smartObjectData?.originalImageDataUrl : undefined);
    const svgSource =
      !imageSource && (!objects || objects.length === 0)
        ? layer.svgDataUrl ||
          (layer.type === 'smart_object' ? layer.smartObjectData?.originalSvgDataUrl : undefined)
        : undefined;

    const drawObjects = () => {
      if (objects && objects.length > 0) {
        withLayerTransform(() => {
          objects.forEach(obj => {
            renderVectorObjectToContext(ctx, obj, lx, ly);
          });
        });
      }
      resolve(canvas);
    };

    const assetSrc = imageSource || svgSource;
    if (assetSrc) {
      const img = new Image();
      img.onload = () => {
        withLayerTransform(() => {
          ctx.drawImage(img, lx, ly, lW, lH);
        });
        drawObjects();
      };
      img.onerror = () => drawObjects();
      img.src = assetSrc;
    } else {
      drawObjects();
    }
  });
}

/**
 * Rasterizes any layer (text, vector, shape, SVG, or smart object) to an in-memory PNG dataUrl
 */
export async function rasterizeLayerToDataUrl(
  layer: import('../types/editor').Layer,
  docWidth: number,
  docHeight: number
): Promise<string> {
  const canvas = await rasterizeLayerToCanvas(layer, docWidth, docHeight);
  return canvas ? canvas.toDataURL('image/png') : '';
}

/**
 * Bakes a layer's (or group's) content and its active mask permanently into a document-sized raster PNG dataUrl.
 */
export async function bakeMaskIntoLayerDataUrl(
  layer: import('../types/editor').Layer,
  allLayers: import('../types/editor').Layer[],
  docWidth: number,
  docHeight: number
): Promise<string> {
  const canvas = window.document.createElement('canvas');
  canvas.width = docWidth;
  canvas.height = docHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  if (layer.type === 'group') {
    const children = allLayers.filter(c => c.parentId === layer.id && c.visible);
    if (children.length > 0) {
      const mergedChildrenUrl = await mergeLayersToDataUrl(children, docWidth, docHeight);
      if (mergedChildrenUrl) {
        await new Promise<void>(resolve => {
          const img = new Image();
          img.onload = () => {
            ctx.drawImage(img, 0, 0, docWidth, docHeight);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = mergedChildrenUrl;
        });
      }
    }
  } else {
    const baseDataUrl = await rasterizeLayerToDataUrl(layer, docWidth, docHeight);
    if (baseDataUrl) {
      await new Promise<void>(resolve => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, docWidth, docHeight);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = baseDataUrl;
      });
    }
  }

  if (layer.mask && layer.mask.enabled) {
    const rawMask = await loadMaskRawCanvas(layer.mask, docWidth, docHeight);
    const { canvas: processedMaskCanvas } = renderProcessedMaskToDocumentCanvas(
      rawMask,
      layer.mask,
      docWidth,
      docHeight
    );
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(processedMaskCanvas, 0, 0);
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}

/**
 * Merges multiple layers bottom-to-top into a single composite raster PNG dataUrl
 */
export async function mergeLayersToDataUrl(
  layersToMerge: import('../types/editor').Layer[],
  docWidth: number,
  docHeight: number
): Promise<string> {
  const canvas = window.document.createElement('canvas');
  canvas.width = docWidth;
  canvas.height = docHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  for (const layer of layersToMerge) {
    if (!layer.visible) continue;

    const layerCanvas = window.document.createElement('canvas');
    layerCanvas.width = docWidth;
    layerCanvas.height = docHeight;
    const lCtx = layerCanvas.getContext('2d');
    if (!lCtx) continue;

    // 1. Draw raster / smart object bitmap if present
    const imageSource =
      layer.imageDataUrl ||
      (layer.type === 'smart_object' ? layer.smartObjectData?.originalImageDataUrl : undefined);

    if (imageSource) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const lW = layer.width || docWidth;
          const lH = layer.height || docHeight;
          const cx = layer.x + lW / 2;
          const cy = layer.y + lH / 2;
          lCtx.save();
          lCtx.translate(cx, cy);
          if (layer.rotation) {
            lCtx.rotate((layer.rotation * Math.PI) / 180);
          }
          lCtx.drawImage(img, -lW / 2, -lH / 2, lW, lH);
          lCtx.restore();
          resolve();
        };
        img.onerror = () => resolve();
        img.src = imageSource;
      });
    }

    // 2. Draw vector / shape / text objects if present
    const objects =
      layer.objects ||
      (layer.type === 'smart_object' ? layer.smartObjectData?.originalObjects : []);

    if (objects && objects.length > 0) {
      objects.forEach(obj => {
        renderVectorObjectToContext(lCtx, obj, layer.x, layer.y);
      });
    }

    // 3. Apply non-destructive mask if present & enabled
    if (layer.mask && layer.mask.enabled) {
      const rawMask = await loadMaskRawCanvas(layer.mask, docWidth, docHeight);
      const { canvas: processedMaskCanvas } = renderProcessedMaskToDocumentCanvas(
        rawMask,
        layer.mask,
        docWidth,
        docHeight
      );
      lCtx.save();
      lCtx.globalCompositeOperation = 'destination-in';
      lCtx.drawImage(processedMaskCanvas, 0, 0);
      lCtx.restore();
    }

    ctx.save();
    ctx.globalAlpha = layer.opacity ?? 1;
    if (layer.blendMode && layer.blendMode !== 'normal') {
      ctx.globalCompositeOperation = layer.blendMode as GlobalCompositeOperation;
    }
    ctx.drawImage(layerCanvas, 0, 0);
    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}

/**
 * Calculates the exact visual order of layers from top to bottom as rendered in the LayersPanel UI
 */
export function getVisualLayerOrder(layers: import('../types/editor').Layer[]): string[] {
  const result: string[] = [];
  const rootLayers = layers.filter(l => !l.parentId);
  // Root layers are displayed reversed (top-most layer on top)
  const reversedRoots = rootLayers.slice().reverse();

  for (const root of reversedRoots) {
    result.push(root.id);
    if (root.type === 'group' && !root.collapsed) {
      const children = layers.filter(l => l.parentId === root.id);
      const reversedChildren = children.slice().reverse();
      for (const child of reversedChildren) {
        result.push(child.id);
      }
    }
  }

  // Fallback for any unparented or orphaned layers
  for (const layer of layers) {
    if (!result.includes(layer.id)) {
      result.push(layer.id);
    }
  }

  return result;
}


// Use the same geometry as the shape renderer, in the source object's coordinates.
export function textGuide(obj: VectorObject): string {
  if (obj.d) return obj.d;
  if (obj.type === 'path') return bezierPointsToPathString(obj.points || [], obj.closed);
  const { x, y, width: w, height: h } = obj;
  const a = w / 2, b = h / 2, cx = x + a, cy = y + b;
  switch (obj.shapeType) {
    case 'ellipse':
      return `M${cx} ${y + h} A${a} ${b} 0 1 0 ${cx} ${y} A${a} ${b} 0 1 0 ${cx} ${y + h} Z`;
    case 'rect':
      return buildRoundedRectSvgPath(x, y, w, h, resolveRectCornerRadii(obj));
    case 'line':
      return `M${x} ${obj.lineFlipped ? y + h : y} L${x + w} ${obj.lineFlipped ? y : y + h}`;
    case 'star':
    case 'polygon':
    case 'triangle': {
      const points = obj.shapeType === 'star'
        ? generateStarPoints(cx, cy, a, b, a * 0.45, b * 0.45, obj.sides || 5)
        : obj.shapeType === 'triangle' ? generateTrianglePoints(x, y, w, h)
        : generatePolygonPoints(cx, cy, a, b, obj.sides || 6);
      return buildRoundedPolygonSvgPath(points, resolveShapeVertexRadii(obj));
    }
    default: return '';
  }
}
