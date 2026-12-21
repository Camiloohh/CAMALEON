import { existsSync, readdirSync, readFileSync } from 'node:fs';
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

// Binary fixtures are ignored by Git. Keep the checked-in manifest as the test oracle.
const fixturesDir = resolve('tests/fixtures');
const { fixtures } = JSON.parse(readFileSync(join(fixturesDir, 'golden-manifest.json'), 'utf8'));
const missing = Object.keys(fixtures).filter(key => !existsSync(join(fixturesDir, fixtures[key].file)));
if (missing.length) {
  const generated = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/generate-golden-fixtures.ts', '--missing-only', ...missing],
    { stdio: 'inherit' }
  );
  if (generated.status !== 0) process.exit(generated.status ?? 1);
}

const extraArgs = process.argv.slice(2);
const result = spawnSync(
  process.execPath,
  ['--import', 'tsx', '--test', ...extraArgs, ...testFiles],
  { stdio: 'inherit' }
);

process.exit(result.status ?? 1);
