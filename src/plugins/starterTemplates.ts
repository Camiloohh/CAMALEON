/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CAMALEON_PLUGIN_API_VERSION, CamaleonPluginManifest, ParsedPluginPackage } from './types';

export const STARTER_DUOTONE_MANIFEST: CamaleonPluginManifest = {
  id: 'camaleon-starter-duotone',
  name: 'Kit SDK: Duotono y Marco',
  version: '1.0.0',
  apiVersion: 1,
  author: 'Camaleon Open Source',
  description:
    'Plugin de ejemplo oficial del SDK: incluye filtro de duotono en tiempo real, líneas retro y un comando creador de capa.',
  entry: 'index.js',
  permissions: ['pixels:read', 'pixels:write', 'layers:read', 'layers:write'],
  contributes: {
    filters: [
      {
        id: 'duotone-studio',
        name: 'Duotono Cinemático (SDK)',
        description: 'Mapea sombras y luces a dos tintas manteniendo transparencia alfa.',
        category: 'Estilizado',
        paramsSchema: [
          {
            key: 'shadowColor',
            label: 'Color de sombras',
            type: 'color',
            default: '#141e38',
          },
          {
            key: 'highlightColor',
            label: 'Color de luces',
            type: 'color',
            default: '#90de4d',
          },
          {
            key: 'intensity',
            label: 'Intensidad',
            type: 'range',
            min: 0,
            max: 100,
            step: 1,
            default: 85,
            unit: '%',
          },
          {
            key: 'mode',
            label: 'Curva tonal',
            type: 'select',
            options: [
              { value: 'luma', label: 'Luminancia natural' },
              { value: 'contrast', label: 'Alto contraste S' },
            ],
            default: 'luma',
          },
          {
            key: 'preserveAlpha',
            label: 'Respetar transparencia',
            type: 'toggle',
            default: true,
          },
        ],
      },
      {
        id: 'retro-scanlines',
        name: 'Líneas Scanline (SDK)',
        description: 'Aplica líneas horizontales estilizadas de monitor CRT.',
        category: 'Retro',
        paramsSchema: [
          {
            key: 'spacing',
            label: 'Separación',
            type: 'range',
            min: 2,
            max: 16,
            step: 1,
            default: 4,
            unit: 'px',
          },
          {
            key: 'opacity',
            label: 'Fuerza de línea',
            type: 'range',
            min: 5,
            max: 95,
            step: 5,
            default: 40,
            unit: '%',
          },
        ],
      },
    ],
    commands: [
      {
        id: 'add-cinema-frame-layer',
        name: 'Crear capa de marco cinematográfico (SDK)',
        description: 'Genera una capa superior con bandas cinematográficas adaptadas al lienzo.',
      },
    ],
  },
};

export const STARTER_DUOTONE_SOURCE = `/* @camaleon-plugin ${JSON.stringify(STARTER_DUOTONE_MANIFEST)} */

function parseHexRgb(hex) {
  const clean = String(hex || '#000000').replace('#', '');
  const n = parseInt(clean.length === 6 ? clean : '000000', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

camaleon.registerFilter('duotone-studio', function (ctx) {
  const data = ctx.data;
  const shadow = parseHexRgb(ctx.params.shadowColor || '#141e38');
  const light = parseHexRgb(ctx.params.highlightColor || '#90de4d');
  const mix = Math.max(0, Math.min(1, Number(ctx.params.intensity ?? 85) / 100));
  const highContrast = ctx.params.mode === 'contrast';
  const preserveAlpha = ctx.params.preserveAlpha !== false;

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (preserveAlpha && a === 0) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    let t = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (highContrast) {
      t = t * t * (3 - 2 * t);
    }

    const dr = shadow[0] + (light[0] - shadow[0]) * t;
    const dg = shadow[1] + (light[1] - shadow[1]) * t;
    const db = shadow[2] + (light[2] - shadow[2]) * t;

    data[i] = Math.round(r + (dr - r) * mix);
    data[i + 1] = Math.round(g + (dg - g) * mix);
    data[i + 2] = Math.round(b + (db - b) * mix);
  }
});

camaleon.registerFilter('retro-scanlines', function (ctx) {
  const data = ctx.data;
  const w = ctx.width;
  const h = ctx.height;
  const spacing = Math.max(2, Math.round(Number(ctx.params.spacing ?? 4)));
  const darken = Math.max(0.05, Math.min(0.95, Number(ctx.params.opacity ?? 40) / 100));

  for (let y = 0; y < h; y++) {
    if (y % spacing !== 0) continue;
    const rowStart = y * w * 4;
    const scale = 1 - darken;
    for (let x = 0; x < w; x++) {
      const idx = rowStart + x * 4;
      if (data[idx + 3] === 0) continue;
      data[idx] = Math.round(data[idx] * scale);
      data[idx + 1] = Math.round(data[idx + 1] * scale);
      data[idx + 2] = Math.round(data[idx + 2] * scale);
    }
  }
});

camaleon.registerCommand('add-cinema-frame-layer', function (doc) {
  const w = Math.max(1, doc.width);
  const h = Math.max(1, doc.height);
  const barH = Math.max(8, Math.round(h * 0.1));
  const rgba = new Uint8ClampedArray(w * h * 4);

  for (let y = 0; y < h; y++) {
    if (y >= barH && y < h - barH) continue;
    const rowStart = y * w * 4;
    for (let x = 0; x < w; x++) {
      const idx = rowStart + x * 4;
      rgba[idx] = 10;
      rgba[idx + 1] = 10;
      rgba[idx + 2] = 14;
      rgba[idx + 3] = 255;
    }
  }

  camaleon.log('Marco cinematográfico creado para lienzo', w + 'x' + h);

  return [
    {
      type: 'create-raster-layer',
      name: 'Marco Cinematográfico (SDK)',
      width: w,
      height: h,
      rgba: rgba,
      opacity: 1,
      blendMode: 'normal',
    },
    {
      type: 'notify',
      message: 'Marco cinematográfico generado por el plugin SDK.',
    },
  ];
});
`;

export const STARTER_STUDIO_PACK_MANIFEST: CamaleonPluginManifest = {
  id: 'camaleon-starter-studio-pack',
  name: 'Kit SDK v2: Paleta y Exportador',
  version: '2.0.0',
  apiVersion: CAMALEON_PLUGIN_API_VERSION,
  author: 'Camaleon Open Source',
  description:
    'Ejemplo oficial SDK v2: añade un panel interactivo para extraer paletas cromáticas y exportadores personalizados de Arte ASCII (.txt) y Cabecera C RGB565 (.h).',
  entry: 'index.js',
  permissions: ['pixels:read', 'layers:read', 'layers:write'],
  contributes: {
    panels: [
      {
        id: 'palette-extractor',
        name: 'Extractor de Paleta y Muestras',
        description:
          'Analiza los colores dominantes de la capa activa y genera muestras vectoriales editables en el lienzo.',
        readsActiveLayerPixels: true,
        paramsSchema: [
          {
            key: 'swatchCount',
            label: 'Cantidad de colores',
            type: 'range',
            min: 3,
            max: 8,
            step: 1,
            default: 5,
          },
          {
            key: 'shapeStyle',
            label: 'Forma de muestra',
            type: 'select',
            options: [
              { value: 'rect', label: 'Tarjeta rectangular' },
              { value: 'circle', label: 'Círculo de color' },
            ],
            default: 'rect',
          },
          {
            key: 'includeLabels',
            label: 'Añadir etiqueta hexadecimal',
            type: 'toggle',
            default: true,
          },
        ],
        actions: [
          {
            id: 'analyze',
            label: 'Analizar capa activa',
            variant: 'primary',
          },
          {
            id: 'create-palette-layer',
            label: 'Crear capas de paleta',
            variant: 'secondary',
          },
        ],
      },
    ],
    exporters: [
      {
        id: 'ascii-art',
        name: 'Arte ASCII (.txt)',
        shortLabel: 'ASCII',
        extension: 'txt',
        mimeType: 'text/plain;charset=utf-8',
        description: 'Convierte el documento o capa a una matriz de caracteres ASCII en texto plano.',
        paramsSchema: [
          {
            key: 'columns',
            label: 'Ancho en columnas',
            type: 'range',
            min: 32,
            max: 160,
            step: 8,
            default: 80,
            unit: 'cols',
          },
          {
            key: 'invert',
            label: 'Invertir luminancia',
            type: 'toggle',
            default: false,
          },
        ],
      },
      {
        id: 'c-rgb565',
        name: 'Cabecera C RGB565 (.h)',
        shortLabel: 'RGB565',
        extension: 'h',
        mimeType: 'text/plain;charset=utf-8',
        description: 'Exporta un arreglo uint16_t RGB565 listo para microcontroladores y pantallas.',
        paramsSchema: [
          {
            key: 'swapBytes',
            label: 'Intercambiar endianness (Big-Endian)',
            type: 'toggle',
            default: false,
          },
        ],
      },
    ],
  },
};

export const STARTER_STUDIO_PACK_SOURCE = `/* @camaleon-plugin ${JSON.stringify(STARTER_STUDIO_PACK_MANIFEST)} */

function toHex(r, g, b) {
  const h = function (v) {
    return Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  };
  return '#' + h(r) + h(g) + h(b);
}

function extractTopSwatches(pixels, maxSwatches) {
  if (!pixels || !pixels.data || !pixels.width || !pixels.height) {
    return {
      totalPixels: 0,
      opaquePixels: 0,
      swatches: [
        { hex: '#90de4d', label: 'Camaleon Lime' },
        { hex: '#1e293b', label: 'Slate Oscuro' },
        { hex: '#38bdf8', label: 'Cian Estudio' },
        { hex: '#f8fafc', label: 'Blanco Neutro' },
        { hex: '#f59e0b', label: 'Ámbar' },
      ].slice(0, maxSwatches),
    };
  }

  const data = pixels.data;
  const totalPixels = pixels.width * pixels.height;
  const step = Math.max(1, Math.floor(totalPixels / 18000));
  const buckets = new Map();
  let opaquePixels = 0;
  let sampledPixels = 0;

  for (let p = 0; p < totalPixels; p += step) {
    sampledPixels++;
    const idx = p * 4;
    const a = data[idx + 3];
    if (a < 24) continue;
    opaquePixels++;

    const qr = (data[idx] >> 4) << 4;
    const qg = (data[idx + 1] >> 4) << 4;
    const qb = (data[idx + 2] >> 4) << 4;
    const key = (qr << 16) | (qg << 8) | qb;
    const entry = buckets.get(key);
    if (entry) {
      entry.count++;
      entry.r += data[idx];
      entry.g += data[idx + 1];
      entry.b += data[idx + 2];
    } else {
      buckets.set(key, { count: 1, r: data[idx], g: data[idx + 1], b: data[idx + 2] });
    }
  }

  const sorted = Array.from(buckets.values()).sort(function (a, b) {
    return b.count - a.count;
  });

  if (sorted.length === 0) {
    return {
      totalPixels: totalPixels,
      opaquePixels: 0,
      swatches: [
        { hex: '#90de4d', label: 'Base A' },
        { hex: '#0f172a', label: 'Base B' },
        { hex: '#e2e8f0', label: 'Base C' },
      ].slice(0, maxSwatches),
    };
  }

  const chosen = [];
  for (let i = 0; i < sorted.length && chosen.length < maxSwatches; i++) {
    const c = sorted[i];
    const r = Math.round(c.r / c.count);
    const g = Math.round(c.g / c.count);
    const b = Math.round(c.b / c.count);

    let tooClose = false;
    for (let j = 0; j < chosen.length; j++) {
      const dr = chosen[j].r - r;
      const dg = chosen[j].g - g;
      const db = chosen[j].b - b;
      if (dr * dr + dg * dg + db * db < 900) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose || sorted.length <= maxSwatches) {
      chosen.push({ r: r, g: g, b: b, count: c.count });
    }
  }

  const swatches = chosen.map(function (item) {
    const pct = opaquePixels > 0 ? Math.max(1, Math.round((item.count / opaquePixels) * 100)) : 0;
    return {
      hex: toHex(item.r, item.g, item.b),
      label: pct + '%',
    };
  });

  return {
    totalPixels: totalPixels,
    opaquePixels: Math.round((opaquePixels / Math.max(1, sampledPixels)) * totalPixels),
    swatches: swatches,
  };
}

camaleon.registerPanel('palette-extractor', function (ctx) {
  const count = Math.max(3, Math.min(8, Math.round(Number(ctx.params.swatchCount ?? 5))));
  const style = ctx.params.shapeStyle === 'circle' ? 'circle' : 'rect';
  const includeLabels = ctx.params.includeLabels !== false;
  const result = extractTopSwatches(ctx.activeLayerPixels, count);
  const coveragePct =
    result.totalPixels > 0
      ? ((result.opaquePixels / result.totalPixels) * 100).toFixed(1) + '%'
      : 'N/D';

  camaleon.log(
    'Panel palette-extractor acción=' + ctx.actionId + ' muestras=' + result.swatches.length
  );

  const blocks = [
    {
      type: 'metric',
      label: 'Cobertura de capa',
      value: coveragePct,
    },
    {
      type: 'metric',
      label: 'Lienzo actual',
      value: ctx.doc.width + '×' + ctx.doc.height + ' px',
    },
    {
      type: 'swatches',
      title: 'Paleta extraída (' + result.swatches.length + ' tonos)',
      colors: result.swatches,
    },
    {
      type: 'code',
      title: 'Tokens CSS generados',
      language: 'css',
      content: result.swatches
        .map(function (s, idx) {
          return '  --palette-' + (idx + 1) + ': ' + s.hex + ';';
        })
        .join('\\n'),
    },
  ];

  const mutations = [];
  if (ctx.actionId === 'create-palette-layer') {
    const margin = Math.max(20, Math.round(ctx.doc.width * 0.04));
    const gap = Math.max(10, Math.round(ctx.doc.width * 0.015));
    const usableW = Math.max(120, ctx.doc.width - margin * 2);
    const tileW = Math.max(
      24,
      Math.min(110, Math.floor((usableW - gap * (result.swatches.length - 1)) / result.swatches.length))
    );
    const startY = Math.max(24, ctx.doc.height - tileW - margin);

    for (let i = 0; i < result.swatches.length; i++) {
      const sw = result.swatches[i];
      const sx = margin + i * (tileW + gap);
      mutations.push({
        type: 'create-shape-layer',
        name: 'Muestra ' + sw.hex.toUpperCase(),
        shapeType: style,
        x: sx,
        y: startY,
        width: tileW,
        height: tileW,
        fill: sw.hex,
        stroke: '#ffffff',
        strokeWidth: 2,
        opacity: 1,
      });
    }

    if (includeLabels) {
      mutations.push({
        type: 'create-text-layer',
        name: 'Códigos de Paleta',
        text: result.swatches
          .map(function (s) {
            return s.hex.toUpperCase();
          })
          .join('   '),
        x: margin,
        y: Math.max(8, startY - 28),
        fontSize: Math.max(14, Math.min(24, Math.round(ctx.doc.width * 0.018))),
        color: '#f8fafc',
      });
    }

    mutations.push({
      type: 'notify',
      message: 'Se añadieron ' + result.swatches.length + ' muestras de paleta al documento.',
    });
  }

  return {
    blocks: blocks,
    mutations: mutations,
  };
});

camaleon.registerExporter('ascii-art', function (ctx) {
  const ramp = ctx.params.invert ? '@%#*+=-:. ' : ' .:-=+*#%@';
  const cols = Math.max(16, Math.min(180, Math.round(Number(ctx.params.columns ?? 80))));
  const aspect = ctx.height / Math.max(1, ctx.width);
  const rows = Math.max(8, Math.round(cols * aspect * 0.5));
  const lines = [];

  for (let r = 0; r < rows; r++) {
    const sy = Math.min(ctx.height - 1, Math.floor(((r + 0.5) / rows) * ctx.height));
    let line = '';
    for (let c = 0; c < cols; c++) {
      const sx = Math.min(ctx.width - 1, Math.floor(((c + 0.5) / cols) * ctx.width));
      const idx = (sy * ctx.width + sx) * 4;
      const a = ctx.data[idx + 3] / 255;
      const luma =
        ((0.299 * ctx.data[idx] + 0.587 * ctx.data[idx + 1] + 0.114 * ctx.data[idx + 2]) / 255) *
        a;
      const charIdx = Math.min(ramp.length - 1, Math.max(0, Math.round(luma * (ramp.length - 1))));
      line += ramp[charIdx];
    }
    lines.push(line);
  }

  const text = lines.join('\\n') + '\\n';
  camaleon.log('Exportado Arte ASCII ' + cols + 'x' + rows + ' desde ' + ctx.name);
  return {
    bytes: new TextEncoder().encode(text),
    mimeType: 'text/plain;charset=utf-8',
    extension: 'txt',
  };
});

camaleon.registerExporter('c-rgb565', function (ctx) {
  const swap = ctx.params.swapBytes === true;
  const maxW = Math.min(ctx.width, 256);
  const maxH = Math.min(ctx.height, 256);
  const symbol = String(ctx.name || 'sprite')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_|_$/g, '') || 'camaleon_sprite';

  const values = [];
  for (let y = 0; y < maxH; y++) {
    const sy = maxH === ctx.height ? y : Math.floor((y / maxH) * ctx.height);
    for (let x = 0; x < maxW; x++) {
      const sx = maxW === ctx.width ? x : Math.floor((x / maxW) * ctx.width);
      const idx = (sy * ctx.width + sx) * 4;
      const r = ctx.data[idx];
      const g = ctx.data[idx + 1];
      const b = ctx.data[idx + 2];
      let rgb565 = ((r & 0xf8) << 8) | ((g & 0xfc) << 3) | (b >> 3);
      if (swap) {
        rgb565 = ((rgb565 & 0xff) << 8) | ((rgb565 >> 8) & 0xff);
      }
      values.push('0x' + rgb565.toString(16).toUpperCase().padStart(4, '0'));
    }
  }

  const rowsText = [];
  for (let i = 0; i < values.length; i += 12) {
    rowsText.push('  ' + values.slice(i, i + 12).join(', '));
  }

  const header =
    '// Exportado por Camaleon Studio Plugin SDK v2\\n' +
    '#pragma once\\n' +
    '#include <stdint.h>\\n\\n' +
    '#define ' + symbol.toUpperCase() + '_WIDTH ' + maxW + '\\n' +
    '#define ' + symbol.toUpperCase() + '_HEIGHT ' + maxH + '\\n\\n' +
    'static const uint16_t ' + symbol + '_rgb565[' + values.length + '] = {\\n' +
    rowsText.join(',\\n') +
    '\\n};\\n';

  camaleon.log('Exportado RGB565 ' + maxW + 'x' + maxH + ' (' + values.length + ' px)');
  return {
    bytes: new TextEncoder().encode(header),
    mimeType: 'text/plain;charset=utf-8',
    extension: 'h',
  };
});
`;

export const CAMALEON_PLUGIN_SDK_DTS = `/**
 * Camaleon Studio Open-Source Plugin SDK v2 Type Definitions
 * Drop this file alongside your plugin index.js for autocomplete in VS Code / TypeScript.
 */

export type PluginPermission =
  | 'pixels:read'
  | 'pixels:write'
  | 'layers:read'
  | 'layers:write'
  | 'network';

export interface SafePluginDocumentSnapshot {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly dpi: number;
  readonly activeLayerId: string;
  readonly selectionBounds: { x: number; y: number; width: number; height: number } | null;
  readonly layers: ReadonlyArray<{
    id: string;
    name: string;
    type: string;
    visible: boolean;
    locked: boolean;
    opacity: number;
    blendMode: string;
    x: number;
    y: number;
    width: number;
    height: number;
    parentId: string | null;
  }>;
  readonly activeLayerPixels?: {
    width: number;
    height: number;
    data: Uint8ClampedArray;
  };
}

export type PluginCommandMutation =
  | {
      type: 'create-raster-layer';
      name: string;
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
      x?: number;
      y?: number;
      opacity?: number;
      blendMode?: string;
    }
  | {
      type: 'create-text-layer';
      name: string;
      text: string;
      x: number;
      y: number;
      fontSize?: number;
      color?: string;
    }
  | {
      type: 'create-shape-layer';
      name: string;
      shapeType: 'rect' | 'circle' | 'star' | 'polygon';
      x: number;
      y: number;
      width: number;
      height: number;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
    }
  | {
      type: 'update-layer-pixels';
      layerId: string;
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
    }
  | {
      type: 'update-layer-meta';
      layerId: string;
      name?: string;
      visible?: boolean;
      opacity?: number;
      blendMode?: string;
    }
  | { type: 'delete-layer'; layerId: string }
  | { type: 'notify'; message: string };

export type PluginPanelUiBlock =
  | { type: 'metric'; label: string; value: string }
  | { type: 'text'; title?: string; body: string }
  | { type: 'swatches'; title?: string; colors: Array<{ hex: string; label?: string }> }
  | { type: 'code'; title?: string; language?: string; content: string };

export interface CamaleonWorkerApi {
  readonly apiVersion: 2;
  registerFilter(
    id: string,
    handler: (ctx: {
      readonly width: number;
      readonly height: number;
      readonly data: Uint8ClampedArray;
      readonly params: Readonly<Record<string, number | string | boolean>>;
    }) => void | Uint8ClampedArray | Promise<void | Uint8ClampedArray>
  ): void;
  registerCommand(
    id: string,
    handler: (
      doc: SafePluginDocumentSnapshot
    ) => PluginCommandMutation[] | Promise<PluginCommandMutation[]>
  ): void;
  registerPanel(
    id: string,
    handler: (ctx: {
      readonly actionId: string;
      readonly doc: SafePluginDocumentSnapshot;
      readonly params: Readonly<Record<string, number | string | boolean>>;
      readonly activeLayerPixels?: { width: number; height: number; data: Uint8ClampedArray };
    }) =>
      | { blocks?: PluginPanelUiBlock[]; mutations?: PluginCommandMutation[] }
      | Promise<{ blocks?: PluginPanelUiBlock[]; mutations?: PluginCommandMutation[] }>
  ): void;
  registerExporter(
    id: string,
    handler: (ctx: {
      readonly width: number;
      readonly height: number;
      readonly data: Uint8ClampedArray;
      readonly name: string;
      readonly params: Readonly<Record<string, number | string | boolean>>;
    }) =>
      | { bytes: Uint8Array | string; mimeType?: string; extension?: string }
      | Promise<{ bytes: Uint8Array | string; mimeType?: string; extension?: string }>
  ): void;
  log(...args: unknown[]): void;
}

declare const camaleon: CamaleonWorkerApi;
`;

export function createStarterPluginPackage(): ParsedPluginPackage {
  return {
    manifest: STARTER_DUOTONE_MANIFEST,
    sourceCode: STARTER_DUOTONE_SOURCE,
    sourceKind: 'starter-sdk',
    sourceFileName: 'camaleon-starter-duotone.js',
  };
}

export function createStarterStudioPackPackage(): ParsedPluginPackage {
  return {
    manifest: STARTER_STUDIO_PACK_MANIFEST,
    sourceCode: STARTER_STUDIO_PACK_SOURCE,
    sourceKind: 'starter-sdk',
    sourceFileName: 'camaleon-starter-studio-pack.js',
  };
}

export async function createStarterPluginZipBlob(): Promise<Blob> {
  const JSZipMod = await import('jszip');
  const JSZip = JSZipMod.default;
  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(STARTER_STUDIO_PACK_MANIFEST, null, 2));
  zip.file('index.js', STARTER_STUDIO_PACK_SOURCE);
  zip.file('camaleon-plugin-sdk.d.ts', CAMALEON_PLUGIN_SDK_DTS);
  zip.file(
    'examples/duotone-v1.js',
    STARTER_DUOTONE_SOURCE
  );
  zip.file(
    'README.md',
    `# Camaleon Studio Plugin SDK v2\n\n` +
      `Plantilla oficial de código abierto para crear plugins de Camaleon Studio.\n\n` +
      `## Archivos incluidos\n` +
      `- \`manifest.json\`: declara ID, versión, permisos solicitados y contribuciones (\`filters\`, \`commands\`, \`panels\`, \`exporters\`).\n` +
      `- \`index.js\`: ejemplo completo SDK v2 con \`registerPanel\`, \`registerExporter\` y \`camaleon.log\`.\n` +
      `- \`camaleon-plugin-sdk.d.ts\`: definiciones TypeScript completas del SDK v2.\n` +
      `- \`examples/duotone-v1.js\`: ejemplo compacto en un solo archivo con \`registerFilter\` y \`registerCommand\`.\n`
  );
  return zip.generateAsync({ type: 'blob' });
}

export async function createPluginCplugBlob(
  manifest: CamaleonPluginManifest,
  sourceCode: string,
  readmeMarkdown?: string
): Promise<Blob> {
  const JSZipMod = await import('jszip');
  const JSZip = JSZipMod.default;
  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file(manifest.entry || 'index.js', sourceCode);
  zip.file(
    'README.md',
    readmeMarkdown ??
      `# ${manifest.name}\n\n` +
        `${manifest.description}\n\n` +
        `- ID: \`${manifest.id}\`\n` +
        `- Versión: \`${manifest.version}\` (API v${manifest.apiVersion})\n` +
        `- Autor: ${manifest.author}\n` +
        `- Permisos declarados: ${manifest.permissions.join(', ') || 'ninguno'}\n`
  );
  return zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });
}
