/**
 * File System Access API wrapper with clean graceful fallback for browsers or iframes
 * where native disk handles are unavailable or restricted.
 */

export interface LocalFileWritable {
  write: (data: Blob | ArrayBuffer | Uint8Array | string) => Promise<void>;
  close: () => Promise<void>;
}

export interface LocalFileHandle {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<LocalFileWritable>;
  queryPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

export type PickSaveHandleResult =
  | { status: 'ok'; handle: LocalFileHandle }
  | { status: 'cancelled' }
  | { status: 'unsupported' };

export type PickOpenHandleResult =
  | { status: 'ok'; file: File; handle: LocalFileHandle | null }
  | { status: 'cancelled' }
  | { status: 'unsupported' };

export type WriteHandleResult = 'ok' | 'permission-denied' | 'error';

interface PickerWindowLike {
  showOpenFilePicker?: (options?: Record<string, unknown>) => Promise<LocalFileHandle[]>;
  showSaveFilePicker?: (options?: Record<string, unknown>) => Promise<LocalFileHandle>;
}

export function isFileSystemAccessSupported(win: PickerWindowLike | undefined = typeof window !== 'undefined' ? (window as unknown as PickerWindowLike) : undefined): boolean {
  if (!win) return false;
  return typeof win.showOpenFilePicker === 'function' && typeof win.showSaveFilePicker === 'function';
}

export function isCamaleonProjectFileName(fileName: string): boolean {
  const lower = fileName.trim().toLowerCase();
  return lower.endsWith('.cami') || lower.endsWith('.camaleon');
}

export function stripProjectFileExtension(fileName: string): string {
  return fileName.replace(/\.(cami|camaleon|psd)$/i, '').trim() || 'proyecto';
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && 'name' in err && (err as { name?: string }).name === 'AbortError');
}

function isSecurityOrUnsupportedError(err: unknown): boolean {
  if (!err || typeof err !== 'object' || !('name' in err)) return false;
  const name = (err as { name?: string }).name;
  return name === 'SecurityError' || name === 'NotAllowedError' || name === 'TypeError';
}

export async function pickOpenLocalProjectOrPsd(
  win: PickerWindowLike | undefined = typeof window !== 'undefined' ? (window as unknown as PickerWindowLike) : undefined,
  includeImages = false
): Promise<PickOpenHandleResult> {
  if (!win || typeof win.showOpenFilePicker !== 'function') {
    return { status: 'unsupported' };
  }
  try {
    const handles = await win.showOpenFilePicker({
      multiple: false,
      excludeAcceptAllOption: false,
      types: [
        {
          description: includeImages ? 'Proyectos e imágenes' : 'Proyectos Camaleon y Photoshop (.cami, .psd)',
          accept: {
            'application/zip': ['.cami', '.camaleon'],
            'image/vnd.adobe.photoshop': ['.psd'],
            ...(includeImages ? { 'image/*': ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp'] } : {}),
          },
        },
      ],
    });
    const handle = handles?.[0];
    if (!handle) return { status: 'cancelled' };
    const file = await handle.getFile();
    return {
      status: 'ok',
      file,
      handle: isCamaleonProjectFileName(file.name) ? handle : null,
    };
  } catch (err) {
    if (isAbortError(err)) return { status: 'cancelled' };
    if (isSecurityOrUnsupportedError(err)) return { status: 'unsupported' };
    return { status: 'unsupported' };
  }
}

export async function pickSaveLocalProjectHandle(
  suggestedName: string,
  win: PickerWindowLike | undefined = typeof window !== 'undefined' ? (window as unknown as PickerWindowLike) : undefined
): Promise<PickSaveHandleResult> {
  if (!win || typeof win.showSaveFilePicker !== 'function') {
    return { status: 'unsupported' };
  }
  const cleanBase = stripProjectFileExtension(suggestedName).replace(/[\\/:*?"<>|]/g, '_') || 'proyecto';
  try {
    const handle = await win.showSaveFilePicker({
      suggestedName: `${cleanBase}.cami`,
      excludeAcceptAllOption: false,
      types: [
        {
          description: 'Proyecto Camaleon (.cami)',
          accept: {
            'application/zip': ['.cami', '.camaleon'],
          },
        },
      ],
    });
    if (!handle) return { status: 'cancelled' };
    return { status: 'ok', handle };
  } catch (err) {
    if (isAbortError(err)) return { status: 'cancelled' };
    if (isSecurityOrUnsupportedError(err)) return { status: 'unsupported' };
    return { status: 'unsupported' };
  }
}

export async function writeBlobToLocalFileHandle(
  handle: LocalFileHandle,
  blob: Blob
): Promise<WriteHandleResult> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted') {
        if (typeof handle.requestPermission === 'function') {
          const requested = await handle.requestPermission({ mode: 'readwrite' });
          if (requested !== 'granted') return 'permission-denied';
        } else {
          return 'permission-denied';
        }
      }
    }
    const writable = await handle.createWritable();
    try {
      await writable.write(blob);
      await writable.close();
      return 'ok';
    } catch (writeErr) {
      try {
        await writable.close();
      } catch {
        // ignore close failure after write error
      }
      throw writeErr;
    }
  } catch (err) {
    if (isSecurityOrUnsupportedError(err)) return 'permission-denied';
    console.error('Error writing to local file handle:', err);
    return 'error';
  }
}

/**
 * Streams binary chunks directly into a linked `LocalFileHandle`'s `FileSystemWritableFileStream`
 * so exporting large `.cami` projects avoids holding a second full archive Blob in JS memory.
 */
export async function streamToLocalFileHandle(
  handle: LocalFileHandle,
  writerFn: (writeChunk: (chunk: Uint8Array) => Promise<void>) => Promise<void>
): Promise<WriteHandleResult> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state !== 'granted') {
        if (typeof handle.requestPermission === 'function') {
          const requested = await handle.requestPermission({ mode: 'readwrite' });
          if (requested !== 'granted') return 'permission-denied';
        } else {
          return 'permission-denied';
        }
      }
    }
    const writable = await handle.createWritable();
    try {
      await writerFn(async chunk => {
        if (chunk.byteLength === 0) return;
        await writable.write(new Uint8Array(chunk));
      });
      await writable.close();
      return 'ok';
    } catch (writeErr) {
      try {
        await writable.close();
      } catch {
        // ignore close failure after write error
      }
      throw writeErr;
    }
  } catch (err) {
    if (isSecurityOrUnsupportedError(err)) return 'permission-denied';
    console.error('Error streaming to local file handle:', err);
    return 'error';
  }
}

