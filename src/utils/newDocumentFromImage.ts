import type { EncodedImageColorMetadata, WorkingColorSpace } from './imageColorManagement';
import type { ColorProfileId } from './colorManagement/types';
import type { DecodedColorManagedResult } from './decodeColorManagedRgba';
import { DocumentOrientation, resolveDocumentOrientation } from './mathExpression';

export const MIN_DOCUMENT_DIMENSION = 10;
export const MAX_DOCUMENT_DIMENSION = 10000;

export interface NewDocumentImagePayload {
  fileName: string;
  dataUrl: string;
  decoded: DecodedColorManagedResult;
}

export interface DerivedDocumentFromImageConfig {
  name: string;
  width: number;
  height: number;
  orientation: DocumentOrientation;
  unit: 'px';
  colorSpace: WorkingColorSpace;
  backgroundColor: 'transparent';
}

export function resolveCleanProjectNameFromFileName(fileName: string): string {
  const stripped = (fileName || '').replace(/\.[^/.]+$/, '').trim();
  return stripped || 'Sin Título-1';
}

/**
 * Fits an image's pixel dimensions inside Camaleon's document dimension bounds [10..10000]
 * while preserving the original aspect ratio when scaling is necessary.
 */
export function fitImageDimensionsToDocumentLimits(
  rawWidth: number,
  rawHeight: number
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(rawWidth));
  const safeH = Math.max(1, Math.round(rawHeight));

  if (
    safeW >= MIN_DOCUMENT_DIMENSION &&
    safeW <= MAX_DOCUMENT_DIMENSION &&
    safeH >= MIN_DOCUMENT_DIMENSION &&
    safeH <= MAX_DOCUMENT_DIMENSION
  ) {
    return { width: safeW, height: safeH };
  }

  let scale = 1;
  if (safeW > MAX_DOCUMENT_DIMENSION || safeH > MAX_DOCUMENT_DIMENSION) {
    scale = Math.min(MAX_DOCUMENT_DIMENSION / safeW, MAX_DOCUMENT_DIMENSION / safeH);
  } else if (safeW < MIN_DOCUMENT_DIMENSION || safeH < MIN_DOCUMENT_DIMENSION) {
    scale = Math.max(MIN_DOCUMENT_DIMENSION / safeW, MIN_DOCUMENT_DIMENSION / safeH);
    const maxAfterScale = Math.max(safeW * scale, safeH * scale);
    if (maxAfterScale > MAX_DOCUMENT_DIMENSION) {
      scale = MAX_DOCUMENT_DIMENSION / Math.max(safeW, safeH);
    }
  }

  return {
    width: Math.max(MIN_DOCUMENT_DIMENSION, Math.min(MAX_DOCUMENT_DIMENSION, Math.round(safeW * scale))),
    height: Math.max(MIN_DOCUMENT_DIMENSION, Math.min(MAX_DOCUMENT_DIMENSION, Math.round(safeH * scale))),
  };
}

export function resolveWorkingColorSpaceFromImageMeta(
  metadata: Pick<EncodedImageColorMetadata, 'detectedSpace' | 'isWideGamut'>,
  detectedSourceProfileId?: ColorProfileId
): WorkingColorSpace {
  const wideProfileIds = new Set<string>([
    'display-p3',
    'adobe-rgb',
    'prophoto-rgb',
    'rec2020',
  ]);
  if (
    metadata.isWideGamut ||
    wideProfileIds.has(metadata.detectedSpace) ||
    (detectedSourceProfileId && wideProfileIds.has(detectedSourceProfileId))
  ) {
    return 'display-p3';
  }
  return 'srgb';
}

export function deriveNewDocumentConfigFromImage(params: {
  fileName: string;
  width: number;
  height: number;
  metadata: Pick<EncodedImageColorMetadata, 'detectedSpace' | 'isWideGamut'>;
  detectedSourceProfileId?: ColorProfileId;
}): DerivedDocumentFromImageConfig {
  const fitted = fitImageDimensionsToDocumentLimits(params.width, params.height);
  const colorSpace = resolveWorkingColorSpaceFromImageMeta(
    params.metadata,
    params.detectedSourceProfileId
  );
  return {
    name: resolveCleanProjectNameFromFileName(params.fileName),
    width: fitted.width,
    height: fitted.height,
    orientation: resolveDocumentOrientation(fitted.width, fitted.height),
    unit: 'px',
    colorSpace,
    backgroundColor: 'transparent',
  };
}
