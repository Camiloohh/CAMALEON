import type { TechnicalMapBuffer } from './types';
import type { TiledSurface, TileSurfaceDelta } from '../engine/TiledSurface';

type Samples = { indices: Uint32Array; before: Uint16Array; after: Uint16Array };
export type TechnicalMapChange =
  | { layerId: string; kind: 'samples'; tiles: Samples[] }
  | { layerId: string; kind: 'buffer'; before?: TechnicalMapBuffer; after?: TechnicalMapBuffer };

function luminance16(r: number, g: number, b: number): number {
  return Math.round((0.2126 * r + 0.7152 * g + 0.0722 * b) * 257);
}

// A resize or downstream regeneration keeps the full pre/post buffers in history.
// Copy such a buffer only on the first subsequent write.
const shared = new WeakSet<Uint16Array>();
function writable(data: Uint16Array) {
  return shared.has(data) ? data.slice() : data;
}

function appendChange(delta: TileSurfaceDelta, change: TechnicalMapChange) {
  if (change.kind === 'buffer') {
    if (change.before) shared.add(change.before.u16);
    if (change.after) shared.add(change.after.u16);
  }
  (delta.technicalMaps ??= []).push(change);
}


/**
 * In-memory store for high-precision 16-bit PBR buffers (Float/Uint16) indexed by layerId.
 * Keeps genuine 16-bit scalar & vector fidelity intact across Height, Normal, AO, Curvature,
 * Roughness, and Channel Packing pipelines while `TiledSurface` holds the 8-bit GPU preview proxy.
 */
class TechnicalMapStore {
  private buffers = new Map<string, TechnicalMapBuffer>();

  public entries() { return this.buffers.entries(); }

  public has(layerId: string): boolean {
    return this.buffers.has(layerId);
  }

  public get(layerId: string): TechnicalMapBuffer | undefined {
    return this.buffers.get(layerId);
  }

  public set(
    layerId: string,
    width: number,
    height: number,
    channels: 1 | 4,
    bitDepth: 8 | 16,
    u16: Uint16Array
  ): TechnicalMapBuffer {
    const prev = this.buffers.get(layerId);
    const next: TechnicalMapBuffer = {
      width,
      height,
      channels,
      bitDepth,
      u16,
      version: (prev?.version ?? 0) + 1,
    };
    this.buffers.set(layerId, next);
    return next;
  }

  public delete(layerId: string): void {
    this.buffers.delete(layerId);
  }

  public clear(): void {
    this.buffers.clear();
  }

  /** Compatibility path for callers that only have an 8-bit preview. */
  public syncFromRgbaEdit(layerId: string, rgba: Uint8ClampedArray, width: number, height: number): void {
    const prev = this.get(layerId);
    const channels = prev?.channels ?? 1;
    const sameSize = prev && prev.width === width && prev.height === height;
    const u16 = new Uint16Array(width * height * channels);
    for (let i = 0; i < u16.length; i++) {
      const p = i * 4;
      const next = channels === 1 ? luminance16(rgba[p], rgba[p + 1], rgba[p + 2]) : rgba[i] * 257;
      u16[i] = sameSize && Math.round(prev.u16[i] / 257) === Math.round(next / 257)
        ? prev.u16[i] : next;
    }
    this.set(layerId, width, height, channels, prev?.bitDepth ?? 16, u16);
  }

  /** Compare actual before/after preview bytes, including unchanged channels inside a painted tile. */
  public commitStroke(
    layerId: string, surface: TiledSurface, delta: TileSurfaceDelta,
    defaults: { channels: 1 | 4; bitDepth: 8 | 16 }
  ): void {
    const prev = this.get(layerId);
    const { width, height } = surface;
    const { channels, bitDepth } = prev ?? defaults;
    const resized = !prev || prev.width !== width || prev.height !== height;
    const u16 = resized ? new Uint16Array(width * height * channels) : writable(prev.u16);
    if (resized && prev && surface.expansionOffset) {
      const { x, y } = surface.expansionOffset;
      const [r, g, b, a] = delta.prevDefaultFill;
      if (channels === 1) u16.fill(luminance16(r, g, b));
      else if (r || g || b || a) {
        const fill = Uint16Array.of(r * 257, g * 257, b * 257, a * 257);
        for (let i = 0; i < u16.length; i += 4) u16.set(fill, i);
      }
      for (let row = 0; row < prev.height; row++) {
        const start = row * prev.width * channels;
        u16.set(prev.u16.subarray(start, start + prev.width * channels), ((row + y) * width + x) * channels);
      }
    }
    const initialize = resized && (!prev || !surface.expansionOffset);
    const all = initialize || delta.resetOnForward ||
      delta.prevDefaultFill.some((v, i) => v !== delta.nextDefaultFill[i]);
    const before = new Map(delta.clearedTilesBefore ?? delta.beforeTiles);
    const patches: Samples[] = [];
    const updateTile = (key: number) => {
      const tc = surface.getTileCoordsByKey(key);
      const oldTile = before.has(key) ? before.get(key) : delta.resetOnForward ? null : surface.tiles.get(key);
      const newTile = surface.tiles.get(key);
      const indices: number[] = [];
      const from: number[] = [];
      const to: number[] = [];
      const update = (index: number, value: number) => {
        if (u16[index] === value) return;
        if (!resized) {
          indices.push(index);
          from.push(u16[index]);
          to.push(value);
        }
        u16[index] = value;
      };
      for (let y = 0; y < tc.height; y++) {
        for (let x = 0; x < tc.width; x++) {
          const i = ((tc.y + y) * width + tc.x + x) * channels;
          const p = (y * tc.width + x) * surface.channels;
          const a = oldTile ?? delta.prevDefaultFill;
          const b = newTile ?? delta.nextDefaultFill;
          const pa = oldTile ? p : 0;
          const pb = newTile ? p : 0;
          if (channels === 1) {
            if (surface.channels === 1) {
              if (initialize || a[pa] !== b[pb]) update(i, b[pb] * 257);
            } else if (initialize || a[pa] !== b[pb] || a[pa + 1] !== b[pb + 1] || a[pa + 2] !== b[pb + 2]) {
              update(i, luminance16(b[pb], b[pb + 1], b[pb + 2]));
            }
          } else {
            for (let c = 0; c < 4; c++) {
              if (initialize || a[pa + c] !== b[pb + c]) update(i + c, b[pb + c] * 257);
            }
          }
        }
      }
      if (indices.length) patches.push({
        indices: Uint32Array.from(indices), before: Uint16Array.from(from), after: Uint16Array.from(to),
      });
    };
    if (all) {
      for (let key = 0; key < surface.cols * surface.rows; key++) updateTile(key);
    } else {
      for (const key of before.keys()) updateTile(key);
    }
    if (resized) {
      const after = this.set(layerId, width, height, channels, bitDepth, u16);
      appendChange(delta, { kind: 'buffer', layerId, before: prev, after });
    } else if (patches.length) {
      this.set(layerId, width, height, channels, bitDepth, u16);
      appendChange(delta, { kind: 'samples', layerId, tiles: patches });
    }
  }

  /** Downstream filters replace whole buffers when a source stroke changes. */
  public trackRecomputed<T>(delta: TileSurfaceDelta, recompute: () => T): T {
    const before = new Map(this.buffers);
    const result = recompute();
    for (const [layerId, after] of this.buffers) {
      const prev = before.get(layerId);
      if (prev !== after) appendChange(delta, { kind: 'buffer', layerId, before: prev, after });
    }
    return result;
  }

  public replay(change: TechnicalMapChange, direction: 'before' | 'after') {
    const { layerId } = change;
    if (change.kind === 'buffer') {
      const buf = change[direction];
      if (!buf) this.delete(layerId);
      else this.set(layerId, buf.width, buf.height, buf.channels, buf.bitDepth, buf.u16);
      return;
    }
    const buf = this.get(layerId);
    if (!buf) return;
    const u16 = writable(buf.u16);
    for (const tile of change.tiles) {
      const values = tile[direction];
      for (let i = 0; i < tile.indices.length; i++) u16[tile.indices[i]] = values[i];
    }
    this.set(layerId, buf.width, buf.height, buf.channels, buf.bitDepth, u16);
  }
}

export const technicalMapStore = new TechnicalMapStore();
