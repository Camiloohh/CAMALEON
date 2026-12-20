/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type MacroStep =
  | {
      id: string;
      kind: 'resize';
      maxWidth: number;
      maxHeight: number;
      keepAspectRatio: boolean;
    }
  | {
      id: string;
      kind: 'brightness';
      /** -100 to +100 */
      amount: number;
    }
  | {
      id: string;
      kind: 'contrast';
      /** -100 to +100 */
      amount: number;
    }
  | {
      id: string;
      kind: 'grayscale';
    }
  | {
      id: string;
      kind: 'invert';
    }
  | {
      id: string;
      kind: 'opacity';
      /** 0 to 100 */
      percent: number;
    }
  | {
      id: string;
      kind: 'watermark-text';
      text: string;
      position: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left' | 'center';
      opacityPercent: number;
      colorHex: string;
    };

export type MacroExportFormat = 'png' | 'jpeg' | 'webp' | 'avif';

export interface ActionMacro {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  steps: MacroStep[];
  defaultExportFormat?: MacroExportFormat;
}

export interface RgbaImageBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const MACROS_STORAGE_KEY = 'camaleon_macros_v1';

export const DEFAULT_STARTER_MACROS: ReadonlyArray<ActionMacro> = [
  {
    id: 'starter-web-optimized',
    name: 'Optimizar para web (1600px + contraste)',
    description: 'Ajusta el tamaño máximo a 1600px y aplica +8 de contraste.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    defaultExportFormat: 'webp',
    steps: [
      { id: 's1', kind: 'resize', maxWidth: 1600, maxHeight: 1600, keepAspectRatio: true },
      { id: 's2', kind: 'contrast', amount: 8 },
    ],
  },
  {
    id: 'starter-editorial-bw',
    name: 'Blanco y negro editorial',
    description: 'Convierte a escala de grises y añade micro-contraste.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    defaultExportFormat: 'png',
    steps: [
      { id: 's1', kind: 'grayscale' },
      { id: 's2', kind: 'contrast', amount: 18 },
    ],
  },
];

export function describeMacroStep(step: MacroStep): string {
  switch (step.kind) {
    case 'resize':
      return `Redimensionar (máx. ${step.maxWidth}×${step.maxHeight}px${step.keepAspectRatio ? ', prop.' : ''})`;
    case 'brightness':
      return `Brillo ${step.amount >= 0 ? `+${step.amount}` : step.amount}`;
    case 'contrast':
      return `Contraste ${step.amount >= 0 ? `+${step.amount}` : step.amount}`;
    case 'grayscale':
      return 'Escala de grises';
    case 'invert':
      return 'Invertir colores';
    case 'opacity':
      return `Opacidad ${step.percent}%`;
    case 'watermark-text':
      return `Marca de agua "${step.text}" (${step.opacityPercent}%)`;
  }
}

function clampByte(n: number): number {
  if (n <= 0) return 0;
  if (n >= 255) return 255;
  return Math.round(n);
}

export function computeTargetDimensions(
  srcW: number,
  srcH: number,
  maxWidth: number,
  maxHeight: number,
  keepAspectRatio: boolean
): { width: number; height: number } {
  const safeMaxW = Math.max(1, Math.round(maxWidth));
  const safeMaxH = Math.max(1, Math.round(maxHeight));
  if (!keepAspectRatio) {
    return { width: safeMaxW, height: safeMaxH };
  }
  const scale = Math.min(safeMaxW / Math.max(1, srcW), safeMaxH / Math.max(1, srcH), 1);
  return {
    width: Math.max(1, Math.round(srcW * scale)),
    height: Math.max(1, Math.round(srcH * scale)),
  };
}

export function resizeRgbaBilinear(
  src: RgbaImageBuffer,
  targetWidth: number,
  targetHeight: number
): RgbaImageBuffer {
  const dstW = Math.max(1, Math.round(targetWidth));
  const dstH = Math.max(1, Math.round(targetHeight));
  if (dstW === src.width && dstH === src.height) {
    return { width: src.width, height: src.height, data: new Uint8ClampedArray(src.data) };
  }

  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const xRatio = src.width > 1 ? (src.width - 1) / Math.max(1, dstW - 1) : 0;
  const yRatio = src.height > 1 ? (src.height - 1) / Math.max(1, dstH - 1) : 0;

  for (let y = 0; y < dstH; y++) {
    const sy = y * yRatio;
    const y0 = Math.floor(sy);
    const y1 = Math.min(src.height - 1, y0 + 1);
    const fy = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = x * xRatio;
      const x0 = Math.floor(sx);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const fx = sx - x0;

      const i00 = (y0 * src.width + x0) * 4;
      const i10 = (y0 * src.width + x1) * 4;
      const i01 = (y1 * src.width + x0) * 4;
      const i11 = (y1 * src.width + x1) * 4;
      const dstIdx = (y * dstW + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src.data[i00 + c] + (src.data[i10 + c] - src.data[i00 + c]) * fx;
        const bot = src.data[i01 + c] + (src.data[i11 + c] - src.data[i01 + c]) * fx;
        out[dstIdx + c] = clampByte(top + (bot - top) * fy);
      }
    }
  }

  return { width: dstW, height: dstH, data: out };
}

export function applyMacroStepToRgba(input: RgbaImageBuffer, step: MacroStep): RgbaImageBuffer {
  if (step.kind === 'resize') {
    const dims = computeTargetDimensions(
      input.width,
      input.height,
      step.maxWidth,
      step.maxHeight,
      step.keepAspectRatio
    );
    return resizeRgbaBilinear(input, dims.width, dims.height);
  }

  const out = new Uint8ClampedArray(input.data);
  if (step.kind === 'brightness') {
    const delta = (Math.max(-100, Math.min(100, step.amount)) / 100) * 255;
    for (let i = 0; i < out.length; i += 4) {
      out[i] = clampByte(out[i] + delta);
      out[i + 1] = clampByte(out[i + 1] + delta);
      out[i + 2] = clampByte(out[i + 2] + delta);
    }
  } else if (step.kind === 'contrast') {
    const c = Math.max(-100, Math.min(100, step.amount)) * 2.55;
    const factor = (259 * (c + 255)) / (255 * (259 - c));
    for (let i = 0; i < out.length; i += 4) {
      out[i] = clampByte(factor * (out[i] - 128) + 128);
      out[i + 1] = clampByte(factor * (out[i + 1] - 128) + 128);
      out[i + 2] = clampByte(factor * (out[i + 2] - 128) + 128);
    }
  } else if (step.kind === 'grayscale') {
    for (let i = 0; i < out.length; i += 4) {
      const lum = clampByte(0.2126 * out[i] + 0.7152 * out[i + 1] + 0.0722 * out[i + 2]);
      out[i] = lum;
      out[i + 1] = lum;
      out[i + 2] = lum;
    }
  } else if (step.kind === 'invert') {
    for (let i = 0; i < out.length; i += 4) {
      out[i] = 255 - out[i];
      out[i + 1] = 255 - out[i + 1];
      out[i + 2] = 255 - out[i + 2];
    }
  } else if (step.kind === 'opacity') {
    const mult = Math.max(0, Math.min(100, step.percent)) / 100;
    for (let i = 0; i < out.length; i += 4) {
      out[i + 3] = clampByte(out[i + 3] * mult);
    }
  }
  // watermark-text is rendered by the canvas overlay stage during browser batch runs
  return { width: input.width, height: input.height, data: out };
}

export function runMacroOnRgba(
  input: RgbaImageBuffer,
  steps: ReadonlyArray<MacroStep>
): RgbaImageBuffer {
  let current: RgbaImageBuffer = {
    width: input.width,
    height: input.height,
    data: new Uint8ClampedArray(input.data),
  };
  for (const step of steps) {
    current = applyMacroStepToRgba(current, step);
  }
  return current;
}

export function loadSavedMacros(
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): ActionMacro[] {
  if (!storage) return DEFAULT_STARTER_MACROS.map(m => ({ ...m, steps: m.steps.map(s => ({ ...s })) }));
  try {
    const raw = storage.getItem(MACROS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_STARTER_MACROS.map(m => ({ ...m, steps: m.steps.map(s => ({ ...s })) }));
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return DEFAULT_STARTER_MACROS.map(m => ({ ...m, steps: m.steps.map(s => ({ ...s })) }));
    }
    return parsed.filter(
      (item): item is ActionMacro =>
        typeof item === 'object' &&
        item !== null &&
        typeof item.id === 'string' &&
        typeof item.name === 'string' &&
        Array.isArray(item.steps)
    );
  } catch {
    return DEFAULT_STARTER_MACROS.map(m => ({ ...m, steps: m.steps.map(s => ({ ...s })) }));
  }
}

export function saveMacros(
  macros: ActionMacro[],
  storage: StorageLike | null = typeof window !== 'undefined' ? window.localStorage : null
): void {
  if (!storage) return;
  try {
    storage.setItem(MACROS_STORAGE_KEY, JSON.stringify(macros));
  } catch {
    // ignore storage quota errors gracefully
  }
}
