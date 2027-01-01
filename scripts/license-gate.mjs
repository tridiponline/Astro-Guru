#!/usr/bin/env node
/**
 * License gate (audit LIC-7): every package that can reach production (the
 * lockfile entries not marked dev-only) must carry a license on the allow
 * list below, or be a named exception with its reason. Swiss Ephemeris is
 * refused anywhere in the tree, dev tools included: it is AGPL or
 * commercial, and the engine must stay on astronomy-engine (MIT).
 *
 *   node scripts/license-gate.mjs [package-lock.json]
 *
 * The policy is written out in docs/THIRD_PARTY.md ("License policy").
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Licenses any production package may carry. */
export const ALLOWED = new Set([
  'MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'Unlicense', 'CC0-1.0',
  'BlueOak-1.0.0', 'Python-2.0',
  // Fonts (the license travels with the font: see the generated notices).
  'OFL-1.1',
  // Data with attribution (GeoNames is credited in the app; caniuse-lite is build tooling).
  'CC-BY-4.0',
  // File-level copyleft: allowed for unmodified packages (lightningcss, a CSS build tool).
  // Changing an MPL file would oblige us to publish that file.
  'MPL-2.0',
]);

/**
 * Packages allowed despite a license outside the list, with the reason.
 * A pattern matches the package name.
 */
export const EXCEPTIONS = [
  {
    match: /^@img\/sharp-/,
    why: "sharp's optional prebuilt libvips binaries (LGPL-3.0-or-later, dynamically linked). Next.js may use them on the server to resize images; they are never sent to browsers or bundled into the apps.",
  },
];

/** Never allowed, in any dependency, dev tools included. */
export const FORBIDDEN_NAMES = [/^swisseph/i, /^sweph/i, /^@swisseph\//i, /swiss-?ephemeris/i];

/** True if an SPDX expression (AND / OR, parentheses) is satisfied by the allow list. */
export function allowed(expr) {
  const tokens = expr.replace(/[()]/g, ' $& ').split(/\s+/).filter(Boolean);
  let i = 0;
  const atom = () => {
    const t = tokens[i++];
    if (t === '(') {
      const v = or();
      i++; // ')'
      return v;
    }
    return ALLOWED.has(t?.replace(/\+$/, '') ?? '');
  };
  const and = () => {
    let v = atom();
    while (tokens[i] === 'AND') {
      i++;
      v = atom() && v;
    }
    return v;
  };
  const or = () => {
    let v = and();
    while (tokens[i] === 'OR') {
      i++;
      v = and() || v;
    }
    return v;
  };
  return or();
}

export function gate(lock) {
  const problems = [];
  const exceptions = new Map();
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path.includes('node_modules/') || entry.link) continue; // the project itself and workspace links
    const name = entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    if (FORBIDDEN_NAMES.some((re) => re.test(name))) problems.push(`${name}: Swiss Ephemeris is not allowed (AGPL or commercial)`);
    if (entry.dev) continue;
    const license = entry.license;
    if (typeof license === 'string' && allowed(license)) continue;
    const exception = EXCEPTIONS.find((e) => e.match.test(name));
    if (exception) {
      exceptions.set(exception.why, (exceptions.get(exception.why) ?? 0) + 1);
      continue;
    }
    problems.push(`${name}@${entry.version} (${path}): license ${license ?? 'not declared'} is not on the allow list`);
  }
  return { problems, exceptions };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = resolve(process.argv[2] ?? 'package-lock.json');
  const { problems, exceptions } = gate(JSON.parse(readFileSync(file, 'utf8')));
  for (const [why, n] of exceptions) console.log(`Allowed by exception (${n} packages): ${why}`);
  if (problems.length) {
    console.error(`${problems.length} license problem(s):\n${problems.map((p) => `  ${p}`).join('\n')}`);
    console.error('See docs/THIRD_PARTY.md, "License policy".');
    process.exit(1);
  }
  console.log(`License gate: every production package in ${file} is allowed.`);
}
