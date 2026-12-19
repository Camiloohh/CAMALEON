/**
 * Pure version parsing and deterministic migration pipeline for .cami manifests.
 * Supports upgrading legacy 1.x archives cleanly into the 2.0.0 schema without mutating input.
 */
import { CAMALEON_FORMAT_VERSION } from './format';

export interface ParsedCamiVersion {
  major: number;
  minor: number;
  patch: number;
  raw: string;
}

export interface CamiMigrationResult {
  manifest: Record<string, unknown>;
  sourceVersion: string;
  targetVersion: string;
  appliedMigrations: string[];
}

function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

/**
 * Parses a semantic version string (e.g. "1.0", "1.2.3", "2.0.0").
 * Throws if empty or malformed.
 */
export function parseCamiSemver(rawVersion: unknown): ParsedCamiVersion {
  if (typeof rawVersion !== 'string' || !rawVersion.trim()) {
    throw new Error('El manifiesto del proyecto no indica una versión válida.');
  }
  const raw = rawVersion.trim();
  const match = raw.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+][0-9A-Za-z.-]+)?$/);
  if (!match) {
    throw new Error(`Versión de archivo .cami no válida (${raw}).`);
  }
  const major = Number.parseInt(match[1], 10);
  const minor = match[2] !== undefined ? Number.parseInt(match[2], 10) : 0;
  const patch = match[3] !== undefined ? Number.parseInt(match[3], 10) : 0;
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    throw new Error(`Versión de archivo .cami no válida (${raw}).`);
  }
  return { major, minor, patch, raw };
}

function normalizeMaskDefaults(mask: unknown): unknown {
  if (!isPlainRecord(mask)) return mask;
  return {
    ...mask,
    enabled: typeof mask.enabled === 'boolean' ? mask.enabled : true,
    linked: typeof mask.linked === 'boolean' ? mask.linked : true,
    density: typeof mask.density === 'number' && Number.isFinite(mask.density) ? mask.density : 100,
    feather: typeof mask.feather === 'number' && Number.isFinite(mask.feather) ? mask.feather : 0,
    backgroundValue: mask.backgroundValue === 0 || mask.backgroundValue === 255 ? mask.backgroundValue : 255,
  };
}

/**
 * Upgrades a validated-object manifest from 1.x to 2.0.0 schema conventions.
 */
function migrateV1ToV2(input: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = {
    ...input,
    version: CAMALEON_FORMAT_VERSION,
  };

  if (isPlainRecord(input.document)) {
    const colorSpace =
      input.document.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
    next.document = {
      ...input.document,
      dpi: typeof input.document.dpi === 'number' && Number.isFinite(input.document.dpi)
        ? input.document.dpi
        : 72,
      workingProfile:
        typeof input.document.workingProfile === 'string' && input.document.workingProfile.trim()
          ? input.document.workingProfile
          : colorSpace,
      blendColorPolicy:
        input.document.blendColorPolicy === 'linear-rgb' ||
        input.document.blendColorPolicy === 'srgb-companded'
          ? input.document.blendColorPolicy
          : 'srgb-companded',
      colorManagementVersion:
        typeof input.document.colorManagementVersion === 'number' &&
        Number.isFinite(input.document.colorManagementVersion)
          ? input.document.colorManagementVersion
          : 1,
    };
  }

  if (Array.isArray(input.layers)) {
    next.layers = input.layers.map(layer => {
      if (!isPlainRecord(layer)) return layer;
      const migratedLayer: Record<string, unknown> = {
        ...layer,
        visible: typeof layer.visible === 'boolean' ? layer.visible : true,
        locked: typeof layer.locked === 'boolean' ? layer.locked : false,
        opacity:
          typeof layer.opacity === 'number' && Number.isFinite(layer.opacity)
            ? layer.opacity
            : 1,
        blendMode: typeof layer.blendMode === 'string' ? layer.blendMode : 'normal',
        x: typeof layer.x === 'number' && Number.isFinite(layer.x) ? layer.x : 0,
        y: typeof layer.y === 'number' && Number.isFinite(layer.y) ? layer.y : 0,
        rotation:
          typeof layer.rotation === 'number' && Number.isFinite(layer.rotation)
            ? layer.rotation
            : 0,
        scaleX:
          typeof layer.scaleX === 'number' && Number.isFinite(layer.scaleX)
            ? layer.scaleX
            : 1,
        scaleY:
          typeof layer.scaleY === 'number' && Number.isFinite(layer.scaleY)
            ? layer.scaleY
            : 1,
        parentId: layer.parentId === undefined ? null : layer.parentId,
        collapsed: typeof layer.collapsed === 'boolean' ? layer.collapsed : false,
      };
      if (layer.mask !== undefined) {
        migratedLayer.mask = normalizeMaskDefaults(layer.mask);
      }
      if (layer.smartFiltersMask !== undefined) {
        migratedLayer.smartFiltersMask = normalizeMaskDefaults(layer.smartFiltersMask);
      }
      return migratedLayer;
    });
  }

  return next;
}

/**
 * Runs deterministic schema migrations on a parsed manifest.json payload.
 * Never mutates `rawManifest`. Rejects unsupported major versions (< 1 or > 2).
 */
export function migrateProjectManifest(rawManifest: unknown): CamiMigrationResult {
  if (!isPlainRecord(rawManifest)) {
    throw new Error('Estructura de proyecto Camaleon corrupta o incompatible.');
  }
  const parsed = parseCamiSemver(rawManifest.version);
  if (parsed.major < 1 || parsed.major > 2) {
    throw new Error(`Versión de archivo .cami no compatible (${parsed.raw}).`);
  }

  const appliedMigrations: string[] = [];
  let working: Record<string, unknown> = JSON.parse(JSON.stringify(rawManifest)) as Record<string, unknown>;

  if (parsed.major === 1) {
    working = migrateV1ToV2(working);
    appliedMigrations.push('1.x->2.0.0');
  }

  return {
    manifest: working,
    sourceVersion: parsed.raw,
    targetVersion: CAMALEON_FORMAT_VERSION,
    appliedMigrations,
  };
}
