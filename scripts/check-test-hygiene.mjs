#!/usr/bin/env node
/**
 * Test hygiene checks that no compiler or linter catches here (audit TEST-12).
 *
 * fast-check 5's fc.assert returns a promise, even for a synchronous
 * property, and reports a failure only by rejecting it. A call that is
 * neither awaited nor returned therefore passes whatever the property does.
 * This fails on any such call in a test file.
 *
 * Usage: node scripts/check-test-hygiene.mjs   (exit 1 on a finding)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SKIP = new Set(['node_modules', '.next', '.next-notices', 'dist', '.notices-dist', '.git', '.expo', '.claude']);

function* testFiles(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* testFiles(path);
    else if (/\.(test|spec)\.tsx?$/.test(name)) yield path;
  }
}

const findings = [];
for (const dir of ['packages', 'apps', 'tests']) {
  for (const file of testFiles(join(root, dir))) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, i) => {
        // A call that starts a statement: not awaited, returned, assigned or passed on.
        if (/^\s*fc\.assert\(/.test(line)) findings.push(`${relative(root, file)}:${i + 1}: fc.assert is neither awaited nor returned, so a failing property passes`);
      });
  }
}

if (findings.length) {
  console.error(findings.join('\n'));
  process.exit(1);
}
console.log('Test hygiene: every fc.assert is awaited or returned.');
