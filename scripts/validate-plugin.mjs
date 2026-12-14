/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import JSZip from 'jszip';

const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;
const CONTRIB_ID_RE = /^[a-z0-9][a-z0-9_-]{1,48}$/;
const PARAM_KEY_RE = /^[a-zA-Z0-9_]{1,40}$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const EXPORT_EXT_RE = /^[a-z0-9]{1,10}$/;
const MIME_TYPE_RE = /^[a-z0-9][a-z0-9.+/-]{2,79}(?:;\s*charset=[a-z0-9-]+)?$/i;

const ALLOWED_PERMISSIONS = new Set([
  'pixels:read',
  'pixels:write',
  'layers:read',
  'layers:write',
  'network',
]);

const SUPPORTED_API_VERSIONS = new Set([1, 2]);
const MAX_BUNDLE_BYTES = 5 * 1024 * 1024;
const MAX_SCRIPT_BYTES = 1 * 1024 * 1024;
const MAX_CONTRIBUTIONS = 16;
const MAX_PARAMS = 16;
const MAX_ACTIONS_PER_PANEL = 6;

function isSafeRelativePath(entryPath) {
  if (!entryPath || entryPath.length > 220) return false;
  if (entryPath.includes('\0') || entryPath.includes('\\')) return false;
  if (entryPath.startsWith('/')) return false;
  if (/^[a-zA-Z]+:/.test(entryPath)) return false;
  const parts = entryPath.split('/');
  return !parts.some(p => p === '..' || p === '.');
}

function normStr(val, maxLen = 240) {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  return trimmed;
}

function validateParamSchemaList(rawList, scopeLabel) {
  const arr = Array.isArray(rawList) ? rawList : [];
  if (arr.length > MAX_PARAMS) {
    return `${scopeLabel}: supera el máximo de ${MAX_PARAMS} parámetros.`;
  }
  const seenKeys = new Set();
  for (let i = 0; i < arr.length; i++) {
    const p = arr[i];
    if (!p || typeof p !== 'object') {
      return `${scopeLabel}: parámetro #${i + 1} inválido.`;
    }
    const key = normStr(p.key, 40);
    const label = normStr(p.label, 80);
    if (!key || !PARAM_KEY_RE.test(key) || seenKeys.has(key)) {
      return `${scopeLabel}: clave de parámetro inválida o duplicada (${String(p.key)}).`;
    }
    if (!label) {
      return `${scopeLabel}: "${key}" requiere etiqueta (label).`;
    }
    seenKeys.add(key);

    if (p.type === 'range') {
      const min = Number(p.min);
      const max = Number(p.max);
      const def = Number(p.default);
      const step = p.step !== undefined ? Number(p.step) : 1;
      if (!Number.isFinite(min) || !Number.isFinite(max) || min >= max) {
        return `${scopeLabel}: "${key}" requiere min < max.`;
      }
      if (!Number.isFinite(def) || def < min || def > max) {
        return `${scopeLabel}: default de "${key}" fuera de rango.`;
      }
      if (!Number.isFinite(step) || step <= 0) {
        return `${scopeLabel}: step inválido en "${key}".`;
      }
    } else if (p.type === 'select') {
      if (!Array.isArray(p.options) || p.options.length === 0 || p.options.length > 32) {
        return `${scopeLabel}: "${key}" requiere entre 1 y 32 opciones.`;
      }
      const values = new Set();
      for (const opt of p.options) {
        const val = opt && typeof opt === 'object' ? normStr(opt.value, 60) : null;
        const olabel = opt && typeof opt === 'object' ? normStr(opt.label, 80) : null;
        if (!val || !olabel || values.has(val)) {
          return `${scopeLabel}: opción inválida o duplicada en "${key}".`;
        }
        values.add(val);
      }
      if (typeof p.default !== 'string' || !values.has(p.default)) {
        return `${scopeLabel}: default de "${key}" no coincide con ninguna opción.`;
      }
    } else if (p.type === 'color') {
      const def = normStr(p.default, 16);
      if (!def || !HEX_COLOR_RE.test(def)) {
        return `${scopeLabel}: color "${key}" requiere #RRGGBB.`;
      }
    } else if (p.type === 'toggle') {
      if (typeof p.default !== 'boolean') {
        return `${scopeLabel}: toggle "${key}" requiere default booleano.`;
      }
    } else {
      return `${scopeLabel}: tipo de parámetro no soportado "${String(p.type)}".`;
    }
  }
  return null;
}

export function validateManifestObject(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'El manifiesto debe ser un objeto JSON válido.' };
  }
  const id = normStr(raw.id, 60);
  if (!id || !PLUGIN_ID_RE.test(id)) {
    return { ok: false, error: `ID inválido "${String(raw.id)}" (minúsculas, números y guiones, 2-49 chars).` };
  }
  const name = normStr(raw.name, 80);
  if (!name) return { ok: false, error: 'El campo "name" es obligatorio.' };

  const version = normStr(raw.version, 32);
  if (!version || !SEMVER_RE.test(version)) {
    return { ok: false, error: `Versión inválida "${String(raw.version)}" (usa SemVer ej. 1.0.0).` };
  }
  const apiVersion = Number(raw.apiVersion);
  if (!SUPPORTED_API_VERSIONS.has(apiVersion)) {
    return { ok: false, error: `apiVersion incompatible (${String(raw.apiVersion)}). Usa 1 o 2.` };
  }
  const entry = normStr(raw.entry, 160);
  if (!entry || !isSafeRelativePath(entry) || !/\.(m?js)$/i.test(entry)) {
    return { ok: false, error: 'El campo "entry" debe ser un .js relativo y seguro.' };
  }
  if (!Array.isArray(raw.permissions)) {
    return { ok: false, error: '"permissions" debe ser un arreglo.' };
  }
  for (const perm of raw.permissions) {
    if (!ALLOWED_PERMISSIONS.has(perm)) {
      return { ok: false, error: `Permiso desconocido: ${String(perm)}.` };
    }
  }
  const c = raw.contributes;
  if (!c || typeof c !== 'object') {
    return { ok: false, error: '"contributes" es obligatorio.' };
  }

  let totalContribs = 0;

  if (c.filters !== undefined) {
    if (!Array.isArray(c.filters) || c.filters.length > MAX_CONTRIBUTIONS) {
      return { ok: false, error: `Máximo ${MAX_CONTRIBUTIONS} filtros permitidos.` };
    }
    const seen = new Set();
    for (const f of c.filters) {
      const fid = f && typeof f === 'object' ? normStr(f.id, 60) : null;
      const fname = f && typeof f === 'object' ? normStr(f.name, 80) : null;
      if (!fid || !CONTRIB_ID_RE.test(fid) || seen.has(fid) || !fname) {
        return { ok: false, error: `Filtro inválido o duplicado: ${String(f?.id)}.` };
      }
      seen.add(fid);
      const err = validateParamSchemaList(f.paramsSchema, `Filtro "${fid}"`);
      if (err) return { ok: false, error: err };
      totalContribs++;
    }
  }

  if (c.commands !== undefined) {
    if (!Array.isArray(c.commands) || c.commands.length > MAX_CONTRIBUTIONS) {
      return { ok: false, error: `Máximo ${MAX_CONTRIBUTIONS} comandos permitidos.` };
    }
    const seen = new Set();
    for (const cmd of c.commands) {
      const cid = cmd && typeof cmd === 'object' ? normStr(cmd.id, 60) : null;
      const cname = cmd && typeof cmd === 'object' ? normStr(cmd.name, 80) : null;
      if (!cid || !CONTRIB_ID_RE.test(cid) || seen.has(cid) || !cname) {
        return { ok: false, error: `Comando inválido o duplicado: ${String(cmd?.id)}.` };
      }
      seen.add(cid);
      totalContribs++;
    }
  }

  if (c.panels !== undefined) {
    if (!Array.isArray(c.panels) || c.panels.length > MAX_CONTRIBUTIONS) {
      return { ok: false, error: `Máximo ${MAX_CONTRIBUTIONS} paneles permitidos.` };
    }
    const seen = new Set();
    for (const p of c.panels) {
      const pid = p && typeof p === 'object' ? normStr(p.id, 60) : null;
      const pname = p && typeof p === 'object' ? normStr(p.name, 80) : null;
      if (!pid || !CONTRIB_ID_RE.test(pid) || seen.has(pid) || !pname) {
        return { ok: false, error: `Panel inválido o duplicado: ${String(p?.id)}.` };
      }
      seen.add(pid);
      const err = validateParamSchemaList(p.paramsSchema, `Panel "${pid}"`);
      if (err) return { ok: false, error: err };
      if (!Array.isArray(p.actions) || p.actions.length === 0 || p.actions.length > MAX_ACTIONS_PER_PANEL) {
        return { ok: false, error: `Panel "${pid}" requiere entre 1 y ${MAX_ACTIONS_PER_PANEL} acciones.` };
      }
      const actionSeen = new Set();
      for (const act of p.actions) {
        const aid = act && typeof act === 'object' ? normStr(act.id, 50) : null;
        const alabel = act && typeof act === 'object' ? normStr(act.label, 60) : null;
        if (!aid || !CONTRIB_ID_RE.test(aid) || actionSeen.has(aid) || !alabel) {
          return { ok: false, error: `Panel "${pid}": acción inválida o duplicada.` };
        }
        actionSeen.add(aid);
      }
      totalContribs++;
    }
  }

  if (c.exporters !== undefined) {
    if (!Array.isArray(c.exporters) || c.exporters.length > MAX_CONTRIBUTIONS) {
      return { ok: false, error: `Máximo ${MAX_CONTRIBUTIONS} exportadores permitidos.` };
    }
    const seen = new Set();
    for (const ex of c.exporters) {
      const eid = ex && typeof ex === 'object' ? normStr(ex.id, 60) : null;
      const ename = ex && typeof ex === 'object' ? normStr(ex.name, 80) : null;
      const shortLabel = ex && typeof ex === 'object' ? normStr(ex.shortLabel, 12) : null;
      const ext = ex && typeof ex === 'object' ? normStr(ex.extension, 12)?.toLowerCase() : null;
      const mimeType = ex && typeof ex === 'object' ? normStr(ex.mimeType, 80) : null;
      if (!eid || !CONTRIB_ID_RE.test(eid) || seen.has(eid) || !ename || !shortLabel) {
        return { ok: false, error: `Exportador inválido o duplicado: ${String(ex?.id)}.` };
      }
      if (!ext || !EXPORT_EXT_RE.test(ext) || !mimeType || !MIME_TYPE_RE.test(mimeType)) {
        return { ok: false, error: `Exportador "${eid}": extensión o mimeType inválido.` };
      }
      seen.add(eid);
      const err = validateParamSchemaList(ex.paramsSchema, `Exportador "${eid}"`);
      if (err) return { ok: false, error: err };
      totalContribs++;
    }
  }

  if (totalContribs === 0) {
    return {
      ok: false,
      error: 'El manifiesto debe declarar al menos un filtro, comando, panel o exportador.',
    };
  }

  return { ok: true, manifest: raw };
}

function checkJsSyntax(sourceCode, label) {
  try {
    // Compiles AST syntax only; never evaluates code.
    const parsedScript = new vm.Script(sourceCode, { filename: label });
    return parsedScript ? null : 'Error de sintaxis desconocido.';
  } catch (err) {
    return `Error de sintaxis JavaScript en ${label}: ${err instanceof Error ? err.message : String(err)}`;
  }
}

function collectFilesRecursive(dir, rootDir = dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(abs, rootDir));
    } else if (entry.isFile()) {
      const rel = relative(rootDir, abs).replace(/\\/g, '/');
      files.push({ rel, abs });
    }
  }
  return files;
}

export async function validatePluginTarget(rawTarget) {
  const target = resolve(process.cwd(), rawTarget);
  if (!existsSync(target)) {
    return { ok: false, error: `No existe la ruta especificada: ${rawTarget}` };
  }

  const st = statSync(target);
  if (st.isDirectory()) {
    const manifestPath = join(target, 'manifest.json');
    if (!existsSync(manifestPath)) {
      return { ok: false, error: `Falta manifest.json en la raíz de ${rawTarget}` };
    }
    let manifestJson;
    try {
      manifestJson = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch {
      return { ok: false, error: 'manifest.json no contiene JSON válido.' };
    }
    const check = validateManifestObject(manifestJson);
    if (!check.ok) return check;

    const files = collectFilesRecursive(target);
    let totalBytes = 0;
    for (const f of files) {
      if (!isSafeRelativePath(f.rel)) {
        return { ok: false, error: `Ruta insegura detectada: ${f.rel}` };
      }
      totalBytes += statSync(f.abs).size;
    }
    if (totalBytes > MAX_BUNDLE_BYTES) {
      return { ok: false, error: 'El directorio del plugin supera el límite de 5 MB.' };
    }

    const entryAbs = resolve(target, check.manifest.entry);
    if (!entryAbs.startsWith(target + '/') || !existsSync(entryAbs)) {
      return { ok: false, error: `No se encontró el archivo de entrada "${check.manifest.entry}".` };
    }
    const scriptBytes = statSync(entryAbs).size;
    if (scriptBytes === 0 || scriptBytes > MAX_SCRIPT_BYTES) {
      return { ok: false, error: `El archivo "${check.manifest.entry}" debe pesar entre 1 byte y 1 MB.` };
    }
    const sourceCode = readFileSync(entryAbs, 'utf8');
    const syntaxErr = checkJsSyntax(sourceCode, check.manifest.entry);
    if (syntaxErr) return { ok: false, error: syntaxErr };

    return {
      ok: true,
      kind: 'directory',
      targetPath: target,
      manifest: check.manifest,
      files,
      totalBytes,
    };
  }

  const ext = extname(target).toLowerCase();
  if (ext === '.js') {
    const size = st.size;
    if (size === 0 || size > MAX_SCRIPT_BYTES) {
      return { ok: false, error: 'El archivo .js debe pesar entre 1 byte y 1 MB.' };
    }
    const sourceCode = readFileSync(target, 'utf8');
    const match = sourceCode.match(/\/\*\s*@camaleon-plugin\s*([\s\S]*?)\*\//);
    if (!match) {
      return { ok: false, error: 'El archivo .js requiere cabecera /* @camaleon-plugin { ... } */.' };
    }
    let manifestJson;
    try {
      manifestJson = JSON.parse(match[1].trim());
    } catch {
      return { ok: false, error: 'La cabecera JSON @camaleon-plugin no es válida.' };
    }
    const check = validateManifestObject(manifestJson);
    if (!check.ok) return check;

    const syntaxErr = checkJsSyntax(sourceCode, target);
    if (syntaxErr) return { ok: false, error: syntaxErr };

    return {
      ok: true,
      kind: 'file-js',
      targetPath: target,
      manifest: check.manifest,
      totalBytes: size,
    };
  }

  if (ext === '.zip' || ext === '.cplug') {
    if (st.size === 0 || st.size > MAX_BUNDLE_BYTES) {
      return { ok: false, error: 'El paquete .cplug/.zip debe pesar entre 1 byte y 5 MB.' };
    }
    const buf = readFileSync(target);
    const zip = await JSZip.loadAsync(buf);
    const entries = Object.keys(zip.files).filter(n => !zip.files[n].dir);
    for (const name of entries) {
      if (!isSafeRelativePath(name)) {
        return { ok: false, error: `Ruta insegura en el paquete: ${name}` };
      }
    }
    const manifestEntry = entries.find(n => n === 'manifest.json' || n.endsWith('/manifest.json'));
    if (!manifestEntry) {
      return { ok: false, error: 'El paquete no contiene manifest.json.' };
    }
    const baseDir = manifestEntry.includes('/')
      ? manifestEntry.slice(0, manifestEntry.lastIndexOf('/') + 1)
      : '';
    let manifestJson;
    try {
      manifestJson = JSON.parse(await zip.files[manifestEntry].async('string'));
    } catch {
      return { ok: false, error: 'manifest.json no contiene JSON válido.' };
    }
    const check = validateManifestObject(manifestJson);
    if (!check.ok) return check;

    const entryFile = zip.files[`${baseDir}${check.manifest.entry}`];
    if (!entryFile || entryFile.dir) {
      return { ok: false, error: `Falta el archivo de entrada "${check.manifest.entry}" dentro del paquete.` };
    }
    const code = await entryFile.async('string');
    if (Buffer.byteLength(code, 'utf8') > MAX_SCRIPT_BYTES) {
      return { ok: false, error: `El archivo "${check.manifest.entry}" excede 1 MB.` };
    }
    const syntaxErr = checkJsSyntax(code, check.manifest.entry);
    if (syntaxErr) return { ok: false, error: syntaxErr };

    return {
      ok: true,
      kind: 'archive',
      targetPath: target,
      manifest: check.manifest,
      totalBytes: st.size,
    };
  }

  return { ok: false, error: 'Tipo de entrada no soportado. Usa un directorio, .js, .zip o .cplug.' };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Uso: npm run plugin:validate -- <ruta-plugin | archivo.cplug | archivo.js>');
    process.exit(1);
  }

  let hasFailures = false;
  for (const targetArg of args) {
    const res = await validatePluginTarget(targetArg);
    if (!res.ok) {
      console.error(`[ERROR] ${targetArg}: ${res.error}`);
      hasFailures = true;
      continue;
    }
    const m = res.manifest;
    const fCount = m.contributes.filters?.length ?? 0;
    const cCount = m.contributes.commands?.length ?? 0;
    const pCount = m.contributes.panels?.length ?? 0;
    const eCount = m.contributes.exporters?.length ?? 0;
    console.log(
      `[OK] ${m.id} v${m.version} (API v${m.apiVersion}) — ${fCount} filtros, ${cCount} comandos, ${pCount} paneles, ${eCount} exportadores · permisos: [${m.permissions.join(', ')}]`
    );
  }

  process.exit(hasFailures ? 1 : 0);
}

const isEntry =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntry) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
