/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import JSZip from 'jszip';
import { validatePluginTarget } from './validate-plugin.mjs';

async function main() {
  const [sourceArg, outArg] = process.argv.slice(2);
  if (!sourceArg) {
    console.error('Uso: npm run plugin:pack -- <directorio-plugin> [salida.cplug]');
    process.exit(1);
  }

  const validation = await validatePluginTarget(sourceArg);
  if (!validation.ok) {
    console.error(`[ERROR] Validación fallida: ${validation.error}`);
    process.exit(1);
  }
  if (validation.kind !== 'directory') {
    console.error('[ERROR] plugin:pack espera un directorio con manifest.json y archivo de entrada.');
    process.exit(1);
  }

  const zip = new JSZip();
  for (const file of validation.files) {
    zip.file(file.rel, readFileSync(file.abs));
  }

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  if (buffer.byteLength > 5 * 1024 * 1024) {
    console.error('[ERROR] El paquete generado supera el límite máximo de 5 MB.');
    process.exit(1);
  }

  const defaultOut = `${validation.manifest.id}-${validation.manifest.version}.cplug`;
  const outPath = resolve(process.cwd(), outArg || defaultOut);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, buffer);

  const sha256 = createHash('sha256').update(buffer).digest('hex');
  console.log(`[PACK OK] ${outPath}`);
  console.log(`  Plugin:  ${validation.manifest.id} v${validation.manifest.version} (API v${validation.manifest.apiVersion})`);
  console.log(`  Tamaño:  ${buffer.byteLength} bytes`);
  console.log(`  SHA-256: ${sha256}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
