#!/usr/bin/env node
/**
 * Open-source notices for what the apps actually ship (audit LIC-1).
 *
 * The package list comes from the production bundles' source maps, not from
 * package.json: every npm package with at least one module (code, font or
 * image) in the web browser build or the iOS/Android JavaScript bundle is
 * listed, with the version from package-lock.json and the license and notice
 * files the package itself ships. Build tools and server-only code are left
 * out because they never reach a user.
 *
 *   npm run notices            build both apps with source maps, then write
 *                              apps/web/public/third-party-notices.txt and
 *                              apps/mobile/src/generated/third-party-notices.ts
 *   node scripts/third-party-notices.mjs check web <maps dir>
 *   node scripts/third-party-notices.mjs check mobile <maps dir>
 *                              fail if a package in these maps has no notice,
 *                              or a different version (CI runs this on its own
 *                              builds)
 *
 * Not covered here: native libraries linked into the iOS and Android apps
 * (Hermes, React Native's C++ libraries, Google Play services, Firebase and
 * CocoaPods or Gradle dependencies). See docs/THIRD_PARTY.md.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8')).packages;
const OUT = {
  web: join(ROOT, 'apps/web/public/third-party-notices.txt'),
  mobile: join(ROOT, 'apps/mobile/src/generated/third-party-notices.ts'),
};

/** Third-party material that is not an npm package. */
const DATA_NOTICES = [
  {
    name: 'GeoNames city data',
    version: 'cities15000, admin1CodesASCII, countryInfo',
    license: 'CC-BY-4.0',
    source: 'https://www.geonames.org',
    text: 'City data © GeoNames (https://www.geonames.org), licensed under the Creative Commons Attribution 4.0 License (https://creativecommons.org/licenses/by/4.0/). Astro Guru uses a subset (names, coordinates, time zones) in packages/domain/src/cities.',
  },
];

function walk(dir, keep, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, keep, out);
    else if (keep(p)) out.push(p);
  }
  return out;
}

/** Every source path named by the source maps under `dir`, as a repository-relative path. */
function sourcesIn(dir) {
  const paths = new Set();
  for (const file of walk(dir, (p) => p.endsWith('.map'))) {
    const map = JSON.parse(readFileSync(file, 'utf8'));
    const sources = [...(map.sources ?? []), ...(map.sections ?? []).flatMap((s) => s.map?.sources ?? [])];
    for (const s of sources) {
      // Turbopack: turbopack:///[project]/node_modules/x; Metro: /node_modules/x (from the repository root).
      const rel = s.replace(/^turbopack:\/\/\/\[project\]\//, '').replace(/^webpack:\/\/\/?/, '').replace(/^\/+/, '');
      paths.add(rel);
    }
  }
  return paths;
}

/** The lock entry path of the package that contains a source file, or null for first-party code. */
function packagePath(source) {
  const i = source.lastIndexOf('node_modules/');
  if (i < 0) return null;
  const rest = source.slice(i + 'node_modules/'.length).split('/');
  const name = rest[0].startsWith('@') ? `${rest[0]}/${rest[1]}` : rest[0];
  return source.slice(0, i) + 'node_modules/' + name;
}

/**
 * A package that another package copies into its own files (Next.js ships
 * React, React DOM and others under next/dist/compiled/<name>), with its own
 * package.json and license.
 */
function vendoredPath(source, path) {
  const m = source.slice(path.length).match(/^\/dist\/compiled\/((?:@[^/]+\/)?[^/]+)\//);
  if (!m) return null;
  const dir = `${path}/dist/compiled/${m[1]}`;
  return existsSync(join(ROOT, dir, 'package.json')) ? { dir, name: m[1] } : null;
}

/**
 * Original sources a package's own source maps name outside the package
 * (lucide-react maps part of its code to its monorepo's shared/ folder),
 * mapped to that package's lock path.
 */
function foreignSources(pkgPaths) {
  const owner = new Map();
  for (const pkgPath of pkgPaths) {
    const dir = join(ROOT, pkgPath);
    if (!existsSync(dir)) continue;
    for (const file of walk(dir, (p) => p.endsWith('.map') && !p.includes('/node_modules/', dir.length))) {
      let map;
      try {
        map = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        continue;
      }
      for (const s of map.sources ?? []) {
        const abs = resolve(dirname(file), map.sourceRoot ?? '', s);
        if (!abs.startsWith(dir + '/')) owner.set(abs.slice(ROOT.length + 1), pkgPath);
      }
    }
  }
  return owner;
}

function packagesIn(dir) {
  const found = new Map();
  const sources = [...sourcesIn(dir)];
  const unowned = sources.filter((s) => packagePath(s) && !LOCK[packagePath(s)]);
  const owners = unowned.length ? foreignSources(new Set(sources.map(packagePath).filter((p) => p && LOCK[p]))) : new Map();
  for (const source of sources) {
    let path = packagePath(source);
    if (!path) continue;
    if (!LOCK[path]) {
      path = owners.get(source);
      if (!path) throw new Error(`${source}: no installed package contains or maps this file`);
    }
    const entry = LOCK[path];
    let name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    let version = entry.version;
    let pkgDir = path;
    let license = entry.license;
    const vendored = vendoredPath(source, path);
    if (vendored) {
      const pkg = JSON.parse(readFileSync(join(ROOT, vendored.dir, 'package.json'), 'utf8'));
      license = typeof pkg.license === 'string' ? pkg.license : undefined;
      version = pkg.version ?? version;
      name = `${vendored.name} (bundled in ${name})`;
      pkgDir = vendored.dir;
    }
    const key = `${name}@${version}`;
    const item = found.get(key) ?? { name, version, path: pkgDir, license, sources: [] };
    item.sources.push(source);
    found.set(key, item);
  }
  return found;
}

const MIT_PERMISSION = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

/** The first comment with a copyright line in the package's shipped files. */
function copyrightHeader(sources) {
  for (const source of sources.slice(0, 50)) {
    const file = join(ROOT, source);
    if (!existsSync(file) || !/\.(m?[jt]sx?|c?js)$/.test(file)) continue;
    const code = readFileSync(file, 'utf8').slice(0, 20000);
    for (const m of code.matchAll(/\/\*[\s\S]*?\*\/|(?:^\s*\/\/.*\n)+/gm)) {
      if (!/copyright|\(c\)|©/i.test(m[0])) continue;
      return m[0]
        .split('\n')
        .map((l) => l.replace(/^\s*(\/\*+!?|\*\/|\*|\/\/)\s?/, '').replace(/\s*\*\/\s*$/, ''))
        .join('\n')
        .trim();
    }
  }
  return null;
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice|ofl)([-._].*)?$/i;

function noticeFor({ name, version, path, license: declared, sources }) {
  const dir = join(ROOT, path);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const license = declared ?? (typeof pkg.license === 'string' ? pkg.license : 'UNKNOWN');
  const files = readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f) && statSync(join(dir, f)).isFile())
    .sort();
  const texts = files.map((f) => readFileSync(join(dir, f), 'utf8').replace(/\r\n/g, '\n').trim());
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name;
  let text = texts.join('\n\n');
  if (!texts.length) {
    // No license file: quote the copyright header of the shipped code, and
    // give the standard text of the license the package declares.
    const header = copyrightHeader(sources);
    text = [
      `The package ships no license file; its package.json declares the license "${license}"${author ? ` and the author "${author}"` : ''}.`,
      header ? `From the header of its source files:\n\n${header}` : null,
      license === 'MIT' && !/Permission is hereby granted/.test(header ?? '') ? `The MIT License:\n\n${MIT_PERMISSION}` : null,
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  const npmName = name.replace(/ \(bundled in .*\)$/, '');
  return { name, version, license, source: repo ?? `https://www.npmjs.com/package/${npmName}`, text, hasFile: texts.length > 0 };
}

function render(target, notices) {
  const header = [
    `Astro Guru (${target === 'web' ? 'web app' : 'iOS and Android apps'}): third-party notices`,
    '',
    target === 'web'
      ? 'These open-source packages are part of the code and fonts your browser downloads from Astro Guru.'
      : 'These open-source packages are part of the app’s JavaScript bundle, fonts and images. Native libraries are listed by the operating system’s own notices where available.',
    'Each entry gives the package, its version and license, and the license and notice text the package ships.',
    `Generated by scripts/third-party-notices.mjs from the production bundles’ source maps. ${notices.length} entries.`,
  ].join('\n');
  const body = notices.map((n) => `${'='.repeat(72)}\n${n.name} ${n.version}\nLicense: ${n.license}\nSource: ${n.source}\n\n${n.text}`);
  return `${header}\n\n${body.join('\n\n')}\n`;
}

function collect(dirs) {
  const all = new Map();
  for (const d of dirs)
    for (const [k, v] of packagesIn(d)) {
      const seen = all.get(k);
      if (seen) seen.sources.push(...v.sources);
      else all.set(k, v);
    }
  return [...all.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)).map(noticeFor);
}

function write(target, notices) {
  const all = [...notices, ...DATA_NOTICES];
  if (target === 'web') {
    writeFileSync(OUT.web, render('web', all));
  } else {
    mkdirSync(dirname(OUT.mobile), { recursive: true });
    const entries = all.map(({ name, version, license, source, text }) => ({ name, version, license, source, text }));
    writeFileSync(
      OUT.mobile,
      `// Generated by scripts/third-party-notices.mjs (npm run notices). Do not edit.\n\nexport interface ThirdPartyNotice {\n  name: string;\n  version: string;\n  license: string;\n  source: string;\n  text: string;\n}\n\nexport const THIRD_PARTY_NOTICES: readonly ThirdPartyNotice[] = ${JSON.stringify(entries, null, 2)};\n`,
    );
  }
  const missing = notices.filter((n) => !n.hasFile).map((n) => `${n.name}@${n.version}`);
  console.log(`${target}: ${notices.length} packages${missing.length ? `; no license file in ${missing.join(', ')}` : ''}`);
}

/** The package@version keys listed in a committed notices file. */
function listed(target) {
  const text = readFileSync(OUT[target], 'utf8');
  if (target === 'web') return new Set([...text.matchAll(/^={72}\n(.+) (\S+)\n/gm)].map((m) => `${m[1]}@${m[2]}`));
  return new Set([...text.matchAll(/"name": "([^"]+)",\n\s+"version": "([^"]+)"/g)].map((m) => `${m[1]}@${m[2]}`));
}

function check(target, dir) {
  const shipped = packagesIn(dir);
  const have = listed(target);
  const missing = [...shipped.keys()].filter((k) => !have.has(k));
  if (missing.length) {
    console.error(`${target}: ${missing.length} shipped package(s) have no notice: ${missing.join(', ')}\nRun \`npm run notices\` and commit the result.`);
    process.exit(1);
  }
  console.log(`${target}: all ${shipped.size} shipped packages have a notice.`);
}

const run = (cmd, args, cwd, env = {}) => execFileSync(cmd, args, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });

const [mode, target, dir] = process.argv.slice(2);
if (mode === 'check') {
  if (!OUT[target] || !dir) throw new Error('usage: check web|mobile <maps dir>');
  check(target, resolve(dir));
} else if (mode === 'write') {
  // NOTICES_WEB_MAPS / NOTICES_MOBILE_MAPS reuse existing builds instead of building.
  const webMaps = process.env.NOTICES_WEB_MAPS;
  if (!webMaps) {
    // next build points tsconfig.json and next-env.d.ts at its output folder; put them back.
    const touched = ['apps/web/tsconfig.json', 'apps/web/next-env.d.ts'].map((f) => [join(ROOT, f), readFileSync(join(ROOT, f))]);
    try {
      run('npx', ['next', 'build'], join(ROOT, 'apps/web'), { ASTRO_NOTICES_BUILD: '1' });
    } finally {
      for (const [file, content] of touched) writeFileSync(file, content);
    }
  }
  write('web', collect([webMaps ?? join(ROOT, 'apps/web/.next-notices/static')]));
  const mobileMaps = process.env.NOTICES_MOBILE_MAPS;
  const mobileDist = join(ROOT, 'apps/mobile/.notices-dist');
  if (!mobileMaps) {
    rmSync(mobileDist, { recursive: true, force: true });
    run('npx', ['expo', 'export', '--platform', 'ios', '--platform', 'android', '--source-maps', '--output-dir', mobileDist], join(ROOT, 'apps/mobile'));
  }
  write('mobile', collect([mobileMaps ?? mobileDist]));
  if (!mobileMaps) rmSync(mobileDist, { recursive: true, force: true });
  if (!existsSync(OUT.web) || !existsSync(OUT.mobile)) process.exit(1);
} else {
  console.error('usage: node scripts/third-party-notices.mjs write | check web|mobile <maps dir>');
  process.exit(2);
}
