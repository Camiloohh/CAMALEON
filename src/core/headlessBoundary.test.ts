/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const HEADLESS_DIRS = [
  'src/core',
  'src/engine',
  'src/filters',
  'src/pbr',
  'src/plugins',
  'src/utils/project',
];

const FORBIDDEN_IMPORT_RE =
  /(?:from\s+['"]react(?:-dom)?(?:\/[^'"]*)?['"]|require\(\s*['"]react(?:-dom)?(?:\/[^'"]*)?['"]\s*\))/;

function collectSourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
      files.push(full);
    }
  }
  return files;
}

test('headless core modules have zero React/ReactDOM imports', () => {
  const root = process.cwd();
  const violations: string[] = [];

  for (const relDir of HEADLESS_DIRS) {
    const files = collectSourceFiles(resolve(root, relDir));
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      if (FORBIDDEN_IMPORT_RE.test(content)) {
        violations.push(relative(root, file));
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found forbidden React imports in headless modules: ${violations.join(', ')}`
  );
});
