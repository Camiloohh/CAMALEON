import type {
  BlendMode,
  CustomFont,
  DocumentSettings,
  Layer,
  LayerMask,
  VectorObject,
} from '../types/editor';
import {
  isPixelAdjustmentType,
  type AdjustmentLayerData,
  type GradientFillData,
  type HueSaturationData,
} from '../types/adjustments';
import {
  buildBrightnessContrastLut,
  buildCurveLut,
  buildLevelsLut,
  buildPosterizeLut,
  hslToRgb,
  normalizeGradientStops,
} from './adjustmentEngine';
import { isRasterBackedLayer } from './rasterBounds';
import { renderGradientBandToRgba } from './gradientEngine';
import { hasActiveSmartFilters } from './smartFilterEngine';
import { vectorObjectToSvgString } from './vector';
import {
  computeLayerStyleAngleOffset,
  hasActiveLayerStyles,
  LayerStylesConfig,
  normalizeLayerStyles,
} from './layerStyles';
import {
  escapeXmlAttr,
  sanitizeCssIdentifierOrString,
  sanitizeSvgDataUrl,
  validateFontDataUrl,
  validateRasterDataUrl,
} from './svgSecurity';

function sanitizeSvgId(raw: string): string {
  return String(raw).replace(/[^a-zA-Z0-9_-]/g, '_');
}

const ALLOWED_BLEND_MODES = new Set<BlendMode>([
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
]);

function safeColorAttr(raw: string | undefined, fallback = '#000000'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || /url\s*\(|javascript:|expression\s*\(|\]\]>/i.test(trimmed)) {
    return fallback;
  }
  return escapeXmlAttr(trimmed);
}

function finiteNum(n: unknown, fallback = 0): number {
  const num = Number(n);
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Returns true if the layer represents a solid/gradient document background fill
 * (created automatically by Camaleon as "Color uniforme (Fondo)" or "layer_bg*").
 */
export function isDocumentBackgroundFillLayer(layer: Layer): boolean {
  if (layer.type !== 'adjustment' || layer.parentId) return false;
  if (layer.adjustmentData?.type !== 'color-fill') return false;
  return (
    layer.id === 'layer_bg' ||
    layer.id.startsWith('layer_bg_') ||
    layer.name === 'Color uniforme (Fondo)'
  );
}

/**
 * Computes the effective visual background color string displayed to the user
 * (accounting for Camaleon's bottom "Color uniforme (Fondo)" layer when document.backgroundColor === 'transparent').
 */
export function getEffectiveDocumentBackgroundColor(
  document: DocumentSettings,
  layers: Layer[]
): string {
  if (document.backgroundColor && document.backgroundColor !== 'transparent') {
    return document.backgroundColor;
  }
  const bgLayer = layers.find(l => isDocumentBackgroundFillLayer(l) && l.visible);
  if (bgLayer && bgLayer.adjustmentData?.type === 'color-fill') {
    return bgLayer.adjustmentData.color;
  }
  return 'transparent';
}

function buildLayerTransformAttr(
  layer: Layer,
  docWidth: number,
  docHeight: number,
  includeTranslation: boolean
): string {
  const lx = finiteNum(layer.x, 0);
  const ly = finiteNum(layer.y, 0);
  const lw = Math.max(1, finiteNum(layer.width, docWidth));
  const lh = Math.max(1, finiteNum(layer.height, docHeight));
  const rot = finiteNum(layer.rotation, 0);
  const sx = finiteNum(layer.scaleX, 1);
  const sy = finiteNum(layer.scaleY, 1);

  const ops: string[] = [];
  const cx = lx + lw / 2;
  const cy = ly + lh / 2;

  if (rot) {
    ops.push(`rotate(${rot} ${cx} ${cy})`);
  }
  if (sx !== 1 || sy !== 1) {
    ops.push(`translate(${cx} ${cy}) scale(${sx} ${sy}) translate(${-cx} ${-cy})`);
  }
  if (includeTranslation && (lx !== 0 || ly !== 0)) {
    ops.push(`translate(${lx} ${ly})`);
  }

  return ops.length > 0 ? ` transform="${ops.join(' ')}"` : '';
}

function lutToSvgTableValues(lut: Uint8Array, samples = 33): string {
  const vals: string[] = [];
  for (let i = 0; i < samples; i++) {
    const idx = Math.round((i / (samples - 1)) * 255);
    vals.push((lut[idx] / 255).toFixed(4));
  }
  return vals.join(' ');
}

function buildAdjustmentSvgFilter(
  filterId: string,
  adj: AdjustmentLayerData
): string | null {
  switch (adj.type) {
    case 'brightness-contrast': {
      const lut = buildBrightnessContrastLut(adj);
      const tv = lutToSvgTableValues(lut);
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table" tableValues="${tv}"/><feFuncG type="table" tableValues="${tv}"/><feFuncB type="table" tableValues="${tv}"/></feComponentTransfer></filter>`;
    }
    case 'levels': {
      const lut = buildLevelsLut(adj);
      const tv = lutToSvgTableValues(lut);
      const ch = adj.channel || 'rgb';
      const rTv = ch === 'rgb' || ch === 'red' ? tv : '0 1';
      const gTv = ch === 'rgb' || ch === 'green' ? tv : '0 1';
      const bTv = ch === 'rgb' || ch === 'blue' ? tv : '0 1';
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table" tableValues="${rTv}"/><feFuncG type="table" tableValues="${gTv}"/><feFuncB type="table" tableValues="${bTv}"/></feComponentTransfer></filter>`;
    }
    case 'curves': {
      const comp = buildCurveLut(adj.rgb);
      const rSrc = buildCurveLut(adj.red);
      const gSrc = buildCurveLut(adj.green);
      const bSrc = buildCurveLut(adj.blue);
      const rLut = new Uint8Array(256);
      const gLut = new Uint8Array(256);
      const bLut = new Uint8Array(256);
      for (let i = 0; i < 256; i++) {
        rLut[i] = comp[rSrc[i]];
        gLut[i] = comp[gSrc[i]];
        bLut[i] = comp[bSrc[i]];
      }
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table" tableValues="${lutToSvgTableValues(rLut)}"/><feFuncG type="table" tableValues="${lutToSvgTableValues(gLut)}"/><feFuncB type="table" tableValues="${lutToSvgTableValues(bLut)}"/></feComponentTransfer></filter>`;
    }
    case 'posterize': {
      const lut = buildPosterizeLut(adj);
      const tv = lutToSvgTableValues(lut, 65);
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="discrete" tableValues="${tv}"/><feFuncG type="discrete" tableValues="${tv}"/><feFuncB type="discrete" tableValues="${tv}"/></feComponentTransfer></filter>`;
    }
    case 'hue-saturation': {
      const hs = adj as HueSaturationData;
      const hueDeg = finiteNum(hs.colorize ? hs.colorizeHue : hs.ranges.master.hue, 0);
      const lightShift = Math.max(
        -1,
        Math.min(1, finiteNum(hs.colorize ? hs.colorizeLightness : hs.ranges.master.lightness, 0) / 100)
      );
      const slope = lightShift >= 0 ? 1 - lightShift : 1 + lightShift;
      const intercept = lightShift >= 0 ? lightShift : 0;

      if (hs.colorize) {
        const satNorm = Math.max(0, Math.min(1, finiteNum(hs.colorizeSaturation, 25) / 100));
        const [tr, tg, tb] = hslToRgb(hueDeg, satNorm, 0.5);
        const floodHex = `#${tr.toString(16).padStart(2, '0')}${tg.toString(16).padStart(2, '0')}${tb
          .toString(16)
          .padStart(2, '0')}`;
        return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0" result="gray"/><feFlood flood-color="${floodHex}" result="hueTint"/><feBlend in="hueTint" in2="gray" mode="color" result="colored"/><feComposite in="colored" in2="SourceAlpha" operator="in" result="masked"/><feComponentTransfer in="masked"><feFuncR type="linear" slope="${slope.toFixed(3)}" intercept="${intercept.toFixed(3)}"/><feFuncG type="linear" slope="${slope.toFixed(3)}" intercept="${intercept.toFixed(3)}"/><feFuncB type="linear" slope="${slope.toFixed(3)}" intercept="${intercept.toFixed(3)}"/></feComponentTransfer></filter>`;
      }

      const sat = Math.max(0, 1 + finiteNum(hs.ranges.master.saturation, 0) / 100);
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feColorMatrix type="hueRotate" values="${hueDeg}"/><feColorMatrix type="saturate" values="${sat.toFixed(3)}"/><feComponentTransfer><feFuncR type="linear" slope="${slope.toFixed(3)}" intercept="${intercept.toFixed(3)}"/><feFuncG type="linear" slope="${slope.toFixed(3)}" intercept="${intercept.toFixed(3)}"/><feFuncB type="linear" slope="${slope.toFixed(3)}" intercept="${intercept.toFixed(3)}"/></feComponentTransfer></filter>`;
    }
    case 'black-white': {
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/></filter>`;
    }
    case 'color-balance': {
      const rBias =
        ((adj.shadows.cyanRed + adj.midtones.cyanRed + adj.highlights.cyanRed) / 3) * (1 / 255);
      const gBias =
        ((adj.shadows.magentaGreen + adj.midtones.magentaGreen + adj.highlights.magentaGreen) / 3) *
        (1 / 255);
      const bBias =
        ((adj.shadows.yellowBlue + adj.midtones.yellowBlue + adj.highlights.yellowBlue) / 3) *
        (1 / 255);
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="linear" slope="1" intercept="${rBias.toFixed(4)}"/><feFuncG type="linear" slope="1" intercept="${gBias.toFixed(4)}"/><feFuncB type="linear" slope="1" intercept="${bBias.toFixed(4)}"/></feComponentTransfer></filter>`;
    }
    case 'photo-filter': {
      const d = Math.max(0, Math.min(1, finiteNum(adj.density, 50) / 100));
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feFlood flood-color="${safeColorAttr(adj.color, '#ec8a00')}" flood-opacity="${d.toFixed(3)}" result="tint"/><feBlend in="SourceGraphic" in2="tint" mode="multiply" result="tinted"/><feComposite in="tinted" in2="SourceAlpha" operator="in"/></filter>`;
    }
    case 'invert': {
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncR type="table" tableValues="1 0"/><feFuncG type="table" tableValues="1 0"/><feFuncB type="table" tableValues="1 0"/></feComponentTransfer></filter>`;
    }
    case 'threshold': {
      const t = Math.max(0, Math.min(1, finiteNum(adj.threshold, 128) / 255));
      const steps = 64;
      const discrete: string[] = [];
      for (let i = 0; i < steps; i++) {
        discrete.push(i / (steps - 1) >= t ? '1' : '0');
      }
      const tv = discrete.join(' ');
      return `<filter id="${filterId}" color-interpolation-filters="sRGB"><feColorMatrix type="saturate" values="0"/><feComponentTransfer><feFuncR type="discrete" tableValues="${tv}"/><feFuncG type="discrete" tableValues="${tv}"/><feFuncB type="discrete" tableValues="${tv}"/></feComponentTransfer></filter>`;
    }
    default:
      return null;
  }
}

function buildLayerStylesSvgFilter(
  filterId: string,
  rawStyles: LayerStylesConfig
): string | null {
  if (!hasActiveLayerStyles(rawStyles)) return null;
  const s = normalizeLayerStyles(rawStyles);
  const ops: string[] = [];
  const mergeBelow: string[] = [];
  const mergeAbove: string[] = [];

  if (s.dropShadow.enabled && s.dropShadow.opacity > 0) {
    const { dx, dy } = computeLayerStyleAngleOffset(s.dropShadow.angle, s.dropShadow.distance);
    const stdDev = Math.max(0, s.dropShadow.size * 0.45);
    const op = (s.dropShadow.opacity / 100).toFixed(3);
    const col = safeColorAttr(s.dropShadow.color, '#000000');
    ops.push(
      `<feMorphology in="SourceAlpha" operator="dilate" radius="${((s.dropShadow.spread / 100) * s.dropShadow.size * 0.5).toFixed(2)}" result="ds_spread"/>`,
      `<feGaussianBlur in="ds_spread" stdDeviation="${stdDev.toFixed(2)}" result="ds_blur"/>`,
      `<feOffset in="ds_blur" dx="${dx.toFixed(2)}" dy="${dy.toFixed(2)}" result="ds_off"/>`,
      `<feFlood flood-color="${col}" flood-opacity="${op}" result="ds_col"/>`,
      `<feComposite in="ds_col" in2="ds_off" operator="in" result="ds_out"/>`
    );
    mergeBelow.push(`<feMergeNode in="ds_out"/>`);
  }

  if (s.outerGlow.enabled && s.outerGlow.opacity > 0) {
    const stdDev = Math.max(0.2, s.outerGlow.size * 0.45);
    const op = (s.outerGlow.opacity / 100).toFixed(3);
    const col = safeColorAttr(s.outerGlow.color, '#90de4d');
    ops.push(
      `<feMorphology in="SourceAlpha" operator="dilate" radius="${((s.outerGlow.spread / 100) * s.outerGlow.size * 0.5).toFixed(2)}" result="og_spread"/>`,
      `<feGaussianBlur in="og_spread" stdDeviation="${stdDev.toFixed(2)}" result="og_blur"/>`,
      `<feFlood flood-color="${col}" flood-opacity="${op}" result="og_col"/>`,
      `<feComposite in="og_col" in2="og_blur" operator="in" result="og_out"/>`
    );
    mergeBelow.push(`<feMergeNode in="og_out"/>`);
  }

  if (s.stroke.enabled && s.stroke.opacity > 0 && s.stroke.size > 0) {
    const op = (s.stroke.opacity / 100).toFixed(3);
    const col = safeColorAttr(s.stroke.color, '#ffffff');
    if (s.stroke.position === 'outside') {
      ops.push(
        `<feMorphology in="SourceAlpha" operator="dilate" radius="${s.stroke.size.toFixed(2)}" result="st_dil"/>`,
        `<feComposite in="st_dil" in2="SourceAlpha" operator="out" result="st_ring"/>`,
        `<feFlood flood-color="${col}" flood-opacity="${op}" result="st_col"/>`,
        `<feComposite in="st_col" in2="st_ring" operator="in" result="st_out"/>`
      );
      mergeBelow.push(`<feMergeNode in="st_out"/>`);
    } else if (s.stroke.position === 'inside') {
      ops.push(
        `<feMorphology in="SourceAlpha" operator="erode" radius="${s.stroke.size.toFixed(2)}" result="st_ero"/>`,
        `<feComposite in="SourceAlpha" in2="st_ero" operator="out" result="st_ring"/>`,
        `<feFlood flood-color="${col}" flood-opacity="${op}" result="st_col"/>`,
        `<feComposite in="st_col" in2="st_ring" operator="in" result="st_out"/>`
      );
      mergeAbove.push(`<feMergeNode in="st_out"/>`);
    } else {
      const half = (s.stroke.size * 0.5).toFixed(2);
      ops.push(
        `<feMorphology in="SourceAlpha" operator="dilate" radius="${half}" result="st_dil"/>`,
        `<feMorphology in="SourceAlpha" operator="erode" radius="${half}" result="st_ero"/>`,
        `<feComposite in="st_dil" in2="st_ero" operator="out" result="st_ring"/>`,
        `<feFlood flood-color="${col}" flood-opacity="${op}" result="st_col"/>`,
        `<feComposite in="st_col" in2="st_ring" operator="in" result="st_out"/>`
      );
      mergeAbove.push(`<feMergeNode in="st_out"/>`);
    }
  }

  if (s.innerGlow.enabled && s.innerGlow.opacity > 0 && s.innerGlow.size > 0) {
    const op = (s.innerGlow.opacity / 100).toFixed(3);
    const col = safeColorAttr(s.innerGlow.color, '#ffffff');
    const stdDev = Math.max(0.2, s.innerGlow.size * 0.45);
    ops.push(
      `<feFlood flood-color="${col}" flood-opacity="${op}" result="ig_col"/>`,
      `<feComposite in="ig_col" in2="SourceAlpha" operator="out" result="ig_inv"/>`,
      `<feGaussianBlur in="ig_inv" stdDeviation="${stdDev.toFixed(2)}" result="ig_blur"/>`,
      `<feComposite in="ig_blur" in2="SourceAlpha" operator="in" result="ig_out"/>`
    );
    mergeAbove.push(`<feMergeNode in="ig_out"/>`);
  }

  if (ops.length === 0) return null;
  const mergeNodes = [...mergeBelow, `<feMergeNode in="SourceGraphic"/>`, ...mergeAbove].join('');
  return `<filter id="${filterId}" color-interpolation-filters="sRGB" x="-40%" y="-40%" width="180%" height="180%">${ops.join('')}<feMerge>${mergeNodes}</feMerge></filter>`;
}

function buildGradientDef(gradId: string, grad: GradientFillData): string {
  const stops = normalizeGradientStops(grad.stops, grad.reverse);
  const stopMarkup = stops
    .map(
      s =>
        `<stop offset="${s.position.toFixed(2)}%" stop-color="${safeColorAttr(s.color, '#000000')}" stop-opacity="${s.opacity.toFixed(3)}" />`
    )
    .join('');

  if (grad.gradientType === 'radial') {
    const rPct = Math.max(10, finiteNum(grad.scale, 100)) / 2;
    return `<radialGradient id="${gradId}" cx="50%" cy="50%" r="${rPct}%">${stopMarkup}</radialGradient>`;
  }

  const rad = ((finiteNum(grad.angle, 90) + 90) * Math.PI) / 180;
  const dx = Math.cos(rad) * 50;
  const dy = Math.sin(rad) * 50;
  const x1 = (50 - dx).toFixed(2);
  const y1 = (50 - dy).toFixed(2);
  const x2 = (50 + dx).toFixed(2);
  const y2 = (50 + dy).toFixed(2);
  return `<linearGradient id="${gradId}" x1="${x1}%" y1="${y1}%" x2="${x2}%" y2="${y2}%">${stopMarkup}</linearGradient>`;
}

export interface BuildDocumentSvgOptions {
  document: DocumentSettings;
  layers: Layer[];
  includeBackground: boolean;
  customFonts?: CustomFont[];
  resolveRasterHref?: (layer: Layer) => Promise<string | undefined>;
  resolveMaskHref?: (layer: Layer) => Promise<string | undefined>;
  resolveFilterMaskHref?: (layer: Layer) => Promise<string | undefined>;
}

/**
 * Serializes the Camaleon document into a sanitized SVG string preserving:
 * - Group / folder hierarchies (nested <g>)
 * - Layer transformations (x, y, width, height, rotation, scaleX, scaleY)
 * - Layer blend modes (mix-blend-mode) and opacity
 * - Non-destructive Layer Masks (<mask>)
 * - Fill and Pixel Adjustment Layers (<linearGradient>/<radialGradient>/<filter>)
 * - Raster layers, Vector/Shape/Text layers, sanitized svgDataUrl layers, and Smart Objects
 * - Embedded @font-face custom fonts with validated data URLs
 */
export async function buildDocumentSvg(options: BuildDocumentSvgOptions): Promise<string> {
  const {
    document,
    layers,
    includeBackground,
    customFonts,
    resolveRasterHref,
    resolveMaskHref,
    resolveFilterMaskHref,
  } = options;

  const docW = Math.max(1, Math.min(16384, Math.round(finiteNum(document.width, 1920))));
  const docH = Math.max(1, Math.min(16384, Math.round(finiteNum(document.height, 1080))));
  const docDpi = Math.max(1, Math.min(2400, Math.round(finiteNum(document.dpi, 72))));

  const defs: string[] = [];

  if (customFonts && customFonts.length > 0) {
    const safeFontRules = customFonts
      .filter(f => validateFontDataUrl(f.dataUrl))
      .map(f => {
        const safeName = sanitizeCssIdentifierOrString(f.name);
        const safeFormat = sanitizeCssIdentifierOrString(f.format) || 'truetype';
        const safeUrl = f.dataUrl.trim().replace(/\s+/g, '');
        if (!safeName) return '';
        return `@font-face { font-family: '${safeName}'; src: url('${safeUrl}') format('${safeFormat}'); font-weight: normal; font-style: normal; }`;
      })
      .filter(Boolean);

    if (safeFontRules.length > 0) {
      defs.push(`<style type="text/css"><![CDATA[\n${safeFontRules.join('\n')}\n]]></style>`);
    }
  }

  const ensureMaskDefForMask = async (
    maskPrefix: string,
    maskObj: LayerMask | undefined,
    layer: Layer,
    resolver?: (layer: Layer) => Promise<string | undefined>
  ): Promise<string | null> => {
    if (!maskObj || !maskObj.enabled) return null;
    const maskId = `${maskPrefix}_${sanitizeSvgId(layer.id)}`;
    const processedHref = resolver ? await resolver(layer) : maskObj.imageDataUrl || undefined;
    if (!processedHref || !validateRasterDataUrl(processedHref)) return null;

    if (resolver) {
      // Processed mask is already document-sized with feather/expand/smooth/density/transform applied
      defs.push(
        `<mask id="${maskId}" maskUnits="userSpaceOnUse" style="mask-type:luminance" x="0" y="0" width="${docW}" height="${docH}">\n` +
          `  <image href="${escapeXmlAttr(processedHref)}" x="0" y="0" width="${docW}" height="${docH}" preserveAspectRatio="none" />\n` +
          `</mask>`
      );
      return maskId;
    }

    const bgLum = (maskObj.backgroundValue ?? 255) === 0 ? '#000000' : '#ffffff';
    const mx = finiteNum(maskObj.x, 0);
    const my = finiteNum(maskObj.y, 0);
    const mw = Math.max(1, finiteNum(maskObj.width, docW));
    const mh = Math.max(1, finiteNum(maskObj.height, docH));
    const mrot = finiteNum(maskObj.rotation, 0);
    const mDensity = Math.max(0, Math.min(1, finiteNum(maskObj.density, 100) / 100));
    const mTransform = mrot ? ` transform="rotate(${mrot} ${mx + mw / 2} ${my + mh / 2})"` : '';
    let filterAttr = '';
    const feather = finiteNum(maskObj.feather, 0);
    if (feather > 0) {
      const fId = `${maskPrefix}_blur_${sanitizeSvgId(layer.id)}`;
      defs.push(
        `<filter id="${fId}"><feGaussianBlur stdDeviation="${(feather / 2).toFixed(2)}" /></filter>`
      );
      filterAttr = ` filter="url(#${fId})"`;
    }
    defs.push(
      `<mask id="${maskId}" maskUnits="userSpaceOnUse" style="mask-type:luminance" x="0" y="0" width="${docW}" height="${docH}">\n` +
        `  <rect x="0" y="0" width="${docW}" height="${docH}" fill="${bgLum}" />\n` +
        `  <g opacity="${mDensity}"${filterAttr}${mTransform}><image href="${escapeXmlAttr(processedHref)}" x="${mx}" y="${my}" width="${mw}" height="${mh}" preserveAspectRatio="none" /></g>\n` +
        `</mask>`
    );
    return maskId;
  };

  const ensureMaskDef = (layer: Layer) =>
    ensureMaskDefForMask('mask', layer.mask, layer, resolveMaskHref);

  const renderScope = async (parentId: string | null, depth = 0): Promise<string> => {
    if (depth > 32) return '';
    const scopeLayers = layers.filter(l => (l.parentId || null) === parentId);
    let acc = '';

    const renderLayerMarkup = async (
      layer: Layer,
      priorAcc: string,
      renderOpts?: { forceFullOpacityNoBlend?: boolean }
    ): Promise<{ markup: string; replaceAcc?: boolean }> => {
      const rawOpacity = Math.max(0, Math.min(1, finiteNum(layer.opacity, 1)));
      if (!layer.visible || rawOpacity <= 0) return { markup: '' };
      if (!includeBackground && isDocumentBackgroundFillLayer(layer)) return { markup: '' };

      const layerOpacity = renderOpts?.forceFullOpacityNoBlend ? 1 : rawOpacity;
      const safeBlend =
        !renderOpts?.forceFullOpacityNoBlend && layer.blendMode && ALLOWED_BLEND_MODES.has(layer.blendMode)
          ? layer.blendMode
          : 'normal';
      const blendAttr =
        safeBlend !== 'normal' ? ` style="mix-blend-mode:${safeBlend}"` : '';
      const maskId = await ensureMaskDef(layer);
      const maskAttr = maskId ? ` mask="url(#${maskId})"` : '';
      const safeId = sanitizeSvgId(layer.id);

      const attachFxAttr = () => {
        if (!hasActiveLayerStyles(layer.layerStyles)) return '';
        const fxId = `fx_${safeId}`;
        const fxMarkup = buildLayerStylesSvgFilter(fxId, layer.layerStyles!);
        if (!fxMarkup) return '';
        defs.push(fxMarkup);
        return ` filter="url(#${fxId})"`;
      };

      if (layer.type === 'group') {
        const inner = await renderScope(layer.id, depth + 1);
        if (!inner.trim()) return { markup: '' };
        const groupTransform = buildLayerTransformAttr(layer, docW, docH, true);
        const contentWrapped = maskAttr ? `<g${maskAttr}>${inner}</g>` : inner;
        const fxAttr = attachFxAttr();
        return {
          markup: `<g id="group_${safeId}" data-name="${escapeXmlAttr(layer.name)}" opacity="${layerOpacity}"${blendAttr}${groupTransform}${fxAttr}>\n${contentWrapped}\n</g>\n`,
        };
      }

      if (layer.type === 'adjustment' && layer.adjustmentData) {
        const adj = layer.adjustmentData;
        if (adj.type === 'color-fill') {
          const rect = `<rect x="0" y="0" width="${docW}" height="${docH}" fill="${safeColorAttr(adj.color, '#ffffff')}" />`;
          const inner = maskAttr ? `<g${maskAttr}>${rect}</g>` : rect;
          return {
            markup: `<g id="layer_adj_${safeId}" data-name="${escapeXmlAttr(layer.name)}" opacity="${layerOpacity}"${blendAttr}>${inner}</g>\n`,
          };
        }
        if (adj.type === 'gradient-fill') {
          const gradId = `grad_${safeId}`;
          defs.push(buildGradientDef(gradId, adj));
          const rect = `<rect x="0" y="0" width="${docW}" height="${docH}" fill="url(#${gradId})" />`;
          const inner = maskAttr ? `<g${maskAttr}>${rect}</g>` : rect;
          return {
            markup: `<g id="layer_adj_${safeId}" data-name="${escapeXmlAttr(layer.name)}" opacity="${layerOpacity}"${blendAttr}>${inner}</g>\n`,
          };
        }

        const filterId = `adj_filter_${safeId}`;
        const filterMarkup = buildAdjustmentSvgFilter(filterId, adj);
        if (filterMarkup && priorAcc.trim()) {
          defs.push(filterMarkup);
          if (layerOpacity >= 0.999 && !maskAttr && !blendAttr) {
            return {
              replaceAcc: true,
              markup: `<g id="layer_adj_${safeId}" data-name="${escapeXmlAttr(layer.name)}" filter="url(#${filterId})">\n${priorAcc}</g>\n`,
            };
          } else {
            const srcGroupId = `adj_src_${safeId}`;
            defs.push(`<g id="${srcGroupId}">\n${priorAcc}</g>`);
            return {
              replaceAcc: true,
              markup:
                `<use href="#${srcGroupId}" />\n` +
                `<g id="layer_adj_${safeId}" data-name="${escapeXmlAttr(layer.name)}" opacity="${layerOpacity}"${blendAttr}${maskAttr}>\n` +
                `  <use href="#${srcGroupId}" filter="url(#${filterId})" />\n` +
                `</g>\n`,
            };
          }
        }
        return { markup: '' };
      }

      const lx = finiteNum(layer.x, 0);
      const ly = finiteNum(layer.y, 0);
      const lw = Math.max(1, finiteNum(layer.width, docW));
      const lh = Math.max(1, finiteNum(layer.height, docH));

      const effObjects: VectorObject[] | undefined =
        layer.objects && layer.objects.length > 0
          ? layer.objects
          : layer.type === 'smart_object'
          ? layer.smartObjectData?.originalObjects
          : undefined;

      const rawEffSvgUrl =
        layer.svgDataUrl ||
        (layer.type === 'smart_object' ? layer.smartObjectData?.originalSvgDataUrl : undefined);

      let safeEffSvgUrl: string | undefined;
      if (rawEffSvgUrl) {
        try {
          safeEffSvgUrl = sanitizeSvgDataUrl(rawEffSvgUrl);
        } catch {
          safeEffSvgUrl = undefined;
        }
      }

      let layerContent = '';
      const effGradData =
        layer.type === 'gradient'
          ? layer.gradientData
          : layer.type === 'smart_object' && layer.smartObjectData?.originalType === 'gradient'
          ? layer.gradientData ?? layer.smartObjectData.originalGradientData
          : undefined;

      if (effGradData) {
        let renderedViaCanvas = false;
        if (typeof globalThis !== 'undefined' && typeof globalThis.document !== 'undefined') {
          const maxDim = 2048;
          const scale = Math.min(1, maxDim / Math.max(docW, docH));
          const rw = Math.max(1, Math.round(docW * scale));
          const rh = Math.max(1, Math.round(docH * scale));
          const gCanvas = globalThis.document.createElement('canvas');
          gCanvas.width = rw;
          gCanvas.height = rh;
          const gCtx = gCanvas.getContext('2d');
          if (gCtx) {
            const buf = new Uint8ClampedArray(rw * rh * 4);
            renderGradientBandToRgba(buf, rw, 0, rh, effGradData, {
              scaleX: docW / rw,
              scaleY: docH / rh,
            });
            gCtx.putImageData(new ImageData(buf, rw, rh), 0, 0);
            const dataUrl = gCanvas.toDataURL('image/png');
            if (validateRasterDataUrl(dataUrl)) {
              layerContent = `<image href="${escapeXmlAttr(dataUrl)}" x="0" y="0" width="${docW}" height="${docH}" preserveAspectRatio="none" />`;
              renderedViaCanvas = true;
            }
          }
        }
        if (!renderedViaCanvas) {
          const gradDefId = `grad_layer_${safeId}`;
          const stops = [...(effGradData.reverse ? [...effGradData.colorStops].reverse() : effGradData.colorStops)].sort(
            (a, b) => a.position - b.position
          );
          const stopXml = stops
            .map(
              s =>
                `<stop offset="${Math.max(0, Math.min(100, finiteNum(s.position, 0)))}%" stop-color="${safeColorAttr(s.color, '#000000')}" />`
            )
            .join('');
          if (effGradData.shape === 'radial') {
            const rPx = Math.max(
              1,
              Math.hypot(effGradData.endX - effGradData.centerX, effGradData.endY - effGradData.centerY) *
                (effGradData.scale / 100)
            );
            defs.push(
              `<radialGradient id="${gradDefId}" gradientUnits="userSpaceOnUse" cx="${effGradData.centerX}" cy="${effGradData.centerY}" r="${rPx}">${stopXml}</radialGradient>`
            );
          } else {
            defs.push(
              `<linearGradient id="${gradDefId}" gradientUnits="userSpaceOnUse" x1="${effGradData.centerX}" y1="${effGradData.centerY}" x2="${effGradData.endX}" y2="${effGradData.endY}">${stopXml}</linearGradient>`
            );
          }
          layerContent = `<rect x="0" y="0" width="${docW}" height="${docH}" fill="url(#${gradDefId})" />`;
        }
      } else if (isRasterBackedLayer(layer)) {
        const href = resolveRasterHref
          ? await resolveRasterHref(layer)
          : layer.imageDataUrl ||
            (layer.type === 'smart_object'
              ? layer.smartObjectData?.originalImageDataUrl
              : undefined);
        if (href && validateRasterDataUrl(href)) {
          const rasterTransform = buildLayerTransformAttr(layer, docW, docH, false);
          layerContent = `<image href="${escapeXmlAttr(href)}" x="${lx}" y="${ly}" width="${lw}" height="${lh}" preserveAspectRatio="none"${rasterTransform} />`;
        }
      } else if (effObjects && effObjects.length > 0) {
        const vecBody = effObjects
          .map(obj => vectorObjectToSvgString(obj))
          .filter(Boolean)
          .map(s => `  ${s}`)
          .join('\n');
        if (vecBody) {
          const vecTransform = buildLayerTransformAttr(layer, docW, docH, true);
          layerContent = vecTransform ? `<g${vecTransform}>\n${vecBody}\n</g>` : vecBody;
        }
      } else if (safeEffSvgUrl) {
        const svgTransform = buildLayerTransformAttr(layer, docW, docH, false);
        layerContent = `<image href="${escapeXmlAttr(safeEffSvgUrl)}" x="${lx}" y="${ly}" width="${lw}" height="${lh}" preserveAspectRatio="none"${svgTransform} />`;
      } else if (
        layer.type === 'smart_object' &&
        layer.smartObjectData?.originalImageDataUrl &&
        validateRasterDataUrl(layer.smartObjectData.originalImageDataUrl)
      ) {
        const rasterTransform = buildLayerTransformAttr(layer, docW, docH, false);
        layerContent = `<image href="${escapeXmlAttr(layer.smartObjectData.originalImageDataUrl)}" x="${lx}" y="${ly}" width="${lw}" height="${lh}" preserveAspectRatio="none"${rasterTransform} />`;
      }

      if (!layerContent) return { markup: '' };

      if (hasActiveSmartFilters(layer)) {
        const activeFilters = (layer.smartFilters || []).filter(
          f => f.enabled && finiteNum(f.opacity, 1) > 0
        );
        if (activeFilters.length > 0) {
          const baseDefId = `sf_base_${safeId}`;
          defs.push(`<g id="${baseDefId}">\n${layerContent}\n</g>`);
          let currentRef = baseDefId;

          for (let i = 0; i < activeFilters.length; i++) {
            const f = activeFilters[i];
            if (!isPixelAdjustmentType(f.data.type)) continue;
            const fltId = `sf_flt_${safeId}_${i}`;
            const fltMarkup = buildAdjustmentSvgFilter(fltId, f.data as AdjustmentLayerData);
            if (!fltMarkup) continue;
            defs.push(fltMarkup);

            const fOp = Math.max(0, Math.min(1, finiteNum(f.opacity, 1)));
            const fBlend =
              f.blendMode && ALLOWED_BLEND_MODES.has(f.blendMode) ? f.blendMode : 'normal';
            const stepDefId = `sf_step_${safeId}_${i}`;

            if (fOp >= 0.999 && fBlend === 'normal') {
              defs.push(
                `<g id="${stepDefId}" filter="url(#${fltId})"><use href="#${currentRef}" /></g>`
              );
            } else {
              const bStyle = fBlend !== 'normal' ? ` style="mix-blend-mode:${fBlend}"` : '';
              defs.push(
                `<g id="${stepDefId}" style="isolation:isolate">\n` +
                  `  <use href="#${currentRef}" />\n` +
                  `  <g opacity="${fOp}"${bStyle}><use href="#${currentRef}" filter="url(#${fltId})" /></g>\n` +
                  `</g>`
              );
            }
            currentRef = stepDefId;
          }

          const fMaskId = await ensureMaskDefForMask(
            'fmask',
            layer.smartFiltersMask,
            layer,
            resolveFilterMaskHref
          );
          if (fMaskId) {
            layerContent =
              `<use href="#${baseDefId}" />\n` +
              `<g mask="url(#${fMaskId})"><use href="#${currentRef}" /></g>`;
          } else {
            layerContent = `<use href="#${currentRef}" />`;
          }
        }
      }

      const inner = maskAttr ? `<g${maskAttr}>\n${layerContent}\n</g>` : layerContent;
      const fxAttr = attachFxAttr();
      return {
        markup: `<g id="layer_${safeId}" data-name="${escapeXmlAttr(layer.name)}" opacity="${layerOpacity}"${blendAttr}${fxAttr}>\n${inner}\n</g>\n`,
      };
    };

    let idx = 0;
    while (idx < scopeLayers.length) {
      const base = scopeLayers[idx];
      let runEnd = idx;
      while (runEnd + 1 < scopeLayers.length && scopeLayers[runEnd + 1].clippingMask) {
        runEnd++;
      }

      const baseOpacity = Math.max(0, Math.min(1, finiteNum(base.opacity, 1)));
      if (!base.visible || baseOpacity <= 0) {
        idx = runEnd + 1;
        continue;
      }

      const clippedDeps: Layer[] = [];
      for (let k = idx + 1; k <= runEnd; k++) {
        const dep = scopeLayers[k];
        if (dep.visible && finiteNum(dep.opacity, 1) > 0) clippedDeps.push(dep);
      }

      if (clippedDeps.length > 0 && base.type !== 'adjustment') {
        const baseRes = await renderLayerMarkup(base, '', { forceFullOpacityNoBlend: true });
        if (baseRes.markup) {
          const safeBaseId = sanitizeSvgId(base.id);
          const clipSrcId = `clip_src_${safeBaseId}`;
          const clipMaskId = `clip_${safeBaseId}`;
          const baseSafeBlend =
            base.blendMode && ALLOWED_BLEND_MODES.has(base.blendMode) ? base.blendMode : 'normal';
          const baseBlendAttr =
            baseSafeBlend !== 'normal' ? ` mix-blend-mode:${baseSafeBlend};` : '';
          defs.push(`<g id="${clipSrcId}">\n${baseRes.markup}\n</g>`);
          defs.push(
            `<mask id="${clipMaskId}" style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="${docW}" height="${docH}">\n` +
              `  <use href="#${clipSrcId}" />\n` +
              `</mask>`
          );
          let stackInner = `<use href="#${clipSrcId}" />\n`;
          for (const dep of clippedDeps) {
            const dRes = await renderLayerMarkup(dep, stackInner);
            if (dRes.replaceAcc) stackInner = dRes.markup;
            else stackInner += dRes.markup;
          }
          acc +=
            `<g id="clip_stack_${safeBaseId}" opacity="${baseOpacity}" style="isolation:isolate;${baseBlendAttr}">\n` +
            `  <g mask="url(#${clipMaskId})">\n${stackInner}  </g>\n` +
            `</g>\n`;
        }
        idx = runEnd + 1;
        continue;
      }

      const res = await renderLayerMarkup(base, acc);
      if (res.replaceAcc) {
        acc = res.markup;
      } else {
        acc += res.markup;
      }
      idx = runEnd + 1;
    }

    return acc;
  };

  const svgBody = await renderScope(null);

  const bgRect =
    includeBackground && document.backgroundColor && document.backgroundColor !== 'transparent'
      ? `  <rect id="document-background" width="${docW}" height="${docH}" fill="${safeColorAttr(document.backgroundColor, '#ffffff')}" />\n`
      : '';

  const defsBlock = defs.length > 0 ? `  <defs>\n    ${defs.join('\n    ')}\n  </defs>\n` : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${docW} ${docH}" width="${docW}" height="${docH}" data-dpi="${docDpi}">
  <!-- Creado con Camaleon Editor Gráfico Profesional (${docDpi} DPI) -->
${defsBlock}${bgRect}${svgBody}</svg>`;
}
