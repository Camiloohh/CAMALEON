/**
 * Pure classification & placement helpers for Drag & Drop and System Clipboard Paste.
 */
import { Point } from '../types/editor';
import { computeFittedLayerPlacement, hasSameAspectRatio } from './rasterBounds';

export type DroppedFileKind = 'project' | 'psd' | 'svg' | 'image' | 'unsupported';

const RASTER_EXT_RE = /\.(png|jpe?g|webp|gif|avif|bmp|ico|tiff?|exr|dng|raw|cr2|nef|arw|orf|rw2)$/i;

export function classifyDroppedFile(file: Pick<File, 'name' | 'type'>): DroppedFileKind {
  const name = (file.name || '').trim().toLowerCase();
  const type = (file.type || '').trim().toLowerCase();

  if (name.endsWith('.cami') || name.endsWith('.camaleon')) {
    return 'project';
  }
  if (name.endsWith('.psd') || type === 'image/vnd.adobe.photoshop' || type === 'application/x-photoshop') {
    return 'psd';
  }
  if (name.endsWith('.svg') || type === 'image/svg+xml') {
    return 'svg';
  }
  if (type.startsWith('image/') || RASTER_EXT_RE.test(name)) {
    return 'image';
  }
  return 'unsupported';
}

export function isSvgMarkupString(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return /^<(?:svg|(?:\?xml[\s\S]*?<svg))\b/i.test(trimmed) && /<\/svg>/i.test(trimmed);
}

/**
 * Computes layer placement for an imported or dropped asset.
 * When `dropDocPos` is provided, fits oversized images proportionally and centers the asset
 * on the drop coordinate inside the document; otherwise fits to document center.
 * Assets with exact pixel match or matching aspect ratio fill the document edge-to-edge.
 */
export function computePlacedAssetRect(
  nativeW: number,
  nativeH: number,
  docW: number,
  docH: number,
  dropDocPos?: Point | null,
  staggerIndex = 0
): { x: number; y: number; width: number; height: number } {
  const safeNativeW = Math.max(1, Math.round(nativeW));
  const safeNativeH = Math.max(1, Math.round(nativeH));
  const safeDocW = Math.max(1, Math.round(docW));
  const safeDocH = Math.max(1, Math.round(docH));

  if (hasSameAspectRatio(safeNativeW, safeNativeH, safeDocW, safeDocH)) {
    return {
      x: 0,
      y: 0,
      width: safeDocW,
      height: safeDocH,
    };
  }

  const fitted = computeFittedLayerPlacement(nativeW, nativeH, docW, docH);
  const offset = staggerIndex * 24;
  if (dropDocPos && Number.isFinite(dropDocPos.x) && Number.isFinite(dropDocPos.y)) {
    const cx = dropDocPos.x + offset;
    const cy = dropDocPos.y + offset;
    return {
      x: Math.round(cx - fitted.width / 2),
      y: Math.round(cy - fitted.height / 2),
      width: fitted.width,
      height: fitted.height,
    };
  }
  return {
    x: Math.round(fitted.x + offset),
    y: Math.round(fitted.y + offset),
    width: fitted.width,
    height: fitted.height,
  };
}

export const INTERNAL_CLIPBOARD_MARKER_PREFIX = '__camaleon_sel__:';

export function buildInternalClipboardMarker(clipId: string): string {
  return `${INTERNAL_CLIPBOARD_MARKER_PREFIX}${clipId}`;
}

export function isMatchingInternalClipboardMarker(
  plainText: string | null | undefined,
  currentClipId: string | null | undefined
): boolean {
  if (!plainText || !currentClipId) return false;
  return plainText.trim() === buildInternalClipboardMarker(currentClipId);
}
