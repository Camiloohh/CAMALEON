/**
 * Client facade for camiZipWorker.ts with automatic non-worker fallback in Node tests
 * or constrained environments, zero-copy Transferable output chunks, and serialized chunk ordering.
 */
import type { CamiZipWorkerRequest, CamiZipWorkerResponse } from './camiZipWorker';
import {
  assertSafeZipEntryPath,
  createDirectZipArchiveReader,
  DEFAULT_ZIP_STREAM_CHUNK_BYTES,
  StreamingZipWriter,
  ZipArchiveReader,
  ZipByteTracker,
  ZipStreamArchiveLimits,
  ZipWriteEntry,
} from './camiZipStream';

type WorkerReply = Extract<CamiZipWorkerResponse, { type: 'reply' }>;
type WorkerPayload = CamiZipWorkerRequest extends infer T
  ? T extends { id: number }
    ? Omit<T, 'id'>
    : never
  : never;

class CamiZipWorkerClient {
  private worker: Worker | null = null;
  private workerBroken = false;
  private nextReqId = 1;
  private nextSessionId = 1;
  private nextArchiveId = 1;
  private pending = new Map<
    number,
    { resolve: (res: WorkerReply) => void; reject: (err: Error) => void }
  >();
  private writeChunkListeners = new Map<
    number,
    {
      chain: Promise<void>;
      onChunk: (chunk: Uint8Array) => Promise<void> | void;
      onError?: (err: Error) => void;
    }
  >();

  private ensureWorker(): Worker | null {
    if (this.workerBroken) return null;
    if (this.worker) return this.worker;
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
      return null;
    }
    try {
      const worker = new Worker(new URL('./camiZipWorker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = (ev: MessageEvent<CamiZipWorkerResponse>) => {
        const msg = ev.data;
        if (msg.type === 'zip-chunk') {
          const listener = this.writeChunkListeners.get(msg.sessionId);
          if (!listener) return;
          const bytes = new Uint8Array(msg.buffer);
          listener.chain = listener.chain
            .then(() => listener.onChunk(bytes))
            .catch(err => {
              listener.onError?.(err instanceof Error ? err : new Error(String(err)));
            });
          return;
        }
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (!msg.ok) {
          entry.reject(new Error(msg.error || 'Error procesando archivo ZIP'));
          return;
        }
        entry.resolve(msg);
      };
      worker.onerror = () => {
        for (const [, entry] of this.pending) {
          entry.reject(new Error('ZIP worker unavailable'));
        }
        this.pending.clear();
        worker.terminate();
        this.worker = null;
        this.workerBroken = true;
      };
      this.worker = worker;
      return worker;
    } catch {
      this.workerBroken = true;
      return null;
    }
  }

  private callWorker(payload: WorkerPayload, transfer: Transferable[] = []): Promise<WorkerReply> {
    const worker = this.ensureWorker();
    if (!worker) {
      return Promise.reject(new Error('ZIP worker unavailable'));
    }
    const id = this.nextReqId++;
    return new Promise<WorkerReply>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        worker.postMessage({ ...payload, id } as CamiZipWorkerRequest, transfer);
      } catch (err) {
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error('Worker postMessage failed'));
      }
    });
  }

  /**
   * Streams ZIP entries in order using the Web Worker (or direct `fflate` in Node),
   * emitting coalesced ~1 MB chunks to `onChunk`.
   * Copies `entry.data` before Transferable handoff so caller caches (like `camiSaveCache`)
   * are NEVER detached.
   */
  public async writeZipStream(
    entries: readonly ZipWriteEntry[],
    options: {
      coalesceBytes?: number;
      onChunk: (chunk: Uint8Array) => Promise<void> | void;
      onProgress?: (progress01: number) => void;
    }
  ): Promise<void> {
    const worker = this.ensureWorker();
    if (worker) {
      const sessionId = this.nextSessionId++;
      let chunkErr: Error | null = null;
      const listener = {
        chain: Promise.resolve(),
        onChunk: options.onChunk,
        onError: (err: Error) => {
          chunkErr = err;
        },
      };
      this.writeChunkListeners.set(sessionId, listener);
      try {
        await this.callWorker({
          type: 'zip-write-init',
          sessionId,
          coalesceBytes: options.coalesceBytes ?? DEFAULT_ZIP_STREAM_CHUNK_BYTES,
        });

        let totalInput = 0;
        for (let i = 0; i < entries.length; i++) totalInput += entries[i].data.byteLength;
        const denom = Math.max(1, totalInput);
        let processed = 0;

        for (let i = 0; i < entries.length; i++) {
          if (chunkErr) throw chunkErr;
          const entry = entries[i];
          const copy = new Uint8Array(entry.data.byteLength);
          copy.set(entry.data);
          await this.callWorker(
            {
              type: 'zip-write-entry',
              sessionId,
              path: entry.path,
              buffer: copy.buffer,
              compression: entry.compression,
              level: entry.level,
            },
            [copy.buffer]
          );
          await listener.chain;
          if (chunkErr) throw chunkErr;
          processed += entry.data.byteLength;
          options.onProgress?.(Math.min(0.96, processed / denom));
        }

        await this.callWorker({ type: 'zip-write-finish', sessionId });
        await listener.chain;
        if (chunkErr) throw chunkErr;
        options.onProgress?.(1);
        return;
      } catch (err) {
        try {
          await this.callWorker({ type: 'zip-write-abort', sessionId });
        } catch {
          // ignore cleanup failure
        }
        const msg = err instanceof Error ? err.message : '';
        if (msg !== 'ZIP worker unavailable') {
          throw err;
        }
      } finally {
        this.writeChunkListeners.delete(sessionId);
      }
    }

    // Fallback direct fflate async path (Node / unit tests)
    let totalInput = 0;
    for (let i = 0; i < entries.length; i++) totalInput += entries[i].data.byteLength;
    const denom = Math.max(1, totalInput);
    let processed = 0;
    const writer = new StreamingZipWriter({
      coalesceBytes: options.coalesceBytes ?? DEFAULT_ZIP_STREAM_CHUNK_BYTES,
      onChunk: options.onChunk,
    });
    for (let i = 0; i < entries.length; i++) {
      await writer.pushEntry(entries[i]);
      processed += entries[i].data.byteLength;
      options.onProgress?.(Math.min(0.96, processed / denom));
    }
    await writer.finish();
    options.onProgress?.(1);
  }

  public async openArchiveReader(
    file: Blob,
    limits: ZipStreamArchiveLimits
  ): Promise<ZipArchiveReader> {
    const worker = this.ensureWorker();
    if (worker) {
      const archiveId = this.nextArchiveId++;
      try {
        const openRes = await this.callWorker({
          type: 'archive-open',
          archiveId,
          file,
          limits,
        });
        const entryNames = new Set(openRes.entryNames ?? []);
        let closed = false;
        return {
          entryNames,
          hasEntry: (entryPath: string) => {
            const safe = assertSafeZipEntryPath(entryPath);
            return entryNames.has(safe);
          },
          readEntry: async (
            entryPath: string,
            maxBytes: number,
            callLimits: ZipStreamArchiveLimits,
            tracker: ZipByteTracker,
            missingMessage: string
          ) => {
            if (closed) {
              throw new Error('El lector del proyecto ya fue cerrado.');
            }
            const safe = assertSafeZipEntryPath(entryPath);
            if (!entryNames.has(safe)) {
              throw new Error(missingMessage);
            }
            const res = await this.callWorker({
              type: 'archive-read-entry',
              archiveId,
              entryPath: safe,
              maxBytes,
              limits: callLimits,
              totalBytesSoFar: tracker.totalBytes,
              missingMessage,
            });
            const outBytes = new Uint8Array(res.buffer ?? new ArrayBuffer(0));
            tracker.totalBytes = Math.max(
              tracker.totalBytes + outBytes.byteLength,
              res.totalBytesAfter ?? 0
            );
            return outBytes;
          },
          dispose: async () => {
            if (closed) return;
            closed = true;
            try {
              await this.callWorker({ type: 'archive-close', archiveId });
            } catch {
              // ignore dispose error
            }
          },
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg !== 'ZIP worker unavailable') {
          throw err;
        }
      }
    }

    return createDirectZipArchiveReader(file, limits);
  }
}

export const camiZipWorkerClient = new CamiZipWorkerClient();
