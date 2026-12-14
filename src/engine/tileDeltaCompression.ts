/**
 * Fast synchronous lossless RGBA PackBits-32 delta codec and time-sliced idle compressor
 * for Camaleon Undo/Redo tile deltas. Reduces large 4K history stacks from gigabytes
 * down to compact compressed pixel runs during browser idle periods.
 */
import type { CompressedTileEntry, TileSurfaceDelta } from './TiledSurface';
import type { HistorySnapshot } from '../state/historyMachine';

/**
 * Encodes an RGBA buffer using 32-bit pixel PackBits runs (4-byte pixels),
 * lossless for any buffer whose byteLength is a multiple of 4 (plus exact byte fallback).
 * Format:
 * - byte[0] = 1 (PackBits32 marker)
 * - stream of control bytes:
 *   - c >= 0 && c <= 127: literal count = c + 1 pixels (4 * (c+1) bytes follow)
 *   - c >= 128 && c <= 255: run count = (256 - c) + 1 pixels (4 bytes follow)
 */
export function compressTileRgba(src: Uint8ClampedArray): Uint8Array {
  const byteLen = src.byteLength;
  if (byteLen === 0) return new Uint8Array([0]);
  if ((byteLen & 3) !== 0) {
    const out = new Uint8Array(1 + byteLen);
    out[0] = 0;
    out.set(src, 1);
    return out;
  }

  const pixelCount = byteLen >> 2;
  // Worst-case size: 1 header + ~1 control byte per 128 pixels + byteLen
  const worstLen = 1 + pixelCount + byteLen + 8;
  const out = new Uint8Array(worstLen);
  out[0] = 1;
  let outPos = 1;

  let i = 0;
  while (i < pixelCount) {
    const pOff = i * 4;
    const r0 = src[pOff];
    const g0 = src[pOff + 1];
    const b0 = src[pOff + 2];
    const a0 = src[pOff + 3];

    let runLen = 1;
    const maxRun = Math.min(128, pixelCount - i);
    while (runLen < maxRun) {
      const q = (i + runLen) * 4;
      if (src[q] !== r0 || src[q + 1] !== g0 || src[q + 2] !== b0 || src[q + 3] !== a0) {
        break;
      }
      runLen++;
    }

    if (runLen >= 2) {
      out[outPos++] = 256 - (runLen - 1);
      out[outPos++] = r0;
      out[outPos++] = g0;
      out[outPos++] = b0;
      out[outPos++] = a0;
      i += runLen;
    } else {
      const litStart = i;
      let litLen = 1;
      const maxLit = Math.min(128, pixelCount - i);
      while (litLen < maxLit) {
        const cur = i + litLen;
        if (cur + 1 < pixelCount) {
          const q0 = cur * 4;
          const q1 = q0 + 4;
          if (
            src[q0] === src[q1] &&
            src[q0 + 1] === src[q1 + 1] &&
            src[q0 + 2] === src[q1 + 2] &&
            src[q0 + 3] === src[q1 + 3]
          ) {
            break;
          }
        }
        litLen++;
      }

      out[outPos++] = litLen - 1;
      const startByte = litStart * 4;
      const copyBytes = litLen * 4;
      out.set(src.subarray(startByte, startByte + copyBytes), outPos);
      outPos += copyBytes;
      i += litLen;
    }
  }

  return out.subarray(0, outPos).slice();
}

export function decompressTileRgba(
  packed: Uint8Array,
  expectedBytes: number
): Uint8ClampedArray {
  if (packed.length === 0 || expectedBytes === 0) {
    return new Uint8ClampedArray(expectedBytes);
  }
  const mode = packed[0];
  if (mode === 0) {
    const out = new Uint8ClampedArray(expectedBytes);
    out.set(packed.subarray(1, 1 + Math.min(expectedBytes, packed.length - 1)));
    return out;
  }

  const out = new Uint8ClampedArray(expectedBytes);
  let inPos = 1;
  let outPos = 0;
  const packedLen = packed.length;

  while (inPos < packedLen && outPos < expectedBytes) {
    const ctrl = packed[inPos++];
    if (ctrl <= 127) {
      const litBytes = (ctrl + 1) * 4;
      const copyLen = Math.min(litBytes, expectedBytes - outPos, packedLen - inPos);
      out.set(packed.subarray(inPos, inPos + copyLen), outPos);
      inPos += litBytes;
      outPos += copyLen;
    } else {
      const runCount = 256 - ctrl + 1;
      const r = packed[inPos++];
      const g = packed[inPos++];
      const b = packed[inPos++];
      const a = packed[inPos++];
      const endPos = Math.min(expectedBytes, outPos + runCount * 4);
      while (outPos < endPos) {
        out[outPos] = r;
        out[outPos + 1] = g;
        out[outPos + 2] = b;
        out[outPos + 3] = a;
        outPos += 4;
      }
    }
  }

  return out;
}

export function compressDeltaInPlace(delta: TileSurfaceDelta): boolean {
  if (delta.isCompressed) return false;

  const compressedBefore: CompressedTileEntry[] = delta.compressedBeforeTiles
    ? [...delta.compressedBeforeTiles]
    : [];
  const nextBeforeNulls: Array<[number, Uint8ClampedArray | null]> = [];
  for (const [key, buf] of delta.beforeTiles) {
    if (buf === null) {
      nextBeforeNulls.push([key, null]);
    } else {
      compressedBefore.push({
        key,
        expectedBytes: buf.byteLength,
        packed: compressTileRgba(buf),
      });
    }
  }

  const compressedAfter: CompressedTileEntry[] = delta.compressedAfterTiles
    ? [...delta.compressedAfterTiles]
    : [];
  const nextAfterNulls: Array<[number, Uint8ClampedArray | null]> = [];
  for (const [key, buf] of delta.afterTiles) {
    if (buf === null) {
      nextAfterNulls.push([key, null]);
    } else {
      compressedAfter.push({
        key,
        expectedBytes: buf.byteLength,
        packed: compressTileRgba(buf),
      });
    }
  }

  let compressedCleared: CompressedTileEntry[] | undefined = delta.compressedClearedTilesBefore;
  if (delta.clearedTilesBefore && delta.clearedTilesBefore.length > 0) {
    compressedCleared = delta.clearedTilesBefore.map(([key, buf]) => ({
      key,
      expectedBytes: buf.byteLength,
      packed: compressTileRgba(buf),
    }));
    delta.clearedTilesBefore = undefined;
  }

  delta.beforeTiles = nextBeforeNulls;
  delta.afterTiles = nextAfterNulls;
  if (compressedBefore.length > 0) delta.compressedBeforeTiles = compressedBefore;
  if (compressedAfter.length > 0) delta.compressedAfterTiles = compressedAfter;
  if (compressedCleared && compressedCleared.length > 0) {
    delta.compressedClearedTilesBefore = compressedCleared;
  }
  delta.isCompressed = true;
  return true;
}

/**
 * Compresses older history snapshots outside `[currentIndex - keepRecentRadius, currentIndex + keepRecentRadius]`
 * within a small time budget so main-thread idle compression never causes frame hitches.
 */
export function compressOldHistoryDeltas(
  stack: HistorySnapshot[],
  currentIndex: number,
  keepRecentRadius = 2,
  timeBudgetMs = 8
): { compressedCount: number; hasMoreWork: boolean } {
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let compressedCount = 0;

  for (let i = 0; i < stack.length; i++) {
    if (Math.abs(i - currentIndex) <= keepRecentRadius) continue;
    const snap = stack[i];
    if (!snap?.deltas) continue;
    for (const delta of snap.deltas) {
      if (delta.isCompressed) continue;
      if (compressDeltaInPlace(delta)) {
        compressedCount++;
      }
      const elapsed =
        (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      if (elapsed >= timeBudgetMs) {
        return { compressedCount, hasMoreWork: true };
      }
    }
  }

  return { compressedCount, hasMoreWork: false };
}
