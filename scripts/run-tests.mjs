import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

function collectTestFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTestFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      results.push(fullPath);
    }
  }
  return results;
}

const srcDir = resolve(process.cwd(), 'src');
const testFiles = collectTestFiles(srcDir).sort();

if (testFiles.length === 0) {
  console.error('No test files found under src/');
  process.exit(1);
}

const extraArgs = process.argv.slice(2);
const result = spawnSync(
  process.execPath,
  ['--import', 'tsx', '--test', ...extraArgs, ...testFiles],
  { stdio: 'inherit' }
);

process.exit(result.status ?? 1);
