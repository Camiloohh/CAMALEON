/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  ALLOWED_PLUGIN_PERMISSIONS,
  CamaleonPluginManifest,
  MAX_PLUGIN_BUNDLE_BYTES,
  MAX_PLUGIN_SCRIPT_BYTES,
  ParsedPluginPackage,
  PluginCommandContribution,
  PluginExporterContribution,
  PluginFilterContribution,
  PluginPanelAction,
  PluginPanelContribution,
  PluginParamSchema,
  PluginParamValue,
  PluginPermission,
  SUPPORTED_PLUGIN_API_VERSIONS,
} from './types';

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;
const CONTRIB_ID_RE = /^[a-z0-9][a-z0-9_-]{1,48}$/;
const PARAM_KEY_RE = /^[a-zA-Z0-9_]{1,40}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const EXPORT_EXT_RE = /^[a-z0-9]{1,10}$/;
const MIME_TYPE_RE = /^[a-z0-9][a-z0-9.+/-]{2,79}(?:;\s*charset=[a-z0-9-]+)?$/i;

const MAX_STRING_LEN = 240;
const MAX_CONTRIBUTIONS = 16;
const MAX_PARAMS_PER_CONTRIB = 16;
const MAX_ACTIONS_PER_PANEL = 6;

export interface PermissionDescriptor {
  permission: PluginPermission;
  label: string;
  description: string;
  risk: 'low' | 'medium' | 'high';
}

export const PERMISSION_DESCRIPTORS: Record<PluginPermission, PermissionDescriptor> = {
  'pixels:read': {
    permission: 'pixels:read',
    label: 'Leer píxeles de la capa activa',
    description: 'Permite recibir los píxeles RGBA de la capa seleccionada para filtros o análisis.',
    risk: 'low',
  },
  'pixels:write': {
    permission: 'pixels:write',
    label: 'Modificar píxeles de la capa activa',
    description: 'Permite escribir el resultado del plugin sobre una capa raster (reversible con Ctrl+Z).',
    risk: 'medium',
  },
  'layers:read': {
    permission: 'layers:read',
    label: 'Leer estructura del documento y capas',
    description: 'Permite consultar dimensiones del lienzo, selección activa y metadatos de capas.',
    risk: 'low',
  },
  'layers:write': {
    permission: 'layers:write',
    label: 'Crear, editar o eliminar capas',
    description: 'Permite añadir capas de píxeles/texto/formas, editar propiedades o eliminar capas.',
    risk: 'medium',
  },
  network: {
    permission: 'network',
    label: 'Acceso a red externa',
    description: 'Permite conexiones fetch/WebSocket desde el Worker aislado (solo si usa APIs remotas).',
    risk: 'high',
  },
};

export function isValidSafeZipEntryPath(entryPath: string): boolean {
  if (!entryPath || entryPath.length > 220) return false;
  if (entryPath.includes('\0') || entryPath.includes('\\')) return false;
  if (entryPath.startsWith('/')) return false;
  if (/^[a-zA-Z]+:/.test(entryPath)) return false;
  const parts = entryPath.split('/');
  for (const part of parts) {
    if (part === '..' || part === '.') return false;
  }
  return true;
}

function isDisallowedLocalOrPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::'
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function validatePluginSourceUrl(
  rawUrl: string
): { ok: true; normalizedUrl: string; suggestedFileName: string } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Introduce una URL HTTPS válida para el plugin (.zip, .cplug o .js).' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'La dirección URL no tiene un formato válido.' };
  }
  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Solo se permiten orígenes HTTPS seguros para instalar plugins remotos.',
    };
  }
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: 'La URL no debe incluir credenciales incrustadas.',
    };
  }
  if (isDisallowedLocalOrPrivateHost(parsed.hostname)) {
    return {
      ok: false,
      error: 'No se permiten direcciones locales ni redes privadas como origen de plugin remoto.',
    };
  }

  const lastSegment = parsed.pathname.split('/').filter(Boolean).pop() || '';
  const cleanName = lastSegment.split('?')[0].split('#')[0];
  const lower = cleanName.toLowerCase();
  const hasSupportedExt =
    lower.endsWith('.zip') || lower.endsWith('.cplug') || lower.endsWith('.js');
  if (!hasSupportedExt) {
    return {
      ok: false,
      error: 'La URL debe apuntar directamente a un paquete .zip, .cplug o archivo .js.',
    };
  }

  return {
    ok: true,
    normalizedUrl: parsed.toString(),
    suggestedFileName: cleanName,
  };
}

function normalizeText(value: unknown, maxLen = MAX_STRING_LEN): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

function validateParamSchema(raw: unknown, index: number): PluginParamSchema | string {
  if (!raw || typeof raw !== 'object') {
    return `Parámetro #${index + 1} inválido.`;
  }
  const obj = raw as Record<string, unknown>;
  const key = normalizeText(obj.key, 40);
  if (!key || !PARAM_KEY_RE.test(key)) {
    return `Clave de parámetro inválida en índice ${index}: usa letras, números o _.`;
  }
  const label = normalizeText(obj.label, 80);
  if (!label) {
    return `El parámetro "${key}" requiere una etiqueta (label).`;
  }

  switch (obj.type) {
    case 'range': {
      const min = Number(obj.min);
      const max = Number(obj.max);
      const def = Number(obj.default);
      const step = obj.step !== undefined ? Number(obj.step) : 1;
      if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
        return `El parámetro "${key}" requiere min < max numéricos.`;
      }
      if (!Number.isFinite(def) || def < min || def > max) {
        return `El valor por defecto de "${key}" debe estar entre ${min} y ${max}.`;
      }
      if (!Number.isFinite(step) || step <= 0) {
        return `El parámetro "${key}" requiere un step positivo.`;
      }
      const unit = typeof obj.unit === 'string' ? obj.unit.trim().slice(0, 12) : undefined;
      return {
        key,
        label,
        type: 'range',
        min,
        max,
        step,
        default: def,
        unit: unit || undefined,
      };
    }
    case 'select': {
      if (!Array.isArray(obj.options) || obj.options.length === 0 || obj.options.length > 32) {
        return `El selector "${key}" requiere entre 1 y 32 opciones.`;
      }
      const options: Array<{ value: string; label: string }> = [];
      const seenValues = new Set<string>();
      for (const opt of obj.options) {
        if (!opt || typeof opt !== 'object') {
          return `Opción inválida en selector "${key}".`;
        }
        const rec = opt as Record<string, unknown>;
        const val = normalizeText(rec.value, 60);
        const optLabel = normalizeText(rec.label, 80);
        if (!val || !optLabel || seenValues.has(val)) {
          return `Cada opción de "${key}" debe tener value y label únicos.`;
        }
        seenValues.add(val);
        options.push({ value: val, label: optLabel });
      }
      const def = normalizeText(obj.default, 60);
      if (!def || !seenValues.has(def)) {
        return `El valor por defecto de "${key}" debe coincidir con una opción válida.`;
      }
      return {
        key,
        label,
        type: 'select',
        options,
        default: def,
      };
    }
    case 'color': {
      const def = normalizeText(obj.default, 16);
      if (!def || !HEX_COLOR_RE.test(def)) {
        return `El color "${key}" requiere formato hexadecimal #RRGGBB.`;
      }
      return {
        key,
        label,
        type: 'color',
        default: def.toLowerCase(),
      };
    }
    case 'toggle': {
      if (typeof obj.default !== 'boolean') {
        return `El interruptor "${key}" requiere default booleano.`;
      }
      return {
        key,
        label,
        type: 'toggle',
        default: obj.default,
      };
    }
    default:
      return `Tipo de parámetro no soportado en "${key}": ${String(obj.type)}.`;
  }
}

function validateParamSchemaList(
  rawList: unknown,
  scopeLabel: string
): PluginParamSchema[] | string {
  const rawParams = Array.isArray(rawList) ? rawList : [];
  if (rawParams.length > MAX_PARAMS_PER_CONTRIB) {
    return `${scopeLabel} supera el máximo de ${MAX_PARAMS_PER_CONTRIB} parámetros.`;
  }
  const paramsSchema: PluginParamSchema[] = [];
  const paramKeys = new Set<string>();
  for (let i = 0; i < rawParams.length; i++) {
    const parsedParam = validateParamSchema(rawParams[i], i);
    if (typeof parsedParam === 'string') {
      return `${scopeLabel}: ${parsedParam}`;
    }
    if (paramKeys.has(parsedParam.key)) {
      return `${scopeLabel}: clave de parámetro duplicada "${parsedParam.key}".`;
    }
    paramKeys.add(parsedParam.key);
    paramsSchema.push(parsedParam);
  }
  return paramsSchema;
}

export function validatePluginManifest(
  raw: unknown
): { ok: true; manifest: CamaleonPluginManifest } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'El manifiesto del plugin debe ser un objeto JSON válido.' };
  }

  const obj = raw as Record<string, unknown>;
  const id = normalizeText(obj.id, 60);
  if (!id || !PLUGIN_ID_RE.test(id)) {
    return {
      ok: false,
      error: 'ID de plugin inválido. Usa entre 2 y 49 caracteres en minúscula, números o guiones.',
    };
  }

  const name = normalizeText(obj.name, 80);
  if (!name) {
    return { ok: false, error: 'El manifiesto requiere un nombre (name).' };
  }

  const version = normalizeText(obj.version, 32);
  if (!version || !SEMVER_RE.test(version)) {
    return { ok: false, error: 'La versión debe seguir formato semver (ej. 1.0.0).' };
  }

  const apiVersion = Number(obj.apiVersion);
  if (!SUPPORTED_PLUGIN_API_VERSIONS.includes(apiVersion as 1 | 2)) {
    return {
      ok: false,
      error: `Versión de API incompatible (${String(obj.apiVersion)}). Soportadas: ${SUPPORTED_PLUGIN_API_VERSIONS.join(', ')}.`,
    };
  }

  const author = normalizeText(obj.author, 80) ?? 'Comunidad';
  const description = normalizeText(obj.description, 260) ?? 'Extensión de Camaleon Studio';

  const entry = normalizeText(obj.entry, 160);
  if (!entry || !isValidSafeZipEntryPath(entry) || !/\.(m?js)$/i.test(entry)) {
    return {
      ok: false,
      error: 'La ruta "entry" debe apuntar a un archivo .js relativo y seguro dentro del paquete.',
    };
  }

  if (!Array.isArray(obj.permissions)) {
    return { ok: false, error: 'El campo "permissions" debe ser una lista de permisos.' };
  }

  const permissionsSet = new Set<PluginPermission>();
  for (const perm of obj.permissions) {
    if (
      typeof perm !== 'string' ||
      !ALLOWED_PLUGIN_PERMISSIONS.includes(perm as PluginPermission)
    ) {
      return { ok: false, error: `Permiso desconocido en manifiesto: ${String(perm)}.` };
    }
    permissionsSet.add(perm as PluginPermission);
  }

  const contributesRaw = obj.contributes;
  if (!contributesRaw || typeof contributesRaw !== 'object') {
    return { ok: false, error: 'El manifiesto requiere una sección "contributes".' };
  }
  const contributesObj = contributesRaw as Record<string, unknown>;

  const filters: PluginFilterContribution[] = [];
  if (contributesObj.filters !== undefined) {
    if (!Array.isArray(contributesObj.filters) || contributesObj.filters.length > MAX_CONTRIBUTIONS) {
      return { ok: false, error: `Máximo ${MAX_CONTRIBUTIONS} filtros por plugin.` };
    }
    const filterIds = new Set<string>();
    for (const fRaw of contributesObj.filters) {
      if (!fRaw || typeof fRaw !== 'object') {
        return { ok: false, error: 'Contribución de filtro inválida.' };
      }
      const f = fRaw as Record<string, unknown>;
      const fid = normalizeText(f.id, 60);
      const fname = normalizeText(f.name, 80);
      if (!fid || !CONTRIB_ID_RE.test(fid) || filterIds.has(fid)) {
        return { ok: false, error: `ID de filtro inválido o duplicado: ${String(f.id)}.` };
      }
      if (!fname) {
        return { ok: false, error: `El filtro "${fid}" requiere un nombre.` };
      }
      filterIds.add(fid);

      const paramsOrErr = validateParamSchemaList(f.paramsSchema, `Filtro "${fid}"`);
      if (typeof paramsOrErr === 'string') {
        return { ok: false, error: paramsOrErr };
      }

      filters.push({
        id: fid,
        name: fname,
        description: normalizeText(f.description, 200) ?? undefined,
        category: normalizeText(f.category, 40) ?? undefined,
        paramsSchema: paramsOrErr,
      });
    }
  }

  const commands: PluginCommandContribution[] = [];
  if (contributesObj.commands !== undefined) {
    if (
      !Array.isArray(contributesObj.commands) ||
      contributesObj.commands.length > MAX_CONTRIBUTIONS
    ) {
      return { ok: false, error: `Máximo ${MAX_CONTRIBUTIONS} comandos por plugin.` };
    }
    const cmdIds = new Set<string>();
    for (const cRaw of contributesObj.commands) {
      if (!cRaw || typeof cRaw !== 'object') {
        return { ok: false, error: 'Contribución de comando inválida.' };
      }
      const c = cRaw as Record<string, unknown>;
      const cid = normalizeText(c.id, 60);
      const cname = normalizeText(c.name, 80);
      if (!cid || !CONTRIB_ID_RE.test(cid) || cmdIds.has(cid)) {
        return { ok: false, error: `ID de comando inválido o duplicado: ${String(c.id)}.` };
      }
      if (!cname) {
        return { ok: false, error: `El comando "${cid}" requiere un nombre.` };
      }
      cmdIds.add(cid);
      commands.push({
        id: cid,
        name: cname,
        description: normalizeText(c.description, 200) ?? undefined,
        readsActiveLayerPixels: c.readsActiveLayerPixels === true ? true : undefined,
      });
    }
  }

  const panels: PluginPanelContribution[] = [];
  if (contributesObj.panels !== undefined) {
    if (!Array.isArray(contributesObj.panels) || contributesObj.panels.length > MAX_CONTRIBUTIONS) {
      return { ok: false, error: `Máximo ${MAX_CONTRIBUTIONS} paneles por plugin.` };
    }
    const panelIds = new Set<string>();
    for (const pRaw of contributesObj.panels) {
      if (!pRaw || typeof pRaw !== 'object') {
        return { ok: false, error: 'Contribución de panel inválida.' };
      }
      const p = pRaw as Record<string, unknown>;
      const pid = normalizeText(p.id, 60);
      const pname = normalizeText(p.name, 80);
      if (!pid || !CONTRIB_ID_RE.test(pid) || panelIds.has(pid)) {
        return { ok: false, error: `ID de panel inválido o duplicado: ${String(p.id)}.` };
      }
      if (!pname) {
        return { ok: false, error: `El panel "${pid}" requiere un nombre.` };
      }
      panelIds.add(pid);

      const paramsOrErr = validateParamSchemaList(p.paramsSchema, `Panel "${pid}"`);
      if (typeof paramsOrErr === 'string') {
        return { ok: false, error: paramsOrErr };
      }

      if (!Array.isArray(p.actions) || p.actions.length === 0 || p.actions.length > MAX_ACTIONS_PER_PANEL) {
        return {
          ok: false,
          error: `El panel "${pid}" debe definir entre 1 y ${MAX_ACTIONS_PER_PANEL} acciones.`,
        };
      }
      const actionIds = new Set<string>();
      const actions: PluginPanelAction[] = [];
      for (const aRaw of p.actions) {
        if (!aRaw || typeof aRaw !== 'object') {
          return { ok: false, error: `Panel "${pid}": acción inválida.` };
        }
        const a = aRaw as Record<string, unknown>;
        const aid = normalizeText(a.id, 50);
        const alabel = normalizeText(a.label, 60);
        if (!aid || !CONTRIB_ID_RE.test(aid) || actionIds.has(aid) || !alabel) {
          return {
            ok: false,
            error: `Panel "${pid}": cada acción requiere id y label válidos y únicos.`,
          };
        }
        actionIds.add(aid);
        actions.push({
          id: aid,
          label: alabel,
          variant: a.variant === 'primary' || a.variant === 'secondary' ? a.variant : undefined,
        });
      }

      panels.push({
        id: pid,
        name: pname,
        description: normalizeText(p.description, 200) ?? undefined,
        readsActiveLayerPixels: p.readsActiveLayerPixels === true ? true : undefined,
        paramsSchema: paramsOrErr,
        actions,
      });
    }
  }

  const exporters: PluginExporterContribution[] = [];
  if (contributesObj.exporters !== undefined) {
    if (
      !Array.isArray(contributesObj.exporters) ||
      contributesObj.exporters.length > MAX_CONTRIBUTIONS
    ) {
      return { ok: false, error: `Máximo ${MAX_CONTRIBUTIONS} exportadores por plugin.` };
    }
    const expIds = new Set<string>();
    for (const eRaw of contributesObj.exporters) {
      if (!eRaw || typeof eRaw !== 'object') {
        return { ok: false, error: 'Contribución de exportador inválida.' };
      }
      const ex = eRaw as Record<string, unknown>;
      const eid = normalizeText(ex.id, 60);
      const ename = normalizeText(ex.name, 80);
      const shortLabel = normalizeText(ex.shortLabel, 12);
      const ext = normalizeText(ex.extension, 12)?.toLowerCase() ?? null;
      const mimeType = normalizeText(ex.mimeType, 80);
      if (!eid || !CONTRIB_ID_RE.test(eid) || expIds.has(eid)) {
        return { ok: false, error: `ID de exportador inválido o duplicado: ${String(ex.id)}.` };
      }
      if (!ename || !shortLabel) {
        return { ok: false, error: `El exportador "${eid}" requiere name y shortLabel.` };
      }
      if (!ext || !EXPORT_EXT_RE.test(ext)) {
        return {
          ok: false,
          error: `El exportador "${eid}" requiere una extensión alfanumérica segura (ej. txt, h, svg).`,
        };
      }
      if (!mimeType || !MIME_TYPE_RE.test(mimeType)) {
        return {
          ok: false,
          error: `El exportador "${eid}" requiere un mimeType válido.`,
        };
      }
      expIds.add(eid);

      const paramsOrErr = validateParamSchemaList(ex.paramsSchema, `Exportador "${eid}"`);
      if (typeof paramsOrErr === 'string') {
        return { ok: false, error: paramsOrErr };
      }

      exporters.push({
        id: eid,
        name: ename,
        shortLabel,
        extension: ext,
        mimeType,
        description: normalizeText(ex.description, 200) ?? undefined,
        paramsSchema: paramsOrErr.length > 0 ? paramsOrErr : undefined,
      });
    }
  }

  if (
    filters.length === 0 &&
    commands.length === 0 &&
    panels.length === 0 &&
    exporters.length === 0
  ) {
    return {
      ok: false,
      error:
        'El plugin debe declarar al menos un filtro, comando, panel o exportador en "contributes".',
    };
  }

  return {
    ok: true,
    manifest: {
      id,
      name,
      version,
      apiVersion,
      author,
      description,
      entry,
      permissions: Array.from(permissionsSet),
      contributes: {
        filters: filters.length > 0 ? filters : undefined,
        commands: commands.length > 0 ? commands : undefined,
        panels: panels.length > 0 ? panels : undefined,
        exporters: exporters.length > 0 ? exporters : undefined,
      },
    },
  };
}

export function extractManifestFromJsComment(source: string): unknown | null {
  const match = source.match(/\/\*\s*@camaleon-plugin\s*([\s\S]*?)\*\//);
  if (!match) return null;
  try {
    return JSON.parse(match[1].trim());
  } catch {
    return null;
  }
}

export function resolveFilterParams(
  schema: PluginParamSchema[],
  input?: Record<string, unknown>
): Record<string, PluginParamValue> {
  const resolved: Record<string, PluginParamValue> = {};
  for (const field of schema) {
    const raw = input ? input[field.key] : undefined;
    if (field.type === 'range') {
      const n = typeof raw === 'number' ? raw : Number(raw);
      resolved[field.key] = Number.isFinite(n)
        ? Math.min(field.max, Math.max(field.min, n))
        : field.default;
    } else if (field.type === 'select') {
      const val = typeof raw === 'string' ? raw : '';
      resolved[field.key] = field.options.some(o => o.value === val) ? val : field.default;
    } else if (field.type === 'color') {
      const val = typeof raw === 'string' ? raw.trim() : '';
      resolved[field.key] = HEX_COLOR_RE.test(val) ? val.toLowerCase() : field.default;
    } else if (field.type === 'toggle') {
      resolved[field.key] = typeof raw === 'boolean' ? raw : field.default;
    }
  }
  return resolved;
}

export const resolvePluginParams = resolveFilterParams;

export async function parsePluginPackageBuffer(
  fileName: string,
  buffer: ArrayBuffer
): Promise<{ ok: true; pkg: ParsedPluginPackage } | { ok: false; error: string }> {
  const lower = fileName.toLowerCase();
  const isZip = lower.endsWith('.zip') || lower.endsWith('.cplug');
  const isJs = lower.endsWith('.js');

  if (!isZip && !isJs) {
    return {
      ok: false,
      error: 'Formato no soportado. Selecciona un archivo .zip, .cplug o .js.',
    };
  }

  if (buffer.byteLength === 0) {
    return { ok: false, error: 'El archivo seleccionado está vacío.' };
  }

  if (buffer.byteLength > MAX_PLUGIN_BUNDLE_BYTES) {
    return {
      ok: false,
      error: 'El paquete excede el límite de 5 MB permitido para plugins.',
    };
  }

  if (isJs) {
    if (buffer.byteLength > MAX_PLUGIN_SCRIPT_BYTES) {
      return {
        ok: false,
        error: 'El script .js excede el límite de 1 MB.',
      };
    }
    const sourceCode = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    const headerManifest = extractManifestFromJsComment(sourceCode);
    if (!headerManifest) {
      return {
        ok: false,
        error:
          'El archivo .js debe incluir una cabecera /* @camaleon-plugin { ...manifest... } */ válida.',
      };
    }
    const validated = validatePluginManifest(headerManifest);
    if (!validated.ok) return validated;
    return {
      ok: true,
      pkg: {
        manifest: validated.manifest,
        sourceCode,
        sourceKind: 'file-js',
        sourceFileName: fileName,
      },
    };
  }

  const JSZipMod = await import('jszip');
  const JSZip = JSZipMod.default;
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    return { ok: false, error: 'No se pudo abrir el archivo comprimido (.zip / .cplug).' };
  }

  const entryNames = Object.keys(zip.files).filter(name => !zip.files[name].dir);
  for (const entryName of entryNames) {
    if (!isValidSafeZipEntryPath(entryName)) {
      return {
        ok: false,
        error: `El paquete contiene una ruta insegura (${entryName}).`,
      };
    }
  }

  const manifestName = entryNames.find(
    n => n === 'manifest.json' || n === 'plugin.json' || n.endsWith('/manifest.json')
  );
  if (!manifestName) {
    return {
      ok: false,
      error: 'El paquete .zip/.cplug debe contener un archivo manifest.json en su raíz.',
    };
  }

  const baseDir = manifestName.includes('/')
    ? manifestName.slice(0, manifestName.lastIndexOf('/') + 1)
    : '';

  const manifestBytes = await zip.files[manifestName].async('uint8array');
  if (manifestBytes.byteLength > 128 * 1024) {
    return { ok: false, error: 'manifest.json excede el límite de 128 KB.' };
  }

  let parsedManifestJson: unknown;
  try {
    parsedManifestJson = JSON.parse(new TextDecoder('utf-8').decode(manifestBytes));
  } catch {
    return { ok: false, error: 'manifest.json no contiene JSON válido.' };
  }

  const validated = validatePluginManifest(parsedManifestJson);
  if (!validated.ok) return validated;

  const expectedEntry = `${baseDir}${validated.manifest.entry}`;
  const scriptEntry = zip.files[expectedEntry];
  if (!scriptEntry || scriptEntry.dir) {
    return {
      ok: false,
      error: `No se encontró el archivo de entrada "${validated.manifest.entry}" dentro del paquete.`,
    };
  }

  const scriptBytes = await scriptEntry.async('uint8array');
  if (scriptBytes.byteLength === 0) {
    return { ok: false, error: `El archivo "${validated.manifest.entry}" está vacío.` };
  }
  if (scriptBytes.byteLength > MAX_PLUGIN_SCRIPT_BYTES) {
    return {
      ok: false,
      error: `El archivo "${validated.manifest.entry}" supera el límite de 1 MB.`,
    };
  }

  const sourceCode = new TextDecoder('utf-8', { fatal: false }).decode(scriptBytes);
  return {
    ok: true,
    pkg: {
      manifest: validated.manifest,
      sourceCode,
      sourceKind: 'bundle-zip',
      sourceFileName: fileName,
    },
  };
}

export async function fetchPluginPackageFromHttpsUrl(
  rawUrl: string
): Promise<{ ok: true; pkg: ParsedPluginPackage } | { ok: false; error: string }> {
  const urlCheck = validatePluginSourceUrl(rawUrl);
  if (!urlCheck.ok) {
    return urlCheck;
  }

  let response: Response;
  try {
    response = await fetch(urlCheck.normalizedUrl, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
    });
  } catch {
    return {
      ok: false,
      error:
        'No se pudo descargar el plugin desde la URL (verifica CORS o conexión a Internet).',
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      error: `El servidor respondió con estado ${response.status} al descargar el plugin.`,
    };
  }

  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLen = Number(contentLengthHeader);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_PLUGIN_BUNDLE_BYTES) {
      return {
        ok: false,
        error: 'El paquete remoto supera el límite de 5 MB permitido.',
      };
    }
  }

  let buffer: ArrayBuffer;
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > MAX_PLUGIN_BUNDLE_BYTES) {
          try {
            await reader.cancel();
          } catch {
            // ignore
          }
          return {
            ok: false,
            error: 'El paquete remoto excede el límite de 5 MB permitido.',
          };
        }
        chunks.push(value);
      }
    }
    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    buffer = merged.buffer;
  } else {
    buffer = await response.arrayBuffer();
  }

  const parsed = await parsePluginPackageBuffer(urlCheck.suggestedFileName, buffer);
  if (!parsed.ok) return parsed;

  return {
    ok: true,
    pkg: {
      ...parsed.pkg,
      sourceKind: 'url-https',
      sourceUrl: urlCheck.normalizedUrl,
    },
  };
}
