import type { VectorObject } from '../types/editor';

export const SVG_SECURITY_LIMITS = {
  maxSvgBytes: 15 * 1024 * 1024, // 15 MB
  maxElementCount: 15000,
  maxNestingDepth: 64,
  maxPathLength: 2_000_000,
  maxViewBoxDimension: 16384,
} as const;

export interface SvgSanitizeOptions {
  maxSvgBytes?: number;
  maxElementCount?: number;
  maxNestingDepth?: number;
}

export interface SvgSanitizeResult {
  sanitizedSvg: string;
  sanitizedDataUrl: string;
  strippedCount: number;
  warnings: string[];
}

export interface ImportedSvgResult {
  sanitizedSvg: string;
  sanitizedSvgDataUrl: string;
  width: number;
  height: number;
  vectorObjects: VectorObject[];
  hasComplexFeatures: boolean;
  useSvgDataUrlLayer: boolean;
  strippedCount: number;
  warnings: string[];
}

interface SvgAstNode {
  tag: string;
  lowerTag: string;
  attrs: Array<{ name: string; value: string }>;
  children: Array<SvgAstNode | { text: string }>;
  selfClosing: boolean;
}

const BLOCKED_TAGS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'audio',
  'video',
  'source',
  'track',
  'canvas',
  'link',
  'meta',
  'base',
  'form',
  'input',
  'button',
  'textarea',
  'select',
  'option',
  'animate',
  'animatemotion',
  'animatetransform',
  'set',
  'handler',
  'listener',
  'discard',
  'tbreak',
  'div',
  'span',
  'p',
  'body',
  'html',
  'head',
  'img',
]);

const ALLOWED_TAGS_CANONICAL: Record<string, string> = {
  svg: 'svg',
  g: 'g',
  defs: 'defs',
  symbol: 'symbol',
  use: 'use',
  title: 'title',
  desc: 'desc',
  style: 'style',
  lineargradient: 'linearGradient',
  radialgradient: 'radialGradient',
  stop: 'stop',
  clippath: 'clipPath',
  mask: 'mask',
  pattern: 'pattern',
  marker: 'marker',
  filter: 'filter',
  feblend: 'feBlend',
  fecolormatrix: 'feColorMatrix',
  fecomponenttransfer: 'feComponentTransfer',
  fecomposite: 'feComposite',
  feconvolvematrix: 'feConvolveMatrix',
  fediffuselighting: 'feDiffuseLighting',
  fedisplacementmap: 'feDisplacementMap',
  fedistantlight: 'feDistantLight',
  fedropshadow: 'feDropShadow',
  feflood: 'feFlood',
  fefunca: 'feFuncA',
  fefuncb: 'feFuncB',
  fefuncg: 'feFuncG',
  fefuncr: 'feFuncR',
  fegaussianblur: 'feGaussianBlur',
  feimage: 'feImage',
  femerge: 'feMerge',
  femergenode: 'feMergeNode',
  femorphology: 'feMorphology',
  feoffset: 'feOffset',
  fepointlight: 'fePointLight',
  fespecularlighting: 'feSpecularLighting',
  fespotlight: 'feSpotLight',
  fetile: 'feTile',
  feturbulence: 'feTurbulence',
  path: 'path',
  rect: 'rect',
  circle: 'circle',
  ellipse: 'ellipse',
  polygon: 'polygon',
  polyline: 'polyline',
  line: 'line',
  text: 'text',
  tspan: 'tspan',
  textpath: 'textPath',
  image: 'image',
};

const ALLOWED_ATTRS = new Set([
  'xmlns',
  'xmlns:xlink',
  'version',
  'id',
  'class',
  'style',
  'viewbox',
  'preserveaspectratio',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'dx',
  'dy',
  'rotate',
  'textlength',
  'lengthadjust',
  'transform',
  'gradientunits',
  'gradienttransform',
  'spreadmethod',
  'fx',
  'fy',
  'fr',
  'offset',
  'stop-color',
  'stop-opacity',
  'clippathunits',
  'maskunits',
  'maskcontentunits',
  'mask-type',
  'patternunits',
  'patterncontentunits',
  'patterntransform',
  'filterunits',
  'primitiveunits',
  'color-interpolation-filters',
  'in',
  'in2',
  'result',
  'mode',
  'type',
  'values',
  'stddeviation',
  'operator',
  'k1',
  'k2',
  'k3',
  'k4',
  'tablevalues',
  'slope',
  'intercept',
  'amplitude',
  'exponent',
  'flood-color',
  'flood-opacity',
  'radius',
  'scale',
  'basefrequency',
  'numoctaves',
  'seed',
  'stitchtiles',
  'azimuth',
  'elevation',
  'surfacescale',
  'specularconstant',
  'specularexponent',
  'diffuseconstant',
  'lighting-color',
  'kernelmatrix',
  'order',
  'divisor',
  'bias',
  'targetx',
  'targety',
  'edgemode',
  'preservealpha',
  'xchannelselector',
  'ychannelselector',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'opacity',
  'color',
  'display',
  'visibility',
  'overflow',
  'clip-path',
  'clip-rule',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end',
  'markerwidth',
  'markerheight',
  'refx',
  'refy',
  'orient',
  'markerunits',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-stretch',
  'letter-spacing',
  'word-spacing',
  'text-anchor',
  'dominant-baseline',
  'alignment-baseline',
  'text-decoration',
  'mix-blend-mode',
  'isolation',
  'xml:space',
  'href',
  'xlink:href',
  'data-name',
  'data-dpi',
  'aria-label',
  'role',
]);

const ALLOWED_CSS_PROPS = new Set([
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'opacity',
  'stop-color',
  'stop-opacity',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'letter-spacing',
  'word-spacing',
  'text-anchor',
  'dominant-baseline',
  'mix-blend-mode',
  'isolation',
  'display',
  'visibility',
  'clip-rule',
  'clip-path',
  'mask',
  'filter',
  'mask-type',
  'color',
  'enable-background',
]);

const SAFE_FRAGMENT_ID_RE = /^#[A-Za-z_][A-Za-z0-9_.:-]*$/;
const SAFE_RASTER_DATA_URL_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_FONT_DATA_URL_RE =
  /^data:(?:font\/(?:ttf|otf|woff|woff2)|application\/(?:x-font-ttf|x-font-truetype|x-font-opentype|font-woff|font-woff2|vnd\.ms-fontobject)|binary\/octet-stream);base64,[A-Za-z0-9+/=]+$/i;

export function validateRasterDataUrl(dataUrl: string): boolean {
  if (typeof dataUrl !== 'string') return false;
  const trimmed = dataUrl.trim().replace(/\s+/g, '');
  return SAFE_RASTER_DATA_URL_RE.test(trimmed);
}

export function validateFontDataUrl(dataUrl: string): boolean {
  if (typeof dataUrl !== 'string') return false;
  const trimmed = dataUrl.trim().replace(/\s+/g, '');
  return SAFE_FONT_DATA_URL_RE.test(trimmed);
}

export function escapeXmlAttr(value: string): string {
  return String(value).replace(/[<>&'"]/g, c => {
    switch (c) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case "'":
        return '&apos;';
      case '"':
        return '&quot;';
      default:
        return c;
    }
  });
}

export function sanitizeCssIdentifierOrString(value: string): string {
  return String(value)
    .replace(/\]\]>/g, '')
    .replace(/[\r\n\0\\'"<>{};]/g, '')
    .trim();
}

function decodeXmlEntities(raw: string): string {
  return raw.replace(/&(lt|gt|amp|apos|quot|#\d+|#x[0-9a-fA-F]+);/g, (full, ent: string) => {
    switch (ent) {
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'amp':
        return '&';
      case 'apos':
        return "'";
      case 'quot':
        return '"';
      default: {
        const cp = ent.startsWith('#x')
          ? parseInt(ent.slice(2), 16)
          : parseInt(ent.slice(1), 10);
        if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff) return '';
        try {
          return String.fromCodePoint(cp);
        } catch {
          return '';
        }
      }
    }
  });
}

function escapeXmlText(raw: string): string {
  return raw.replace(/[<>&]/g, c => {
    if (c === '<') return '&lt;';
    if (c === '>') return '&gt;';
    return '&amp;';
  });
}

function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).byteLength;
  }
  return str.length * 2;
}

function stripControlChars(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code >= 0x20 && code !== 0x7f) {
      out += str[i];
    }
  }
  return out;
}

function containsDangerousCssValue(val: string): boolean {
  const normalized = stripControlChars(val.replace(/\/\*[\s\S]*?\*\//g, '')).toLowerCase();
  if (
    normalized.includes('javascript:') ||
    normalized.includes('vbscript:') ||
    normalized.includes('expression(') ||
    normalized.includes('-moz-binding') ||
    normalized.includes('behavior:') ||
    normalized.includes('@import') ||
    normalized.includes(']]>') ||
    normalized.includes('data:text/html')
  ) {
    return true;
  }
  // Check any url(...) inside CSS value: ONLY local fragment url(#id) is permitted
  const urlMatches = normalized.matchAll(/url\s*\(\s*(['"]?)([^)]*?)\1\s*\)/gi);
  for (const m of urlMatches) {
    const target = (m[2] || '').trim();
    if (!SAFE_FRAGMENT_ID_RE.test(target)) {
      return true;
    }
  }
  return false;
}

function sanitizeCssDeclarations(rawStyle: string): string {
  const cleaned = rawStyle.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\]\]>/g, '');
  const parts = cleaned.split(';');
  const safeParts: string[] = [];

  for (const part of parts) {
    const colonIdx = part.indexOf(':');
    if (colonIdx === -1) continue;
    const prop = part.slice(0, colonIdx).trim().toLowerCase();
    const val = part.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;
    if (!ALLOWED_CSS_PROPS.has(prop)) continue;
    if (containsDangerousCssValue(val)) continue;
    safeParts.push(`${prop}:${val}`);
  }

  return safeParts.join(';');
}

function sanitizeCssBlock(rawCss: string): { css: string; stripped: boolean } {
  let stripped = false;
  const withoutComments = rawCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\]\]>/g, '');
  if (/(@import|@charset|@namespace|@font-face|expression\s*\(|javascript:|vbscript:|-moz-binding)/i.test(withoutComments)) {
    stripped = true;
  }

  // Strip @rules entirely from untrusted SVG <style>
  const noAtRules = withoutComments.replace(/@[a-z-]+\b[^;{]*(?:\{[^}]*\}|;)/gi, '');

  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  const safeRules: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = ruleRe.exec(noAtRules)) !== null) {
    const rawSelector = match[1].trim();
    const rawBody = match[2].trim();
    if (!rawSelector || rawSelector.startsWith('@')) {
      stripped = true;
      continue;
    }
    // Strict selector characters allowlist (tags, classes, ids, combinators)
    if (!/^[A-Za-z0-9_.\-#\s,>+~:*()]+$/.test(rawSelector)) {
      stripped = true;
      continue;
    }
    const safeDecls = sanitizeCssDeclarations(rawBody);
    if (safeDecls) {
      if (safeDecls.length < rawBody.replace(/\s+/g, '').length * 0.5) {
        stripped = true;
      }
      safeRules.push(`${rawSelector} { ${safeDecls} }`);
    } else if (rawBody) {
      stripped = true;
    }
  }

  return { css: safeRules.join('\n'), stripped };
}

function isSafeSvgHref(value: string, lowerTag: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (SAFE_FRAGMENT_ID_RE.test(trimmed)) return true;
  if (lowerTag === 'image' || lowerTag === 'feimage') {
    return validateRasterDataUrl(trimmed);
  }
  return false;
}

function parseAttributes(attrSource: string): Array<{ name: string; value: string }> {
  const attrs: Array<{ name: string; value: string }> = [];
  const re = /([A-Za-z_:][A-Za-z0-9_.:-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attrSource)) !== null) {
    const name = match[1];
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.push({ name, value: decodeXmlEntities(rawVal) });
  }
  return attrs;
}

function parseSvgAst(
  rawSvg: string,
  limits: { maxSvgBytes: number; maxElementCount: number; maxNestingDepth: number }
): { root: SvgAstNode; hadDoctypeOrEntity: boolean } {
  if (typeof rawSvg !== 'string' || !rawSvg.trim()) {
    throw new Error('El archivo no contiene un documento SVG válido.');
  }
  if (utf8ByteLength(rawSvg) > limits.maxSvgBytes) {
    throw new Error('El archivo SVG supera el tamaño máximo permitido.');
  }

  if (/<!ENTITY\b/i.test(rawSvg)) {
    throw new Error('El SVG contiene declaraciones de entidad no permitidas.');
  }

  const hadDoctypeOrEntity = /<!DOCTYPE\b/i.test(rawSvg);

  // Strip XML declarations, DOCTYPE, and XML comments cleanly
  const cleaned = rawSvg
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?(?:\[[\s\S]*?\]\s*)?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const stack: SvgAstNode[] = [];
  let root: SvgAstNode | null = null;
  let elementCount = 0;

  let i = 0;
  const len = cleaned.length;

  while (i < len) {
    // Handle <![CDATA[...]]> explicitly inside style/text
    if (cleaned.startsWith('<![CDATA[', i)) {
      const endIdx = cleaned.indexOf(']]>', i + 9);
      if (endIdx === -1) {
        throw new Error('Bloque CDATA sin cerrar en el documento SVG.');
      }
      const cdataText = cleaned.slice(i + 9, endIdx);
      if (stack.length > 0 && cdataText) {
        stack[stack.length - 1].children.push({ text: cdataText });
      }
      i = endIdx + 3;
      continue;
    }

    const lt = cleaned.indexOf('<', i);
    if (lt === -1) {
      const trailing = cleaned.slice(i);
      if (stack.length > 0 && trailing.trim()) {
        stack[stack.length - 1].children.push({ text: decodeXmlEntities(trailing) });
      }
      break;
    }

    if (lt > i) {
      const txt = cleaned.slice(i, lt);
      if (stack.length > 0 && txt) {
        stack[stack.length - 1].children.push({ text: decodeXmlEntities(txt) });
      }
    }

    // Ignore stray <?...?> or <!...>
    if (cleaned[lt + 1] === '?' || cleaned[lt + 1] === '!') {
      const gt = cleaned.indexOf('>', lt + 2);
      if (gt === -1) break;
      i = gt + 1;
      continue;
    }

    // Closing tag </tag>
    if (cleaned[lt + 1] === '/') {
      const gt = cleaned.indexOf('>', lt + 2);
      if (gt === -1) break;
      const closeName = cleaned.slice(lt + 2, gt).trim().toLowerCase();
      while (stack.length > 0) {
        const popped = stack.pop()!;
        if (popped.lowerTag === closeName) break;
      }
      i = gt + 1;
      continue;
    }

    // Opening or self-closing tag — scan respecting quotes
    let pos = lt + 1;
    let quote: '"' | "'" | null = null;
    let tagEnd = -1;
    while (pos < len) {
      const ch = cleaned[pos];
      if (quote) {
        if (ch === quote) quote = null;
      } else {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '>') {
          tagEnd = pos;
          break;
        }
      }
      pos++;
    }
    if (tagEnd === -1) {
      throw new Error('Etiqueta XML malformada en el documento SVG.');
    }

    let tagContent = cleaned.slice(lt + 1, tagEnd).trim();
    const selfClosing = tagContent.endsWith('/');
    if (selfClosing) {
      tagContent = tagContent.slice(0, -1).trim();
    }

    const spaceIdx = tagContent.search(/[\s\r\n\t]/);
    const rawTagName = spaceIdx === -1 ? tagContent : tagContent.slice(0, spaceIdx);
    const attrStr = spaceIdx === -1 ? '' : tagContent.slice(spaceIdx + 1);
    const lowerTag = rawTagName.toLowerCase();

    if (!/^[a-z_:][a-z0-9_.:-]*$/i.test(rawTagName)) {
      i = tagEnd + 1;
      continue;
    }

    elementCount++;
    if (elementCount > limits.maxElementCount) {
      throw new Error('El SVG excede el límite máximo de elementos permitidos.');
    }

    const nextDepth = stack.length + 1;
    if (nextDepth > limits.maxNestingDepth) {
      throw new Error('El SVG excede la profundidad máxima de anidamiento permitida.');
    }

    const node: SvgAstNode = {
      tag: rawTagName,
      lowerTag,
      attrs: parseAttributes(attrStr),
      children: [],
      selfClosing,
    };

    if (!root) {
      if (lowerTag === 'svg') {
        root = node;
      } else {
        // Skip leading non-svg wrapper if any, or wait for <svg>
        if (!selfClosing) stack.push(node);
        i = tagEnd + 1;
        continue;
      }
    } else if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    }

    if (!selfClosing) {
      stack.push(node);
    }

    i = tagEnd + 1;
  }

  if (!root) {
    throw new Error('El archivo no contiene un documento SVG válido.');
  }

  return { root, hadDoctypeOrEntity };
}

function sanitizeAstNode(
  node: SvgAstNode,
  warnings: string[],
  counters: { stripped: number }
): SvgAstNode | SvgAstNode[] | null {
  const lower = node.lowerTag;

  if (BLOCKED_TAGS.has(lower)) {
    counters.stripped++;
    warnings.push(`Elemento bloqueado removido: <${node.tag}>`);
    return null;
  }

  // Unwrap <a> links cleanly while sanitizing their visual shapes
  if (lower === 'a') {
    counters.stripped++;
    warnings.push('Enlace <a> neutralizado manteniendo gráficos internos');
    const unwrapped: SvgAstNode[] = [];
    for (const child of node.children) {
      if ('text' in child) continue;
      const res = sanitizeAstNode(child, warnings, counters);
      if (Array.isArray(res)) unwrapped.push(...res);
      else if (res) unwrapped.push(res);
    }
    return unwrapped;
  }

  const canonicalTag = ALLOWED_TAGS_CANONICAL[lower];
  if (!canonicalTag) {
    counters.stripped++;
    warnings.push(`Elemento no estándar removido: <${node.tag}>`);
    return null;
  }

  const safeAttrs: Array<{ name: string; value: string }> = [];
  for (const attr of node.attrs) {
    const lowerAttr = attr.name.toLowerCase();

    // Strip all event handlers (on*)
    if (lowerAttr.startsWith('on') || lowerAttr.includes(':on')) {
      counters.stripped++;
      warnings.push(`Atributo de evento removido: ${attr.name}`);
      continue;
    }

    // Block foreign HTML namespace rebinding
    if (lowerAttr === 'xmlns' && attr.value.trim() !== 'http://www.w3.org/2000/svg') {
      counters.stripped++;
      continue;
    }
    if (
      lowerAttr === 'xmlns:xlink' &&
      attr.value.trim() !== 'http://www.w3.org/1999/xlink'
    ) {
      counters.stripped++;
      continue;
    }

    if (!ALLOWED_ATTRS.has(lowerAttr)) {
      counters.stripped++;
      continue;
    }

    if (lowerAttr === 'd' && attr.value.length > SVG_SECURITY_LIMITS.maxPathLength) {
      counters.stripped++;
      warnings.push('Trazado SVG excesivamente largo omitido');
      return null;
    }

    if (lowerAttr === 'href' || lowerAttr === 'xlink:href') {
      if (!isSafeSvgHref(attr.value, lower)) {
        counters.stripped++;
        warnings.push(`Referencia externa o insegura bloqueada en ${attr.name}`);
        continue;
      }
      safeAttrs.push({ name: attr.name, value: attr.value.trim() });
      continue;
    }

    if (lowerAttr === 'style') {
      const safeStyle = sanitizeCssDeclarations(attr.value);
      if (!safeStyle && attr.value.trim()) {
        counters.stripped++;
      }
      if (safeStyle) {
        safeAttrs.push({ name: 'style', value: safeStyle });
      }
      continue;
    }

    if (
      lowerAttr === 'fill' ||
      lowerAttr === 'stroke' ||
      lowerAttr === 'clip-path' ||
      lowerAttr === 'mask' ||
      lowerAttr === 'filter' ||
      lowerAttr === 'marker-start' ||
      lowerAttr === 'marker-mid' ||
      lowerAttr === 'marker-end'
    ) {
      if (containsDangerousCssValue(attr.value)) {
        counters.stripped++;
        warnings.push(`Valor inseguro bloqueado en atributo ${attr.name}`);
        continue;
      }
    }

    safeAttrs.push({ name: attr.name, value: attr.value });
  }

  // Ensure root <svg> has standard SVG namespace
  if (lower === 'svg' && !safeAttrs.some(a => a.name.toLowerCase() === 'xmlns')) {
    safeAttrs.unshift({ name: 'xmlns', value: 'http://www.w3.org/2000/svg' });
  }

  // Handle <style> specially
  if (lower === 'style') {
    const rawCss = node.children
      .map(c => ('text' in c ? c.text : ''))
      .join('\n');
    const { css, stripped } = sanitizeCssBlock(rawCss);
    if (stripped) {
      counters.stripped++;
      warnings.push('Reglas CSS potencialmente inseguras depuradas en <style>');
    }
    if (!css.trim()) {
      return null;
    }
    return {
      tag: 'style',
      lowerTag: 'style',
      attrs: safeAttrs.filter(a => a.name.toLowerCase() !== 'type').concat([{ name: 'type', value: 'text/css' }]),
      children: [{ text: css }],
      selfClosing: false,
    };
  }

  const safeChildren: Array<SvgAstNode | { text: string }> = [];
  for (const child of node.children) {
    if ('text' in child) {
      if (lower === 'text' || lower === 'tspan' || lower === 'textpath' || lower === 'title' || lower === 'desc') {
        safeChildren.push(child);
      } else if (child.text.trim()) {
        // Ignore stray whitespace in container tags
      }
      continue;
    }
    const sanitizedChild = sanitizeAstNode(child, warnings, counters);
    if (Array.isArray(sanitizedChild)) {
      safeChildren.push(...sanitizedChild);
    } else if (sanitizedChild) {
      safeChildren.push(sanitizedChild);
    }
  }

  return {
    tag: canonicalTag,
    lowerTag: lower,
    attrs: safeAttrs,
    children: safeChildren,
    selfClosing: node.selfClosing && safeChildren.length === 0,
  };
}

function serializeSvgAst(node: SvgAstNode): string {
  const attrsStr = node.attrs
    .map(a => ` ${a.name}="${escapeXmlAttr(a.value)}"`)
    .join('');

  if (node.selfClosing && node.children.length === 0) {
    return `<${node.tag}${attrsStr}/>`;
  }

  const inner = node.children
    .map(c => {
      if ('text' in c) {
        if (node.lowerTag === 'style') {
          return `<![CDATA[${c.text.replace(/\]\]>/g, '')}]]>`;
        }
        return escapeXmlText(c.text);
      }
      return serializeSvgAst(c);
    })
    .join('');

  if (!inner && node.lowerTag !== 'svg' && node.lowerTag !== 'g' && node.lowerTag !== 'text') {
    return `<${node.tag}${attrsStr}/>`;
  }

  return `<${node.tag}${attrsStr}>${inner}</${node.tag}>`;
}

/**
 * Validates and sanitizes an untrusted SVG string using a strict allowlist AST.
 */
export function sanitizeSvgMarkup(
  rawSvg: string,
  options?: SvgSanitizeOptions
): SvgSanitizeResult {
  const limits = {
    maxSvgBytes: options?.maxSvgBytes ?? SVG_SECURITY_LIMITS.maxSvgBytes,
    maxElementCount: options?.maxElementCount ?? SVG_SECURITY_LIMITS.maxElementCount,
    maxNestingDepth: options?.maxNestingDepth ?? SVG_SECURITY_LIMITS.maxNestingDepth,
  };

  const { root, hadDoctypeOrEntity } = parseSvgAst(rawSvg, limits);
  const warnings: string[] = [];
  const counters = { stripped: hadDoctypeOrEntity ? 1 : 0 };

  const sanitizedRoot = sanitizeAstNode(root, warnings, counters);
  if (!sanitizedRoot || Array.isArray(sanitizedRoot)) {
    throw new Error('No se pudo reconstruir un documento SVG seguro.');
  }

  const sanitizedSvg = serializeSvgAst(sanitizedRoot);
  const sanitizedDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(sanitizedSvg)}`;

  return {
    sanitizedSvg,
    sanitizedDataUrl,
    strippedCount: counters.stripped,
    warnings,
  };
}

/**
 * Decodes an SVG data URL (utf8 or base64), validates & sanitizes its SVG markup,
 * and returns a safe canonical utf8 SVG data URL.
 */
export function sanitizeSvgDataUrl(dataUrl: string): string {
  if (typeof dataUrl !== 'string') {
    throw new Error('URL de SVG inválida.');
  }
  const trimmed = dataUrl.trim();
  const lower = trimmed.toLowerCase();

  let decodedSvg = '';
  if (lower.startsWith('data:image/svg+xml;base64,')) {
    const b64 = trimmed.slice('data:image/svg+xml;base64,'.length);
    const bin = decodeBase64ToBytes(b64);
    decodedSvg = new TextDecoder('utf-8').decode(bin);
  } else if (
    lower.startsWith('data:image/svg+xml;utf8,') ||
    lower.startsWith('data:image/svg+xml;charset=utf-8,') ||
    lower.startsWith('data:image/svg+xml,')
  ) {
    const commaIdx = trimmed.indexOf(',');
    const payload = trimmed.slice(commaIdx + 1);
    try {
      decodedSvg = decodeURIComponent(payload);
    } catch {
      decodedSvg = payload;
    }
  } else {
    throw new Error('Solo se permiten URLs seguras de tipo data:image/svg+xml.');
  }

  return sanitizeSvgMarkup(decodedSvg).sanitizedDataUrl;
}

// Reflect a compound SVG in its own viewBox without flattening gradients or clipping paths.
export function mirrorSvgDataUrl(dataUrl: string, horizontal: boolean): string {
  const safe = sanitizeSvgDataUrl(dataUrl);
  const svg = decodeURIComponent(safe.slice(safe.indexOf(',') + 1));
  const { root } = parseSvgAst(svg, SVG_SECURITY_LIMITS);
  const box = getAttr(root, 'viewBox')?.trim().split(/[\s,]+/).map(Number);
  const [x, y, w, h] = box?.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0
    ? box
    : [0, 0, parseLengthPx(getAttr(root, 'width'), 600), parseLengthPx(getAttr(root, 'height'), 600)];
  const flipX = `matrix(-1 0 0 1 ${2 * x + w} 0)`;
  const flipY = `matrix(1 0 0 -1 0 ${2 * y + h})`;
  const both = `matrix(-1 0 0 -1 ${2 * x + w} ${2 * y + h})`;
  // Reuse the wrapper on repeated commands so the tree never grows with each flip.
  const matrices = ['', flipX, flipY, both];
  const child = root.children.length === 1 ? root.children[0] : undefined;
  const previous = child && 'tag' in child && child.lowerTag === 'g' && child.attrs.length === 1
    ? matrices.indexOf(getAttr(child, 'transform') || '') : 0;
  if (previous > 0 && child && 'tag' in child) root.children = child.children;
  const next = Math.max(0, previous) ^ (horizontal ? 1 : 2);
  if (next) {
    root.children = [{
      tag: 'g', lowerTag: 'g', selfClosing: false, children: root.children,
      attrs: [{ name: 'transform', value: matrices[next] }],
    }];
  }
  return sanitizeSvgMarkup(serializeSvgAst(root)).sanitizedDataUrl;
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // Node fallback without importing node:buffer types
  const g = globalThis as unknown as { Buffer?: { from: (s: string, enc: string) => Uint8Array } };
  if (g.Buffer) {
    return new Uint8Array(g.Buffer.from(clean, 'base64'));
  }
  throw new Error('No se pudo decodificar base64.');
}

// ---------------------------------------------------------------------------
// Rich SVG Import Engine (Transforms, Inherited Styles, <style>, <use>, <defs>)
// ---------------------------------------------------------------------------

/** 2D affine matrix [a, b, c, d, e, f]: x' = ax + cy + e, y' = bx + dy + f */
type Matrix2D = [number, number, number, number, number, number];

const IDENTITY_MATRIX: Matrix2D = [1, 0, 0, 1, 0, 0];

function multiplyMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatrix(m: Matrix2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m[0] * x + m[2] * y + m[4],
    y: m[1] * x + m[3] * y + m[5],
  };
}

function decomposeMatrix(m: Matrix2D): {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  rotDeg: number;
  hasSkew: boolean;
  isUniformScale: boolean;
} {
  const [a, b, c, d, e, f] = m;
  const sx = Math.hypot(a, b);
  const det = a * d - b * c;
  const sy = (det >= 0 ? 1 : -1) * Math.hypot(c, d);
  const rotRad = Math.atan2(b, a);
  const rotDeg = (rotRad * 180) / Math.PI;
  // Dot product of basis vectors indicates shear/skew
  const dot = a * c + b * d;
  const hasSkew = Math.abs(dot) > 1e-3 * Math.max(1, sx * Math.abs(sy)) || det < 0;
  const isUniformScale = Math.abs(Math.abs(sx) - Math.abs(sy)) < 1e-3;
  return { tx: e, ty: f, sx, sy, rotDeg, hasSkew, isUniformScale };
}

function parseTransformList(transformStr: string | undefined): Matrix2D {
  if (!transformStr) return IDENTITY_MATRIX;
  let current: Matrix2D = IDENTITY_MATRIX;
  const fnRe = /(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = fnRe.exec(transformStr)) !== null) {
    const fn = match[1].toLowerCase();
    const nums = match[2]
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
      .filter(n => Number.isFinite(n));

    let next: Matrix2D = IDENTITY_MATRIX;
    if (fn === 'matrix' && nums.length >= 6) {
      next = [nums[0], nums[1], nums[2], nums[3], nums[4], nums[5]];
    } else if (fn === 'translate' && nums.length >= 1) {
      next = [1, 0, 0, 1, nums[0], nums[1] ?? 0];
    } else if (fn === 'scale' && nums.length >= 1) {
      const sx = nums[0];
      const sy = nums[1] ?? sx;
      next = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate' && nums.length >= 1) {
      const rad = (nums[0] * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      if (nums.length >= 3) {
        const cx = nums[1];
        const cy = nums[2];
        next = multiplyMatrix(
          [1, 0, 0, 1, cx, cy],
          multiplyMatrix([cos, sin, -sin, cos, 0, 0], [1, 0, 0, 1, -cx, -cy])
        );
      } else {
        next = [cos, sin, -sin, cos, 0, 0];
      }
    } else if (fn === 'skewx' && nums.length >= 1) {
      next = [1, 0, Math.tan((nums[0] * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewy' && nums.length >= 1) {
      next = [1, Math.tan((nums[0] * Math.PI) / 180), 0, 1, 0, 0];
    }
    current = multiplyMatrix(current, next);
  }
  return current;
}

function getAttr(node: SvgAstNode, name: string): string | undefined {
  const lower = name.toLowerCase();
  const found = node.attrs.find(a => a.name.toLowerCase() === lower);
  return found ? found.value : undefined;
}

function parseLengthPx(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(px|pt|pc|mm|cm|in|%)?\s*$/i.exec(
    raw
  );
  if (!m) return fallback;
  const val = parseFloat(m[1]);
  if (!Number.isFinite(val)) return fallback;
  const unit = (m[2] || 'px').toLowerCase();
  switch (unit) {
    case 'pt':
      return val * (96 / 72);
    case 'pc':
      return val * 16;
    case 'in':
      return val * 96;
    case 'cm':
      return val * (96 / 2.54);
    case 'mm':
      return val * (96 / 25.4);
    case '%':
      return fallback;
    default:
      return val;
  }
}

interface InheritedStyle {
  fill: string;
  fillOpacity: number;
  stroke: string;
  strokeWidth: number;
  strokeOpacity: number;
  strokeDash?: number[];
  opacity: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  textAlign: 'left' | 'center' | 'right';
  hidden: boolean;
}

const DEFAULT_INHERITED_STYLE: InheritedStyle = {
  fill: '#000000',
  fillOpacity: 1,
  stroke: 'none',
  strokeWidth: 1,
  strokeOpacity: 1,
  opacity: 1,
  fontFamily: 'Inter, sans-serif',
  fontSize: 24,
  fontWeight: 'normal',
  textAlign: 'left',
  hidden: false,
};

interface CssRule {
  selector: string;
  props: Record<string, string>;
}

function collectStyleRules(node: SvgAstNode, out: CssRule[]) {
  if (node.lowerTag === 'style') {
    const css = node.children.map(c => ('text' in c ? c.text : '')).join('\n');
    const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = ruleRe.exec(css)) !== null) {
      const selectors = m[1].split(',').map(s => s.trim()).filter(Boolean);
      const props: Record<string, string> = {};
      for (const decl of m[2].split(';')) {
        const ci = decl.indexOf(':');
        if (ci === -1) continue;
        const k = decl.slice(0, ci).trim().toLowerCase();
        const v = decl.slice(ci + 1).trim();
        if (k && v) props[k] = v;
      }
      for (const sel of selectors) {
        out.push({ selector: sel, props });
      }
    }
    return;
  }
  for (const child of node.children) {
    if (!('text' in child)) collectStyleRules(child, out);
  }
}

function matchSimpleSelector(node: SvgAstNode, selector: string): boolean {
  const s = selector.trim();
  if (!s) return false;
  const id = getAttr(node, 'id');
  const classes = (getAttr(node, 'class') || '').split(/\s+/).filter(Boolean);
  if (s.startsWith('#')) return id === s.slice(1);
  if (s.startsWith('.')) return classes.includes(s.slice(1));
  // tag.class
  const dotIdx = s.indexOf('.');
  if (dotIdx > 0) {
    return (
      node.lowerTag === s.slice(0, dotIdx).toLowerCase() &&
      classes.includes(s.slice(dotIdx + 1))
    );
  }
  return node.lowerTag === s.toLowerCase();
}

function parseInlineStyleMap(styleAttr: string | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  if (!styleAttr) return map;
  for (const decl of styleAttr.split(';')) {
    const ci = decl.indexOf(':');
    if (ci === -1) continue;
    const k = decl.slice(0, ci).trim().toLowerCase();
    const v = decl.slice(ci + 1).trim();
    if (k && v) map[k] = v;
  }
  return map;
}

function resolveNodeStyle(
  node: SvgAstNode,
  parent: InheritedStyle,
  cssRules: CssRule[],
  complexityFlags: { hasComplex: boolean }
): InheritedStyle {
  const cssProps: Record<string, string> = {};
  for (const rule of cssRules) {
    if (matchSimpleSelector(node, rule.selector)) {
      Object.assign(cssProps, rule.props);
    }
  }
  const inlineProps = parseInlineStyleMap(getAttr(node, 'style'));

  const readProp = (name: string): string | undefined =>
    inlineProps[name] ?? cssProps[name] ?? getAttr(node, name);

  const fillRaw = readProp('fill');
  const strokeRaw = readProp('stroke');
  const clipPath = readProp('clip-path');
  const maskAttr = readProp('mask');
  const filterAttr = readProp('filter');
  const markerStart = readProp('marker-start');
  const markerMid = readProp('marker-mid');
  const markerEnd = readProp('marker-end');

  if (
    (fillRaw && /url\s*\(/i.test(fillRaw)) ||
    (strokeRaw && /url\s*\(/i.test(strokeRaw)) ||
    (clipPath && clipPath !== 'none') ||
    (maskAttr && maskAttr !== 'none') ||
    (filterAttr && filterAttr !== 'none') ||
    (markerStart && markerStart !== 'none') ||
    (markerMid && markerMid !== 'none') ||
    (markerEnd && markerEnd !== 'none')
  ) {
    complexityFlags.hasComplex = true;
  }

  const fillOpacityRaw = readProp('fill-opacity');
  const strokeWidthRaw = readProp('stroke-width');
  const strokeOpacityRaw = readProp('stroke-opacity');
  const strokeDashRaw = readProp('stroke-dasharray');
  const opacityRaw = readProp('opacity');
  const fontFamilyRaw = readProp('font-family');
  const fontSizeRaw = readProp('font-size');
  const fontWeightRaw = readProp('font-weight');
  const textAnchorRaw = readProp('text-anchor');
  const displayRaw = readProp('display');
  const visibilityRaw = readProp('visibility');

  const fillOpacity =
    fillOpacityRaw !== undefined
      ? Math.max(0, Math.min(1, parseFloat(fillOpacityRaw) || 0))
      : parent.fillOpacity;
  const strokeOpacity =
    strokeOpacityRaw !== undefined
      ? Math.max(0, Math.min(1, parseFloat(strokeOpacityRaw) || 0))
      : parent.strokeOpacity;
  const localOpacity =
    opacityRaw !== undefined
      ? Math.max(0, Math.min(1, Number.isFinite(parseFloat(opacityRaw)) ? parseFloat(opacityRaw) : 1))
      : 1;

  const strokeWidth =
    strokeWidthRaw !== undefined
      ? Math.max(0, parseLengthPx(strokeWidthRaw, parent.strokeWidth))
      : parent.strokeWidth;

  let strokeDash = parent.strokeDash;
  if (strokeDashRaw !== undefined) {
    if (strokeDashRaw === 'none') {
      strokeDash = undefined;
    } else {
      const nums = strokeDashRaw
        .split(/[\s,]+/)
        .map(Number)
        .filter(n => Number.isFinite(n) && n >= 0);
      if (nums.length > 0) strokeDash = nums;
    }
  }

  let textAlign = parent.textAlign;
  if (textAnchorRaw === 'middle') textAlign = 'center';
  else if (textAnchorRaw === 'end') textAlign = 'right';
  else if (textAnchorRaw === 'start') textAlign = 'left';

  return {
    fill: fillRaw !== undefined ? fillRaw : parent.fill,
    fillOpacity,
    stroke: strokeRaw !== undefined ? strokeRaw : parent.stroke,
    strokeWidth,
    strokeOpacity,
    strokeDash,
    opacity: Math.max(0, Math.min(1, parent.opacity * localOpacity)),
    fontFamily: fontFamilyRaw || parent.fontFamily,
    fontSize: fontSizeRaw ? Math.max(1, parseLengthPx(fontSizeRaw, parent.fontSize)) : parent.fontSize,
    fontWeight: fontWeightRaw || parent.fontWeight,
    textAlign,
    hidden: parent.hidden || displayRaw === 'none' || visibilityRaw === 'hidden',
  };
}

function fmtNum(n: number): string {
  const rounded = Math.round(n * 1000) / 1000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/**
 * Converts SVG arc (x0,y0) -> (x,y) into cubic Bezier control point triples
 * so arbitrary 2D affine transforms (including skew/scale/rotate) remain exact.
 */
function arcToCubicBeziers(
  x0: number,
  y0: number,
  rxIn: number,
  ryIn: number,
  xAxisRotationDeg: number,
  largeArc: boolean,
  sweep: boolean,
  x: number,
  y: number
): Array<[number, number, number, number, number, number]> {
  if (x0 === x && y0 === y) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0) return [];

  const phi = (xAxisRotationDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x0 - x) / 2;
  const dy2 = (y0 - y) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const x1p2 = x1p * x1p;
  const y1p2 = y1p * y1p;

  const lambda = x1p2 / rx2 + y1p2 / ry2;
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }

  const rxSq = rx * rx;
  const rySq = ry * ry;
  let num = Math.max(0, rxSq * rySq - rxSq * y1p2 - rySq * x1p2);
  const den = rxSq * y1p2 + rySq * x1p2;
  const factor = den === 0 ? 0 : Math.sqrt(num / den) * (largeArc === sweep ? -1 : 1);

  const cxp = factor * ((rx * y1p) / ry);
  const cyp = factor * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x0 + x) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y0 + y) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const sign = ux * vy - uy * vx < 0 ? -1 : 1;
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ratio = len === 0 ? 1 : Math.max(-1, Math.min(1, dot / len));
    return sign * Math.acos(ratio);
  };

  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry
  );
  if (!sweep && dTheta > 0) dTheta -= 2 * Math.PI;
  if (sweep && dTheta < 0) dTheta += 2 * Math.PI;

  const segments = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segments;
  const t = (4 / 3) * Math.tan(delta / 4);

  const out: Array<[number, number, number, number, number, number]> = [];
  for (let i = 0; i < segments; i++) {
    const a1 = theta1 + i * delta;
    const a2 = a1 + delta;
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const c2 = Math.cos(a2);
    const s2 = Math.sin(a2);

    const p1x = c1 - t * s1;
    const p1y = s1 + t * c1;
    const p2x = c2 + t * s2;
    const p2y = s2 - t * c2;
    const ex = c2;
    const ey = s2;

    const mapPt = (px: number, py: number) => [
      cosPhi * (rx * px) - sinPhi * (ry * py) + cx,
      sinPhi * (rx * px) + cosPhi * (ry * py) + cy,
    ];

    const [cp1x, cp1y] = mapPt(p1x, p1y);
    const [cp2x, cp2y] = mapPt(p2x, p2y);
    const [endx, endy] = mapPt(ex, ey);
    out.push([cp1x, cp1y, cp2x, cp2y, endx, endy]);
  }
  return out;
}

/**
 * Parses an SVG path 'd' string, applies a 2D affine matrix to every coordinate,
 * and returns normalized absolute path string + bounding box + sample control points.
 */
function transformSvgPath(
  d: string,
  matrix: Matrix2D
): {
  d: string;
  bounds: { x: number; y: number; width: number; height: number };
  points: Array<{ x: number; y: number }>;
  closed: boolean;
} {
  const tokenRe = /([a-zA-Z])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
  const tokens: string[] = [];
  let tm: RegExpExecArray | null;
  while ((tm = tokenRe.exec(d)) !== null) {
    tokens.push(tm[0]);
  }

  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCpX = 0;
  let lastCpY = 0;
  let prevCmd = '';
  let closed = false;

  const outCmds: string[] = [];
  const samplePts: Array<{ x: number; y: number }> = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const recordPt = (px: number, py: number, sample = false) => {
    const tp = applyMatrix(matrix, px, py);
    if (tp.x < minX) minX = tp.x;
    if (tp.y < minY) minY = tp.y;
    if (tp.x > maxX) maxX = tp.x;
    if (tp.y > maxY) maxY = tp.y;
    if (sample && samplePts.length < 32) {
      samplePts.push({ x: Math.round(tp.x), y: Math.round(tp.y) });
    }
    return tp;
  };

  const nextNum = (): number => {
    if (idx >= tokens.length) return 0;
    const v = parseFloat(tokens[idx++]);
    return Number.isFinite(v) ? v : 0;
  };

  const nextFlag = (): boolean => {
    if (idx >= tokens.length) return false;
    const tok = tokens[idx++];
    return tok !== '0';
  };

  const hasNum = (): boolean => idx < tokens.length && !/^[a-zA-Z]$/.test(tokens[idx]);

  while (idx < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[idx])) {
      cmd = tokens[idx++];
    } else if (!cmd) {
      break;
    }

    if (cmd === 'Z' || cmd === 'z') {
      outCmds.push('Z');
      cx = sx;
      cy = sy;
      closed = true;
      prevCmd = cmd;
      continue;
    }

    if (cmd === 'M' || cmd === 'm') {
      let first = true;
      while (hasNum()) {
        const nx = nextNum();
        const ny = nextNum();
        const ax = cmd === 'm' ? cx + nx : nx;
        const ay = cmd === 'm' ? cy + ny : ny;
        const tp = recordPt(ax, ay, true);
        if (first) {
          outCmds.push(`M ${fmtNum(tp.x)} ${fmtNum(tp.y)}`);
          sx = ax;
          sy = ay;
          first = false;
        } else {
          outCmds.push(`L ${fmtNum(tp.x)} ${fmtNum(tp.y)}`);
        }
        cx = ax;
        cy = ay;
      }
      prevCmd = cmd;
      continue;
    }

    if (cmd === 'L' || cmd === 'l') {
      while (hasNum()) {
        const nx = nextNum();
        const ny = nextNum();
        const ax = cmd === 'l' ? cx + nx : nx;
        const ay = cmd === 'l' ? cy + ny : ny;
        const tp = recordPt(ax, ay, true);
        outCmds.push(`L ${fmtNum(tp.x)} ${fmtNum(tp.y)}`);
        cx = ax;
        cy = ay;
      }
      prevCmd = cmd;
      continue;
    }

    if (cmd === 'H' || cmd === 'h') {
      while (hasNum()) {
        const nx = nextNum();
        const ax = cmd === 'h' ? cx + nx : nx;
        const tp = recordPt(ax, cy, true);
        outCmds.push(`L ${fmtNum(tp.x)} ${fmtNum(tp.y)}`);
        cx = ax;
      }
      prevCmd = cmd;
      continue;
    }

    if (cmd === 'V' || cmd === 'v') {
      while (hasNum()) {
        const ny = nextNum();
        const ay = cmd === 'v' ? cy + ny : ny;
        const tp = recordPt(cx, ay, true);
        outCmds.push(`L ${fmtNum(tp.x)} ${fmtNum(tp.y)}`);
        cy = ay;
      }
      prevCmd = cmd;
      continue;
    }

    if (cmd === 'C' || cmd === 'c') {
      while (hasNum()) {
        const rel = cmd === 'c';
        const x1 = (rel ? cx : 0) + nextNum();
        const y1 = (rel ? cy : 0) + nextNum();
        const x2 = (rel ? cx : 0) + nextNum();
        const y2 = (rel ? cy : 0) + nextNum();
        const x = (rel ? cx : 0) + nextNum();
        const y = (rel ? cy : 0) + nextNum();
        const p1 = recordPt(x1, y1, false);
        const p2 = recordPt(x2, y2, false);
        const p = recordPt(x, y, true);
        outCmds.push(
          `C ${fmtNum(p1.x)} ${fmtNum(p1.y)} ${fmtNum(p2.x)} ${fmtNum(p2.y)} ${fmtNum(p.x)} ${fmtNum(p.y)}`
        );
        lastCpX = x2;
        lastCpY = y2;
        cx = x;
        cy = y;
        prevCmd = 'C';
      }
      continue;
    }

    if (cmd === 'S' || cmd === 's') {
      while (hasNum()) {
        const rel = cmd === 's';
        const x1 = prevCmd === 'C' || prevCmd === 'c' || prevCmd === 'S' || prevCmd === 's'
          ? 2 * cx - lastCpX
          : cx;
        const y1 = prevCmd === 'C' || prevCmd === 'c' || prevCmd === 'S' || prevCmd === 's'
          ? 2 * cy - lastCpY
          : cy;
        const x2 = (rel ? cx : 0) + nextNum();
        const y2 = (rel ? cy : 0) + nextNum();
        const x = (rel ? cx : 0) + nextNum();
        const y = (rel ? cy : 0) + nextNum();
        const p1 = recordPt(x1, y1, false);
        const p2 = recordPt(x2, y2, false);
        const p = recordPt(x, y, true);
        outCmds.push(
          `C ${fmtNum(p1.x)} ${fmtNum(p1.y)} ${fmtNum(p2.x)} ${fmtNum(p2.y)} ${fmtNum(p.x)} ${fmtNum(p.y)}`
        );
        lastCpX = x2;
        lastCpY = y2;
        cx = x;
        cy = y;
        prevCmd = 'S';
      }
      continue;
    }

    if (cmd === 'Q' || cmd === 'q') {
      while (hasNum()) {
        const rel = cmd === 'q';
        const x1 = (rel ? cx : 0) + nextNum();
        const y1 = (rel ? cy : 0) + nextNum();
        const x = (rel ? cx : 0) + nextNum();
        const y = (rel ? cy : 0) + nextNum();
        const p1 = recordPt(x1, y1, false);
        const p = recordPt(x, y, true);
        outCmds.push(`Q ${fmtNum(p1.x)} ${fmtNum(p1.y)} ${fmtNum(p.x)} ${fmtNum(p.y)}`);
        lastCpX = x1;
        lastCpY = y1;
        cx = x;
        cy = y;
        prevCmd = 'Q';
      }
      continue;
    }

    if (cmd === 'T' || cmd === 't') {
      while (hasNum()) {
        const rel = cmd === 't';
        const x1 = prevCmd === 'Q' || prevCmd === 'q' || prevCmd === 'T' || prevCmd === 't'
          ? 2 * cx - lastCpX
          : cx;
        const y1 = prevCmd === 'Q' || prevCmd === 'q' || prevCmd === 'T' || prevCmd === 't'
          ? 2 * cy - lastCpY
          : cy;
        const x = (rel ? cx : 0) + nextNum();
        const y = (rel ? cy : 0) + nextNum();
        const p1 = recordPt(x1, y1, false);
        const p = recordPt(x, y, true);
        outCmds.push(`Q ${fmtNum(p1.x)} ${fmtNum(p1.y)} ${fmtNum(p.x)} ${fmtNum(p.y)}`);
        lastCpX = x1;
        lastCpY = y1;
        cx = x;
        cy = y;
        prevCmd = 'T';
      }
      continue;
    }

    if (cmd === 'A' || cmd === 'a') {
      while (hasNum()) {
        const rel = cmd === 'a';
        const rx = nextNum();
        const ry = nextNum();
        const xAxisRot = nextNum();
        const largeArc = nextFlag();
        const sweep = nextFlag();
        const x = (rel ? cx : 0) + nextNum();
        const y = (rel ? cy : 0) + nextNum();
        const cubics = arcToCubicBeziers(cx, cy, rx, ry, xAxisRot, largeArc, sweep, x, y);
        if (cubics.length === 0) {
          const tp = recordPt(x, y, true);
          outCmds.push(`L ${fmtNum(tp.x)} ${fmtNum(tp.y)}`);
        } else {
          for (const [c1x, c1y, c2x, c2y, ex, ey] of cubics) {
            const p1 = recordPt(c1x, c1y, false);
            const p2 = recordPt(c2x, c2y, false);
            const p = recordPt(ex, ey, true);
            outCmds.push(
              `C ${fmtNum(p1.x)} ${fmtNum(p1.y)} ${fmtNum(p2.x)} ${fmtNum(p2.y)} ${fmtNum(p.x)} ${fmtNum(p.y)}`
            );
          }
        }
        cx = x;
        cy = y;
        prevCmd = 'A';
      }
      continue;
    }

    // Unknown command fallback
    break;
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 1;
    maxY = 1;
  }

  return {
    d: outCmds.join(' '),
    bounds: {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    },
    points: samplePts,
    closed,
  };
}

function buildRoundedRectPathD(
  x: number,
  y: number,
  w: number,
  h: number,
  rxIn: number,
  ryIn: number
): string {
  const rx = Math.min(w / 2, Math.max(0, rxIn));
  const ry = Math.min(h / 2, Math.max(0, ryIn));
  if (rx <= 0 && ry <= 0) {
    return `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
  }
  return (
    `M ${x + rx} ${y} ` +
    `L ${x + w - rx} ${y} ` +
    `A ${rx} ${ry} 0 0 1 ${x + w} ${y + ry} ` +
    `L ${x + w} ${y + h - ry} ` +
    `A ${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h} ` +
    `L ${x + rx} ${y + h} ` +
    `A ${rx} ${ry} 0 0 1 ${x} ${y + h - ry} ` +
    `L ${x} ${y + ry} ` +
    `A ${rx} ${ry} 0 0 1 ${x + rx} ${y} Z`
  );
}

function buildEllipsePathD(cx: number, cy: number, rx: number, ry: number): string {
  const k = 0.5522847498;
  const ox = rx * k;
  const oy = ry * k;
  return (
    `M ${cx - rx} ${cy} ` +
    `C ${cx - rx} ${cy - oy} ${cx - ox} ${cy - ry} ${cx} ${cy - ry} ` +
    `C ${cx + ox} ${cy - ry} ${cx + rx} ${cy - oy} ${cx + rx} ${cy} ` +
    `C ${cx + rx} ${cy + oy} ${cx + ox} ${cy + ry} ${cx} ${cy + ry} ` +
    `C ${cx - ox} ${cy + ry} ${cx - rx} ${cy + oy} ${cx - rx} ${cy} Z`
  );
}

function collectTextContent(node: SvgAstNode): string {
  let out = '';
  for (const child of node.children) {
    if ('text' in child) {
      out += child.text;
    } else if (child.lowerTag === 'tspan' || child.lowerTag === 'textpath') {
      out += collectTextContent(child);
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function indexIds(node: SvgAstNode, map: Map<string, SvgAstNode>) {
  const id = getAttr(node, 'id');
  if (id) map.set(id, node);
  for (const child of node.children) {
    if (!('text' in child)) indexIds(child, map);
  }
}

/**
 * Parses, sanitizes, and extracts SVG graphics into Camaleon VectorObjects,
 * preserving nested <g> transforms, viewBox offsets, inherited styles, CSS <style> rules,
 * <use> references, <text>/<tspan>, and falling back cleanly to lossless sanitized
 * svgDataUrl when complex gradients/clips/masks/filters are present.
 */
export function importSvgDocument(rawSvg: string): ImportedSvgResult {
  const { sanitizedSvg, sanitizedDataUrl, strippedCount, warnings } =
    sanitizeSvgMarkup(rawSvg);

  // Re-parse our already-sanitized AST for clean geometry extraction
  const { root } = parseSvgAst(sanitizedSvg, SVG_SECURITY_LIMITS);

  // Resolve viewBox & SVG canvas dimensions
  let vbMinX = 0;
  let vbMinY = 0;
  let svgW = parseLengthPx(getAttr(root, 'width'), 600);
  let svgH = parseLengthPx(getAttr(root, 'height'), 600);
  const explicitW = getAttr(root, 'width') ? parseLengthPx(getAttr(root, 'width'), 0) : 0;
  const explicitH = getAttr(root, 'height') ? parseLengthPx(getAttr(root, 'height'), 0) : 0;

  let rootMatrix: Matrix2D = IDENTITY_MATRIX;
  const viewBoxAttr = getAttr(root, 'viewBox');
  if (viewBoxAttr) {
    const parts = viewBoxAttr.trim().split(/[\s,]+/).map(Number);
    if (parts.length >= 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      vbMinX = parts[0];
      vbMinY = parts[1];
      const vbW = parts[2];
      const vbH = parts[3];
      svgW = explicitW > 0 ? explicitW : vbW;
      svgH = explicitH > 0 ? explicitH : vbH;
      const sx = svgW / vbW;
      const sy = svgH / vbH;
      rootMatrix = multiplyMatrix([sx, 0, 0, sy, 0, 0], [1, 0, 0, 1, -vbMinX, -vbMinY]);
    }
  }

  svgW = Math.max(1, Math.min(SVG_SECURITY_LIMITS.maxViewBoxDimension, svgW));
  svgH = Math.max(1, Math.min(SVG_SECURITY_LIMITS.maxViewBoxDimension, svgH));

  const cssRules: CssRule[] = [];
  collectStyleRules(root, cssRules);

  const idMap = new Map<string, SvgAstNode>();
  indexIds(root, idMap);

  const vectorObjects: VectorObject[] = [];
  const complexityFlags = { hasComplex: false };
  const baseStamp = Date.now();
  let seq = 0;

  const visit = (
    node: SvgAstNode,
    parentMatrix: Matrix2D,
    parentStyle: InheritedStyle,
    useStack: Set<string>
  ) => {
    const tag = node.lowerTag;

    // Never emit direct shapes inside <defs>/<symbol>/<clipPath>/<mask>/<pattern> unless instantiated via <use>
    if (
      tag === 'defs' ||
      tag === 'symbol' ||
      tag === 'clippath' ||
      tag === 'mask' ||
      tag === 'pattern' ||
      tag === 'marker' ||
      tag === 'filter' ||
      tag === 'lineargradient' ||
      tag === 'radialgradient' ||
      tag === 'style' ||
      tag === 'title' ||
      tag === 'desc'
    ) {
      if (tag === 'lineargradient' || tag === 'radialgradient' || tag === 'filter' || tag === 'mask' || tag === 'clippath' || tag === 'pattern') {
        // Keep track that definitions exist if actually referenced below
      }
      return;
    }

    const style = resolveNodeStyle(node, parentStyle, cssRules, complexityFlags);
    if (style.hidden) return;

    const localTransform = parseTransformList(getAttr(node, 'transform'));
    const matrix = multiplyMatrix(parentMatrix, localTransform);
    const decomp = decomposeMatrix(matrix);
    const avgScale = (Math.abs(decomp.sx) + Math.abs(decomp.sy)) / 2 || 1;
    const effStrokeWidth =
      style.stroke === 'none' ? 0 : Math.max(0, style.strokeWidth * avgScale);
    const effOpacity = Math.max(0, Math.min(1, style.opacity * style.fillOpacity));

    if (tag === 'svg' || tag === 'g') {
      for (const child of node.children) {
        if (!('text' in child)) {
          visit(child, matrix, style, useStack);
        }
      }
      return;
    }

    if (tag === 'use') {
      const ref = getAttr(node, 'href') || getAttr(node, 'xlink:href');
      if (ref && ref.startsWith('#')) {
        const targetId = ref.slice(1);
        if (!useStack.has(targetId)) {
          const target = idMap.get(targetId);
          if (target) {
            const ux = parseLengthPx(getAttr(node, 'x'), 0);
            const uy = parseLengthPx(getAttr(node, 'y'), 0);
            const useMatrix = multiplyMatrix(matrix, [1, 0, 0, 1, ux, uy]);
            const nextUse = new Set(useStack);
            nextUse.add(targetId);
            if (target.lowerTag === 'symbol') {
              for (const child of target.children) {
                if (!('text' in child)) visit(child, useMatrix, style, nextUse);
              }
            } else {
              visit(target, useMatrix, style, nextUse);
            }
          }
        }
      }
      return;
    }

    if (tag === 'image') {
      complexityFlags.hasComplex = true;
      return;
    }

    if (tag === 'path') {
      const rawD = getAttr(node, 'd');
      if (!rawD) return;
      const transformed = transformSvgPath(rawD, matrix);
      if (!transformed.d) return;
      vectorObjects.push({
        id: `svg_path_${baseStamp}_${seq++}`,
        type: 'path',
        d: transformed.d,
        x: Math.round(transformed.bounds.x),
        y: Math.round(transformed.bounds.y),
        width: Math.max(1, Math.round(transformed.bounds.width)),
        height: Math.max(1, Math.round(transformed.bounds.height)),
        rotation: 0,
        fill: style.fill,
        stroke: style.stroke,
        strokeWidth: effStrokeWidth,
        strokeDash: style.strokeDash,
        opacity: effOpacity,
        points: transformed.points.length >= 2 ? transformed.points : undefined,
        closed: transformed.closed,
      });
      return;
    }

    if (tag === 'rect') {
      const x = parseLengthPx(getAttr(node, 'x'), 0);
      const y = parseLengthPx(getAttr(node, 'y'), 0);
      const w = parseLengthPx(getAttr(node, 'width'), 0);
      const h = parseLengthPx(getAttr(node, 'height'), 0);
      const rxAttr = getAttr(node, 'rx');
      const ryAttr = getAttr(node, 'ry');
      const rx = rxAttr ? parseLengthPx(rxAttr, 0) : ryAttr ? parseLengthPx(ryAttr, 0) : 0;
      const ry = ryAttr ? parseLengthPx(ryAttr, 0) : rx;
      if (w <= 0 || h <= 0) return;

      // Axis-aligned unrounded rect stays a native shape; rotated/skewed/rounded becomes exact path
      if (rx <= 0 && ry <= 0 && !decomp.hasSkew && Math.abs(decomp.rotDeg) < 1e-3) {
        const p1 = applyMatrix(matrix, x, y);
        const p2 = applyMatrix(matrix, x + w, y + h);
        vectorObjects.push({
          id: `svg_rect_${baseStamp}_${seq++}`,
          type: 'shape',
          shapeType: 'rect',
          x: Math.min(p1.x, p2.x),
          y: Math.min(p1.y, p2.y),
          width: Math.max(1, Math.abs(p2.x - p1.x)),
          height: Math.max(1, Math.abs(p2.y - p1.y)),
          rotation: 0,
          fill: style.fill,
          stroke: style.stroke,
          strokeWidth: effStrokeWidth,
          strokeDash: style.strokeDash,
          opacity: effOpacity,
        });
      } else {
        const rectD = buildRoundedRectPathD(x, y, w, h, rx, ry);
        const transformed = transformSvgPath(rectD, matrix);
        vectorObjects.push({
          id: `svg_rectpath_${baseStamp}_${seq++}`,
          type: 'path',
          d: transformed.d,
          x: Math.round(transformed.bounds.x),
          y: Math.round(transformed.bounds.y),
          width: Math.max(1, Math.round(transformed.bounds.width)),
          height: Math.max(1, Math.round(transformed.bounds.height)),
          rotation: 0,
          fill: style.fill,
          stroke: style.stroke,
          strokeWidth: effStrokeWidth,
          strokeDash: style.strokeDash,
          opacity: effOpacity,
          points: transformed.points.length >= 2 ? transformed.points : undefined,
          closed: true,
        });
      }
      return;
    }

    if (tag === 'circle' || tag === 'ellipse') {
      const cx = parseLengthPx(getAttr(node, 'cx'), 0);
      const cy = parseLengthPx(getAttr(node, 'cy'), 0);
      const rx = tag === 'circle'
        ? parseLengthPx(getAttr(node, 'r'), 0)
        : parseLengthPx(getAttr(node, 'rx'), 0);
      const ry = tag === 'circle' ? rx : parseLengthPx(getAttr(node, 'ry'), 0);
      if (rx <= 0 || ry <= 0) return;

      if (!decomp.hasSkew && Math.abs(decomp.rotDeg) < 1e-3) {
        const center = applyMatrix(matrix, cx, cy);
        const scaledRx = Math.abs(rx * decomp.sx);
        const scaledRy = Math.abs(ry * decomp.sy);
        vectorObjects.push({
          id: `svg_${tag}_${baseStamp}_${seq++}`,
          type: 'shape',
          shapeType: 'ellipse',
          x: center.x - scaledRx,
          y: center.y - scaledRy,
          width: Math.max(1, scaledRx * 2),
          height: Math.max(1, scaledRy * 2),
          rotation: 0,
          fill: style.fill,
          stroke: style.stroke,
          strokeWidth: effStrokeWidth,
          strokeDash: style.strokeDash,
          opacity: effOpacity,
        });
      } else {
        const ellD = buildEllipsePathD(cx, cy, rx, ry);
        const transformed = transformSvgPath(ellD, matrix);
        vectorObjects.push({
          id: `svg_${tag}path_${baseStamp}_${seq++}`,
          type: 'path',
          d: transformed.d,
          x: Math.round(transformed.bounds.x),
          y: Math.round(transformed.bounds.y),
          width: Math.max(1, Math.round(transformed.bounds.width)),
          height: Math.max(1, Math.round(transformed.bounds.height)),
          rotation: 0,
          fill: style.fill,
          stroke: style.stroke,
          strokeWidth: effStrokeWidth,
          strokeDash: style.strokeDash,
          opacity: effOpacity,
          points: transformed.points.length >= 2 ? transformed.points : undefined,
          closed: true,
        });
      }
      return;
    }

    if (tag === 'polygon' || tag === 'polyline') {
      const rawPoints = (getAttr(node, 'points') || '').trim();
      if (!rawPoints) return;
      const coords = rawPoints
        .split(/[\s,]+/)
        .map(Number)
        .filter(Number.isFinite);
      if (coords.length < 4) return;
      const isClosed = tag === 'polygon';
      let polyD = `M ${coords[0]} ${coords[1]}`;
      for (let i = 2; i + 1 < coords.length; i += 2) {
        polyD += ` L ${coords[i]} ${coords[i + 1]}`;
      }
      if (isClosed) polyD += ' Z';

      const transformed = transformSvgPath(polyD, matrix);
      vectorObjects.push({
        id: `svg_poly_${baseStamp}_${seq++}`,
        type: 'path',
        d: transformed.d,
        x: Math.round(transformed.bounds.x),
        y: Math.round(transformed.bounds.y),
        width: Math.max(1, Math.round(transformed.bounds.width)),
        height: Math.max(1, Math.round(transformed.bounds.height)),
        rotation: 0,
        fill: getAttr(node, 'fill') || style.fill !== '#000000'
          ? style.fill
          : isClosed
          ? '#000000'
          : 'none',
        stroke: style.stroke === 'none' && !isClosed ? '#000000' : style.stroke,
        strokeWidth: effStrokeWidth,
        strokeDash: style.strokeDash,
        opacity: effOpacity,
        points: transformed.points.length >= 2 ? transformed.points : undefined,
        closed: isClosed,
      });
      return;
    }

    if (tag === 'line') {
      const x1 = parseLengthPx(getAttr(node, 'x1'), 0);
      const y1 = parseLengthPx(getAttr(node, 'y1'), 0);
      const x2 = parseLengthPx(getAttr(node, 'x2'), 100);
      const y2 = parseLengthPx(getAttr(node, 'y2'), 100);
      const p1 = applyMatrix(matrix, x1, y1);
      const p2 = applyMatrix(matrix, x2, y2);
      const d = `M ${fmtNum(p1.x)} ${fmtNum(p1.y)} L ${fmtNum(p2.x)} ${fmtNum(p2.y)}`;
      const minX = Math.min(p1.x, p2.x);
      const minY = Math.min(p1.y, p2.y);
      vectorObjects.push({
        id: `svg_line_${baseStamp}_${seq++}`,
        type: 'path',
        d,
        x: minX,
        y: minY,
        width: Math.max(1, Math.abs(p2.x - p1.x)),
        height: Math.max(1, Math.abs(p2.y - p1.y)),
        rotation: 0,
        fill: 'none',
        stroke: style.stroke === 'none' ? '#000000' : style.stroke,
        strokeWidth: Math.max(1, effStrokeWidth),
        strokeDash: style.strokeDash,
        opacity: effOpacity,
        points: [
          { x: Math.round(p1.x), y: Math.round(p1.y) },
          { x: Math.round(p2.x), y: Math.round(p2.y) },
        ],
        closed: false,
      });
      return;
    }

    if (tag === 'text') {
      if (node.children.some(c => !('text' in c) && c.lowerTag === 'textpath')) {
        complexityFlags.hasComplex = true;
      }
      const textStr = collectTextContent(node);
      if (!textStr) return;
      const x = parseLengthPx(getAttr(node, 'x'), 0);
      const y = parseLengthPx(getAttr(node, 'y'), style.fontSize);
      const pos = applyMatrix(matrix, x, y);
      const effFontSize = Math.max(6, Math.round(style.fontSize * Math.abs(decomp.sy || 1)));
      const estWidth = Math.max(24, Math.round(textStr.length * effFontSize * 0.65));
      const boxY = Math.round(pos.y - effFontSize * 0.85);
      let boxX = Math.round(pos.x);
      if (style.textAlign === 'center') boxX = Math.round(pos.x - estWidth / 2);
      else if (style.textAlign === 'right') boxX = Math.round(pos.x - estWidth);

      vectorObjects.push({
        id: `svg_text_${baseStamp}_${seq++}`,
        type: 'text',
        text: textStr,
        x: boxX,
        y: boxY,
        width: estWidth,
        height: Math.max(16, Math.round(effFontSize * 1.25)),
        rotation: Math.round(decomp.rotDeg * 100) / 100,
        fill: style.fill,
        stroke: style.stroke,
        strokeWidth: effStrokeWidth,
        opacity: effOpacity,
        fontFamily: style.fontFamily,
        fontSize: effFontSize,
        fontWeight: style.fontWeight,
        textAlign: style.textAlign,
      });
    }
  };

  visit(root, rootMatrix, DEFAULT_INHERITED_STYLE, new Set());

  // Preserve lossless sanitized svgDataUrl whenever gradients/clips/masks/filters/images are used
  // or when no simple primitives were extracted (e.g. defs-only SVG).
  const useSvgDataUrlLayer = complexityFlags.hasComplex || vectorObjects.length === 0;

  return {
    sanitizedSvg,
    sanitizedSvgDataUrl: sanitizedDataUrl,
    width: Math.round(svgW),
    height: Math.round(svgH),
    vectorObjects,
    hasComplexFeatures: complexityFlags.hasComplex,
    useSvgDataUrlLayer,
    strippedCount,
    warnings,
  };
}
