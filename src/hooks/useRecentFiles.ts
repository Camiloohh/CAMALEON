import { useEffect, useState } from 'react';
import { loadRecentHandles, readRecentFile } from '../utils/recentFileHandles';
import type { LocalFileHandle } from '../utils/localFileAccess';
import type { RecentProjectEntry } from '../utils/recentProjects';

export function useRecentFiles(recent: RecentProjectEntry[], onError: (message: string) => void) {
  const [handles, setHandles] = useState(() => new Map<string, LocalFileHandle>());
  useEffect(() => {
    if (!recent.some(item => item.fileKey)) return;
    let active = true;
    void loadRecentHandles().then(files => { if (active) setHandles(files); });
    return () => { active = false; };
  }, [recent]);

  async function reopen(handle: LocalFileHandle) {
    try {
      return await readRecentFile(handle);
    } catch {
      // A stale handle should offer the picker on the next click.
      setHandles(previous => new Map([...previous].filter(([, value]) => value !== handle)));
      onError('No se pudo abrir el proyecto. Vuelve a elegir el archivo.');
      return null;
    }
  }
  return { handles, reopen };
}
