import {
  BlendMode,
  CustomFont,
  DocumentSettings,
  Layer,
  ProjectManifest,
  SavedSelectionEntry,
  SmartObjectData,
  SpecialEffectLayerMeta,
  VectorObject,
} from '../types/editor';
import {
  encodeRgbaToUncompressedPngDataUrl,
  SurfaceStore,
} from '../engine/SurfaceStore';
import { TiledSurface } from '../engine/TiledSurface';
import { imageWorkerClient } from '../engine/workerClient';
import {
  inferFontMimeType,
  isSafeFontFamilyName,
  normalizeFontMimeType,
  sanitizeFontFamilyName,
} from './fonts';
import { isRasterBackedLayer } from './rasterBounds';
import { sanitizeSvgDataUrl, sanitizeSvgMarkup } from './svgSecurity';
import { PIXEL_ADJUSTMENT_TYPES } from '../types/adjustments';
import { PROFESSIONAL_FILTER_TYPES } from '../filters/types';
import { normalizeFilterData } from '../filters/registry';
import { normalizeFolderColor } from '../constants/folderColors';
import { WorkingColorSpace } from './imageColorManagement';
import type { DecodeColorOptions } from './decodeColorManagedRgba';
import { hasAnyLayerStyleConfigured, normalizeLayerStyles } from './layerStyles';
import { sanitizeOrphanClippingMasks } from './clippingMasks';
import type { ProjectImportProgressEvent } from './projectImportProgress';
import {
  decodeTiledSurfaceBinary,
  inspectCtilHeader,
  isCtilMagic,
} from './camiTilesFormat';
import { getDefaultWorkerConcurrency, runWithConcurrency } from './concurrency';
import {
  assertSafeZipEntryPath,
  ZipArchiveReader,
  ZipByteTracker,
  ZipWriteEntry,
} from './camiZipStream';
import { camiZipWorkerClient } from './camiZipWorkerClient';

const CAMALEON_FORMAT_VERSION = '2.0.0';
const APP_VERSION = '1.0.0';
export const CAMALEON_PROJECT_EXTENSION = '.cami';
export const CAMALEON_PREVIEW_ICON_PATH = 'preview-icon.svg';

function normalizeSpecialEffectMeta(
  meta: SpecialEffectLayerMeta
): SpecialEffectLayerMeta | undefined {
  if (meta.kind === 'lens-flare') {
    const normalized = normalizeFilterData(meta.data, 'lens-flare');
    return normalized?.type === 'lens-flare'
      ? { kind: 'lens-flare', data: normalized }
      : undefined;
  }
  if (meta.kind === 'glassmorphism') {
    const normalized = normalizeFilterData(meta.data, 'glassmorphism');
    return normalized?.type === 'glassmorphism'
      ? { kind: 'glassmorphism', data: normalized }
      : undefined;
  }
  return undefined;
}

import { ProjectImportLimits, PROJECT_IMPORT_LIMITS } from './projectLimits';
export { PROJECT_IMPORT_LIMITS };
export type { ProjectImportLimits };

export interface Pbr16BitBufferPayload {
  width: number;
  height: number;
  channels: 1 | 4;
  bitDepth: 8 | 16;
  u16: Uint16Array;
}

export interface ProjectBinaryAssets {
  layerRaster?: Map<string, Blob | Uint8Array>;
  layerMask?: Map<string, Blob | Uint8Array>;
  layerSmartFiltersMask?: Map<string, Blob | Uint8Array>;
  smartObjectOrigRaster?: Map<string, { data: Blob | Uint8Array; mime: string; ext: string }>;
  savedSelections?: Map<string, Blob | Uint8Array>;
  pbr16Bit?: Map<string, Uint8Array>;
  thumbnail?: Blob | Uint8Array;
}

export interface LoadedBinaryAssets {
  layerRaster: Map<string, { bytes: Uint8Array; mime: string }>;
  layerMask: Map<string, { bytes: Uint8Array; mime: string }>;
  layerSmartFiltersMask: Map<string, { bytes: Uint8Array; mime: string }>;
  smartObjectOrigRaster: Map<string, { bytes: Uint8Array; mime: string }>;
  savedSelections: Map<string, { bytes: Uint8Array; mime: string }>;
}

const CP16_MAGIC = [0x43, 0x50, 0x31, 0x36]; // "CP16"

export function encodePbrU16Binary(buf: Pbr16BitBufferPayload): Uint8Array {
  const sampleCount = buf.width * buf.height * buf.channels;
  const out = new Uint8Array(16 + sampleCount * 2);
  out[0] = CP16_MAGIC[0];
  out[1] = CP16_MAGIC[1];
  out[2] = CP16_MAGIC[2];
  out[3] = CP16_MAGIC[3];
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(4, buf.width, true);
  view.setUint32(8, buf.height, true);
  out[12] = buf.channels;
  out[13] = buf.bitDepth;
  out[14] = 0;
  out[15] = 0;
  const count = Math.min(sampleCount, buf.u16.length);
  for (let i = 0; i < count; i++) {
    view.setUint16(16 + i * 2, buf.u16[i], true);
  }
  return out;
}

export function decodePbrU16Binary(
  bytes: Uint8Array,
  limits: ProjectImportLimits,
  label: string
): Pbr16BitBufferPayload {
  if (
    bytes.byteLength < 16 ||
    bytes[0] !== CP16_MAGIC[0] ||
    bytes[1] !== CP16_MAGIC[1] ||
    bytes[2] !== CP16_MAGIC[2] ||
    bytes[3] !== CP16_MAGIC[3]
  ) {
    throw new Error(`El recurso técnico 16-bit "${label}" tiene cabecera inválida.`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(4, true);
  const height = view.getUint32(8, true);
  const rawChannels = bytes[12];
  const rawBitDepth = bytes[13];
  if (rawChannels !== 1 && rawChannels !== 4) {
    throw new Error(`Cantidad de canales inválida (${rawChannels}) en recurso 16-bit "${label}".`);
  }
  if (rawBitDepth !== 8 && rawBitDepth !== 16) {
    throw new Error(`Profundidad de bits inválida (${rawBitDepth}) en recurso 16-bit "${label}".`);
  }
  assertValidImageDimensions(width, height, limits, label);
  const expectedSamples = width * height * rawChannels;
  const expectedBytes = 16 + expectedSamples * 2;
  if (bytes.byteLength !== expectedBytes) {
    throw new Error(`Longitud corrupta en recurso técnico 16-bit "${label}".`);
  }
  const u16 = new Uint16Array(expectedSamples);
  for (let i = 0; i < expectedSamples; i++) {
    u16[i] = view.getUint16(16 + i * 2, true);
  }
  return {
    width,
    height,
    channels: rawChannels,
    bitDepth: rawBitDepth,
    u16,
  };
}

export type RgbaBytesDecoder = (
  bytes: Uint8Array,
  mimeType: string,
  width: number,
  height: number,
  colorSpaceOrOptions?: WorkingColorSpace | DecodeColorOptions
) => Promise<Uint8ClampedArray>;

export interface ImportProjectOptions {
  limits?: Partial<ProjectImportLimits>;
  rawBinaryAssets?: boolean;
  decodeBytes?: RgbaBytesDecoder;
  onProgress?: (event: ProjectImportProgressEvent) => void;
  lazyHiddenLayers?: boolean;
}

const ALLOWED_LAYER_TYPES = new Set<Layer['type']>([
  'empty',
  'raster',
  'vector',
  'shape',
  'text',
  'group',
  'adjustment',
  'gradient',
  'smart_object',
]);

const ALLOWED_BLEND_MODES = new Set<BlendMode>([
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
]);

const ALLOWED_SMART_ORIG_TYPES = new Set<SmartObjectData['originalType']>([
  'empty',
  'raster',
  'vector',
  'shape',
  'text',
  'adjustment',
  'gradient',
]);

const ALLOWED_GRADIENT_SHAPES = new Set([
  'linear',
  'radial',
  'angular',
  'reflected',
  'diamond',
  'star',
  'heart',
  'rectangular',
]);

const ALLOWED_FONT_FORMATS = new Set([
  'truetype',
  'opentype',
  'woff',
  'woff2',
  'embedded-opentype',
]);
const ALLOWED_FONT_MIMES = new Set([
  '',
  'font/ttf',
  'font/otf',
  'font/woff',
  'font/woff2',
  'font/sfnt',
  'font/truetype',
  'font/opentype',
  'application/x-font-ttf',
  'application/x-font-truetype',
  'application/x-font-opentype',
  'application/x-font-otf',
  'application/x-font-woff',
  'application/x-font-woff2',
  'application/font-ttf',
  'application/font-otf',
  'application/font-woff',
  'application/font-woff2',
  'application/font-sfnt',
  'application/vnd.ms-fontobject',
  'application/octet-stream',
  'binary/octet-stream',
]);

function looksLikeDisguisedMarkup(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 256);
  let head = '';
  for (let i = 0; i < sampleLen; i++) {
    head += String.fromCharCode(bytes[i]);
  }
  const trimmed = head.trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<script') ||
    trimmed.startsWith('<svg') ||
    trimmed.startsWith('<?xml')
  );
}

/**
 * Generates the official Camaleon vector badge SVG (branded in #90de4d emerald green)
 * embedded inside every .cami project container.
 */
export function buildCamaleonPreviewIconSvg(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2222 2222" width="512" height="512">
  <rect x="72" y="72" width="2078" height="2078" rx="440" fill="#141812" stroke="#90de4d" stroke-width="56"/>
  <g transform="translate(0,2222) scale(0.1,-0.1)" fill="#90de4d" stroke="none">
    <path d="M12170 16230 c-170 -16 -248 -60 -257 -143 -5 -46 0 -60 135 -330 77 -155 175 -365 217 -467 117 -284 262 -777 360 -1220 60 -276 66 -301 91 -435 72 -376 91 -502 184 -1170 42 -302 64 -375 137 -450 63 -65 106 -87 408 -210 238 -97 259 -106 365 -161 247 -129 332 -252 360 -525 10 -95 9 -139 -5 -268 -25 -247 -74 -413 -136 -465 -40 -34 -106 -35 -193 -2 -36 14 -113 37 -172 52 -194 48 -381 23 -528 -71 -88 -56 -162 -148 -202 -250 -15 -39 -19 -74 -18 -155 0 -94 3 -111 29 -163 59 -121 159 -195 298 -217 97 -15 198 3 401 71 217 74 417 38 554 -100 89 -89 128 -183 152 -368 36 -273 176 -465 395 -539 69 -23 91 -26 160 -21 108 7 192 41 271 111 135 121 185 308 134 508 -50 200 -141 323 -452 613 -88 82 -98 95 -114 150 l-17 59 42 191 c99 450 126 668 118 949 -7 261 -40 420 -120 581 -87 175 -258 340 -519 498 -38 24 -82 48 -270 152 -91 51 -181 103 -200 115 -126 87 -178 187 -248 475 -53 221 -173 869 -264 1425 -32 197 -92 572 -107 670 -27 181 -81 460 -101 520 -88 267 -234 439 -448 528 -122 50 -299 75 -440 62z"/>
    <path d="M10800 16144 c-114 -18 -372 -102 -455 -148 -71 -39 -119 -103 -135 -181 -19 -92 6 -184 110 -398 71 -146 123 -218 180 -247 71 -36 121 -23 301 83 172 100 302 130 410 92 64 -23 130 -93 173 -184 42 -90 89 -258 84 -304 l-3 -32 -93 -7 c-130 -9 -214 -25 -294 -56 -284 -110 -438 -439 -438 -935 0 -395 100 -837 256 -1136 72 -136 102 -179 188 -265 125 -125 293 -191 424 -168 178 32 286 118 412 330 23 40 46 69 51 65 4 -4 22 -46 39 -92 46 -125 97 -217 159 -283 182 -198 422 -195 521 5 44 90 55 167 42 296 -13 121 -18 145 -113 481 -39 135 -90 328 -115 430 -45 180 -68 280 -159 680 -89 393 -212 836 -311 1121 -185 532 -393 765 -754 844 -108 24 -360 28 -480 9z m848 -1970 c35 -24 75 -146 112 -342 31 -159 26 -285 -13 -362 -54 -106 -154 -180 -243 -180 -51 0 -134 41 -174 86 -125 143 -158 440 -68 618 44 87 116 152 203 184 48 17 157 15 183 -4z"/>
    <path d="M9364 16041 c-166 -40 -294 -201 -379 -476 -21 -66 -41 -124 -45 -128 -4 -5 -31 33 -60 85 -82 144 -127 207 -210 289 -98 97 -182 140 -286 147 -204 13 -357 -132 -452 -428 -17 -52 -32 -103 -34 -113 -6 -34 -23 -13 -59 72 -60 145 -100 218 -153 275 -109 118 -260 152 -452 103 -175 -46 -338 -147 -376 -234 -32 -72 -21 -115 69 -273 284 -497 483 -1059 659 -1856 81 -370 121 -614 195 -1193 41 -327 61 -395 142 -487 112 -127 333 -131 511 -10 131 90 187 195 194 367 5 130 -6 189 -121 631 -47 178 -94 366 -106 418 -11 52 -32 145 -45 205 -48 214 -90 491 -101 675 -23 359 175 441 328 135 87 -174 182 -554 236 -946 11 -79 32 -274 46 -434 14 -159 32 -321 40 -358 39 -187 135 -283 296 -295 211 -15 365 109 399 321 17 108 -15 318 -149 967 -82 402 -116 650 -108 793 6 117 20 162 63 205 30 30 39 34 67 28 53 -11 99 -57 149 -152 141 -266 248 -786 318 -1544 24 -255 46 -367 92 -452 37 -69 80 -108 163 -147 84 -39 170 -55 263 -48 146 11 229 53 273 139 44 86 36 157 -61 533 -93 358 -146 614 -230 1110 -112 660 -228 1153 -337 1428 -147 375 -335 598 -544 646 -50 12 -149 13 -195 2z"/>
    <path d="M13802 15689 c-229 -29 -348 -131 -393 -334 -44 -201 18 -774 155 -1430 169 -807 420 -1307 801 -1596 214 -163 402 -248 566 -257 113 -6 175 14 237 75 57 58 96 145 116 262 20 117 20 194 1 303 -21 120 -50 191 -96 233 -48 43 -94 46 -165 10 -81 -42 -189 -75 -242 -75 -69 0 -165 32 -229 76 -60 41 -121 125 -153 212 -62 165 -99 392 -70 427 18 21 80 19 223 -9 399 -77 558 -71 641 25 48 57 67 125 73 264 14 327 -112 808 -296 1130 -88 155 -184 279 -295 383 -169 158 -391 263 -627 297 -115 16 -150 17 -247 4z m596 -733 c109 -56 190 -176 232 -341 64 -249 21 -366 -131 -365 -68 1 -294 44 -313 60 -52 42 -105 419 -76 539 14 59 50 107 95 128 42 19 134 9 193 -21z"/>
    <path d="M5980 15424 c-150 -29 -196 -39 -265 -61 -209 -67 -545 -240 -708 -366 -162 -125 -230 -278 -198 -449 17 -89 68 -300 92 -381 67 -221 191 -320 324 -258 68 32 137 110 221 251 111 187 212 296 324 349 92 44 193 54 266 26 69 -26 139 -101 184 -199 46 -97 90 -267 90 -347 0 -65 -4 -68 -117 -94 -167 -38 -284 -79 -418 -148 -335 -170 -575 -470 -708 -882 -37 -115 -53 -183 -78 -330 -29 -174 -32 -490 -5 -640 78 -438 314 -675 675 -675 255 0 474 98 741 332 51 45 138 88 179 88 11 0 45 -10 77 -22 146 -56 271 -259 326 -532 28 -137 30 -413 4 -571 -30 -189 -70 -330 -127 -452 -34 -72 -63 -97 -132 -118 -44 -13 -61 -13 -148 0 -316 48 -542 -12 -714 -188 -241 -247 -198 -617 81 -702 130 -39 266 -4 498 129 115 66 193 90 296 90 127 1 225 -43 304 -136 48 -55 72 -108 101 -217 51 -191 130 -296 280 -374 57 -30 65 -32 175 -32 111 0 118 1 185 34 210 104 300 332 225 572 -38 124 -184 301 -322 393 -83 55 -149 116 -164 153 -23 54 -17 96 41 272 104 322 163 590 186 851 14 166 6 591 -15 740 -43 311 -71 448 -142 699 -45 157 -87 346 -174 776 -138 681 -318 1373 -442 1705 -127 338 -254 514 -454 626 -110 61 -206 84 -374 89 -80 2 -156 2 -170 -1z m478 -2199 c40 -50 76 -300 70 -480 -4 -117 -5 -122 -45 -206 -108 -223 -336 -372 -498 -325 -73 22 -125 69 -161 148 -50 111 -46 302 10 439 85 211 272 378 481 430 98 25 120 24 143 -6z"/>
    <path d="M4135 14766 c-62 -15 -135 -47 -200 -88 -180 -114 -461 -393 -696 -693 -357 -455 -608 -833 -773 -1165 -141 -284 -182 -444 -173 -685 9 -266 91 -441 276 -588 184 -146 500 -257 881 -308 355 -48 1023 -28 1250 37 66 19 77 27 97 73 13 32 14 104 4 661 -7 344 -14 641 -17 660 -13 84 -40 79 -146 -26 -68 -66 -104 -93 -162 -119 -240 -111 -503 -28 -657 209 -77 118 -107 291 -74 428 56 233 221 398 438 438 94 17 155 8 333 -51 165 -55 172 -55 213 -4 28 37 35 115 22 267 -33 384 -112 651 -242 823 -97 129 -215 170 -374 131z"/>
    <path d="M15742 14745 c-148 -75 -248 -327 -296 -745 -41 -354 -39 -982 5 -1318 73 -566 245 -948 514 -1147 101 -75 148 -96 273 -125 99 -23 217 13 318 98 194 163 338 557 406 1112 16 134 16 548 -1 655 -43 279 -109 497 -217 720 -165 342 -428 622 -694 740 -53 23 -83 29 -160 32 -87 4 -99 2 -148 -22z m483 -994 c177 -102 285 -381 285 -736 0 -276 -57 -471 -157 -537 -31 -20 -97 -24 -140 -7 -108 41 -217 213 -266 422 -29 127 -32 486 -4 617 25 119 67 202 118 240 54 39 98 39 164 1z"/>
    <path d="M17258 13504 c-25 -28 -34 -60 -47 -159 -6 -49 -16 -121 -21 -160 -5 -38 -19 -137 -30 -220 -27 -190 -55 -377 -111 -735 -11 -69 -26 -168 -34 -220 -8 -52 -35 -216 -61 -365 -95 -549 -98 -579 -65 -650 37 -82 142 -176 296 -264 140 -80 193 -80 232 -1 12 25 27 77 32 115 73 485 115 677 173 790 38 74 43 81 92 117 126 91 277 -38 357 -307 117 -394 198 -906 239 -1503 12 -174 16 -759 6 -902 -19 -275 -69 -659 -110 -845 -8 -33 -19 -87 -26 -120 -73 -346 -171 -666 -315 -1030 -99 -248 -245 -554 -356 -743 -27 -45 -49 -85 -49 -87 0 -9 -149 -243 -228 -360 -181 -267 -426 -570 -631 -779 -295 -302 -585 -545 -866 -727 -38 -25 -83 -54 -100 -65 -103 -66 -356 -194 -468 -235 -44 -16 -91 -36 -105 -43 -15 -7 -85 -28 -157 -45 -71 -17 -146 -36 -165 -41 -69 -18 -284 -30 -391 -20 -96 8 -278 49 -374 83 -139 50 -317 167 -415 275 -169 184 -265 404 -277 638 -10 198 31 365 133 531 52 84 175 203 248 240 130 66 173 77 301 77 111 0 126 -3 209 -34 197 -74 341 -231 400 -439 20 -67 20 -189 2 -257 -48 -179 -204 -293 -330 -240 -47 19 -87 73 -119 160 -44 120 -105 155 -208 121 -71 -24 -140 -93 -164 -164 -41 -125 3 -274 109 -368 102 -89 228 -136 371 -137 88 -1 112 3 197 32 179 61 295 165 394 350 56 105 69 173 69 367 0 187 -1 196 -52 343 -66 191 -257 408 -440 501 -162 83 -276 106 -475 98 -150 -6 -228 -24 -352 -81 -309 -144 -538 -459 -601 -830 -19 -114 -19 -328 0 -442 47 -273 184 -543 375 -740 205 -211 460 -354 766 -429 200 -50 286 -58 524 -52 186 4 222 8 385 42 448 92 856 270 1318 577 420 279 859 688 1228 1143 132 163 320 431 449 640 98 158 256 448 334 610 59 121 82 171 170 373 32 72 82 201 143 367 14 39 29 79 33 90 5 11 22 63 38 115 125 398 173 590 261 1045 36 183 55 329 88 660 24 242 24 1030 0 1260 -33 318 -49 424 -108 730 -102 526 -304 1056 -498 1305 -55 71 -123 140 -161 164 -110 71 -132 79 -210 79 -69 1 -82 -3 -147 -38 -41 -22 -102 -68 -142 -107 -62 -60 -78 -68 -72 -35 1 5 5 34 10 65 5 31 19 120 31 196 19 122 20 148 9 205 -29 161 -178 359 -362 485 -70 48 -150 61 -179 30z"/>
    <path d="M4225 13293 c-80 -42 -119 -108 -120 -203 0 -54 5 -73 28 -113 15 -26 47 -60 69 -75 35 -23 52 -27 108 -27 56 0 73 4 108 27 112 75 131 244 38 346 -53 59 -165 80 -231 45z"/>
  </g>
</svg>`;
}

/**
 * Generates a 256x256 (max side) thumbnail PNG dataUrl from a rendered document canvas,
 * stamping the Camaleon #90de4d emblem in the bottom-right corner for branded project previews.
 */
export async function createBrandedThumbnailDataUrl(
  sourceCanvas: HTMLCanvasElement
): Promise<string> {
  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(1, sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(64, Math.round(sourceCanvas.width * scale));
  const h = Math.max(64, Math.round(sourceCanvas.height * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/png');

  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  const badgeSize = Math.max(28, Math.round(Math.min(w, h) * 0.24));
  const margin = Math.max(6, Math.round(badgeSize * 0.2));
  const bx = w - badgeSize - margin;
  const by = h - badgeSize - margin;

  try {
    const svgText = buildCamaleonPreviewIconSvg();
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 2;
        ctx.drawImage(img, bx, by, badgeSize, badgeSize);
        ctx.restore();
        URL.revokeObjectURL(url);
        resolve();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve();
      };
      img.src = url;
    });
  } catch {
    // Fallback cleanly without blocking save
  }

  return outCanvas.toDataURL('image/png');
}

export interface SerializedSavedSelectionPayload {
  id: string;
  name: string;
  width: number;
  height: number;
  createdAt: string;
  imageDataUrl: string;
}

function parseBase64DataUrl(
  dataUrl: string
): { mime: string; ext: string; base64: string } | null {
  const match = /^data:([^;,]+)(?:;[^;,]+)*;base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64 = match[2];
  let ext = 'bin';
  if (mime === 'image/png') ext = 'png';
  else if (mime === 'image/jpeg' || mime === 'image/jpg') ext = 'jpg';
  else if (mime === 'image/webp') ext = 'webp';
  else if (mime === 'image/svg+xml') ext = 'svg';
  else if (mime === 'font/ttf' || mime === 'application/x-font-ttf' || mime === 'application/x-font-truetype') ext = 'ttf';
  else if (mime === 'font/otf' || mime === 'application/x-font-opentype' || mime === 'application/x-font-otf') ext = 'otf';
  else if (mime === 'font/woff' || mime === 'application/font-woff' || mime === 'application/x-font-woff') ext = 'woff';
  else if (mime === 'font/woff2' || mime === 'application/font-woff2' || mime === 'application/x-font-woff2') ext = 'woff2';
  else if (mime === 'application/vnd.ms-fontobject') ext = 'eot';
  return { mime, ext, base64 };
}

function serializeSvgDataUrlForZip(
  svgDataUrl: string
): { svgText?: string; inline?: string } {
  const safeUrl = sanitizeSvgDataUrl(svgDataUrl);
  const utf8Prefix = 'data:image/svg+xml;utf8,';
  if (safeUrl.startsWith(utf8Prefix)) {
    return { svgText: decodeURIComponent(safeUrl.slice(utf8Prefix.length)) };
  }
  return { inline: safeUrl };
}

function rebuildSvgDataUrlFromText(svgText: string): string {
  return sanitizeSvgMarkup(svgText).sanitizedDataUrl;
}

function isSafeThumbnailDataUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length === 0 || url.length > 32768) return false;
  return /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/i.test(url.trim());
}

const textEncoder = new TextEncoder();

function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  const g = globalThis as unknown as {
    Buffer?: { from: (s: string, enc: string) => Uint8Array };
  };
  if (g.Buffer) {
    return new Uint8Array(g.Buffer.from(clean, 'base64'));
  }
  throw new Error('Decodificador Base64 no disponible.');
}

async function blobOrBytesToUint8Array(data: Blob | Uint8Array): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  const ab = await data.arrayBuffer();
  return new Uint8Array(ab);
}

import { isLayerEffectivelyVisible } from './layerVisibility';
export { isLayerEffectivelyVisible };

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const sub = bytes.subarray(i, i + chunkSize);
      chunks.push(String.fromCharCode(...sub));
    }
    return btoa(chunks.join(''));
  }
  const g = globalThis as unknown as { Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } } };
  if (g.Buffer) {
    return g.Buffer.from(bytes).toString('base64');
  }
  throw new Error('Codificador Base64 no disponible.');
}

function readUInt32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUInt16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUInt16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUInt24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

/**
 * Inspects PNG/JPEG/WebP binary signatures and header dimensions without
 * allocating full decoded pixel buffers, preventing decompression image bombs.
 */
function inspectEncodedRasterHeader(
  bytes: Uint8Array,
  limits: ProjectImportLimits,
  label: string
): { mime: string; width: number; height: number } {
  // 1. PNG
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    const width = readUInt32BE(bytes, 16);
    const height = readUInt32BE(bytes, 20);
    assertValidImageDimensions(width, height, limits, label);
    return { mime: 'image/png', width, height };
  }

  // 2. JPEG
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) break;
      const marker = bytes[offset++];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (offset + 2 > bytes.length) break;
      const segLen = readUInt16BE(bytes, offset);
      if (segLen < 2 || offset + segLen > bytes.length) break;
      // SOF markers containing frame height/width
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (segLen >= 7) {
          const height = readUInt16BE(bytes, offset + 3);
          const width = readUInt16BE(bytes, offset + 5);
          assertValidImageDimensions(width, height, limits, label);
          return { mime: 'image/jpeg', width, height };
        }
      }
      offset += segLen;
    }
    throw new Error(`Encabezado JPEG inválido o incompleto en "${label}".`);
  }

  // 3. WebP (RIFF....WEBP)
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunkTag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    let width = 0;
    let height = 0;
    if (chunkTag === 'VP8X' && bytes.length >= 30) {
      width = readUInt24LE(bytes, 24) + 1;
      height = readUInt24LE(bytes, 27) + 1;
    } else if (chunkTag === 'VP8L' && bytes.length >= 25 && bytes[20] === 0x2f) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      width = 1 + (((b1 & 0x3f) << 8) | b0);
      height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    } else if (chunkTag === 'VP8 ' && bytes.length >= 30) {
      width = readUInt16LE(bytes, 26) & 0x3fff;
      height = readUInt16LE(bytes, 28) & 0x3fff;
    }
    if (width > 0 && height > 0) {
      assertValidImageDimensions(width, height, limits, label);
      return { mime: 'image/webp', width, height };
    }
  }

  throw new Error(`El recurso "${label}" no corresponde a una imagen PNG, JPEG o WebP válida.`);
}

function assertValidImageDimensions(
  width: number,
  height: number,
  limits: ProjectImportLimits,
  label: string
) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1 ||
    width > limits.maxImageDimension ||
    height > limits.maxImageDimension
  ) {
    throw new Error(
      `Las dimensiones de "${label}" (${width}x${height}px) exceden el límite permitido (${limits.maxImageDimension}px).`
    );
  }
  if (width * height > limits.maxPixelsPerSurface) {
    throw new Error(
      `La superficie de "${label}" excede el presupuesto máximo de píxeles permitido.`
    );
  }
}

function inspectSurfaceOrRasterHeader(
  bytes: Uint8Array,
  limits: ProjectImportLimits,
  label: string
): { mime: string; width: number; height: number; isCtil: boolean } {
  if (isCtilMagic(bytes)) {
    const ctil = inspectCtilHeader(bytes, limits, label);
    return {
      mime: 'application/x-camaleon-tiles',
      width: ctil.width,
      height: ctil.height,
      isCtil: true,
    };
  }
  const raster = inspectEncodedRasterHeader(bytes, limits, label);
  return { ...raster, isCtil: false };
}

function classifyBinaryAssetFormat(bytes: Uint8Array): { ext: string; mime: string } {
  if (isCtilMagic(bytes)) {
    return { ext: 'tiles', mime: 'application/x-camaleon-tiles' };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return { ext: 'png', mime: 'image/png' };
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function assertFiniteNumber(val: unknown, label: string, min = -Infinity, max = Infinity): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
    throw new Error(`Valor numérico inválido en "${label}".`);
  }
  return val;
}

function sanitizeVectorObjectsList(
  rawList: unknown,
  limits: ProjectImportLimits,
  label: string
): VectorObject[] {
  if (!Array.isArray(rawList)) {
    throw new Error(`Lista de objetos vectoriales inválida en "${label}".`);
  }
  if (rawList.length > limits.maxVectorObjectsPerLayer) {
    throw new Error(`La capa "${label}" excede el máximo de objetos vectoriales permitidos.`);
  }
  const cloned = JSON.parse(JSON.stringify(rawList)) as VectorObject[];
  for (const obj of cloned) {
    if (!isPlainRecord(obj) || typeof obj.id !== 'string' || !obj.id) {
      throw new Error(`Objeto vectorial inválido en "${label}".`);
    }
    if (obj.svgMarkup && typeof obj.svgMarkup === 'string') {
      const wrapped = sanitizeSvgMarkup(
        `<svg xmlns="http://www.w3.org/2000/svg">${obj.svgMarkup}</svg>`
      ).sanitizedSvg;
      const openEnd = wrapped.indexOf('>');
      const closeStart = wrapped.lastIndexOf('</svg>');
      obj.svgMarkup =
        openEnd !== -1 && closeStart > openEnd ? wrapped.slice(openEnd + 1, closeStart).trim() : '';
    }
  }
  return cloned;
}

export function validateProjectManifest(
  rawManifest: unknown,
  limits: ProjectImportLimits = PROJECT_IMPORT_LIMITS
): ProjectManifest {
  if (!isPlainRecord(rawManifest)) {
    throw new Error('Estructura de proyecto Camaleon corrupta o incompatible.');
  }

  if (typeof rawManifest.version !== 'string' || !rawManifest.version.trim()) {
    throw new Error('El manifiesto del proyecto no indica una versión válida.');
  }
  const majorVer = parseInt(rawManifest.version.split('.')[0], 10);
  if (!Number.isFinite(majorVer) || majorVer < 1 || majorVer > 2) {
    throw new Error(`Versión de archivo .cami no compatible (${rawManifest.version}).`);
  }

  const rawDoc = rawManifest.document;
  if (!isPlainRecord(rawDoc)) {
    throw new Error('Metadatos de documento inválidos en manifest.json.');
  }
  if (typeof rawDoc.id !== 'string' || !rawDoc.id.trim() || rawDoc.id.length > 200) {
    throw new Error('Identificador de documento inválido en manifest.json.');
  }
  if (typeof rawDoc.name !== 'string' || rawDoc.name.length > 500) {
    throw new Error('Nombre de documento inválido en manifest.json.');
  }

  const docWidth = assertFiniteNumber(rawDoc.width, 'document.width', 1, limits.maxImageDimension);
  const docHeight = assertFiniteNumber(rawDoc.height, 'document.height', 1, limits.maxImageDimension);
  assertValidImageDimensions(docWidth, docHeight, limits, 'documento');
  assertFiniteNumber(rawDoc.dpi ?? 72, 'document.dpi', 1, 2400);

  if (rawDoc.mode !== 'hybrid' && rawDoc.mode !== 'raster' && rawDoc.mode !== 'vector') {
    throw new Error('Modo de documento inválido en manifest.json.');
  }
  if (
    rawDoc.unit !== 'px' &&
    rawDoc.unit !== 'mm' &&
    rawDoc.unit !== 'cm' &&
    rawDoc.unit !== 'in'
  ) {
    throw new Error('Unidad de documento inválida en manifest.json.');
  }
  if (rawDoc.colorSpace !== 'srgb' && rawDoc.colorSpace !== 'display-p3') {
    throw new Error('Espacio de color inválido en manifest.json.');
  }
  if (
    rawDoc.workingProfile !== undefined &&
    (typeof rawDoc.workingProfile !== 'string' || rawDoc.workingProfile.length > 128)
  ) {
    throw new Error('Perfil de trabajo inválido en manifest.json.');
  }
  if (
    rawDoc.workingProfileName !== undefined &&
    (typeof rawDoc.workingProfileName !== 'string' || rawDoc.workingProfileName.length > 200)
  ) {
    throw new Error('Nombre de perfil de trabajo inválido en manifest.json.');
  }
  if (rawDoc.workingCustomIccBase64 !== undefined && typeof rawDoc.workingCustomIccBase64 !== 'string') {
    throw new Error('Perfil ICC personalizado de documento inválido en manifest.json.');
  }
  if (
    rawDoc.blendColorPolicy !== undefined &&
    rawDoc.blendColorPolicy !== 'srgb-companded' &&
    rawDoc.blendColorPolicy !== 'linear-rgb'
  ) {
    throw new Error('Política de mezcla de color inválida en manifest.json.');
  }
  if (rawDoc.colorManagementVersion !== undefined) {
    assertFiniteNumber(rawDoc.colorManagementVersion, 'document.colorManagementVersion', 1, 1000);
  }
  if (typeof rawDoc.backgroundColor !== 'string' || rawDoc.backgroundColor.length > 64) {
    throw new Error('Color de fondo inválido en manifest.json.');
  }

  if (!Array.isArray(rawManifest.layers)) {
    throw new Error('La lista de capas del proyecto está corrupta.');
  }
  if (rawManifest.layers.length > limits.maxLayerCount) {
    throw new Error(
      `El proyecto contiene demasiadas capas (${rawManifest.layers.length}, máximo ${limits.maxLayerCount}).`
    );
  }

  const layerById = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < rawManifest.layers.length; i++) {
    const entry = rawManifest.layers[i];
    if (!isPlainRecord(entry)) {
      throw new Error(`Entrada de capa inválida en índice ${i}.`);
    }
    if (typeof entry.id !== 'string' || !entry.id.trim() || entry.id.length > 200) {
      throw new Error(`Identificador de capa inválido en índice ${i}.`);
    }
    if (layerById.has(entry.id)) {
      throw new Error(`Identificador de capa duplicado ("${entry.id}").`);
    }
    if (typeof entry.name !== 'string' || entry.name.length > 500) {
      throw new Error(`Nombre de capa inválido en "${entry.id}".`);
    }
    if (!ALLOWED_LAYER_TYPES.has(entry.type as Layer['type'])) {
      throw new Error(`Tipo de capa no soportado ("${String(entry.type)}") en "${entry.name}".`);
    }
    if (
      entry.folderColor !== undefined &&
      entry.folderColor !== null &&
      (typeof entry.folderColor !== 'string' || entry.folderColor.length > 32)
    ) {
      throw new Error(`Color de carpeta inválido en "${entry.name}".`);
    }
    if (entry.clippingMask !== undefined && typeof entry.clippingMask !== 'boolean') {
      throw new Error(`Valor de máscara de recorte inválido en "${entry.name}".`);
    }
    if (entry.layerStyles !== undefined && !isPlainRecord(entry.layerStyles)) {
      throw new Error(`Estilos de capa inválidos en "${entry.name}".`);
    }
    if (entry.blendMode !== undefined && !ALLOWED_BLEND_MODES.has(entry.blendMode as BlendMode)) {
      throw new Error(`Modo de fusión no permitido en "${entry.name}".`);
    }
    if (entry.opacity !== undefined) {
      assertFiniteNumber(entry.opacity, `${entry.name}.opacity`, 0, 1);
    }
    if (entry.x !== undefined) assertFiniteNumber(entry.x, `${entry.name}.x`, -1_000_000, 1_000_000);
    if (entry.y !== undefined) assertFiniteNumber(entry.y, `${entry.name}.y`, -1_000_000, 1_000_000);
    if (entry.width !== undefined) {
      assertFiniteNumber(entry.width, `${entry.name}.width`, 0.01, limits.maxImageDimension * 8);
    }
    if (entry.height !== undefined) {
      assertFiniteNumber(entry.height, `${entry.name}.height`, 0.01, limits.maxImageDimension * 8);
    }
    if (entry.surfaceWidth !== undefined || entry.surfaceHeight !== undefined) {
      const sw = assertFiniteNumber(
        entry.surfaceWidth ?? docWidth,
        `${entry.name}.surfaceWidth`,
        1,
        limits.maxImageDimension
      );
      const sh = assertFiniteNumber(
        entry.surfaceHeight ?? docHeight,
        `${entry.name}.surfaceHeight`,
        1,
        limits.maxImageDimension
      );
      assertValidImageDimensions(sw, sh, limits, entry.name);
    }
    if (entry.rotation !== undefined) assertFiniteNumber(entry.rotation, `${entry.name}.rotation`, -36000, 36000);
    if (entry.scaleX !== undefined) assertFiniteNumber(entry.scaleX, `${entry.name}.scaleX`, -1000, 1000);
    if (entry.scaleY !== undefined) assertFiniteNumber(entry.scaleY, `${entry.name}.scaleY`, -1000, 1000);

    if (entry.rasterFile !== undefined) assertSafeZipEntryPath(String(entry.rasterFile), `${entry.name}.rasterFile`);
    if (entry.svgFile !== undefined) assertSafeZipEntryPath(String(entry.svgFile), `${entry.name}.svgFile`);
    if (entry.maskFile !== undefined) assertSafeZipEntryPath(String(entry.maskFile), `${entry.name}.maskFile`);
    if (entry.smartFiltersMaskFile !== undefined) {
      assertSafeZipEntryPath(String(entry.smartFiltersMaskFile), `${entry.name}.smartFiltersMaskFile`);
    }
    if (entry.smartObjectOriginalRasterFile !== undefined) {
      assertSafeZipEntryPath(
        String(entry.smartObjectOriginalRasterFile),
        `${entry.name}.smartObjectOriginalRasterFile`
      );
    }
    if (entry.smartObjectOriginalSvgFile !== undefined) {
      assertSafeZipEntryPath(
        String(entry.smartObjectOriginalSvgFile),
        `${entry.name}.smartObjectOriginalSvgFile`
      );
    }

    if (entry.thumbnailUrl !== undefined && entry.thumbnailUrl !== '' && !isSafeThumbnailDataUrl(entry.thumbnailUrl)) {
      throw new Error(`Miniatura inválida en "${entry.name}".`);
    }

    const validateMaskMeta = (maskObj: unknown, maskLabel: string) => {
      if (!isPlainRecord(maskObj) || typeof maskObj.id !== 'string' || !maskObj.id) {
        throw new Error(`Metadatos de máscara inválidos en "${entry.name}".`);
      }
      const mw = assertFiniteNumber(maskObj.width ?? docWidth, `${entry.name}.${maskLabel}.width`, 1, limits.maxImageDimension);
      const mh = assertFiniteNumber(maskObj.height ?? docHeight, `${entry.name}.${maskLabel}.height`, 1, limits.maxImageDimension);
      assertValidImageDimensions(mw, mh, limits, `${maskLabel} de ${entry.name}`);
      if (maskObj.density !== undefined) {
        assertFiniteNumber(maskObj.density, `${entry.name}.${maskLabel}.density`, 0, 100);
      }
      if (maskObj.feather !== undefined) {
        assertFiniteNumber(maskObj.feather, `${entry.name}.${maskLabel}.feather`, 0, 500);
      }
      if (maskObj.expandContract !== undefined) {
        assertFiniteNumber(maskObj.expandContract, `${entry.name}.${maskLabel}.expandContract`, -100, 100);
      }
      if (maskObj.smooth !== undefined) {
        assertFiniteNumber(maskObj.smooth, `${entry.name}.${maskLabel}.smooth`, 0, 100);
      }
      if (
        maskObj.thumbnailUrl !== undefined &&
        maskObj.thumbnailUrl !== '' &&
        !isSafeThumbnailDataUrl(maskObj.thumbnailUrl)
      ) {
        throw new Error(`Miniatura de máscara inválida en "${entry.name}".`);
      }
    };

    if (entry.mask !== undefined) {
      validateMaskMeta(entry.mask, 'mask');
    }

    if (entry.smartFiltersMask !== undefined) {
      validateMaskMeta(entry.smartFiltersMask, 'smartFiltersMask');
    }

    if (entry.smartFilters !== undefined) {
      if (!Array.isArray(entry.smartFilters)) {
        throw new Error(`Lista de filtros inteligentes inválida en "${entry.name}".`);
      }
      if (entry.smartFilters.length > 64) {
        throw new Error(`Demasiados filtros inteligentes en "${entry.name}" (máximo 64).`);
      }
      const allowedFilterTypes = new Set<string>([
        ...PIXEL_ADJUSTMENT_TYPES,
        ...PROFESSIONAL_FILTER_TYPES,
      ]);
      for (let fi = 0; fi < entry.smartFilters.length; fi++) {
        const sf = entry.smartFilters[fi];
        if (!isPlainRecord(sf) || typeof sf.id !== 'string' || !sf.id) {
          throw new Error(`Filtro inteligente inválido en "${entry.name}" (índice ${fi}).`);
        }
        if (typeof sf.type !== 'string' || !allowedFilterTypes.has(sf.type)) {
          throw new Error(`Tipo de filtro inteligente no soportado ("${String(sf.type)}") en "${entry.name}".`);
        }
        if (!isPlainRecord(sf.data)) {
          throw new Error(`Parámetros de filtro inteligentes inválidos en "${entry.name}".`);
        }
        if (sf.opacity !== undefined) {
          assertFiniteNumber(sf.opacity, `${entry.name}.smartFilters[${fi}].opacity`, 0, 1);
        }
        if (sf.blendMode !== undefined && !ALLOWED_BLEND_MODES.has(sf.blendMode as BlendMode)) {
          throw new Error(`Modo de fusión no permitido en filtro inteligente de "${entry.name}".`);
        }
      }
    }

    if (entry.gradientData !== undefined) {
      const gd = entry.gradientData;
      if (!isPlainRecord(gd) || !ALLOWED_GRADIENT_SHAPES.has(String(gd.shape))) {
        throw new Error(`Datos de degradado inválidos en "${entry.name}".`);
      }
      if (gd.mode !== 'smooth' && gd.mode !== 'bands') {
        throw new Error(`Modo de degradado inválido en "${entry.name}".`);
      }
      if (gd.interpolation !== 'rgb' && gd.interpolation !== 'oklab') {
        throw new Error(`Interpolación de degradado inválida en "${entry.name}".`);
      }
      assertFiniteNumber(gd.bandCount ?? 8, `${entry.name}.gradientData.bandCount`, 2, 64);
      assertFiniteNumber(gd.bandHardness ?? 92, `${entry.name}.gradientData.bandHardness`, 0, 100);
      assertFiniteNumber(gd.centerX ?? 0, `${entry.name}.gradientData.centerX`, -1_000_000, 1_000_000);
      assertFiniteNumber(gd.centerY ?? 0, `${entry.name}.gradientData.centerY`, -1_000_000, 1_000_000);
      assertFiniteNumber(gd.endX ?? 0, `${entry.name}.gradientData.endX`, -1_000_000, 1_000_000);
      assertFiniteNumber(gd.endY ?? 0, `${entry.name}.gradientData.endY`, -1_000_000, 1_000_000);
      if (!Array.isArray(gd.colorStops) || gd.colorStops.length < 2 || gd.colorStops.length > 64) {
        throw new Error(`Paradas de color inválidas en "${entry.name}".`);
      }
      if (!Array.isArray(gd.opacityStops) || gd.opacityStops.length < 1 || gd.opacityStops.length > 64) {
        throw new Error(`Paradas de opacidad inválidas en "${entry.name}".`);
      }
    }

    if (entry.smartObjectData !== undefined) {
      if (
        !isPlainRecord(entry.smartObjectData) ||
        !ALLOWED_SMART_ORIG_TYPES.has(
          entry.smartObjectData.originalType as SmartObjectData['originalType']
        )
      ) {
        throw new Error(`Datos de objeto inteligente inválidos en "${entry.name}".`);
      }
      if (entry.smartObjectData.originalWidth !== undefined) {
        assertFiniteNumber(
          entry.smartObjectData.originalWidth,
          `${entry.name}.smartObjectData.originalWidth`,
          1,
          limits.maxImageDimension
        );
      }
      if (entry.smartObjectData.originalHeight !== undefined) {
        assertFiniteNumber(
          entry.smartObjectData.originalHeight,
          `${entry.name}.smartObjectData.originalHeight`,
          1,
          limits.maxImageDimension
        );
      }
    }

    if (entry.colorProfileInfo !== undefined && !isPlainRecord(entry.colorProfileInfo)) {
      throw new Error(`Metadatos colorProfileInfo inválidos en "${entry.name}".`);
    }

    if (entry.technicalMapMeta !== undefined) {
      const tm = entry.technicalMapMeta;
      const allowedRoles = new Set([
        'height',
        'normal',
        'roughness',
        'ao',
        'curvature',
        'seamless',
        'packed',
      ]);
      if (!isPlainRecord(tm) || typeof tm.role !== 'string' || !allowedRoles.has(tm.role)) {
        throw new Error(`Metadatos de mapa técnico inválidos en "${entry.name}".`);
      }
      if (tm.bitDepth !== 8 && tm.bitDepth !== 16) {
        throw new Error(`Profundidad de bits inválida en mapa técnico "${entry.name}".`);
      }
      if (typeof tm.isNonColorData !== 'boolean' || typeof tm.autoUpdate !== 'boolean') {
        throw new Error(`Banderas de mapa técnico inválidas en "${entry.name}".`);
      }
      if (tm.manuallyEdited !== undefined && typeof tm.manuallyEdited !== 'boolean') {
        throw new Error(`Bandera manuallyEdited inválida en "${entry.name}".`);
      }
      if (
        tm.sourceLayerId !== undefined &&
        tm.sourceLayerId !== null &&
        typeof tm.sourceLayerId !== 'string'
      ) {
        throw new Error(`sourceLayerId inválido en mapa técnico "${entry.name}".`);
      }
      if (tm.pbr16BitFile !== undefined) {
        assertSafeZipEntryPath(String(tm.pbr16BitFile), `${entry.name}.technicalMapMeta.pbr16BitFile`);
      }
      if (!isPlainRecord(tm.filterData) || typeof tm.filterData.type !== 'string') {
        throw new Error(`Parámetros de mapa técnico inválidos en "${entry.name}".`);
      }
      const allowedProfTypes = new Set<string>(PROFESSIONAL_FILTER_TYPES);
      if (!allowedProfTypes.has(tm.filterData.type)) {
        throw new Error(
          `Tipo de filtro técnico no soportado ("${String(tm.filterData.type)}") en "${entry.name}".`
        );
      }
    }

    if (entry.specialEffectMeta !== undefined) {
      const se = entry.specialEffectMeta;
      if (
        !isPlainRecord(se) ||
        (se.kind !== 'lens-flare' && se.kind !== 'glassmorphism') ||
        !isPlainRecord(se.data) ||
        se.data.type !== se.kind
      ) {
        throw new Error(`Metadatos de capa especial inválidos en "${entry.name}".`);
      }
    }

    layerById.set(entry.id, entry);
  }

  // Validate group hierarchy: no missing/non-group parent, no cycles, and depth <= maxGroupDepth
  for (const [id, entry] of layerById.entries()) {
    let currParent = entry.parentId as string | null | undefined;
    if (currParent === undefined || currParent === null) continue;
    if (typeof currParent !== 'string' || !currParent) {
      throw new Error(`Jerarquía de grupo inválida en capa "${String(entry.name)}".`);
    }

    const visited = new Set<string>([id]);
    let depth = 0;
    while (currParent) {
      if (visited.has(currParent)) {
        throw new Error(`Referencia circular detectada en carpetas (capa "${String(entry.name)}").`);
      }
      const parentEntry = layerById.get(currParent);
      if (!parentEntry) {
        throw new Error(`La capa "${String(entry.name)}" hace referencia a una carpeta inexistente.`);
      }
      if (parentEntry.type !== 'group') {
        throw new Error(`La capa "${String(entry.name)}" tiene un padre que no es una carpeta.`);
      }
      visited.add(currParent);
      depth++;
      if (depth > limits.maxGroupDepth) {
        throw new Error(
          `La profundidad de carpetas excede el máximo permitido (${limits.maxGroupDepth} niveles).`
        );
      }
      currParent = parentEntry.parentId as string | null | undefined;
    }
  }

  if (rawManifest.savedSelections !== undefined) {
    if (!Array.isArray(rawManifest.savedSelections)) {
      throw new Error('Sección savedSelections inválida en manifest.json.');
    }
    if (rawManifest.savedSelections.length > limits.maxSavedSelections) {
      throw new Error(
        `Demasiadas selecciones guardadas (${rawManifest.savedSelections.length}, máximo ${limits.maxSavedSelections}).`
      );
    }
    for (const sel of rawManifest.savedSelections) {
      if (!isPlainRecord(sel) || typeof sel.id !== 'string' || typeof sel.name !== 'string') {
        throw new Error('Entrada inválida en selecciones guardadas.');
      }
      assertSafeZipEntryPath(String(sel.selectionFile || ''), 'selectionFile');
      const sw = assertFiniteNumber(sel.width ?? docWidth, 'selection.width', 1, limits.maxImageDimension);
      const sh = assertFiniteNumber(sel.height ?? docHeight, 'selection.height', 1, limits.maxImageDimension);
      assertValidImageDimensions(sw, sh, limits, sel.name || sel.id);
    }
  }

  if (rawManifest.customFonts !== undefined) {
    if (!Array.isArray(rawManifest.customFonts)) {
      throw new Error('Sección customFonts inválida en manifest.json.');
    }
    if (rawManifest.customFonts.length > limits.maxCustomFonts) {
      throw new Error(
        `Demasiadas fuentes embebidas (${rawManifest.customFonts.length}, máximo ${limits.maxCustomFonts}).`
      );
    }
    for (const font of rawManifest.customFonts) {
      if (!isPlainRecord(font) || typeof font.id !== 'string' || typeof font.name !== 'string') {
        throw new Error('Entrada de fuente personalizada inválida en manifest.json.');
      }
      if (!isSafeFontFamilyName(font.name)) {
        throw new Error('El nombre de la fuente personalizada contiene caracteres no permitidos.');
      }
      assertSafeZipEntryPath(String(font.fontFile || ''), 'fontFile');
      if (typeof font.format !== 'string' || !ALLOWED_FONT_FORMATS.has(font.format.toLowerCase())) {
        throw new Error(`Formato de fuente no permitido (${String(font.format)}).`);
      }
      if (font.mimeType !== undefined && font.mimeType !== null) {
        const normalizedMime = String(font.mimeType).split(';')[0].trim().toLowerCase();
        if (!ALLOWED_FONT_MIMES.has(normalizedMime)) {
          throw new Error(`Tipo MIME de fuente no permitido (${String(font.mimeType)}).`);
        }
      }
    }
  }

  return rawManifest as unknown as ProjectManifest;
}

/**
 * Serializes the current document, layers, and saved selections into a streaming `.cami` v2 ZIP archive.
 * - Uses STORE (level 0) for already-compressed / binary resources (.tiles, .png, .jpg, .webp, .u16, .woff/.woff2)
 * - Uses DEFLATE level 6 for manifest.json & SVGs, level 1 for compressible font formats
 * - Places manifest.json, preview-icon.svg, thumbnail.png, and visible layers FIRST
 * - Optionally streams ~1 MB chunks directly to `onStreamChunk` (zero full-blob allocation)
 */
export async function exportCamaleonProject(
  document: DocumentSettings,
  layers: Layer[],
  thumbnailDataUrl?: string,
  savedSelections?: SerializedSavedSelectionPayload[],
  customFonts?: CustomFont[],
  binaryAssets?: ProjectBinaryAssets,
  options?: {
    onProgress?: (progress01: number) => void;
    onStreamChunk?: (chunk: Uint8Array) => Promise<void> | void;
  }
): Promise<Blob> {
  const manifest: ProjectManifest = {
    version: CAMALEON_FORMAT_VERSION,
    camaleonVersion: APP_VERSION,
    created: new Date().toISOString(),
    modified: new Date().toISOString(),
    document: { ...document },
    previewIcon: CAMALEON_PREVIEW_ICON_PATH,
    layers: [],
  };

  const layerById = new Map(layers.map(l => [l.id, l]));
  const visibleLayerEntries: ZipWriteEntry[] = [];
  const hiddenLayerEntries: ZipWriteEntry[] = [];
  const selectionEntries: ZipWriteEntry[] = [];
  const fontEntries: ZipWriteEntry[] = [];

  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    const targetBucket = isLayerEffectivelyVisible(layer, layerById)
      ? visibleLayerEntries
      : hiddenLayerEntries;

    const layerEntry: ProjectManifest['layers'][0] = {
      id: layer.id,
      name: layer.name,
      type: layer.type,
      visible: layer.visible,
      locked: layer.locked,
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      rotation: layer.rotation,
      scaleX: layer.scaleX,
      scaleY: layer.scaleY,
      parentId: layer.parentId,
      collapsed: layer.collapsed,
      folderColor: layer.type === 'group' ? normalizeFolderColor(layer.folderColor) : undefined,
      clippingMask: layer.clippingMask ? true : undefined,
      layerStyles: hasAnyLayerStyleConfigured(layer.layerStyles)
        ? normalizeLayerStyles(layer.layerStyles)
        : undefined,
      ...(layer.colorProfileInfo
        ? { colorProfileInfo: JSON.parse(JSON.stringify(layer.colorProfileInfo)) }
        : {}),
    };

    if (layer.surfaceWidth && layer.surfaceHeight) {
      layerEntry.surfaceWidth = layer.surfaceWidth;
      layerEntry.surfaceHeight = layer.surfaceHeight;
    }

    if (isSafeThumbnailDataUrl(layer.thumbnailUrl)) {
      layerEntry.thumbnailUrl = layer.thumbnailUrl;
    }

    if (layer.contentBounds !== undefined) {
      layerEntry.contentBounds = layer.contentBounds ? { ...layer.contentBounds } : null;
    }

    const binaryRaster = binaryAssets?.layerRaster?.get(layer.id);
    if (binaryRaster && (layer.type === 'raster' || layer.type === 'smart_object')) {
      const bytes = await blobOrBytesToUint8Array(binaryRaster);
      const { ext } = classifyBinaryAssetFormat(bytes);
      const filePath = `layers/layer_${layer.id}.${ext}`;
      layerEntry.rasterFile = filePath;
      targetBucket.push({ path: filePath, data: bytes, compression: 'STORE', level: 0 });
    } else if (layer.imageDataUrl && (layer.type === 'raster' || layer.type === 'smart_object')) {
      const parsed = parseBase64DataUrl(layer.imageDataUrl);
      const filePath = `layers/layer_${layer.id}.${parsed?.ext || 'png'}`;
      layerEntry.rasterFile = filePath;
      const base64Data = parsed?.base64 ?? (layer.imageDataUrl.split(',')[1] || '');
      targetBucket.push({
        path: filePath,
        data: base64ToBytes(base64Data),
        compression: 'STORE',
        level: 0,
      });
    }

    if (layer.svgDataUrl) {
      try {
        const svgSerialized = serializeSvgDataUrlForZip(layer.svgDataUrl);
        if (svgSerialized.svgText !== undefined) {
          const svgPath = `layers/svg_${layer.id}.svg`;
          layerEntry.svgFile = svgPath;
          targetBucket.push({
            path: svgPath,
            data: textEncoder.encode(svgSerialized.svgText),
            compression: 'DEFLATE',
            level: 6,
          });
        } else if (svgSerialized.inline) {
          layerEntry.svgDataUrl = svgSerialized.inline;
        }
      } catch {
        // Omit invalid SVG payloads safely during serialization
      }
    }

    if (layer.objects && layer.objects.length > 0) {
      layerEntry.objects = sanitizeVectorObjectsList(
        layer.objects,
        PROJECT_IMPORT_LIMITS,
        layer.name || layer.id
      );
    }

    if (layer.adjustmentData) {
      layerEntry.adjustmentData = JSON.parse(JSON.stringify(layer.adjustmentData));
    }

    if (layer.gradientData) {
      layerEntry.gradientData = JSON.parse(JSON.stringify(layer.gradientData));
    }

    if (layer.smartObjectData) {
      const smartCopy: SmartObjectData = {
        originalType: layer.smartObjectData.originalType,
        originalWidth: layer.smartObjectData.originalWidth,
        originalHeight: layer.smartObjectData.originalHeight,
        ...(layer.smartObjectData.detectedColorProfile
          ? { detectedColorProfile: layer.smartObjectData.detectedColorProfile }
          : {}),
        originalObjects: layer.smartObjectData.originalObjects
          ? sanitizeVectorObjectsList(
              layer.smartObjectData.originalObjects,
              PROJECT_IMPORT_LIMITS,
              layer.name || layer.id
            )
          : undefined,
        originalAdjustmentData: layer.smartObjectData.originalAdjustmentData
          ? JSON.parse(JSON.stringify(layer.smartObjectData.originalAdjustmentData))
          : undefined,
        originalGradientData: layer.smartObjectData.originalGradientData
          ? JSON.parse(JSON.stringify(layer.smartObjectData.originalGradientData))
          : undefined,
      };

      const binarySmartOrig = binaryAssets?.smartObjectOrigRaster?.get(layer.id);
      if (binarySmartOrig) {
        const bytes = await blobOrBytesToUint8Array(binarySmartOrig.data);
        const origPath = `layers/smart_orig_${layer.id}.${binarySmartOrig.ext}`;
        layerEntry.smartObjectOriginalRasterFile = origPath;
        layerEntry.smartObjectOriginalRasterMime = binarySmartOrig.mime;
        targetBucket.push({ path: origPath, data: bytes, compression: 'STORE', level: 0 });
      } else if (layer.smartObjectData.originalImageDataUrl) {
        const parsedOrig = parseBase64DataUrl(layer.smartObjectData.originalImageDataUrl);
        if (parsedOrig) {
          const origPath = `layers/smart_orig_${layer.id}.${parsedOrig.ext}`;
          layerEntry.smartObjectOriginalRasterFile = origPath;
          layerEntry.smartObjectOriginalRasterMime = parsedOrig.mime;
          targetBucket.push({
            path: origPath,
            data: base64ToBytes(parsedOrig.base64),
            compression: 'STORE',
            level: 0,
          });
        } else {
          smartCopy.originalImageDataUrl = layer.smartObjectData.originalImageDataUrl;
        }
      }

      if (layer.smartObjectData.originalSvgDataUrl) {
        try {
          const origSvgSerialized = serializeSvgDataUrlForZip(
            layer.smartObjectData.originalSvgDataUrl
          );
          if (origSvgSerialized.svgText !== undefined) {
            const origSvgPath = `layers/smart_orig_svg_${layer.id}.svg`;
            layerEntry.smartObjectOriginalSvgFile = origSvgPath;
            targetBucket.push({
              path: origSvgPath,
              data: textEncoder.encode(origSvgSerialized.svgText),
              compression: 'DEFLATE',
              level: 6,
            });
          } else if (origSvgSerialized.inline) {
            smartCopy.originalSvgDataUrl = origSvgSerialized.inline;
          }
        } catch {
          // Omit invalid SVG payloads safely during serialization
        }
      }

      layerEntry.smartObjectData = smartCopy;
    }

    if (layer.smartFilters && layer.smartFilters.length > 0) {
      layerEntry.smartFilters = JSON.parse(JSON.stringify(layer.smartFilters));
      layerEntry.smartFiltersEnabled = layer.smartFiltersEnabled ?? true;
      layerEntry.smartFiltersCollapsed = layer.smartFiltersCollapsed ?? false;
    }

    const binaryFmask = binaryAssets?.layerSmartFiltersMask?.get(layer.id);
    if (layer.smartFiltersMask && (binaryFmask || layer.smartFiltersMask.imageDataUrl)) {
      const { imageDataUrl: fmaskDataUrl, ...fmaskMeta } = layer.smartFiltersMask;
      if (fmaskMeta.thumbnailUrl && !isSafeThumbnailDataUrl(fmaskMeta.thumbnailUrl)) {
        delete fmaskMeta.thumbnailUrl;
      }
      layerEntry.smartFiltersMask = fmaskMeta;
      if (binaryFmask) {
        const bytes = await blobOrBytesToUint8Array(binaryFmask);
        const { ext } = classifyBinaryAssetFormat(bytes);
        const fmaskPath = `layers/fmask_${layer.id}.${ext}`;
        layerEntry.smartFiltersMaskFile = fmaskPath;
        targetBucket.push({ path: fmaskPath, data: bytes, compression: 'STORE', level: 0 });
      } else {
        const fmaskPath = `layers/fmask_${layer.id}.png`;
        layerEntry.smartFiltersMaskFile = fmaskPath;
        const fmaskBase64 = fmaskDataUrl.split(',')[1] || '';
        targetBucket.push({
          path: fmaskPath,
          data: base64ToBytes(fmaskBase64),
          compression: 'STORE',
          level: 0,
        });
      }
    }

    const binaryMask = binaryAssets?.layerMask?.get(layer.id);
    if (layer.mask && (binaryMask || layer.mask.imageDataUrl)) {
      const { imageDataUrl: maskDataUrl, ...maskMeta } = layer.mask;
      if (maskMeta.thumbnailUrl && !isSafeThumbnailDataUrl(maskMeta.thumbnailUrl)) {
        delete maskMeta.thumbnailUrl;
      }
      layerEntry.mask = maskMeta;
      if (binaryMask) {
        const bytes = await blobOrBytesToUint8Array(binaryMask);
        const { ext } = classifyBinaryAssetFormat(bytes);
        const maskPath = `layers/mask_${layer.id}.${ext}`;
        layerEntry.maskFile = maskPath;
        targetBucket.push({ path: maskPath, data: bytes, compression: 'STORE', level: 0 });
      } else {
        const maskPath = `layers/mask_${layer.id}.png`;
        layerEntry.maskFile = maskPath;
        const maskBase64 = maskDataUrl.split(',')[1] || '';
        targetBucket.push({
          path: maskPath,
          data: base64ToBytes(maskBase64),
          compression: 'STORE',
          level: 0,
        });
      }
    }

    if (layer.technicalMapMeta) {
      const metaCopy = {
        ...JSON.parse(JSON.stringify(layer.technicalMapMeta)),
        filterData: normalizeFilterData(layer.technicalMapMeta.filterData),
      };
      delete metaCopy.pbr16BitFile;
      const binaryPbr = binaryAssets?.pbr16Bit?.get(layer.id);
      if (binaryPbr && binaryPbr.byteLength >= 16) {
        const pbrPath = `pbr/pbr_${layer.id}.u16`;
        metaCopy.pbr16BitFile = pbrPath;
        targetBucket.push({
          path: pbrPath,
          data: binaryPbr,
          compression: 'STORE',
          level: 0,
        });
      }
      layerEntry.technicalMapMeta = metaCopy;
    }

    if (layer.specialEffectMeta) {
      const normalizedMeta = normalizeSpecialEffectMeta(layer.specialEffectMeta);
      if (normalizedMeta) {
        layerEntry.specialEffectMeta = normalizedMeta;
      }
    }

    manifest.layers.push(layerEntry);
  }

  if (savedSelections && savedSelections.length > 0) {
    manifest.savedSelections = [];
    for (const sel of savedSelections) {
      const binarySel = binaryAssets?.savedSelections?.get(sel.id);
      let selBytes: Uint8Array;
      let ext = 'png';
      if (binarySel) {
        selBytes = await blobOrBytesToUint8Array(binarySel);
        ext = classifyBinaryAssetFormat(selBytes).ext;
      } else {
        const base64Data = sel.imageDataUrl.split(',')[1] || '';
        selBytes = base64ToBytes(base64Data);
      }
      const selPath = `selections/sel_${sel.id}.${ext}`;
      selectionEntries.push({
        path: selPath,
        data: selBytes,
        compression: 'STORE',
        level: 0,
      });
      manifest.savedSelections.push({
        id: sel.id,
        name: sel.name,
        width: sel.width,
        height: sel.height,
        createdAt: sel.createdAt,
        selectionFile: selPath,
      });
    }
  }

  if (customFonts && customFonts.length > 0) {
    manifest.customFonts = [];
    for (const font of customFonts) {
      if (!font.dataUrl) continue;
      const parsed = parseBase64DataUrl(font.dataUrl);
      const fileExt =
        font.fileName.split('.').pop()?.toLowerCase() || parsed?.ext || 'ttf';
      const safeId = font.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fontPath = `fonts/font_${safeId}.${fileExt}`;
      const base64Data = parsed?.base64 ?? (font.dataUrl.split(',')[1] || '');
      const mimeType = normalizeFontMimeType(parsed?.mime, font.format, font.fileName);
      const isPrecompressedFont = fileExt === 'woff' || fileExt === 'woff2';
      fontEntries.push({
        path: fontPath,
        data: base64ToBytes(base64Data),
        compression: isPrecompressedFont ? 'STORE' : 'DEFLATE',
        level: isPrecompressedFont ? 0 : 1,
      });
      manifest.customFonts.push({
        id: font.id,
        name: font.name,
        format: font.format,
        fileName: font.fileName,
        fileSize: font.fileSize,
        dateAdded: font.dateAdded,
        fontFile: fontPath,
        mimeType,
      });
    }
  }

  // Order critical metadata & preview FIRST, then visible layers, then hidden layers, selections, fonts
  const orderedEntries: ZipWriteEntry[] = [
    {
      path: 'manifest.json',
      data: textEncoder.encode(JSON.stringify(manifest, null, 2)),
      compression: 'DEFLATE',
      level: 6,
    },
    {
      path: CAMALEON_PREVIEW_ICON_PATH,
      data: textEncoder.encode(buildCamaleonPreviewIconSvg()),
      compression: 'DEFLATE',
      level: 6,
    },
  ];

  if (binaryAssets?.thumbnail) {
    orderedEntries.push({
      path: 'thumbnail.png',
      data: await blobOrBytesToUint8Array(binaryAssets.thumbnail),
      compression: 'STORE',
      level: 0,
    });
  } else if (thumbnailDataUrl) {
    const thumbBase64 = thumbnailDataUrl.split(',')[1] || '';
    orderedEntries.push({
      path: 'thumbnail.png',
      data: base64ToBytes(thumbBase64),
      compression: 'STORE',
      level: 0,
    });
  }

  orderedEntries.push(
    ...visibleLayerEntries,
    ...hiddenLayerEntries,
    ...selectionEntries,
    ...fontEntries
  );

  if (options?.onStreamChunk) {
    const streamSink = options.onStreamChunk;
    await camiZipWorkerClient.writeZipStream(orderedEntries, {
      onChunk: streamSink,
      onProgress: options.onProgress,
    });
    return new Blob([], { type: 'application/zip' });
  }

  const zipChunks: Uint8Array<ArrayBuffer>[] = [];
  await camiZipWorkerClient.writeZipStream(orderedEntries, {
    onChunk: chunk => {
      zipChunks.push(chunk as Uint8Array<ArrayBuffer>);
    },
    onProgress: options?.onProgress,
  });
  return new Blob(zipChunks, { type: 'application/zip' });
}

export interface LoadedProject {
  document: DocumentSettings;
  layers: Layer[];
  thumbnailUrl?: string;
  savedSelections?: SerializedSavedSelectionPayload[];
  customFonts?: CustomFont[];
  binaryAssets?: LoadedBinaryAssets;
  pbr16BitBuffers?: Map<string, Pbr16BitBufferPayload>;
}

type ManifestLayerEntry = ProjectManifest['layers'][number];

function buildBaseReconstructedLayer(
  layerEntry: ManifestLayerEntry,
  limits: ProjectImportLimits,
  fields: {
    imageDataUrl?: string;
    svgDataUrl?: string;
    smartObjectData?: SmartObjectData;
    smartFiltersMask?: Layer['smartFiltersMask'];
    mask?: Layer['mask'];
    technicalMapMeta?: Layer['technicalMapMeta'];
  }
): Layer {
  return {
    id: layerEntry.id,
    name: layerEntry.name,
    type: layerEntry.type,
    visible: layerEntry.visible ?? true,
    locked: layerEntry.locked ?? false,
    opacity: layerEntry.opacity ?? 1,
    blendMode: layerEntry.blendMode ?? 'normal',
    x: layerEntry.x ?? 0,
    y: layerEntry.y ?? 0,
    width: layerEntry.width,
    height: layerEntry.height,
    rotation: layerEntry.rotation ?? 0,
    scaleX: layerEntry.scaleX ?? 1,
    scaleY: layerEntry.scaleY ?? 1,
    parentId: layerEntry.parentId ?? null,
    collapsed: layerEntry.collapsed ?? false,
    folderColor: layerEntry.type === 'group' ? normalizeFolderColor(layerEntry.folderColor) : undefined,
    clippingMask: layerEntry.clippingMask ? true : undefined,
    layerStyles:
      layerEntry.layerStyles && hasAnyLayerStyleConfigured(layerEntry.layerStyles)
        ? normalizeLayerStyles(layerEntry.layerStyles)
        : undefined,
    imageDataUrl: fields.imageDataUrl,
    surfaceWidth: layerEntry.surfaceWidth,
    surfaceHeight: layerEntry.surfaceHeight,
    thumbnailUrl: isSafeThumbnailDataUrl(layerEntry.thumbnailUrl)
      ? layerEntry.thumbnailUrl
      : undefined,
    svgDataUrl: fields.svgDataUrl,
    objects: layerEntry.objects
      ? sanitizeVectorObjectsList(layerEntry.objects, limits, layerEntry.name || layerEntry.id)
      : [],
    adjustmentData: layerEntry.adjustmentData
      ? JSON.parse(JSON.stringify(layerEntry.adjustmentData))
      : undefined,
    gradientData: layerEntry.gradientData
      ? JSON.parse(JSON.stringify(layerEntry.gradientData))
      : undefined,
    smartObjectData: fields.smartObjectData,
    smartFilters: layerEntry.smartFilters
      ? layerEntry.smartFilters.map(sf => ({
          ...JSON.parse(JSON.stringify(sf)),
          data: normalizeFilterData(sf.data),
        }))
      : undefined,
    smartFiltersEnabled: layerEntry.smartFiltersEnabled,
    smartFiltersCollapsed: layerEntry.smartFiltersCollapsed,
    smartFiltersMask: fields.smartFiltersMask,
    contentBounds:
      layerEntry.contentBounds !== undefined
        ? layerEntry.contentBounds
          ? { ...layerEntry.contentBounds }
          : null
        : undefined,
    mask: fields.mask,
    ...(layerEntry.colorProfileInfo
      ? { colorProfileInfo: JSON.parse(JSON.stringify(layerEntry.colorProfileInfo)) }
      : {}),
    ...(fields.technicalMapMeta
      ? { technicalMapMeta: fields.technicalMapMeta }
      : {}),
    ...(layerEntry.specialEffectMeta
      ? (() => {
          const normalizedMeta = normalizeSpecialEffectMeta(layerEntry.specialEffectMeta);
          return normalizedMeta ? { specialEffectMeta: normalizedMeta } : {};
        })()
      : {}),
  };
}

function hasDeferrableLayerBinaryAssets(entry: ManifestLayerEntry): boolean {
  return Boolean(
    entry.rasterFile ||
      entry.maskFile ||
      entry.smartFiltersMaskFile ||
      entry.smartObjectOriginalRasterFile ||
      entry.technicalMapMeta?.pbr16BitFile
  );
}

async function extractLayerAssetsFromReader(
  reader: ZipArchiveReader,
  layerEntry: ManifestLayerEntry,
  limits: ProjectImportLimits,
  tracker: ZipByteTracker,
  options: { rawBinaryAssets: boolean }
): Promise<{
  layer: Layer;
  rasterBytes?: { bytes: Uint8Array; mime: string };
  maskBytes?: { bytes: Uint8Array; mime: string };
  fmaskBytes?: { bytes: Uint8Array; mime: string };
  pbr16Bit?: Pbr16BitBufferPayload;
}> {
  let imageDataUrl: string | undefined = undefined;
  let rasterBytes: { bytes: Uint8Array; mime: string } | undefined = undefined;

  if (layerEntry.rasterFile) {
    const bytes = await reader.readEntry(
      layerEntry.rasterFile,
      limits.maxEntryBytes,
      limits,
      tracker,
      `El proyecto está incompleto: falta el recurso "${layerEntry.rasterFile}".`
    );
    const header = inspectSurfaceOrRasterHeader(bytes, limits, layerEntry.name || layerEntry.id);
    if (options.rawBinaryAssets) {
      rasterBytes = { bytes, mime: header.mime };
    } else if (header.isCtil) {
      const surf = decodeTiledSurfaceBinary(bytes, `tmp_${layerEntry.id}`, limits, layerEntry.name || layerEntry.id);
      const rgba = surf.readRect(0, 0, surf.width, surf.height);
      imageDataUrl = encodeRgbaToUncompressedPngDataUrl(rgba, surf.width, surf.height);
    } else {
      imageDataUrl = `data:${header.mime};base64,${bytesToBase64(bytes)}`;
    }
  }

  let svgDataUrl: string | undefined = undefined;
  if (layerEntry.svgFile) {
    const svgBytes = await reader.readEntry(
      layerEntry.svgFile,
      limits.maxEntryBytes,
      limits,
      tracker,
      `El proyecto está incompleto: falta el recurso vectorial "${layerEntry.svgFile}".`
    );
    const svgText = new TextDecoder('utf-8').decode(svgBytes);
    svgDataUrl = rebuildSvgDataUrlFromText(svgText);
  } else if (layerEntry.svgDataUrl) {
    svgDataUrl = sanitizeSvgDataUrl(layerEntry.svgDataUrl);
  }

  let reconstructedSmartObjectData: SmartObjectData | undefined = undefined;
  if (layerEntry.smartObjectData) {
    reconstructedSmartObjectData = {
      ...layerEntry.smartObjectData,
      originalObjects: layerEntry.smartObjectData.originalObjects
        ? sanitizeVectorObjectsList(
            layerEntry.smartObjectData.originalObjects,
            limits,
            layerEntry.name || layerEntry.id
          )
        : undefined,
      originalAdjustmentData: layerEntry.smartObjectData.originalAdjustmentData
        ? JSON.parse(JSON.stringify(layerEntry.smartObjectData.originalAdjustmentData))
        : undefined,
      originalGradientData: layerEntry.smartObjectData.originalGradientData
        ? JSON.parse(JSON.stringify(layerEntry.smartObjectData.originalGradientData))
        : undefined,
    };

    if (layerEntry.smartObjectOriginalRasterFile) {
      const bytes = await reader.readEntry(
        layerEntry.smartObjectOriginalRasterFile,
        limits.maxEntryBytes,
        limits,
        tracker,
        `El proyecto está incompleto: falta el recurso de objeto inteligente "${layerEntry.smartObjectOriginalRasterFile}".`
      );
      const header = inspectEncodedRasterHeader(
        bytes,
        limits,
        `Objeto inteligente ${layerEntry.name || layerEntry.id}`
      );
      reconstructedSmartObjectData.originalImageDataUrl = `data:${header.mime};base64,${bytesToBase64(bytes)}`;
    }

    if (layerEntry.smartObjectOriginalSvgFile) {
      const origSvgBytes = await reader.readEntry(
        layerEntry.smartObjectOriginalSvgFile,
        limits.maxEntryBytes,
        limits,
        tracker,
        `El proyecto está incompleto: falta el recurso SVG de objeto inteligente "${layerEntry.smartObjectOriginalSvgFile}".`
      );
      const origSvgText = new TextDecoder('utf-8').decode(origSvgBytes);
      reconstructedSmartObjectData.originalSvgDataUrl = rebuildSvgDataUrlFromText(origSvgText);
    } else if (reconstructedSmartObjectData.originalSvgDataUrl) {
      reconstructedSmartObjectData.originalSvgDataUrl = sanitizeSvgDataUrl(
        reconstructedSmartObjectData.originalSvgDataUrl
      );
    }
  }

  let reconstructedMask: Layer['mask'] = undefined;
  let maskBytesOut: { bytes: Uint8Array; mime: string } | undefined = undefined;
  if (layerEntry.maskFile && layerEntry.mask) {
    const maskBytes = await reader.readEntry(
      layerEntry.maskFile,
      limits.maxEntryBytes,
      limits,
      tracker,
      `El proyecto está incompleto: falta la máscara "${layerEntry.maskFile}".`
    );
    const maskHeader = inspectSurfaceOrRasterHeader(
      maskBytes,
      limits,
      `Máscara de ${layerEntry.name || layerEntry.id}`
    );
    if (options.rawBinaryAssets) {
      maskBytesOut = { bytes: maskBytes, mime: maskHeader.mime };
      reconstructedMask = { ...layerEntry.mask, imageDataUrl: '' };
    } else if (maskHeader.isCtil) {
      const msurf = decodeTiledSurfaceBinary(
        maskBytes,
        `tmp_mask_${layerEntry.id}`,
        limits,
        `Máscara de ${layerEntry.name || layerEntry.id}`
      );
      const rgba = msurf.readRect(0, 0, msurf.width, msurf.height);
      reconstructedMask = {
        ...layerEntry.mask,
        imageDataUrl: encodeRgbaToUncompressedPngDataUrl(rgba, msurf.width, msurf.height),
      };
    } else {
      reconstructedMask = {
        ...layerEntry.mask,
        imageDataUrl: `data:${maskHeader.mime};base64,${bytesToBase64(maskBytes)}`,
      };
    }
  }

  let reconstructedSmartFiltersMask: Layer['smartFiltersMask'] = undefined;
  let fmaskBytesOut: { bytes: Uint8Array; mime: string } | undefined = undefined;
  if (layerEntry.smartFiltersMaskFile && layerEntry.smartFiltersMask) {
    const fmaskBytes = await reader.readEntry(
      layerEntry.smartFiltersMaskFile,
      limits.maxEntryBytes,
      limits,
      tracker,
      `El proyecto está incompleto: falta la máscara de filtros "${layerEntry.smartFiltersMaskFile}".`
    );
    const fmaskHeader = inspectSurfaceOrRasterHeader(
      fmaskBytes,
      limits,
      `Máscara de filtros de ${layerEntry.name || layerEntry.id}`
    );
    if (options.rawBinaryAssets) {
      fmaskBytesOut = { bytes: fmaskBytes, mime: fmaskHeader.mime };
      reconstructedSmartFiltersMask = { ...layerEntry.smartFiltersMask, imageDataUrl: '' };
    } else if (fmaskHeader.isCtil) {
      const fsurf = decodeTiledSurfaceBinary(
        fmaskBytes,
        `tmp_fmask_${layerEntry.id}`,
        limits,
        `Máscara de filtros de ${layerEntry.name || layerEntry.id}`
      );
      const rgba = fsurf.readRect(0, 0, fsurf.width, fsurf.height);
      reconstructedSmartFiltersMask = {
        ...layerEntry.smartFiltersMask,
        imageDataUrl: encodeRgbaToUncompressedPngDataUrl(rgba, fsurf.width, fsurf.height),
      };
    } else {
      reconstructedSmartFiltersMask = {
        ...layerEntry.smartFiltersMask,
        imageDataUrl: `data:${fmaskHeader.mime};base64,${bytesToBase64(fmaskBytes)}`,
      };
    }
  }

  let reconstructedTechnicalMapMeta = undefined;
  let decodedPbr: Pbr16BitBufferPayload | undefined = undefined;
  if (layerEntry.technicalMapMeta) {
    if (layerEntry.technicalMapMeta.pbr16BitFile) {
      const pbrBytes = await reader.readEntry(
        layerEntry.technicalMapMeta.pbr16BitFile,
        limits.maxEntryBytes,
        limits,
        tracker,
        `El proyecto está incompleto: falta el mapa técnico 16-bit "${layerEntry.technicalMapMeta.pbr16BitFile}".`
      );
      decodedPbr = decodePbrU16Binary(
        pbrBytes,
        limits,
        `Mapa 16-bit de ${layerEntry.name || layerEntry.id}`
      );
    }
    const { pbr16BitFile: _omitPbrFile, ...restMeta } = layerEntry.technicalMapMeta;
    reconstructedTechnicalMapMeta = {
      ...JSON.parse(JSON.stringify(restMeta)),
      filterData: normalizeFilterData(layerEntry.technicalMapMeta.filterData),
    };
  }

  return {
    layer: buildBaseReconstructedLayer(layerEntry, limits, {
      imageDataUrl,
      svgDataUrl,
      smartObjectData: reconstructedSmartObjectData,
      smartFiltersMask: reconstructedSmartFiltersMask,
      mask: reconstructedMask,
      technicalMapMeta: reconstructedTechnicalMapMeta,
    }),
    rasterBytes: rasterBytes,
    maskBytes: maskBytesOut,
    fmaskBytes: fmaskBytesOut,
    pbr16Bit: decodedPbr,
  };
}

/**
 * Parses, validates, and reconstructs a .cami (or legacy .camaleon) ZIP file
 * while enforcing resource limits, path safety, manifest integrity, image/CTIL header
 * dimensions, group nesting depth, and SVG sanitization.
 */
export async function importCamaleonProject(
  file: File | Blob,
  options?: ImportProjectOptions
): Promise<LoadedProject> {
  const limits: ProjectImportLimits = {
    ...PROJECT_IMPORT_LIMITS,
    ...options?.limits,
  };

  if (file.size > limits.maxArchiveBytes) {
    throw new Error(
      `El archivo .cami supera el tamaño máximo permitido (${Math.round(limits.maxArchiveBytes / (1024 * 1024))} MB).`
    );
  }

  const emitProgress = options?.onProgress;
  emitProgress?.({
    stepId: 'zip-open',
    label: 'Descomprimiendo archivo .cami',
    detail: `${(file.size / 1024).toFixed(1)} KB`,
    percent: 8,
  });

  const reader = await camiZipWorkerClient.openArchiveReader(file, limits);
  try {
    const tracker: ZipByteTracker = { totalBytes: 0 };

    const manifestBytes = await reader.readEntry(
      'manifest.json',
      limits.maxManifestBytes,
      limits,
      tracker,
      'El archivo no es un proyecto válido de Camaleon (.cami).'
    );
    const manifestJson = new TextDecoder('utf-8').decode(manifestBytes);

    let parsedRawManifest: unknown;
    try {
      parsedRawManifest = JSON.parse(manifestJson);
    } catch {
      throw new Error('El manifiesto del proyecto (manifest.json) no tiene un formato JSON válido.');
    }

    const manifest = validateProjectManifest(parsedRawManifest, limits);
    emitProgress?.({
      stepId: 'manifest',
      label: 'Validando manifiesto y dimensiones',
      detail: `${manifest.document.width}×${manifest.document.height} px · ${manifest.layers.length} capas`,
      percent: 16,
    });

    const rawBinary = Boolean(options?.rawBinaryAssets);
    const binaryAssets: LoadedBinaryAssets | undefined = rawBinary
      ? {
          layerRaster: new Map(),
          layerMask: new Map(),
          layerSmartFiltersMask: new Map(),
          smartObjectOrigRaster: new Map(),
          savedSelections: new Map(),
        }
      : undefined;
    const pbr16BitBuffers = new Map<string, Pbr16BitBufferPayload>();
    const totalManifestLayers = manifest.layers.length;
    let extractedLayerCount = 0;

    const concurrency = getDefaultWorkerConcurrency();
    const extracted = await runWithConcurrency(
      manifest.layers,
      concurrency,
      async layerEntry => {
        const res = await extractLayerAssetsFromReader(reader, layerEntry, limits, tracker, {
          rawBinaryAssets: rawBinary,
        });
        extractedLayerCount += 1;
        emitProgress?.({
          stepId: 'extract-layers',
          label: 'Extrayendo capas y recursos del paquete',
          detail: `${extractedLayerCount}/${totalManifestLayers}: ${layerEntry.name || layerEntry.id}`,
          percent:
            18 + Math.round((extractedLayerCount / Math.max(1, totalManifestLayers)) * 27),
        });
        return res;
      }
    );

    const reconstructedLayers: Layer[] = extracted.map(item => {
      if (binaryAssets) {
        if (item.rasterBytes) binaryAssets.layerRaster.set(item.layer.id, item.rasterBytes);
        if (item.maskBytes) binaryAssets.layerMask.set(item.layer.id, item.maskBytes);
        if (item.fmaskBytes) binaryAssets.layerSmartFiltersMask.set(item.layer.id, item.fmaskBytes);
      }
      if (item.pbr16Bit) {
        pbr16BitBuffers.set(item.layer.id, item.pbr16Bit);
      }
      return item.layer;
    });

    const sanitizedLayers = sanitizeOrphanClippingMasks(reconstructedLayers);

    const hasSavedSelections =
      Array.isArray(manifest.savedSelections) && manifest.savedSelections.length > 0;
    const hasCustomFonts = Array.isArray(manifest.customFonts) && manifest.customFonts.length > 0;
    if (hasSavedSelections || hasCustomFonts) {
      emitProgress?.({
        stepId: 'extract-extras',
        label: 'Extrayendo selecciones y fuentes incrustadas',
        detail: `${manifest.savedSelections?.length ?? 0} selecciones · ${manifest.customFonts?.length ?? 0} fuentes`,
        percent: 48,
      });
    }

    const reconstructedSelections: SerializedSavedSelectionPayload[] = await runWithConcurrency(
      manifest.savedSelections ?? [],
      concurrency,
      async entry => {
        const bytes = await reader.readEntry(
          entry.selectionFile,
          limits.maxEntryBytes,
          limits,
          tracker,
          `El proyecto está incompleto: falta la selección guardada "${entry.selectionFile}".`
        );
        const header = inspectSurfaceOrRasterHeader(bytes, limits, entry.name || entry.id);
        let imageDataUrl = '';
        if (binaryAssets) {
          binaryAssets.savedSelections.set(entry.id, { bytes, mime: header.mime });
        } else if (header.isCtil) {
          const ssurf = decodeTiledSurfaceBinary(
            bytes,
            `tmp_sel_${entry.id}`,
            limits,
            entry.name || entry.id
          );
          const rgba = ssurf.readRect(0, 0, ssurf.width, ssurf.height);
          imageDataUrl = encodeRgbaToUncompressedPngDataUrl(rgba, ssurf.width, ssurf.height);
        } else {
          imageDataUrl = `data:${header.mime};base64,${bytesToBase64(bytes)}`;
        }
        return {
          id: entry.id,
          name: entry.name,
          width: entry.width || manifest.document.width,
          height: entry.height || manifest.document.height,
          createdAt: entry.createdAt || new Date().toISOString(),
          imageDataUrl,
        };
      }
    );

    const reconstructedCustomFonts: CustomFont[] = await runWithConcurrency(
      manifest.customFonts ?? [],
      concurrency,
      async fontEntry => {
        const bytes = await reader.readEntry(
          fontEntry.fontFile,
          limits.maxEntryBytes,
          limits,
          tracker,
          `El proyecto está incompleto: falta la fuente "${fontEntry.fontFile}".`
        );
        if (looksLikeDisguisedMarkup(bytes)) {
          throw new Error(
            `El recurso de fuente "${fontEntry.fontFile}" contiene marcado no permitido.`
          );
        }
        const base64 = bytesToBase64(bytes);
        const mimeType =
          normalizeFontMimeType(fontEntry.mimeType, fontEntry.format, fontEntry.fileName) ||
          inferFontMimeType(fontEntry.format, fontEntry.fileName);
        return {
          id: fontEntry.id,
          name: sanitizeFontFamilyName(fontEntry.name, 'Fuente Importada'),
          format: fontEntry.format,
          fileName: fontEntry.fileName,
          fileSize: fontEntry.fileSize,
          dateAdded: fontEntry.dateAdded || Date.now(),
          dataUrl: `data:${mimeType};base64,${base64}`,
        };
      }
    );

    let thumbnailUrl: string | undefined;
    if (reader.hasEntry('thumbnail.png')) {
      const thumbBytes = await reader.readEntry(
        'thumbnail.png',
        limits.maxEntryBytes,
        limits,
        tracker,
        'Falta miniatura'
      );
      const header = inspectEncodedRasterHeader(thumbBytes, limits, 'thumbnail.png');
      thumbnailUrl = `data:${header.mime};base64,${bytesToBase64(thumbBytes)}`;
    }

    return {
      document: {
        ...manifest.document,
        workingProfile: manifest.document.workingProfile || manifest.document.colorSpace || 'srgb',
        blendColorPolicy: manifest.document.blendColorPolicy || 'srgb-companded',
        colorManagementVersion: manifest.document.colorManagementVersion ?? 1,
      },
      layers: sanitizedLayers,
      thumbnailUrl,
      savedSelections: reconstructedSelections.length > 0 ? reconstructedSelections : undefined,
      customFonts: reconstructedCustomFonts.length > 0 ? reconstructedCustomFonts : undefined,
      binaryAssets,
      pbr16BitBuffers: pbr16BitBuffers.size > 0 ? pbr16BitBuffers : undefined,
    };
  } finally {
    await reader.dispose();
  }
}

export type RgbaDecoder = (
  dataUrl: string,
  width: number,
  height: number,
  colorSpaceOrOptions?: WorkingColorSpace | DecodeColorOptions
) => Promise<Uint8ClampedArray>;

export interface HydratedDeferredLayerPatch {
  layerId: string;
  surfaceId?: string;
  surfaceVersion?: number;
  surfaceWidth?: number;
  surfaceHeight?: number;
  thumbnailUrl?: string;
  contentBounds?: { x: number; y: number; width: number; height: number } | null;
  smartObjectOriginalImageDataUrl?: string;
  maskPatch?: {
    surfaceId: string;
    surfaceVersion: number;
    thumbnailUrl?: string;
    imageDataUrl: string;
  };
  smartFiltersMaskPatch?: {
    surfaceId: string;
    surfaceVersion: number;
    thumbnailUrl?: string;
    imageDataUrl: string;
  };
  pbr16Bit?: Pbr16BitBufferPayload;
  hydratedStore: SurfaceStore;
}

export interface DeferredCamiLayerHydrator {
  hasPending: () => boolean;
  isLayerPending: (layerId: string) => boolean;
  getPendingLayerIds: () => string[];
  hydrateLayer: (layerId: string) => Promise<HydratedDeferredLayerPatch | null>;
  hydrateLayers: (layerIds: readonly string[]) => Promise<HydratedDeferredLayerPatch[]>;
  hydrateAll: () => Promise<HydratedDeferredLayerPatch[]>;
  dispose: () => Promise<void>;
}

export interface PreparedOpenProject {
  document: DocumentSettings;
  layers: Layer[];
  savedSelections: SavedSelectionEntry[];
  customFonts: CustomFont[];
  stagedStore: SurfaceStore;
  selectionSurface: TiledSurface;
  thumbnailUrl?: string;
  pbr16BitBuffers: Map<string, Pbr16BitBufferPayload>;
  deferredHydrator?: DeferredCamiLayerHydrator;
}

function validateDecodedBuffer(
  rgba: Uint8ClampedArray | null | undefined,
  w: number,
  h: number,
  label: string
): Uint8ClampedArray {
  const expected = w * h * 4;
  if (!rgba || rgba.length < expected) {
    throw new Error(`Datos de imagen inválidos al reconstruir "${label}".`);
  }
  return rgba;
}

async function hydrateExtractedLayerSurfaces(params: {
  layer: Layer;
  doc: DocumentSettings;
  limits: ProjectImportLimits;
  targetStore: SurfaceStore;
  rasterBytes?: { bytes: Uint8Array; mime: string };
  maskBytes?: { bytes: Uint8Array; mime: string };
  fmaskBytes?: { bytes: Uint8Array; mime: string };
  decodeRgba: RgbaDecoder;
  decodeBytes?: RgbaBytesDecoder;
}): Promise<Layer> {
  const { layer, doc, limits, targetStore, rasterBytes, maskBytes, fmaskBytes, decodeRgba, decodeBytes } = params;
  let nextL = layer;
  const rasterSourceUrl =
    layer.imageDataUrl ||
    (layer.type === 'smart_object' && layer.smartObjectData?.originalType === 'raster'
      ? layer.smartObjectData.originalImageDataUrl
      : undefined);

  if (isRasterBackedLayer(layer) && (rasterBytes || rasterSourceUrl)) {
    const w = Math.max(1, Math.round(layer.surfaceWidth || layer.width || doc.width));
    const h = Math.max(1, Math.round(layer.surfaceHeight || layer.height || doc.height));
    assertValidImageDimensions(w, h, limits, layer.name || layer.id);
    const sid = `surf_${layer.id}`;

    let surf: TiledSurface;
    if (rasterBytes && isCtilMagic(rasterBytes.bytes)) {
      surf = await imageWorkerClient.decodeTilesBinaryOffThread(
        rasterBytes.bytes,
        sid,
        limits,
        layer.name || layer.id
      );
      targetStore.set(surf);
    } else {
      const decodeOpts: DecodeColorOptions = {
        workingProfile: doc.workingProfile || doc.colorSpace,
        skipColorConversion: true,
      };
      const rawRgba =
        rasterBytes && decodeBytes
          ? await decodeBytes(rasterBytes.bytes, rasterBytes.mime, w, h, decodeOpts)
          : rasterBytes
            ? await decodeRgba(
                `data:${rasterBytes.mime};base64,${bytesToBase64(rasterBytes.bytes)}`,
                w,
                h,
                decodeOpts
              )
            : await decodeRgba(rasterSourceUrl!, w, h, decodeOpts);
      const rgba = validateDecodedBuffer(rawRgba, w, h, layer.name || layer.id);
      surf = targetStore.create(sid, w, h, [0, 0, 0, 0]);
      surf.loadFromFullRgba(rgba);
    }

    nextL = {
      ...nextL,
      surfaceId: sid,
      surfaceVersion: 0,
      surfaceWidth: surf.width,
      surfaceHeight: surf.height,
      thumbnailUrl:
        isSafeThumbnailDataUrl(layer.thumbnailUrl)
          ? layer.thumbnailUrl
          : targetStore.renderThumbnailDataUrl(sid),
      imageDataUrl: '',
      contentBounds: surf.computeContentBounds(),
    };
  }

  if (layer.mask && (maskBytes || layer.mask.imageDataUrl)) {
    const mw = Math.max(1, Math.round(layer.mask.width || doc.width));
    const mh = Math.max(1, Math.round(layer.mask.height || doc.height));
    assertValidImageDimensions(mw, mh, limits, `Máscara de ${layer.name || layer.id}`);
    const msid = `surf_${layer.mask.id}`;

    if (maskBytes && isCtilMagic(maskBytes.bytes)) {
      const msurf = await imageWorkerClient.decodeTilesBinaryOffThread(
        maskBytes.bytes,
        msid,
        limits,
        `Máscara de ${layer.name || layer.id}`
      );
      targetStore.set(msurf);
    } else {
      const maskOpts: DecodeColorOptions = {
        workingProfile: doc.colorSpace,
        skipColorConversion: true,
      };
      const rawMask =
        maskBytes && decodeBytes
          ? await decodeBytes(maskBytes.bytes, maskBytes.mime, mw, mh, maskOpts)
          : maskBytes
            ? await decodeRgba(
                `data:${maskBytes.mime};base64,${bytesToBase64(maskBytes.bytes)}`,
                mw,
                mh,
                maskOpts
              )
            : await decodeRgba(layer.mask.imageDataUrl, mw, mh, maskOpts);
      const rgba = validateDecodedBuffer(rawMask, mw, mh, `Máscara de ${layer.name || layer.id}`);
      const bg = layer.mask.backgroundValue ?? 255;
      const msurf = targetStore.create(msid, mw, mh, [bg, bg, bg, 255], 1);
      msurf.loadFromFullRgba(rgba);
    }

    nextL = {
      ...nextL,
      mask: {
        ...layer.mask,
        surfaceId: msid,
        surfaceVersion: 0,
        thumbnailUrl: isSafeThumbnailDataUrl(layer.mask.thumbnailUrl)
          ? layer.mask.thumbnailUrl
          : targetStore.renderThumbnailDataUrl(msid),
        imageDataUrl: '',
      },
    };
  }

  if (layer.smartFiltersMask && (fmaskBytes || layer.smartFiltersMask.imageDataUrl)) {
    const mw = Math.max(1, Math.round(layer.smartFiltersMask.width || doc.width));
    const mh = Math.max(1, Math.round(layer.smartFiltersMask.height || doc.height));
    assertValidImageDimensions(mw, mh, limits, `Máscara de filtros de ${layer.name || layer.id}`);
    const fmsid = `surf_${layer.smartFiltersMask.id}`;

    if (fmaskBytes && isCtilMagic(fmaskBytes.bytes)) {
      const fmsurf = await imageWorkerClient.decodeTilesBinaryOffThread(
        fmaskBytes.bytes,
        fmsid,
        limits,
        `Máscara de filtros de ${layer.name || layer.id}`
      );
      targetStore.set(fmsurf);
    } else {
      const fmaskOpts: DecodeColorOptions = {
        workingProfile: doc.colorSpace,
        skipColorConversion: true,
      };
      const rawFmask =
        fmaskBytes && decodeBytes
          ? await decodeBytes(fmaskBytes.bytes, fmaskBytes.mime, mw, mh, fmaskOpts)
          : fmaskBytes
            ? await decodeRgba(
                `data:${fmaskBytes.mime};base64,${bytesToBase64(fmaskBytes.bytes)}`,
                mw,
                mh,
                fmaskOpts
              )
            : await decodeRgba(layer.smartFiltersMask.imageDataUrl, mw, mh, fmaskOpts);
      const rgba = validateDecodedBuffer(
        rawFmask,
        mw,
        mh,
        `Máscara de filtros de ${layer.name || layer.id}`
      );
      const bg = layer.smartFiltersMask.backgroundValue ?? 255;
      const fmsurf = targetStore.create(fmsid, mw, mh, [bg, bg, bg, 255], 1);
      fmsurf.loadFromFullRgba(rgba);
    }

    nextL = {
      ...nextL,
      smartFiltersMask: {
        ...layer.smartFiltersMask,
        surfaceId: fmsid,
        surfaceVersion: 0,
        thumbnailUrl: isSafeThumbnailDataUrl(layer.smartFiltersMask.thumbnailUrl)
          ? layer.smartFiltersMask.thumbnailUrl
          : targetStore.renderThumbnailDataUrl(fmsid),
        imageDataUrl: '',
      },
    };
  }

  return nextL;
}

/**
 * Parses, validates, and decodes surfaces for a `.cami` project inside an isolated
 * staging `SurfaceStore` BEFORE mutating live editor state.
 * Supports v2 `.tiles` zero-PNG decoding, bounded concurrency, and optional lazy hidden-layer loading.
 */
export async function prepareOpenCamaleonProject(
  file: File | Blob,
  decodeRgba: RgbaDecoder,
  selectionSurfaceId: string,
  options?: ImportProjectOptions
): Promise<PreparedOpenProject> {
  const limits: ProjectImportLimits = {
    ...PROJECT_IMPORT_LIMITS,
    ...options?.limits,
  };
  const emitProgress = options?.onProgress;
  const decodeBytes = options?.decodeBytes;
  const concurrency = getDefaultWorkerConcurrency();
  const lazyHiddenLayers = Boolean(options?.lazyHiddenLayers);

  if (file.size > limits.maxArchiveBytes) {
    throw new Error(
      `El archivo .cami supera el tamaño máximo permitido (${Math.round(limits.maxArchiveBytes / (1024 * 1024))} MB).`
    );
  }

  emitProgress?.({
    stepId: 'zip-open',
    label: 'Descomprimiendo archivo .cami',
    detail: `${(file.size / 1024).toFixed(1)} KB`,
    percent: 8,
  });

  const reader = await camiZipWorkerClient.openArchiveReader(file, limits);
  let keepReaderOpen = false;

  try {
    const tracker: ZipByteTracker = { totalBytes: 0 };

    const manifestBytes = await reader.readEntry(
      'manifest.json',
      limits.maxManifestBytes,
      limits,
      tracker,
      'El archivo no es un proyecto válido de Camaleon (.cami).'
    );
    const manifestJson = new TextDecoder('utf-8').decode(manifestBytes);

    let parsedRawManifest: unknown;
    try {
      parsedRawManifest = JSON.parse(manifestJson);
    } catch {
      throw new Error('El manifiesto del proyecto (manifest.json) no tiene un formato JSON válido.');
    }

    const manifest = validateProjectManifest(parsedRawManifest, limits);
    const normalizedDoc: DocumentSettings = {
      ...manifest.document,
      workingProfile: manifest.document.workingProfile || manifest.document.colorSpace || 'srgb',
      blendColorPolicy: manifest.document.blendColorPolicy || 'srgb-companded',
      colorManagementVersion: manifest.document.colorManagementVersion ?? 1,
    };

    emitProgress?.({
      stepId: 'manifest',
      label: 'Validando manifiesto y dimensiones',
      detail: `${normalizedDoc.width}×${normalizedDoc.height} px · ${manifest.layers.length} capas`,
      percent: 16,
    });

    const manifestById = new Map(manifest.layers.map(l => [l.id, l]));
    const deferredEntries = new Map<string, ManifestLayerEntry>();

    for (const entry of manifest.layers) {
      if (
        lazyHiddenLayers &&
        !isLayerEffectivelyVisible(entry, manifestById) &&
        hasDeferrableLayerBinaryAssets(entry)
      ) {
        deferredEntries.set(entry.id, entry);
      }
    }

    const totalLayers = manifest.layers.length;
    const eagerCount = Math.max(0, totalLayers - deferredEntries.size);
    let extractCompleted = 0;

    type EagerExtracted = {
      index: number;
      deferred: boolean;
      layer: Layer;
      rasterBytes?: { bytes: Uint8Array; mime: string };
      maskBytes?: { bytes: Uint8Array; mime: string };
      fmaskBytes?: { bytes: Uint8Array; mime: string };
      pbr16Bit?: Pbr16BitBufferPayload;
    };

    if (totalLayers > 0) {
      emitProgress?.({
        stepId: 'extract-layers',
        label: 'Extrayendo capas y recursos del paquete',
        detail: `0/${eagerCount || totalLayers} capas visibles`,
        percent: 18,
      });
    }

    const extractedItems = await runWithConcurrency<ManifestLayerEntry, EagerExtracted>(
      manifest.layers,
      concurrency,
      async (layerEntry, index) => {
        if (deferredEntries.has(layerEntry.id)) {
          let svgDataUrl: string | undefined;
          if (layerEntry.svgFile) {
            const svgBytes = await reader.readEntry(
              layerEntry.svgFile,
              limits.maxEntryBytes,
              limits,
              tracker,
              `El proyecto está incompleto: falta el recurso vectorial "${layerEntry.svgFile}".`
            );
            svgDataUrl = rebuildSvgDataUrlFromText(new TextDecoder('utf-8').decode(svgBytes));
          } else if (layerEntry.svgDataUrl) {
            svgDataUrl = sanitizeSvgDataUrl(layerEntry.svgDataUrl);
          }

          let smartObjectData: SmartObjectData | undefined;
          if (layerEntry.smartObjectData) {
            smartObjectData = {
              ...layerEntry.smartObjectData,
              originalObjects: layerEntry.smartObjectData.originalObjects
                ? sanitizeVectorObjectsList(
                    layerEntry.smartObjectData.originalObjects,
                    limits,
                    layerEntry.name || layerEntry.id
                  )
                : undefined,
              originalAdjustmentData: layerEntry.smartObjectData.originalAdjustmentData
                ? JSON.parse(JSON.stringify(layerEntry.smartObjectData.originalAdjustmentData))
                : undefined,
              originalGradientData: layerEntry.smartObjectData.originalGradientData
                ? JSON.parse(JSON.stringify(layerEntry.smartObjectData.originalGradientData))
                : undefined,
            };
          }

          let techMeta: Layer['technicalMapMeta'];
          if (layerEntry.technicalMapMeta) {
            const { pbr16BitFile: _omitPbrFile, ...restMeta } = layerEntry.technicalMapMeta;
            techMeta = {
              ...JSON.parse(JSON.stringify(restMeta)),
              filterData: normalizeFilterData(layerEntry.technicalMapMeta.filterData),
            };
          }

          const shellLayer = buildBaseReconstructedLayer(layerEntry, limits, {
            imageDataUrl: undefined,
            svgDataUrl,
            smartObjectData,
            smartFiltersMask: layerEntry.smartFiltersMask
              ? {
                  ...layerEntry.smartFiltersMask,
                  thumbnailUrl: isSafeThumbnailDataUrl(layerEntry.smartFiltersMask.thumbnailUrl)
                    ? layerEntry.smartFiltersMask.thumbnailUrl
                    : undefined,
                  imageDataUrl: '',
                }
              : undefined,
            mask: layerEntry.mask
              ? {
                  ...layerEntry.mask,
                  thumbnailUrl: isSafeThumbnailDataUrl(layerEntry.mask.thumbnailUrl)
                    ? layerEntry.mask.thumbnailUrl
                    : undefined,
                  imageDataUrl: '',
                }
              : undefined,
            technicalMapMeta: techMeta,
          });
          return { index, deferred: true, layer: shellLayer };
        }

        const res = await extractLayerAssetsFromReader(reader, layerEntry, limits, tracker, {
          rawBinaryAssets: true,
        });
        extractCompleted += 1;
        emitProgress?.({
          stepId: 'extract-layers',
          label: 'Extrayendo capas y recursos del paquete',
          detail: `${extractCompleted}/${Math.max(1, eagerCount)}: ${layerEntry.name || layerEntry.id}`,
          percent: 18 + Math.round((extractCompleted / Math.max(1, eagerCount)) * 27),
        });
        return {
          index,
          deferred: false,
          layer: res.layer,
          rasterBytes: res.rasterBytes,
          maskBytes: res.maskBytes,
          fmaskBytes: res.fmaskBytes,
          pbr16Bit: res.pbr16Bit,
        };
      }
    );

    const hasSavedSelections =
      Array.isArray(manifest.savedSelections) && manifest.savedSelections.length > 0;
    const hasCustomFonts = Array.isArray(manifest.customFonts) && manifest.customFonts.length > 0;
    if (hasSavedSelections || hasCustomFonts) {
      emitProgress?.({
        stepId: 'extract-extras',
        label: 'Extrayendo selecciones y fuentes incrustadas',
        detail: `${manifest.savedSelections?.length ?? 0} selecciones · ${manifest.customFonts?.length ?? 0} fuentes`,
        percent: 48,
      });
    }

    const selectionBins = await runWithConcurrency(
      manifest.savedSelections ?? [],
      concurrency,
      async entry => {
        const bytes = await reader.readEntry(
          entry.selectionFile,
          limits.maxEntryBytes,
          limits,
          tracker,
          `El proyecto está incompleto: falta la selección guardada "${entry.selectionFile}".`
        );
        const header = inspectSurfaceOrRasterHeader(bytes, limits, entry.name || entry.id);
        return { entry, bytes, header };
      }
    );

    const customFonts: CustomFont[] = await runWithConcurrency(
      manifest.customFonts ?? [],
      concurrency,
      async fontEntry => {
        const bytes = await reader.readEntry(
          fontEntry.fontFile,
          limits.maxEntryBytes,
          limits,
          tracker,
          `El proyecto está incompleto: falta la fuente "${fontEntry.fontFile}".`
        );
        if (looksLikeDisguisedMarkup(bytes)) {
          throw new Error(
            `El recurso de fuente "${fontEntry.fontFile}" contiene marcado no permitido.`
          );
        }
        const base64 = bytesToBase64(bytes);
        const mimeType =
          normalizeFontMimeType(fontEntry.mimeType, fontEntry.format, fontEntry.fileName) ||
          inferFontMimeType(fontEntry.format, fontEntry.fileName);
        return {
          id: fontEntry.id,
          name: sanitizeFontFamilyName(fontEntry.name, 'Fuente Importada'),
          format: fontEntry.format,
          fileName: fontEntry.fileName,
          fileSize: fontEntry.fileSize,
          dateAdded: fontEntry.dateAdded || Date.now(),
          dataUrl: `data:${mimeType};base64,${base64}`,
        };
      }
    );

    let thumbnailUrl: string | undefined;
    if (reader.hasEntry('thumbnail.png')) {
      const thumbBytes = await reader.readEntry(
        'thumbnail.png',
        limits.maxEntryBytes,
        limits,
        tracker,
        'Falta miniatura'
      );
      const header = inspectEncodedRasterHeader(thumbBytes, limits, 'thumbnail.png');
      thumbnailUrl = `data:${header.mime};base64,${bytesToBase64(thumbBytes)}`;
    }

    const stagedStore = new SurfaceStore();
    const pbr16BitBuffers = new Map<string, Pbr16BitBufferPayload>();
    let hydratedCount = 0;

    if (totalLayers > 0) {
      emitProgress?.({
        stepId: 'hydrate-layers',
        label: 'Decodificando píxeles y máscaras en memoria',
        detail: `0/${Math.max(1, eagerCount)} capas`,
        percent: 50,
      });
    }

    const hydratedRawLayers = await runWithConcurrency(
      extractedItems,
      concurrency,
      async item => {
        if (item.pbr16Bit) {
          pbr16BitBuffers.set(item.layer.id, item.pbr16Bit);
        }
        if (item.deferred) {
          return item.layer;
        }
        const outLayer = await hydrateExtractedLayerSurfaces({
          layer: item.layer,
          doc: normalizedDoc,
          limits,
          targetStore: stagedStore,
          rasterBytes: item.rasterBytes,
          maskBytes: item.maskBytes,
          fmaskBytes: item.fmaskBytes,
          decodeRgba,
          decodeBytes,
        });
        hydratedCount += 1;
        emitProgress?.({
          stepId: 'hydrate-layers',
          label: 'Decodificando píxeles y máscaras en memoria',
          detail: `${hydratedCount}/${Math.max(1, eagerCount)}: ${item.layer.name || item.layer.id}`,
          percent: 50 + Math.round((hydratedCount / Math.max(1, eagerCount)) * 38),
        });
        return outLayer;
      }
    );

    const hydratedLayers = sanitizeOrphanClippingMasks(hydratedRawLayers);

    const hydratedSavedSelections: SavedSelectionEntry[] = [];
    if (selectionBins.length > 0) {
      emitProgress?.({
        stepId: 'hydrate-selections',
        label: 'Reconstruyendo selecciones guardadas',
        detail: `${selectionBins.length} selecciones`,
        percent: 90,
      });
      const builtSelections = await runWithConcurrency(
        selectionBins,
        concurrency,
        async ({ entry, bytes, header }) => {
          const sw = Math.max(1, Math.round(entry.width || normalizedDoc.width));
          const sh = Math.max(1, Math.round(entry.height || normalizedDoc.height));
          assertValidImageDimensions(sw, sh, limits, `Selección ${entry.name || entry.id}`);
          const sid = `surf_saved_sel_${entry.id}`;
          let surf: TiledSurface;
          if (header.isCtil) {
            surf = await imageWorkerClient.decodeTilesBinaryOffThread(
              bytes,
              sid,
              limits,
              `Selección ${entry.name || entry.id}`
            );
            stagedStore.set(surf);
          } else {
            const selOpts: DecodeColorOptions = {
              workingProfile: normalizedDoc.colorSpace,
              skipColorConversion: true,
            };
            const rawSel = decodeBytes
              ? await decodeBytes(bytes, header.mime, sw, sh, selOpts)
              : await decodeRgba(
                  `data:${header.mime};base64,${bytesToBase64(bytes)}`,
                  sw,
                  sh,
                  selOpts
                );
            const rgba = validateDecodedBuffer(rawSel, sw, sh, `Selección ${entry.name || entry.id}`);
            surf = stagedStore.create(sid, sw, sh, [255, 255, 255, 0]);
            surf.loadFromFullRgba(rgba);
          }
          return {
            id: entry.id,
            name: entry.name,
            width: sw,
            height: sh,
            surfaceId: sid,
            thumbnailUrl: stagedStore.renderThumbnailDataUrl(sid),
            createdAt: Date.parse(entry.createdAt) || Date.now(),
          };
        }
      );
      hydratedSavedSelections.push(...builtSelections);
    }

    emitProgress?.({
      stepId: 'staging',
      label: 'Preparando lienzo y superficies',
      detail: `${normalizedDoc.width}×${normalizedDoc.height} px`,
      percent: 93,
    });

    const selectionSurface = stagedStore.create(
      selectionSurfaceId,
      normalizedDoc.width,
      normalizedDoc.height,
      [255, 255, 255, 0]
    );

    let deferredHydrator: DeferredCamiLayerHydrator | undefined;
    if (deferredEntries.size > 0) {
      keepReaderOpen = true;
      const inFlightById = new Map<string, Promise<HydratedDeferredLayerPatch | null>>();
      let disposed = false;

      const maybeAutoDispose = async () => {
        if (!disposed && deferredEntries.size === 0) {
          disposed = true;
          await reader.dispose();
        }
      };

      const hydrateSingle = (layerId: string): Promise<HydratedDeferredLayerPatch | null> => {
        const existingPromise = inFlightById.get(layerId);
        if (existingPromise) return existingPromise;
        const entry = deferredEntries.get(layerId);
        if (!entry || disposed) return Promise.resolve(null);

        const job = (async (): Promise<HydratedDeferredLayerPatch | null> => {
          const extractedLayer = await extractLayerAssetsFromReader(reader, entry, limits, tracker, {
            rawBinaryAssets: true,
          });
          const hydratedStore = new SurfaceStore();
          const hydrated = await hydrateExtractedLayerSurfaces({
            layer: extractedLayer.layer,
            doc: normalizedDoc,
            limits,
            targetStore: hydratedStore,
            rasterBytes: extractedLayer.rasterBytes,
            maskBytes: extractedLayer.maskBytes,
            fmaskBytes: extractedLayer.fmaskBytes,
            decodeRgba,
            decodeBytes,
          });
          deferredEntries.delete(layerId);

          const patch: HydratedDeferredLayerPatch = {
            layerId,
            surfaceId: hydrated.surfaceId,
            surfaceVersion: hydrated.surfaceVersion,
            surfaceWidth: hydrated.surfaceWidth,
            surfaceHeight: hydrated.surfaceHeight,
            thumbnailUrl: hydrated.thumbnailUrl,
            contentBounds: hydrated.contentBounds,
            smartObjectOriginalImageDataUrl: hydrated.smartObjectData?.originalImageDataUrl,
            maskPatch: hydrated.mask?.surfaceId
              ? {
                  surfaceId: hydrated.mask.surfaceId,
                  surfaceVersion: hydrated.mask.surfaceVersion ?? 0,
                  thumbnailUrl: hydrated.mask.thumbnailUrl,
                  imageDataUrl: '',
                }
              : undefined,
            smartFiltersMaskPatch: hydrated.smartFiltersMask?.surfaceId
              ? {
                  surfaceId: hydrated.smartFiltersMask.surfaceId,
                  surfaceVersion: hydrated.smartFiltersMask.surfaceVersion ?? 0,
                  thumbnailUrl: hydrated.smartFiltersMask.thumbnailUrl,
                  imageDataUrl: '',
                }
              : undefined,
            pbr16Bit: extractedLayer.pbr16Bit,
            hydratedStore,
          };
          await maybeAutoDispose();
          return patch;
        })().finally(() => {
          inFlightById.delete(layerId);
        });

        inFlightById.set(layerId, job);
        return job;
      };

      deferredHydrator = {
        hasPending: () => !disposed && deferredEntries.size > 0,
        isLayerPending: (layerId: string) => !disposed && deferredEntries.has(layerId),
        getPendingLayerIds: () => (disposed ? [] : Array.from(deferredEntries.keys())),
        hydrateLayer: hydrateSingle,
        hydrateLayers: async (layerIds: readonly string[]) => {
          const unique = Array.from(new Set(layerIds)).filter(
            id => deferredEntries.has(id) || inFlightById.has(id)
          );
          if (unique.length === 0) return [];
          const results = await runWithConcurrency(unique, concurrency, id => hydrateSingle(id));
          return results.filter((p): p is HydratedDeferredLayerPatch => Boolean(p));
        },
        hydrateAll: async () => {
          const allIds = Array.from(deferredEntries.keys());
          if (allIds.length === 0) return [];
          const results = await runWithConcurrency(allIds, concurrency, id => hydrateSingle(id));
          return results.filter((p): p is HydratedDeferredLayerPatch => Boolean(p));
        },
        dispose: async () => {
          if (disposed) return;
          disposed = true;
          deferredEntries.clear();
          await reader.dispose();
        },
      };
    }

    return {
      document: normalizedDoc,
      layers: hydratedLayers,
      savedSelections: hydratedSavedSelections,
      customFonts,
      stagedStore,
      selectionSurface,
      thumbnailUrl,
      pbr16BitBuffers,
      deferredHydrator,
    };
  } finally {
    if (!keepReaderOpen) {
      await reader.dispose();
    }
  }
}
