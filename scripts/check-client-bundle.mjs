#!/usr/bin/env node
// Fails if a client bundle (web build, Expo web/Android/iOS export) contains
// server-only code or credentials: the Anthropic SDK, its API host, or the
// names of server secrets. Usage: node scripts/check-client-bundle.mjs <dir>...
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const FORBIDDEN = [
  { pattern: /api\.anthropic\.com/, why: 'Anthropic API host (the AI SDK belongs on the server only)' },
  { pattern: /@anthropic-ai\/sdk/, why: 'Anthropic SDK module path' },
  { pattern: /ANTHROPIC_API_KEY/, why: 'name of the server-only API key variable' },
  { pattern: /BETTER_AUTH_SECRET/, why: 'name of the server-only auth secret variable' },
  { pattern: /sk-ant-[A-Za-z0-9_-]{8,}/, why: 'something shaped like an Anthropic API key' },
];
const SCAN = /\.(js|mjs|cjs|hbc|html|json|map|txt|bundle)$/;

const dirs = process.argv.slice(2);
if (dirs.length === 0) {
  console.error('usage: check-client-bundle.mjs <dir>...');
  process.exit(2);
}

let files = 0;
const problems = [];
function walk(path) {
  const s = statSync(path);
  if (s.isDirectory()) {
    for (const entry of readdirSync(path)) walk(join(path, entry));
    return;
  }
  if (!SCAN.test(path)) return;
  files++;
  const text = readFileSync(path, 'latin1');
  for (const { pattern, why } of FORBIDDEN) if (pattern.test(text)) problems.push(`${path}: ${why}`);
}
for (const dir of dirs) walk(dir);

if (files === 0) {
  console.error(`No bundle files found under ${dirs.join(', ')}; is the build output where you expect?`);
  process.exit(1);
}
if (problems.length) {
  console.error(`Server-only code or credentials found in client bundles:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`Checked ${files} bundle files under ${dirs.join(', ')}: no server-only code or credentials.`);
