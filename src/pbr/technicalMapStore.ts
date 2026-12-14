import { TechnicalMapBuffer } from './types';

/**
 * In-memory store for high-precision 16-bit PBR buffers (Float/Uint16) indexed by layerId.
 * Keeps genuine 16-bit scalar & vector fidelity intact across Height, Normal, AO, Curvature,
 * Roughness, and Channel Packing pipelines while `TiledSurface` holds the 8-bit GPU preview proxy.
 */
class TechnicalMapStore {
  private buffers = new Map<string, TechnicalMapBuffer>();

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

  /**
   * Synchronizes manual brush/clone edits from an 8-bit TiledSurface back into the
   * 16-bit store when a user paints directly onto a technical layer.
   */
  public syncFromRgbaEdit(layerId: string, rgba: Uint8ClampedArray, width: number, height: number): void {
    const prev = this.buffers.get(layerId);
    const channels: 1 | 4 = prev?.channels ?? 1;
    const bitDepth: 8 | 16 = prev?.bitDepth ?? 16;
    const pxCount = width * height;
    const u16 = new Uint16Array(pxCount * channels);
    if (channels === 1) {
      for (let i = 0; i < pxCount; i++) {
        const p = i * 4;
        const lum = Math.round((0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) * 257);
        u16[i] = Math.max(0, Math.min(65535, lum));
      }
    } else {
      for (let i = 0; i < pxCount * 4; i++) {
        u16[i] = rgba[i] * 257;
      }
    }
    this.set(layerId, width, height, channels, bitDepth, u16);
  }
}

export const technicalMapStore = new TechnicalMapStore();
