import {
  BlendMode,
  Layer,
  ProjectManifest,
  SmartObjectData,
  SpecialEffectLayerMeta,
  VectorObject,
} from '../../types/editor';
import { isSafeFontFamilyName } from '../fonts';
import { sanitizeSvgMarkup } from '../svgSecurity';
import { PIXEL_ADJUSTMENT_TYPES } from '../../types/adjustments';
import { PROFESSIONAL_FILTER_TYPES } from '../../filters/types';
import { normalizeFilterData } from '../../filters/registry';
import { assertSafeZipEntryPath } from '../camiZipStream';
import { ProjectImportLimits, PROJECT_IMPORT_LIMITS } from '../projectLimits';
import { isSafeThumbnailDataUrl, assertValidImageDimensions } from './binary';
import { migrateProjectManifest } from './migrations';
import { ALLOWED_BLEND_MODES } from '../blendModes';
import { normalizeDocumentComments, normalizeVersionSnapshots } from './versionSnapshots';

export function normalizeSpecialEffectMeta(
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

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function assertFiniteNumber(val: unknown, label: string, min = -Infinity, max = Infinity): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
    throw new Error(`Valor numérico inválido en "${label}".`);
  }
  return val;
}

export function sanitizeVectorObjectsList(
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
  const { manifest: migratedManifest } = migrateProjectManifest(rawManifest);
  const rawDoc = migratedManifest.document;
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
  if (
    rawDoc.bitDepth !== undefined &&
    (typeof rawDoc.bitDepth !== 'number' || ![8, 16, 32].includes(rawDoc.bitDepth))
  ) {
    throw new Error('Profundidad de color inválida.');
  }
  if (
    rawDoc.exposureEV !== undefined &&
    (typeof rawDoc.exposureEV !== 'number' ||
      !Number.isFinite(rawDoc.exposureEV) ||
      Math.abs(rawDoc.exposureEV) > 12)
  ) {
    throw new Error('Exposición de documento inválida.');
  }
  if (rawDoc.compressHighlights !== undefined && typeof rawDoc.compressHighlights !== 'boolean') {
    throw new Error('Previsualización HDR inválida.');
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
  if (rawDoc.snapshots !== undefined) {
    rawDoc.snapshots = normalizeVersionSnapshots(rawDoc.snapshots);
  }
  if (rawDoc.comments !== undefined) {
    rawDoc.comments = normalizeDocumentComments(rawDoc.comments);
  }

  if (!Array.isArray(migratedManifest.layers)) {
    throw new Error('La lista de capas del proyecto está corrupta.');
  }
  if (migratedManifest.layers.length > limits.maxLayerCount) {
    throw new Error(
      `El proyecto contiene demasiadas capas (${migratedManifest.layers.length}, máximo ${limits.maxLayerCount}).`
    );
  }

  const layerById = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < migratedManifest.layers.length; i++) {
    const entry = migratedManifest.layers[i];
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
    if (entry.smartTransform !== undefined) {
      const transform = entry.smartTransform;
      if (entry.type !== 'smart_object' || !isPlainRecord(transform) ||
          typeof transform.enabled !== 'boolean' ||
          [transform.horizontal, transform.vertical].some(v => v !== undefined && typeof v !== 'boolean') ||
          (transform.transformMode !== undefined && !['free', 'distort', 'skew', 'perspective'].includes(String(transform.transformMode)))) {
        throw new Error('Transformación inteligente inválida.');
      }
      const position = (point: Record<string, unknown>) => {
        assertFiniteNumber(point.x, 'smartTransform.x', -1_000_000, 1_000_000);
        assertFiniteNumber(point.y, 'smartTransform.y', -1_000_000, 1_000_000);
      };
      position(transform);
      assertFiniteNumber(transform.rotation, 'smartTransform.rotation', -36000, 36000);
      const w = assertFiniteNumber(transform.width, 'smartTransform.width', 0.01, limits.maxImageDimension);
      const h = assertFiniteNumber(transform.height, 'smartTransform.height', 0.01, limits.maxImageDimension);
      if (transform.quadCorners !== undefined) {
        const corners = transform.quadCorners;
        if (!Array.isArray(corners) || corners.length !== 4 || !corners.every(isPlainRecord)) {
          throw new Error('Esquinas de transformación inválidas.');
        }
        corners.forEach(position);
        assertValidImageDimensions(Math.ceil(w), Math.ceil(h), limits, entry.name);
      }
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

  if (migratedManifest.savedSelections !== undefined) {
    if (!Array.isArray(migratedManifest.savedSelections)) {
      throw new Error('Sección savedSelections inválida en manifest.json.');
    }
    if (migratedManifest.savedSelections.length > limits.maxSavedSelections) {
      throw new Error(
        `Demasiadas selecciones guardadas (${migratedManifest.savedSelections.length}, máximo ${limits.maxSavedSelections}).`
      );
    }
    for (const sel of migratedManifest.savedSelections) {
      if (!isPlainRecord(sel) || typeof sel.id !== 'string' || typeof sel.name !== 'string') {
        throw new Error('Entrada inválida en selecciones guardadas.');
      }
      assertSafeZipEntryPath(String(sel.selectionFile || ''), 'selectionFile');
      const sw = assertFiniteNumber(sel.width ?? docWidth, 'selection.width', 1, limits.maxImageDimension);
      const sh = assertFiniteNumber(sel.height ?? docHeight, 'selection.height', 1, limits.maxImageDimension);
      assertValidImageDimensions(sw, sh, limits, sel.name || sel.id);
    }
  }

  if (migratedManifest.customFonts !== undefined) {
    if (!Array.isArray(migratedManifest.customFonts)) {
      throw new Error('Sección customFonts inválida en manifest.json.');
    }
    if (migratedManifest.customFonts.length > limits.maxCustomFonts) {
      throw new Error(
        `Demasiadas fuentes embebidas (${migratedManifest.customFonts.length}, máximo ${limits.maxCustomFonts}).`
      );
    }
    for (const font of migratedManifest.customFonts) {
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

  return migratedManifest as unknown as ProjectManifest;
}
