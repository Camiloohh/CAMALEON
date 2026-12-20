/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  STARTER_DUOTONE_MANIFEST,
  STARTER_DUOTONE_SOURCE,
  STARTER_STUDIO_PACK_MANIFEST,
  STARTER_STUDIO_PACK_SOURCE,
} from './starterTemplates';
import {
  STARTER_COLOR_HARMONIES_MANIFEST,
  STARTER_COLOR_HARMONIES_SOURCE,
  STARTER_PROCEDURAL_NOISE_MANIFEST,
  STARTER_PROCEDURAL_NOISE_SOURCE,
  STARTER_SOCIAL_GUIDES_MANIFEST,
  STARTER_SOCIAL_GUIDES_SOURCE,
  STARTER_SPRITE_ATLAS_MANIFEST,
  STARTER_SPRITE_ATLAS_SOURCE,
} from './officialStarterPack';
import { CamaleonPluginManifest, ParsedPluginPackage } from './types';

export type CommunityPluginCategory = 'all' | 'filters' | 'panels' | 'exporters';

export interface CommunityPluginCatalogEntry {
  id: string;
  manifest: CamaleonPluginManifest;
  sourceCode: string;
  license: 'Apache-2.0' | 'MIT' | 'BSD-3-Clause';
  categoryTag: 'Filtros' | 'Paneles' | 'Exportadores' | 'Estudio';
  examplePath?: string;
}

export const HALFTONE_RASTER_MANIFEST: CamaleonPluginManifest = {
  id: 'halftone-raster',
  name: 'Trama de Semitono (Halftone)',
  version: '1.0.0',
  apiVersion: 2,
  author: 'Camaleon Community',
  description:
    'Convierte cualquier capa en una trama de semitono editorial de puntos circulares con tinta configurable.',
  entry: 'index.js',
  permissions: ['pixels:read', 'pixels:write'],
  contributes: {
    filters: [
      {
        id: 'halftone-dots',
        name: 'Semitono Editorial (SDK)',
        description: 'Genera puntos proporcionales a la luminancia conservando la silueta alfa.',
        category: 'Estilizado',
        paramsSchema: [
          {
            key: 'cellSize',
            label: 'Tamaño de celda',
            type: 'range',
            min: 4,
            max: 24,
            step: 1,
            default: 8,
            unit: 'px',
          },
          {
            key: 'inkColor',
            label: 'Color de tinta',
            type: 'color',
            default: '#111827',
          },
          {
            key: 'paperColor',
            label: 'Color de papel',
            type: 'color',
            default: '#f8fafc',
          },
          {
            key: 'preserveColor',
            label: 'Conservar matiz original',
            type: 'toggle',
            default: false,
          },
        ],
      },
    ],
  },
};

export const HALFTONE_RASTER_SOURCE = `function parseHex(hex) {
  const clean = String(hex || '#000000').replace('#', '');
  const n = parseInt(clean.length === 6 ? clean : '000000', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

camaleon.registerFilter('halftone-dots', function (ctx) {
  const w = ctx.width;
  const h = ctx.height;
  const data = ctx.data;
  const cell = Math.max(4, Math.min(24, Math.round(Number(ctx.params.cellSize ?? 8))));
  const ink = parseHex(ctx.params.inkColor || '#111827');
  const paper = parseHex(ctx.params.paperColor || '#f8fafc');
  const preserveColor = ctx.params.preserveColor === true;
  const copy = new Uint8ClampedArray(data);
  const maxRadius = cell * 0.56;

  for (let cy = 0; cy < h; cy += cell) {
    const ch = Math.min(cell, h - cy);
    for (let cx = 0; cx < w; cx += cell) {
      const cw = Math.min(cell, w - cx);
      let sumLuma = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;

      for (let py = 0; py < ch; py++) {
        const rowOff = (cy + py) * w * 4;
        for (let px = 0; px < cw; px++) {
          const idx = rowOff + (cx + px) * 4;
          const a = copy[idx + 3];
          if (a === 0) continue;
          const r = copy[idx];
          const g = copy[idx + 1];
          const b = copy[idx + 2];
          sumR += r;
          sumG += g;
          sumB += b;
          sumLuma += (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          count++;
        }
      }

      if (count === 0) continue;
      const avgLuma = sumLuma / count;
      const dotRadius = Math.sqrt(Math.max(0, 1 - avgLuma)) * maxRadius;
      const centerX = cx + cw * 0.5;
      const centerY = cy + ch * 0.5;
      const avgR = Math.round(sumR / count);
      const avgG = Math.round(sumG / count);
      const avgB = Math.round(sumB / count);

      for (let py = 0; py < ch; py++) {
        const y = cy + py;
        const dy = y + 0.5 - centerY;
        const rowOff = y * w * 4;
        for (let px = 0; px < cw; px++) {
          const x = cx + px;
          const idx = rowOff + x * 4;
          if (copy[idx + 3] === 0) continue;
          const dx = x + 0.5 - centerX;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const edge = Math.max(0, Math.min(1, dotRadius - dist + 0.5));
          const dotR = preserveColor ? avgR : ink[0];
          const dotG = preserveColor ? avgG : ink[1];
          const dotB = preserveColor ? avgB : ink[2];

          data[idx] = Math.round(paper[0] + (dotR - paper[0]) * edge);
          data[idx + 1] = Math.round(paper[1] + (dotG - paper[1]) * edge);
          data[idx + 2] = Math.round(paper[2] + (dotB - paper[2]) * edge);
        }
      }
    }
  }
});
`;

export const GRID_GUIDES_PRO_MANIFEST: CamaleonPluginManifest = {
  id: 'grid-guides-pro',
  name: 'Retícula Modular y Márgenes Pro',
  version: '1.0.0',
  apiVersion: 2,
  author: 'Camaleon Community',
  description:
    'Calcula retículas de columnas con medianiles exactos, genera CSS Grid y crea capas guía no destructivas.',
  entry: 'index.js',
  permissions: ['layers:read', 'layers:write'],
  contributes: {
    panels: [
      {
        id: 'modular-grid-builder',
        name: 'Constructor de Retícula',
        description:
          'Diseña columnas y márgenes proporcionales para interfaces, carteles y diseño editorial.',
        paramsSchema: [
          {
            key: 'columns',
            label: 'Columnas',
            type: 'range',
            min: 2,
            max: 12,
            step: 1,
            default: 6,
          },
          {
            key: 'gutter',
            label: 'Medianil (Gutter)',
            type: 'range',
            min: 8,
            max: 64,
            step: 4,
            default: 24,
            unit: 'px',
          },
          {
            key: 'margin',
            label: 'Margen exterior',
            type: 'range',
            min: 16,
            max: 120,
            step: 8,
            default: 48,
            unit: 'px',
          },
          {
            key: 'guideColor',
            label: 'Color de guía',
            type: 'color',
            default: '#38bdf8',
          },
        ],
        actions: [
          {
            id: 'calculate',
            label: 'Calcular métricas',
            variant: 'secondary',
          },
          {
            id: 'insert-grid',
            label: 'Insertar retícula en lienzo',
            variant: 'primary',
          },
        ],
      },
    ],
    commands: [
      {
        id: 'add-safe-margin-frame',
        name: 'Crear marco de área segura (10%)',
        description: 'Añade una capa raster superior con líneas guía de margen seguro al 10%.',
      },
    ],
  },
};

export const GRID_GUIDES_PRO_SOURCE = `function hexToRgb(hex) {
  const clean = String(hex || '#38bdf8').replace('#', '');
  const n = parseInt(clean.length === 6 ? clean : '38bdf8', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function buildGridRaster(width, height, columns, gutter, margin, colorRgb) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const usableW = Math.max(24, width - margin * 2);
  const colW = (usableW - gutter * (columns - 1)) / columns;
  if (colW < 4) return rgba;

  const r = colorRgb[0];
  const g = colorRgb[1];
  const b = colorRgb[2];

  for (let c = 0; c < columns; c++) {
    const x0 = Math.max(0, Math.round(margin + c * (colW + gutter)));
    const x1 = Math.min(width, Math.round(x0 + colW));
    const y0 = Math.max(0, Math.round(margin));
    const y1 = Math.min(height, Math.round(height - margin));

    for (let y = y0; y < y1; y++) {
      const rowOff = y * width * 4;
      const isBorderY = y === y0 || y === y1 - 1;
      for (let x = x0; x < x1; x++) {
        const idx = rowOff + x * 4;
        const isBorderX = x === x0 || x === x1 - 1;
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = isBorderX || isBorderY ? 190 : 38;
      }
    }
  }
  return rgba;
}

camaleon.registerPanel('modular-grid-builder', function (ctx) {
  const columns = Math.max(2, Math.min(12, Math.round(Number(ctx.params.columns ?? 6))));
  const gutter = Math.max(8, Math.round(Number(ctx.params.gutter ?? 24)));
  const margin = Math.max(16, Math.round(Number(ctx.params.margin ?? 48)));
  const colorHex = String(ctx.params.guideColor || '#38bdf8');
  const usableW = Math.max(1, ctx.doc.width - margin * 2);
  const colW = Math.max(1, Math.round((usableW - gutter * (columns - 1)) / columns));

  camaleon.log(
    'Retícula ' + columns + ' cols · ancho col=' + colW + 'px · acción=' + ctx.actionId
  );

  const blocks = [
    {
      type: 'metric',
      label: 'Ancho por columna',
      value: colW + ' px',
    },
    {
      type: 'metric',
      label: 'Área útil interior',
      value: usableW + '×' + Math.max(1, ctx.doc.height - margin * 2) + ' px',
    },
    {
      type: 'code',
      title: 'CSS Grid equivalente',
      language: 'css',
      content:
        '.layout-grid {\\n' +
        '  display: grid;\\n' +
        '  grid-template-columns: repeat(' +
        columns +
        ', minmax(0, 1fr));\\n' +
        '  gap: ' +
        gutter +
        'px;\\n' +
        '  padding: ' +
        margin +
        'px;\\n' +
        '}',
    },
  ];

  const mutations = [];
  if (ctx.actionId === 'insert-grid') {
    const rgba = buildGridRaster(
      ctx.doc.width,
      ctx.doc.height,
      columns,
      gutter,
      margin,
      hexToRgb(colorHex)
    );
    mutations.push({
      type: 'create-raster-layer',
      name: 'Guías Retícula ' + columns + ' Cols',
      width: ctx.doc.width,
      height: ctx.doc.height,
      rgba: rgba,
      opacity: 0.75,
      blendMode: 'normal',
    });
    mutations.push({
      type: 'notify',
      message: 'Retícula de ' + columns + ' columnas añadida como capa guía.',
    });
  }

  return { blocks: blocks, mutations: mutations };
});

camaleon.registerCommand('add-safe-margin-frame', function (doc) {
  const w = Math.max(1, doc.width);
  const h = Math.max(1, doc.height);
  const mx = Math.round(w * 0.1);
  const my = Math.round(h * 0.1);
  const rgba = new Uint8ClampedArray(w * h * 4);

  for (let y = my; y < h - my; y++) {
    for (let x = mx; x < w - mx; x++) {
      if (y !== my && y !== h - my - 1 && x !== mx && x !== w - mx - 1) continue;
      const idx = (y * w + x) * 4;
      rgba[idx] = 144;
      rgba[idx + 1] = 222;
      rgba[idx + 2] = 77;
      rgba[idx + 3] = 220;
    }
  }

  camaleon.log('Área segura 10% creada para', w + 'x' + h);
  return [
    {
      type: 'create-raster-layer',
      name: 'Área Segura (10%)',
      width: w,
      height: h,
      rgba: rgba,
      opacity: 1,
      blendMode: 'normal',
    },
    {
      type: 'notify',
      message: 'Capa guía de área segura creada.',
    },
  ];
});
`;

export const COMMUNITY_PLUGIN_CATALOG: ReadonlyArray<CommunityPluginCatalogEntry> = [
  {
    id: STARTER_STUDIO_PACK_MANIFEST.id,
    manifest: STARTER_STUDIO_PACK_MANIFEST,
    sourceCode: STARTER_STUDIO_PACK_SOURCE,
    license: 'Apache-2.0',
    categoryTag: 'Exportadores',
  },
  {
    id: GRID_GUIDES_PRO_MANIFEST.id,
    manifest: GRID_GUIDES_PRO_MANIFEST,
    sourceCode: GRID_GUIDES_PRO_SOURCE,
    license: 'Apache-2.0',
    categoryTag: 'Paneles',
    examplePath: 'examples/plugins/grid-guides-pro',
  },
  {
    id: HALFTONE_RASTER_MANIFEST.id,
    manifest: HALFTONE_RASTER_MANIFEST,
    sourceCode: HALFTONE_RASTER_SOURCE,
    license: 'Apache-2.0',
    categoryTag: 'Filtros',
    examplePath: 'examples/plugins/halftone-raster',
  },
  {
    id: STARTER_DUOTONE_MANIFEST.id,
    manifest: STARTER_DUOTONE_MANIFEST,
    sourceCode: STARTER_DUOTONE_SOURCE,
    license: 'Apache-2.0',
    categoryTag: 'Filtros',
  },
  {
    id: STARTER_PROCEDURAL_NOISE_MANIFEST.id,
    manifest: STARTER_PROCEDURAL_NOISE_MANIFEST,
    sourceCode: STARTER_PROCEDURAL_NOISE_SOURCE,
    license: 'Apache-2.0',
    categoryTag: 'Filtros',
  },
  {
    id: STARTER_COLOR_HARMONIES_MANIFEST.id,
    manifest: STARTER_COLOR_HARMONIES_MANIFEST,
    sourceCode: STARTER_COLOR_HARMONIES_SOURCE,
    license: 'Apache-2.0',
    categoryTag: 'Paneles',
  },
  {
    id: STARTER_SPRITE_ATLAS_MANIFEST.id,
    manifest: STARTER_SPRITE_ATLAS_MANIFEST,
    sourceCode: STARTER_SPRITE_ATLAS_SOURCE,
    license: 'Apache-2.0',
    categoryTag: 'Exportadores',
  },
  {
    id: STARTER_SOCIAL_GUIDES_MANIFEST.id,
    manifest: STARTER_SOCIAL_GUIDES_MANIFEST,
    sourceCode: STARTER_SOCIAL_GUIDES_SOURCE,
    license: 'Apache-2.0',
    categoryTag: 'Estudio',
  },
];

export function createCatalogPluginPackage(entryId: string): ParsedPluginPackage | null {
  const entry = COMMUNITY_PLUGIN_CATALOG.find(item => item.id === entryId);
  if (!entry) return null;
  return {
    manifest: entry.manifest,
    sourceCode: entry.sourceCode,
    sourceKind: 'starter-sdk',
    sourceFileName: `${entry.manifest.id}-${entry.manifest.version}.cplug`,
  };
}
