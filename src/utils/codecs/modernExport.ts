/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface SpriteInputFrame {
  id: string;
  name: string;
  width: number;
  height: number;
  rgba?: Uint8ClampedArray;
}

export interface SpriteSheetFrameRect {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpriteSheetLayout {
  width: number;
  height: number;
  padding: number;
  columns: number;
  frames: SpriteSheetFrameRect[];
}

export interface SpriteSheetAtlasJson {
  frames: Record<
    string,
    {
      frame: { x: number; y: number; w: number; h: number };
      rotated: false;
      trimmed: false;
      spriteSourceSize: { x: number; y: number; w: number; h: number };
      sourceSize: { w: number; h: number };
    }
  >;
  meta: {
    app: 'Camaleon Studio';
    version: '1.0';
    image: string;
    size: { w: number; h: number };
    scale: '1';
  };
}

export interface SliceRect {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function isAvifEncodeSupported(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 4;
  return await new Promise<boolean>(resolve => {
    try {
      canvas.toBlob(
        blob => resolve(Boolean(blob && blob.type === 'image/avif' && blob.size > 0)),
        'image/avif',
        0.8
      );
    } catch {
      resolve(false);
    }
  });
}

export function buildSpriteSheetLayout(
  frames: ReadonlyArray<SpriteInputFrame>,
  options: { columns?: number; padding?: number } = {}
): SpriteSheetLayout {
  const padding = Math.max(0, Math.round(options.padding ?? 2));
  if (frames.length === 0) {
    return { width: 1, height: 1, padding, columns: 1, frames: [] };
  }

  const columns = Math.max(
    1,
    Math.min(frames.length, Math.round(options.columns ?? Math.ceil(Math.sqrt(frames.length))))
  );
  const rows = Math.ceil(frames.length / columns);
  const colWidths = new Array<number>(columns).fill(0);
  const rowHeights = new Array<number>(rows).fill(0);

  frames.forEach((f, idx) => {
    const col = idx % columns;
    const row = Math.floor(idx / columns);
    colWidths[col] = Math.max(colWidths[col], Math.max(1, Math.round(f.width)));
    rowHeights[row] = Math.max(rowHeights[row], Math.max(1, Math.round(f.height)));
  });

  const colOffsets: number[] = [];
  let cursorX = padding;
  for (let c = 0; c < columns; c++) {
    colOffsets.push(cursorX);
    cursorX += colWidths[c] + padding;
  }

  const rowOffsets: number[] = [];
  let cursorY = padding;
  for (let r = 0; r < rows; r++) {
    rowOffsets.push(cursorY);
    cursorY += rowHeights[r] + padding;
  }

  const placed: SpriteSheetFrameRect[] = frames.map((f, idx) => {
    const col = idx % columns;
    const row = Math.floor(idx / columns);
    return {
      id: f.id,
      name: f.name,
      x: colOffsets[col],
      y: rowOffsets[row],
      width: Math.max(1, Math.round(f.width)),
      height: Math.max(1, Math.round(f.height)),
    };
  });

  return {
    width: Math.max(1, cursorX),
    height: Math.max(1, cursorY),
    padding,
    columns,
    frames: placed,
  };
}

export function renderSpriteSheetRgba(
  frames: ReadonlyArray<SpriteInputFrame & { rgba: Uint8ClampedArray }>,
  options: { columns?: number; padding?: number } = {}
): { width: number; height: number; rgba: Uint8ClampedArray; layout: SpriteSheetLayout } {
  const layout = buildSpriteSheetLayout(frames, options);
  const rgba = new Uint8ClampedArray(layout.width * layout.height * 4);

  frames.forEach((frame, idx) => {
    const rect = layout.frames[idx];
    for (let y = 0; y < rect.height; y++) {
      const srcStart = y * rect.width * 4;
      const srcEnd = srcStart + rect.width * 4;
      const dstStart = ((rect.y + y) * layout.width + rect.x) * 4;
      if (srcEnd <= frame.rgba.length && dstStart + rect.width * 4 <= rgba.length) {
        rgba.set(frame.rgba.subarray(srcStart, srcEnd), dstStart);
      }
    }
  });

  return { width: layout.width, height: layout.height, rgba, layout };
}

export function buildSpriteSheetAtlasJson(
  layout: SpriteSheetLayout,
  imageFileName: string
): SpriteSheetAtlasJson {
  const frames: SpriteSheetAtlasJson['frames'] = {};
  const used = new Map<string, number>();

  for (const rect of layout.frames) {
    const base = rect.name.trim() || rect.id;
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    const key = count === 0 ? base : `${base}_${count + 1}`;
    frames[key] = {
      frame: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: rect.width, h: rect.height },
      sourceSize: { w: rect.width, h: rect.height },
    };
  }

  return {
    frames,
    meta: {
      app: 'Camaleon Studio',
      version: '1.0',
      image: imageFileName,
      size: { w: layout.width, h: layout.height },
      scale: '1',
    },
  };
}

export function buildGridSlices(
  docWidth: number,
  docHeight: number,
  columns: number,
  rows: number,
  baseName = 'slice'
): SliceRect[] {
  const cols = Math.max(1, Math.round(columns));
  const rws = Math.max(1, Math.round(rows));
  const w = Math.max(1, Math.round(docWidth));
  const h = Math.max(1, Math.round(docHeight));

  const slices: SliceRect[] = [];
  for (let r = 0; r < rws; r++) {
    const y0 = Math.floor((r * h) / rws);
    const y1 = Math.floor(((r + 1) * h) / rws);
    for (let c = 0; c < cols; c++) {
      const x0 = Math.floor((c * w) / cols);
      const x1 = Math.floor(((c + 1) * w) / cols);
      slices.push({
        name: `${baseName}_r${r + 1}_c${c + 1}`,
        x: x0,
        y: y0,
        width: Math.max(1, x1 - x0),
        height: Math.max(1, y1 - y0),
      });
    }
  }
  return slices;
}
