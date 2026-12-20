/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { DocumentSettings, Layer } from '../types/editor';

export interface ProjectStarterTemplate {
  id: string;
  name: string;
  subtitle: string;
  category: 'social' | 'print' | 'pbr' | 'ui';
  accentColor: string;
  width: number;
  height: number;
  dpi: number;
  unit: 'px' | 'mm';
  colorLabel: string;
  hasProceduralPbr?: boolean;
}

export const PROJECT_STARTER_TEMPLATES: ReadonlyArray<ProjectStarterTemplate> = [
  {
    id: 'social-square',
    name: 'Post Redes Sociales',
    subtitle: 'Cuadrado 1:1 con titular y acento',
    category: 'social',
    accentColor: '#90de4d',
    width: 1080,
    height: 1080,
    dpi: 72,
    unit: 'px',
    colorLabel: 'sRGB',
  },
  {
    id: 'youtube-thumbnail',
    name: 'Miniatura YouTube',
    subtitle: 'Alto contraste 16:9 listo para título',
    category: 'social',
    accentColor: '#ff7056',
    width: 1280,
    height: 720,
    dpi: 72,
    unit: 'px',
    colorLabel: '16:9 sRGB',
  },
  {
    id: 'poster-cmyk-a3',
    name: 'Póster Editorial A3',
    subtitle: 'Retícula impresa de 300 DPI',
    category: 'print',
    accentColor: '#f5b942',
    width: 1480,
    height: 2100,
    dpi: 300,
    unit: 'mm',
    colorLabel: '300 DPI',
  },
  {
    id: 'pbr-material-1k',
    name: 'Material PBR 1K',
    subtitle: 'Albedo, Normal y Roughness listos para 3D',
    category: 'pbr',
    accentColor: '#5fc9ff',
    width: 1024,
    height: 1024,
    dpi: 72,
    unit: 'px',
    colorLabel: 'PBR 3D',
    hasProceduralPbr: true,
  },
  {
    id: 'ui-kit-desktop',
    name: 'UI Kit Escritorio',
    subtitle: 'Lienzo 1440×900 con tarjetas base',
    category: 'ui',
    accentColor: '#c08bff',
    width: 1440,
    height: 900,
    dpi: 72,
    unit: 'px',
    colorLabel: 'sRGB',
  },
];

export interface BuiltStarterTemplate {
  doc: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  pbrBuffers?: {
    size: number;
    albedo: Uint8ClampedArray;
    normal: Uint8ClampedArray;
    roughness: Uint8ClampedArray;
    height: Uint8ClampedArray;
  };
}

function makeColorFillLayer(id: string, name: string, color: string): Layer {
  return {
    id,
    name,
    type: 'adjustment',
    adjustmentData: { type: 'color-fill', color },
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
  };
}

function makeShapeLayer(
  id: string,
  name: string,
  shapeType: 'rect' | 'ellipse' | 'star',
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  opts?: { rotation?: number; stroke?: string; strokeWidth?: number; opacity?: number; sides?: number }
): Layer {
  return {
    id,
    name,
    type: 'shape',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    objects: [
      {
        id: `${id}_obj`,
        type: 'shape',
        shapeType,
        x,
        y,
        width,
        height,
        rotation: opts?.rotation ?? 0,
        fill,
        stroke: opts?.stroke ?? 'none',
        strokeWidth: opts?.strokeWidth ?? 0,
        opacity: opts?.opacity ?? 1,
        sides: opts?.sides,
      },
    ],
  };
}

function makeTextLayer(
  id: string,
  name: string,
  text: string,
  x: number,
  y: number,
  width: number,
  fontSize: number,
  fill: string
): Layer {
  return {
    id,
    name,
    type: 'text',
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    x: 0,
    y: 0,
    objects: [
      {
        id: `${id}_obj`,
        type: 'text',
        text,
        x,
        y,
        width,
        height: Math.round(fontSize * 1.4),
        rotation: 0,
        fill,
        stroke: 'none',
        strokeWidth: 0,
        opacity: 1,
        fontSize,
        fontFamily: 'Inter, sans-serif',
        fontWeight: 'bold',
        textAlign: 'left',
      },
    ],
  };
}

/**
 * Generates compact procedural tileable PBR maps (brushed ceramic / stone weave)
 * so opening the Material PBR 1K template immediately renders rich depth in the 3D viewer.
 */
export function buildProceduralPbrTemplateBuffers(size = 256) {
  const s = Math.max(64, Math.min(512, Math.round(size)));
  const heights = new Float32Array(s * s);
  const albedo = new Uint8ClampedArray(s * s * 4);
  const roughness = new Uint8ClampedArray(s * s * 4);
  const height = new Uint8ClampedArray(s * s * 4);
  const normal = new Uint8ClampedArray(s * s * 4);

  for (let y = 0; y < s; y++) {
    const v = (y / s) * Math.PI * 2;
    for (let x = 0; x < s; x++) {
      const u = (x / s) * Math.PI * 2;
      const cellX = ((x % 64) - 32) / 32;
      const cellY = ((y % 64) - 32) / 32;
      const bevel = Math.max(0, 1 - Math.max(Math.abs(cellX), Math.abs(cellY)));
      const ridge = Math.min(1, bevel * 5.2);
      const wave = 0.5 + 0.28 * Math.sin(u * 4 + Math.cos(v * 3)) + 0.22 * Math.cos(v * 6 - u * 2);
      const h = Math.max(0, Math.min(1, ridge * 0.72 + wave * 0.28));
      heights[y * s + x] = h;

      const idx = (y * s + x) * 4;
      const hByte = Math.round(h * 255);
      height[idx] = hByte;
      height[idx + 1] = hByte;
      height[idx + 2] = hByte;
      height[idx + 3] = 255;

      // Rich teal-slate tile albedo with warm grout lines
      const grout = ridge < 0.3;
      albedo[idx] = grout ? 52 : Math.round(78 + h * 72 + (wave - 0.5) * 28);
      albedo[idx + 1] = grout ? 58 : Math.round(124 + h * 78);
      albedo[idx + 2] = grout ? 64 : Math.round(138 + h * 68);
      albedo[idx + 3] = 255;

      // Grout is matte/rough, raised tiles are smoother ceramic
      const roughByte = Math.round((grout ? 0.88 : 0.22 + (1 - h) * 0.34) * 255);
      roughness[idx] = roughByte;
      roughness[idx + 1] = roughByte;
      roughness[idx + 2] = roughByte;
      roughness[idx + 3] = 255;
    }
  }

  // Sobel-like periodic tangent normal generation
  const strength = 3.2;
  for (let y = 0; y < s; y++) {
    const ym = (y - 1 + s) % s;
    const yp = (y + 1) % s;
    for (let x = 0; x < s; x++) {
      const xm = (x - 1 + s) % s;
      const xp = (x + 1) % s;
      const dx = (heights[y * s + xp] - heights[y * s + xm]) * strength;
      const dy = (heights[yp * s + x] - heights[ym * s + x]) * strength;
      const len = Math.hypot(-dx, dy, 1) || 1;
      const nx = -dx / len;
      const ny = dy / len;
      const nz = 1 / len;
      const idx = (y * s + x) * 4;
      normal[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normal[idx + 3] = 255;
    }
  }

  return { size: s, albedo, normal, roughness, height };
}

export function buildStarterTemplateDocument(templateId: string): BuiltStarterTemplate | null {
  const tpl = PROJECT_STARTER_TEMPLATES.find(t => t.id === templateId);
  if (!tpl) return null;

  const stamp = `${tpl.id}_${Date.now()}`;
  const doc: DocumentSettings = {
    id: `doc_${stamp}`,
    name: tpl.name,
    mode: 'hybrid',
    width: tpl.width,
    height: tpl.height,
    unit: tpl.unit === 'mm' ? 'mm' : 'px',
    dpi: tpl.dpi,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
    workingProfile: 'srgb',
    blendColorPolicy: 'srgb-companded',
  };

  if (tpl.id === 'social-square') {
    const layers: Layer[] = [
      makeColorFillLayer(`${stamp}_bg`, 'Fondo', '#0f172a'),
      makeShapeLayer(`${stamp}_orb`, 'Acento Circular', 'ellipse', 620, -140, 620, 620, '#90de4d', { opacity: 0.22 }),
      makeShapeLayer(`${stamp}_badge`, 'Franja Acento', 'rect', 110, 290, 200, 14, '#90de4d'),
      makeTextLayer(`${stamp}_title`, 'Titular Principal', 'Diseña sin límites', 110, 340, 860, 108, '#f8fafc'),
    ];
    return { doc, layers, activeLayerId: layers[3].id };
  }

  if (tpl.id === 'youtube-thumbnail') {
    const layers: Layer[] = [
      makeColorFillLayer(`${stamp}_bg`, 'Fondo Oscuro', '#12131a'),
      makeShapeLayer(`${stamp}_stripe`, 'Diagonal Energía', 'rect', 760, -80, 640, 900, '#ff7056', { rotation: -12, opacity: 0.88 }),
      makeShapeLayer(`${stamp}_tag`, 'Etiqueta', 'rect', 88, 180, 220, 56, '#90de4d'),
      makeTextLayer(`${stamp}_title`, 'Título Miniatura', 'NUEVO TUTORIAL', 84, 275, 760, 112, '#ffffff'),
    ];
    return { doc, layers, activeLayerId: layers[3].id };
  }

  if (tpl.id === 'poster-cmyk-a3') {
    const layers: Layer[] = [
      makeColorFillLayer(`${stamp}_bg`, 'Papel Editorial', '#f4efe6'),
      makeShapeLayer(`${stamp}_sun`, 'Círculo Central', 'ellipse', 290, 360, 900, 900, '#f5b942', { opacity: 0.92 }),
      makeShapeLayer(`${stamp}_bar`, 'Bloque Base', 'rect', 120, 1420, 1240, 520, '#182026'),
      makeTextLayer(`${stamp}_h1`, 'Título Póster', 'EXPOSICIÓN', 165, 1495, 1120, 140, '#f4efe6'),
      makeTextLayer(`${stamp}_sub`, 'Subtítulo', 'A3 · 300 DPI · Listo para prueba CMYK', 170, 1690, 1120, 52, '#f5b942'),
    ];
    return { doc, layers, activeLayerId: layers[3].id };
  }

  if (tpl.id === 'pbr-material-1k') {
    const pbrBuffers = buildProceduralPbrTemplateBuffers(256);
    const layers: Layer[] = [
      {
        id: `${stamp}_albedo`,
        name: 'BaseColor (Albedo)',
        type: 'raster',
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        x: 0,
        y: 0,
        surfaceWidth: tpl.width,
        surfaceHeight: tpl.height,
      },
      {
        id: `${stamp}_normal`,
        name: 'Normal Map',
        type: 'raster',
        visible: false,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        x: 0,
        y: 0,
        surfaceWidth: tpl.width,
        surfaceHeight: tpl.height,
        technicalMapMeta: {
          role: 'normal',
          filterData: { type: 'normal-map' } as NonNullable<Layer['technicalMapMeta']>['filterData'],
          bitDepth: 8,
          isNonColorData: true,
          autoUpdate: false,
        },
      },
      {
        id: `${stamp}_roughness`,
        name: 'Roughness Map',
        type: 'raster',
        visible: false,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        x: 0,
        y: 0,
        surfaceWidth: tpl.width,
        surfaceHeight: tpl.height,
        technicalMapMeta: {
          role: 'roughness',
          filterData: { type: 'roughness-map' } as NonNullable<Layer['technicalMapMeta']>['filterData'],
          bitDepth: 8,
          isNonColorData: true,
          autoUpdate: false,
        },
      },
      {
        id: `${stamp}_height`,
        name: 'Height Map',
        type: 'raster',
        visible: false,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        x: 0,
        y: 0,
        surfaceWidth: tpl.width,
        surfaceHeight: tpl.height,
        technicalMapMeta: {
          role: 'height',
          filterData: { type: 'height-map' } as NonNullable<Layer['technicalMapMeta']>['filterData'],
          bitDepth: 8,
          isNonColorData: true,
          autoUpdate: false,
        },
      },
    ];
    return { doc, layers, activeLayerId: layers[0].id, pbrBuffers };
  }

  // ui-kit-desktop
  const layers: Layer[] = [
    makeColorFillLayer(`${stamp}_bg`, 'Fondo Interfaz', '#0d1117'),
    makeShapeLayer(`${stamp}_card1`, 'Tarjeta Izquierda', 'rect', 96, 220, 390, 520, '#161b22', { stroke: '#30363d', strokeWidth: 2 }),
    makeShapeLayer(`${stamp}_card2`, 'Tarjeta Centro', 'rect', 525, 220, 390, 520, '#161b22', { stroke: '#c08bff', strokeWidth: 2 }),
    makeShapeLayer(`${stamp}_card3`, 'Tarjeta Derecha', 'rect', 954, 220, 390, 520, '#161b22', { stroke: '#30363d', strokeWidth: 2 }),
    makeTextLayer(`${stamp}_header`, 'Encabezado UI', 'UI Kit · Sistema Base', 96, 96, 780, 64, '#f0f6fc'),
  ];
  return { doc, layers, activeLayerId: layers[4].id };
}
