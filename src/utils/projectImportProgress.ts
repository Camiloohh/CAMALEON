import { stripProjectFileExtension } from './localFileAccess';

export type ProjectImportLogStatus = 'pending' | 'active' | 'done' | 'error';

export interface ProjectImportLogEntry {
  id: string;
  label: string;
  detail?: string;
  status: ProjectImportLogStatus;
}

export interface ProjectImportProgressEvent {
  stepId: string;
  label: string;
  detail?: string;
  percent: number;
  status?: ProjectImportLogStatus;
}

export interface ProjectImportProgressState {
  isOpen: boolean;
  fileName: string;
  format: 'cami' | 'psd';
  percent: number;
  currentStageTitle: string;
  errorMessage: string | null;
  logs: ProjectImportLogEntry[];
}

export function resolveImportedProjectDocumentName(
  manifestDocumentName: string | undefined | null,
  importedFileName?: string | null
): string {
  const trimmedFile = (importedFileName || '').trim();
  if (trimmedFile) {
    return stripProjectFileExtension(trimmedFile);
  }
  const trimmedManifest = (manifestDocumentName || '').trim();
  return trimmedManifest || 'Proyecto Camaleon';
}

export function createInitialImportProgress(
  fileName: string,
  format: 'cami' | 'psd'
): ProjectImportProgressState {
  return {
    isOpen: true,
    fileName,
    format,
    percent: 4,
    currentStageTitle: 'Leyendo archivo del proyecto...',
    errorMessage: null,
    logs: [
      {
        id: 'read-file',
        label: 'Leyendo archivo del proyecto',
        detail: fileName,
        status: 'active',
      },
    ],
  };
}

export function applyImportProgressEvent(
  prev: ProjectImportProgressState,
  event: ProjectImportProgressEvent
): ProjectImportProgressState {
  const clampedPercent = Math.max(prev.percent, Math.min(99, Math.round(event.percent)));
  const targetStatus: ProjectImportLogStatus = event.status ?? 'active';

  let found = false;
  const nextLogs: ProjectImportLogEntry[] = prev.logs.map(entry => {
    if (entry.id === event.stepId) {
      found = true;
      return {
        ...entry,
        label: event.label,
        detail: event.detail ?? entry.detail,
        status: targetStatus,
      };
    }
    if (entry.status === 'active') {
      return { ...entry, status: 'done' as const };
    }
    return entry;
  });

  if (!found) {
    nextLogs.push({
      id: event.stepId,
      label: event.label,
      detail: event.detail,
      status: targetStatus,
    });
  }

  return {
    ...prev,
    percent: clampedPercent,
    currentStageTitle: event.label,
    logs: nextLogs,
  };
}

export function completeImportProgressState(
  prev: ProjectImportProgressState,
  summaryDetail?: string
): ProjectImportProgressState {
  const finalizedLogs: ProjectImportLogEntry[] = prev.logs.map(entry =>
    entry.status === 'active' || entry.status === 'pending'
      ? { ...entry, status: 'done' as const }
      : entry
  );
  const existingReady = finalizedLogs.findIndex(entry => entry.id === 'ready');
  const readyEntry: ProjectImportLogEntry = {
    id: 'ready',
    label: 'Proyecto cargado en el lienzo',
    detail: summaryDetail,
    status: 'done',
  };
  if (existingReady >= 0) {
    finalizedLogs[existingReady] = readyEntry;
  } else {
    finalizedLogs.push(readyEntry);
  }

  return {
    ...prev,
    percent: 100,
    currentStageTitle: 'Importación completada',
    errorMessage: null,
    logs: finalizedLogs,
  };
}

export function failImportProgressState(
  prev: ProjectImportProgressState,
  errorMessage: string
): ProjectImportProgressState {
  const nextLogs: ProjectImportLogEntry[] = prev.logs.map(entry =>
    entry.status === 'active' ? { ...entry, status: 'error' as const } : entry
  );
  if (!nextLogs.some(entry => entry.status === 'error')) {
    nextLogs.push({
      id: 'import-error',
      label: 'Error durante la importación',
      detail: errorMessage,
      status: 'error',
    });
  }

  return {
    ...prev,
    currentStageTitle: 'No se pudo completar la importación',
    errorMessage,
    logs: nextLogs,
  };
}
