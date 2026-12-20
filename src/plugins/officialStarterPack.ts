/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { CamaleonPluginManifest } from './types';

// 1) Procedural Tileable Noise & Paper Grain Filter (SDK v2)
export const STARTER_PROCEDURAL_NOISE_MANIFEST: CamaleonPluginManifest = {
  id: 'camaleon-starter-procedural-noise',
  name: 'Ruido Procedural y Grano (SDK v2)',
  version: '1.0.0',
  apiVersion: 2,
  author: 'Camaleon Open Source',
  description:
    'Genera textura procedural repetible (fBm) y grano de papel orgánico sobre cualquier capa rasterizada.',
  entry: 'index.js',
  permissions: ['pixels:read', 'pixels:write'],
  contributes: {
    filters: [
      {
        id: 'procedural-fbm-grain',
        name: 'Ruido / Textura Procedural',
        description: 'Aplica ruido fractal o grano de papel configurable con fusión sutil.',
        category: 'Textura',
        paramsSchema: [
          { key: 'scale', label: 'Escala de celda', type: 'range', min: 4, max: 64, step: 2, default: 16, unit: 'px' },
          { key: 'strength', label: 'Intensidad', type: 'range', min: 5, max: 100, step: 5, default: 35, unit: '%' },
          {
            key: 'mode',
            label: 'Modo de mezcla',
            type: 'select',
            options: [
              { value: 'grain', label: 'Grano sobre capa' },
              { value: 'replace', label: 'Mapa de ruido en gris' },
            ],
            default: 'grain',
          },
          { key: 'seed', label: 'Semilla', type: 'range', min: 1, max: 99, step: 1, default: 7 },
        ],
      },
    ],
  },
};

export const STARTER_PROCEDURAL_NOISE_SOURCE = `function hash2d(x, y, seed) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileableValue(x, y, period, seed) {
  const x0 = ((Math.floor(x) % period) + period) % period;
  const y0 = ((Math.floor(y) % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2d(x0, y0, seed);
  const n10 = hash2d(x1, y0, seed);
  const n01 = hash2d(x0, y1, seed);
  const n11 = hash2d(x1, y1, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

camaleon.registerFilter('procedural-fbm-grain', function (ctx) {
  const w = ctx.width;
  const h = ctx.height;
  const data = ctx.data;
  const scale = Math.max(4, Math.min(64, Number(ctx.params.scale ?? 16)));
  const strength = Math.max(0, Math.min(1, Number(ctx.params.strength ?? 35) / 100));
  const replace = ctx.params.mode === 'replace';
  const seed = Math.round(Number(ctx.params.seed ?? 7));
  const period = Math.max(2, Math.round(Math.min(w, h) / scale));

  for (let y = 0; y < h; y++) {
    const v = (y / Math.max(1, h)) * period;
    for (let x = 0; x < w; x++) {
      const u = (x / Math.max(1, w)) * period;
      const n1 = tileableValue(u, v, period, seed);
      const n2 = tileableValue(u * 2, v * 2, period * 2, seed + 17);
      const n3 = tileableValue(u * 4, v * 4, period * 4, seed + 41);
      const fbm = n1 * 0.57 + n2 * 0.28 + n3 * 0.15;
      const idx = (y * w + x) * 4;
      if (replace) {
        const gray = Math.round(fbm * 255);
        data[idx] = gray;
        data[idx + 1] = gray;
        data[idx + 2] = gray;
        data[idx + 3] = 255;
      } else {
        if (data[idx + 3] === 0) continue;
        const delta = (fbm - 0.5) * 255 * strength;
        data[idx] = Math.max(0, Math.min(255, Math.round(data[idx] + delta)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(data[idx + 1] + delta)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(data[idx + 2] + delta)));
      }
    }
  }
});
`;

// 2) Color Harmonies Interactive Panel (SDK v2)
export const STARTER_COLOR_HARMONIES_MANIFEST: CamaleonPluginManifest = {
  id: 'camaleon-starter-color-harmonies',
  name: 'Armonías Cromáticas (SDK v2)',
  version: '1.0.0',
  apiVersion: 2,
  author: 'Camaleon Open Source',
  description:
    'Calcula paletas complementarias, análogas y triádicas desde un color base, con tokens CSS y capas de muestra.',
  entry: 'index.js',
  permissions: ['layers:read', 'layers:write'],
  contributes: {
    panels: [
      {
        id: 'color-harmonies-panel',
        name: 'Armonías Cromáticas',
        description: 'Genera esquemas armónicos de color y añade una fila de muestras al lienzo.',
        paramsSchema: [
          { key: 'baseColor', label: 'Color base', type: 'color', default: '#90de4d' },
          {
            key: 'scheme',
            label: 'Esquema',
            type: 'select',
            options: [
              { value: 'triadic', label: 'Triádico (120°)' },
              { value: 'analogous', label: 'Análogo (±30°)' },
              { value: 'complementary', label: 'Complementario (180°)' },
              { value: 'split', label: 'Complementario dividido' },
            ],
            default: 'triadic',
          },
        ],
        actions: [
          { id: 'preview-harmony', label: 'Calcular armonía' },
          { id: 'insert-swatches', label: 'Añadir muestras al lienzo' },
        ],
      },
    ],
  },
};

export const STARTER_COLOR_HARMONIES_SOURCE = `function hexToHsl(hex) {
  const clean = String(hex || '#90de4d').replace('#', '');
  const n = parseInt(clean.length === 6 ? clean : '90de4d', 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h * 360, s * 100, l * 100];
}

function hslToHex(h, s, l) {
  const hh = ((h % 360) + 360) % 360;
  const ss = Math.max(0, Math.min(100, s)) / 100;
  const ll = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * ll - 1)) * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = ll - c / 2;
  let r = 0, g = 0, b = 0;
  if (hh < 60) { r = c; g = x; }
  else if (hh < 120) { r = x; g = c; }
  else if (hh < 180) { g = c; b = x; }
  else if (hh < 240) { g = x; b = c; }
  else if (hh < 300) { r = x; b = c; }
  else { r = c; b = x; }
  const toByte = function (v) { return Math.round((v + m) * 255).toString(16).padStart(2, '0'); };
  return '#' + toByte(r) + toByte(g) + toByte(b);
}

camaleon.registerPanel('color-harmonies-panel', function (ctx) {
  const base = hexToHsl(ctx.params.baseColor || '#90de4d');
  const scheme = String(ctx.params.scheme || 'triadic');
  let offsets = [0, 120, 240];
  if (scheme === 'analogous') offsets = [-30, 0, 30, 60];
  else if (scheme === 'complementary') offsets = [0, 180];
  else if (scheme === 'split') offsets = [0, 150, 210];

  const colors = offsets.map(function (deg, idx) {
    return {
      hex: hslToHex(base[0] + deg, base[1], base[2]),
      label: idx === 0 ? 'Base' : (deg > 0 ? '+' : '') + deg + '°',
    };
  });

  const blocks = [
    { type: 'swatches', title: 'Armonía ' + scheme, colors: colors },
    {
      type: 'code',
      title: 'Variables CSS',
      language: 'css',
      content: colors.map(function (c, i) { return '  --harmony-' + (i + 1) + ': ' + c.hex + ';'; }).join('\\n'),
    },
  ];

  const mutations = [];
  if (ctx.actionId === 'insert-swatches') {
    const size = Math.max(40, Math.min(110, Math.floor(ctx.doc.width / (colors.length + 3))));
    const gap = Math.round(size * 0.2);
    const startX = Math.round((ctx.doc.width - (size * colors.length + gap * (colors.length - 1))) / 2);
    const startY = Math.round(ctx.doc.height - size - 36);
    for (let i = 0; i < colors.length; i++) {
      mutations.push({
        type: 'create-shape-layer',
        name: 'Armonía ' + colors[i].hex.toUpperCase(),
        shapeType: 'rect',
        x: startX + i * (size + gap),
        y: startY,
        width: size,
        height: size,
        fill: colors[i].hex,
        stroke: '#ffffff',
        strokeWidth: 2,
        opacity: 1,
      });
    }
    mutations.push({ type: 'notify', message: 'Se crearon ' + colors.length + ' capas de armonía.' });
  }
  return { blocks: blocks, mutations: mutations };
});
`;

// 3) Sprite Atlas JSON Exporter (SDK v2)
export const STARTER_SPRITE_ATLAS_MANIFEST: CamaleonPluginManifest = {
  id: 'camaleon-starter-sprite-atlas',
  name: 'Exportador Atlas de Sprites JSON (SDK v2)',
  version: '1.0.0',
  apiVersion: 2,
  author: 'Camaleon Open Source',
  description:
    'Exporta metadatos JSON de cuadrícula de sprites con coordenadas normalizadas UV listas para motores 2D.',
  entry: 'index.js',
  permissions: ['pixels:read'],
  contributes: {
    exporters: [
      {
        id: 'sprite-atlas-json',
        name: 'Atlas de Sprites (JSON)',
        shortLabel: 'Atlas JSON',
        description: 'Calcula celdas y UVs para hojas de sprites uniformes.',
        extension: 'json',
        mimeType: 'application/json',
        paramsSchema: [
          { key: 'cols', label: 'Columnas', type: 'range', min: 1, max: 16, step: 1, default: 4 },
          { key: 'rows', label: 'Filas', type: 'range', min: 1, max: 16, step: 1, default: 4 },
        ],
      },
    ],
  },
};

export const STARTER_SPRITE_ATLAS_SOURCE = `camaleon.registerExporter('sprite-atlas-json', function (ctx) {
  const cols = Math.max(1, Math.min(16, Math.round(Number(ctx.params.cols ?? 4))));
  const rows = Math.max(1, Math.min(16, Math.round(Number(ctx.params.rows ?? 4))));
  const frameW = Math.floor(ctx.width / cols);
  const frameH = Math.floor(ctx.height / rows);
  const frames = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * frameW;
      const y = r * frameH;
      frames.push({
        index: r * cols + c,
        row: r,
        col: c,
        x: x,
        y: y,
        w: frameW,
        h: frameH,
        uv: {
          u0: Number((x / Math.max(1, ctx.width)).toFixed(4)),
          v0: Number((y / Math.max(1, ctx.height)).toFixed(4)),
          u1: Number(((x + frameW) / Math.max(1, ctx.width)).toFixed(4)),
          v1: Number(((y + frameH) / Math.max(1, ctx.height)).toFixed(4)),
        },
      });
    }
  }

  const payload = JSON.stringify({
    name: ctx.name || 'sprite_sheet',
    size: { w: ctx.width, h: ctx.height },
    grid: { cols: cols, rows: rows, frameW: frameW, frameH: frameH },
    frames: frames,
  }, null, 2);

  camaleon.log('Atlas JSON generado con ' + frames.length + ' frames.');
  return {
    bytes: new TextEncoder().encode(payload),
    mimeType: 'application/json;charset=utf-8',
    extension: 'json',
  };
});
`;

// 4) Social Media Safe-Zone Guides Command (SDK v2)
export const STARTER_SOCIAL_GUIDES_MANIFEST: CamaleonPluginManifest = {
  id: 'camaleon-starter-social-guides',
  name: 'Guías de Zonas Seguras Sociales (SDK v2)',
  version: '1.0.0',
  apiVersion: 2,
  author: 'Camaleon Open Source',
  description:
    'Inserta capas guía de márgenes seguros para Reels/TikTok, miniaturas de YouTube y publicaciones cuadradas.',
  entry: 'index.js',
  permissions: ['layers:read', 'layers:write'],
  contributes: {
    commands: [
      {
        id: 'add-social-safe-zone',
        name: 'Insertar guía segura para redes (9:16 / 1:1)',
        description: 'Añade un marco translúcido con áreas libres de interfaz para redes sociales.',
      },
      {
        id: 'add-youtube-title-safe',
        name: 'Insertar guía segura para YouTube (16:9)',
        description: 'Marca la zona óptima de texto y el recorte de marca de tiempo.',
      },
    ],
  },
};

export const STARTER_SOCIAL_GUIDES_SOURCE = `function createOverlayFrame(w, h, topFrac, bottomFrac, sideFrac, rgb) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  const top = Math.round(h * topFrac);
  const bottom = Math.round(h * (1 - bottomFrac));
  const left = Math.round(w * sideFrac);
  const right = Math.round(w * (1 - sideFrac));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const onBorder =
        ((y === top || y === bottom) && x >= left && x <= right) ||
        ((x === left || x === right) && y >= top && y <= bottom);
      if (onBorder) {
        rgba[idx] = rgb[0];
        rgba[idx + 1] = rgb[1];
        rgba[idx + 2] = rgb[2];
        rgba[idx + 3] = 235;
      } else if (y < top || y > bottom || x < left || x > right) {
        rgba[idx] = rgb[0];
        rgba[idx + 1] = rgb[1];
        rgba[idx + 2] = rgb[2];
        rgba[idx + 3] = 36;
      }
    }
  }
  return rgba;
}

camaleon.registerCommand('add-social-safe-zone', function (doc) {
  const w = Math.max(1, doc.width);
  const h = Math.max(1, doc.height);
  const rgba = createOverlayFrame(w, h, 0.14, 0.2, 0.08, [56, 189, 248]);
  return [
    {
      type: 'create-raster-layer',
      name: 'Guía Zona Segura Social',
      width: w,
      height: h,
      rgba: rgba,
      opacity: 0.9,
      blendMode: 'normal',
    },
    { type: 'notify', message: 'Guía de zona segura social insertada.' },
  ];
});

camaleon.registerCommand('add-youtube-title-safe', function (doc) {
  const w = Math.max(1, doc.width);
  const h = Math.max(1, doc.height);
  const rgba = createOverlayFrame(w, h, 0.1, 0.12, 0.08, [144, 222, 77]);
  return [
    {
      type: 'create-raster-layer',
      name: 'Guía Segura YouTube 16:9',
      width: w,
      height: h,
      rgba: rgba,
      opacity: 0.9,
      blendMode: 'normal',
    },
    { type: 'notify', message: 'Guía de título seguro YouTube añadida.' },
  ];
});
`;
