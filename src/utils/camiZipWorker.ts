/**
 * Dedicated Web Worker for off-main-thread `.cami` ZIP streaming compression (export)
 * and selective Central-Directory parsing & streaming decompression (import).
 */
import {
  ParsedZipEntryMeta,
  StreamingZipWriter,
  ZipByteTracker,
  ZipStreamArchiveLimits,
  extractZipEntrySafe,
  parseZipCentralDirectory,
} from './camiZipStream';

export type CamiZipWorkerRequest =
  | {
      id: number;
      type: 'zip-write-init';
      sessionId: number;
      coalesceBytes?: number;
    }
  | {
      id: number;
      type: 'zip-write-entry';
      sessionId: number;
      path: string;
      buffer: ArrayBuffer;
      compression: 'STORE' | 'DEFLATE';
      level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
    }
  | {
      id: number;
      type: 'zip-write-finish';
      sessionId: number;
    }
  | {
      id: number;
      type: 'zip-write-abort';
      sessionId: number;
    }
  | {
      id: number;
      type: 'archive-open';
      archiveId: number;
      file: Blob;
      limits: ZipStreamArchiveLimits;
    }
  | {
      id: number;
      type: 'archive-read-entry';
      archiveId: number;
      entryPath: string;
      maxBytes: number;
      limits: ZipStreamArchiveLimits;
      totalBytesSoFar: number;
      missingMessage: string;
    }
  | {
      id: number;
      type: 'archive-close';
      archiveId: number;
    };

export type CamiZipWorkerResponse =
  | {
      type: 'zip-chunk';
      sessionId: number;
      seq: number;
      buffer: ArrayBuffer;
    }
  | {
      type: 'reply';
      id: number;
      ok: boolean;
      error?: string;
      entryNames?: string[];
      buffer?: ArrayBuffer;
      totalBytesAfter?: number;
    };

interface WriteSession {
  writer: StreamingZipWriter;
  nextSeq: number;
}

interface ArchiveSession {
  file: Blob;
  entries: Map<string, ParsedZipEntryMeta>;
  totalBytes: number;
}

const writeSessions = new Map<number, WriteSession>();
const archiveSessions = new Map<number, ArchiveSession>();

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<CamiZipWorkerRequest>) => void) | null;
  postMessage: (msg: CamiZipWorkerResponse, transfer?: Transferable[]) => void;
};

ctx.onmessage = async (ev: MessageEvent<CamiZipWorkerRequest>) => {
  const req = ev.data;
  try {
    switch (req.type) {
      case 'zip-write-init': {
        const sessionId = req.sessionId;
        const session: WriteSession = {
          nextSeq: 0,
          writer: new StreamingZipWriter({
            coalesceBytes: req.coalesceBytes,
            onChunk: chunk => {
              const outBuf =
                chunk.byteOffset === 0 && chunk.byteLength === chunk.buffer.byteLength
                  ? (chunk.buffer as ArrayBuffer)
                  : chunk.slice().buffer;
              const seq = session.nextSeq++;
              ctx.postMessage(
                {
                  type: 'zip-chunk',
                  sessionId,
                  seq,
                  buffer: outBuf,
                },
                [outBuf]
              );
            },
          }),
        };
        writeSessions.set(sessionId, session);
        ctx.postMessage({ type: 'reply', id: req.id, ok: true });
        return;
      }

      case 'zip-write-entry': {
        const session = writeSessions.get(req.sessionId);
        if (!session) {
          throw new Error('Sesión de escritura ZIP no encontrada.');
        }
        await session.writer.pushEntry({
          path: req.path,
          data: new Uint8Array(req.buffer),
          compression: req.compression,
          level: req.level,
        });
        ctx.postMessage({ type: 'reply', id: req.id, ok: true });
        return;
      }

      case 'zip-write-finish': {
        const session = writeSessions.get(req.sessionId);
        if (!session) {
          throw new Error('Sesión de escritura ZIP no encontrada.');
        }
        try {
          await session.writer.finish();
        } finally {
          writeSessions.delete(req.sessionId);
        }
        ctx.postMessage({ type: 'reply', id: req.id, ok: true });
        return;
      }

      case 'zip-write-abort': {
        writeSessions.delete(req.sessionId);
        ctx.postMessage({ type: 'reply', id: req.id, ok: true });
        return;
      }

      case 'archive-open': {
        const entries = await parseZipCentralDirectory(req.file, req.limits);
        archiveSessions.set(req.archiveId, { file: req.file, entries, totalBytes: 0 });
        const entryNames: string[] = [];
        for (const [name, meta] of entries.entries()) {
          if (!meta.isDir) entryNames.push(name);
        }
        ctx.postMessage({ type: 'reply', id: req.id, ok: true, entryNames });
        return;
      }

      case 'archive-read-entry': {
        const session = archiveSessions.get(req.archiveId);
        if (!session) {
          throw new Error('El archivo ZIP ya fue cerrado.');
        }
        const tracker: ZipByteTracker = {
          totalBytes: Math.max(session.totalBytes, req.totalBytesSoFar),
        };
        const bytes = await extractZipEntrySafe(
          session.file,
          session.entries,
          req.entryPath,
          req.maxBytes,
          req.limits,
          tracker,
          req.missingMessage
        );
        session.totalBytes += bytes.byteLength;
        if (session.totalBytes > req.limits.maxUncompressedBytes) {
          throw new Error(
            'El contenido descomprimido del proyecto excede el límite de memoria permitido.'
          );
        }
        const outBuf =
          bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
            ? (bytes.buffer as ArrayBuffer)
            : bytes.slice().buffer;
        ctx.postMessage(
          {
            type: 'reply',
            id: req.id,
            ok: true,
            buffer: outBuf,
            totalBytesAfter: session.totalBytes,
          },
          [outBuf]
        );
        return;
      }

      case 'archive-close': {
        archiveSessions.delete(req.archiveId);
        ctx.postMessage({ type: 'reply', id: req.id, ok: true });
        return;
      }
    }
  } catch (err) {
    ctx.postMessage({
      type: 'reply',
      id: req.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err || 'Error en worker ZIP'),
    });
  }
};
