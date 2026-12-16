import { CustomFont, DocumentSettings, Layer, ProjectManifest, SmartObjectData } from '../../types/editor';
import { normalizeFontMimeType } from '../fonts';
import { normalizeFilterData } from '../../filters/registry';
import { normalizeFolderColor } from '../../constants/folderColors';
import { hasAnyLayerStyleConfigured, normalizeLayerStyles } from '../layerStyles';
import { ZipWriteEntry } from '../camiZipStream';
import { camiZipWorkerClient } from '../camiZipWorkerClient';
import { PROJECT_IMPORT_LIMITS } from '../projectLimits';
import { isLayerEffectivelyVisible } from '../layerVisibility';
import {
  CAMALEON_FORMAT_VERSION,
  APP_VERSION,
  CAMALEON_PREVIEW_ICON_PATH,
  type ProjectBinaryAssets,
  type SerializedSavedSelectionPayload,
} from './format';
import { normalizeSpecialEffectMeta, sanitizeVectorObjectsList } from './manifest';
import {
  parseBase64DataUrl,
  serializeSvgDataUrlForZip,
  isSafeThumbnailDataUrl,
  textEncoder,
  base64ToBytes,
  blobOrBytesToUint8Array,
  classifyBinaryAssetFormat,
} from './binary';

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
