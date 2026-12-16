/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { tsImport } from 'tsx/esm/api';

// The editor owns the manifest rules and package reader. Keep filesystem
// traversal and syntax compilation in Node, outside the browser bundle.
const {
  validatePluginManifest: validateManifestObject,
  parsePluginPackageBuffer,
  isValidSafeZipEntryPath,
} = await tsImport('../src/plugins/manifest.ts', import.meta.url);
const {
  MAX_PLUGIN_BUNDLE_BYTES: MAX_BUNDLE_BYTES,
  MAX_PLUGIN_SCRIPT_BYTES: MAX_SCRIPT_BYTES,
} = await tsImport('../src/plugins/types.ts', import.meta.url);

export { validateManifestObject };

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
      if (!isValidSafeZipEntryPath(f.rel)) {
        return { ok: false, error: `Ruta insegura detectada: ${f.rel}` };
      }
      totalBytes += statSync(f.abs).size;
    }
    if (totalBytes > MAX_BUNDLE_BYTES) {
      return { ok: false, error: 'El directorio del plugin supera el límite de 5 MB.' };
    }

    const entryAbs = resolve(target, check.manifest.entry);
    if (!files.some(file => file.abs === entryAbs)) {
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
  if (ext === '.js' || ext === '.zip' || ext === '.cplug') {
    const limit = ext === '.js' ? MAX_SCRIPT_BYTES : MAX_BUNDLE_BYTES;
    if (st.size === 0 || st.size > limit) {
      return { ok: false, error: `El archivo debe pesar entre 1 byte y ${limit / 1024 / 1024} MB.` };
    }
    const bytes = readFileSync(target);
    const parsed = await parsePluginPackageBuffer(
      target, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    );
    if (!parsed.ok) return parsed;
    const { manifest, sourceCode } = parsed.pkg;
    const syntaxErr = checkJsSyntax(sourceCode, manifest.entry);
    if (syntaxErr) return { ok: false, error: syntaxErr };
    return {
      ok: true,
      kind: ext === '.js' ? 'file-js' : 'archive',
      targetPath: target,
      manifest,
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
