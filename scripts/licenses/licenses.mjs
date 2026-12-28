#!/usr/bin/env node
// The libraries shipped in the app and their licences (E62.7), for Settings → About →
// Licenses and as a text file attached to a release.
//
//   Rust: the crates the app links, from `cargo about generate --format json` (a build
//         tool, not a dependency of the app; about.toml holds the accepted licences).
//   npm:  the packages bundled into the frontend, recorded by `npmLicenses()` while
//         `vite build` writes the bundle (apps/desktop/vite.config.ts): only the packages
//         the frontend imports, not every dependency of a dependency.
//
// Each library has its name, version, licence (SPDX), licence text and project page.
// A library without a licence text fails the build.
//
//   node scripts/licenses/licenses.mjs build [--target <triple>]
//       after `vite build`: writes apps/desktop/src-tauri/gen/licenses/licenses.json (the
//       app embeds it, apps/desktop/src-tauri/build.rs) and licenses.txt (the release file)
//   node scripts/licenses/licenses.mjs check
//       fails unless licenses.json is there, complete, and lists tauri and vue
//   node scripts/licenses/licenses.mjs merge --out <file> <licenses.json>...
//       one list from the lists of the Windows, macOS and Linux builds, each library once:
//       the release file `fontfu-licenses.json` for the website (E64.6)

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Where the lists go; build.rs of the app reads `licenses.json` from here. */
export const OUT_DIR = join(ROOT, 'apps', 'desktop', 'src-tauri', 'gen', 'licenses');

/** The npm half, written by the vite plugin. */
export const NPM_FILE = join(OUT_DIR, 'npm.json');

/** The list the app embeds. */
export const LIST_FILE = join(OUT_DIR, 'licenses.json');

/** The text file attached to a release. */
export const TEXT_FILE = join(OUT_DIR, 'licenses.txt');

/** The names of a licence file in a package, as most packages spell them. */
const LICENSE_FILE = /^(licen[cs]e|copying|notice)([-._][\w.-]*)?$/i;

/** The project page of a crate: its repository, else its homepage, else its crates.io page. */
function crateUrl(pkg) {
  return pkg.repository || pkg.homepage || `https://crates.io/crates/${pkg.name}`;
}

/**
 * The crates of `cargo about generate --format json`, one entry per crate and version.
 * A crate's text is every licence text cargo-about found for it, in its order.
 */
export function crateEntries(about) {
  const texts = new Map();
  for (const licence of about.licenses ?? []) {
    for (const use of licence.used_by ?? []) {
      const list = texts.get(use.crate.id) ?? [];
      if (licence.text && !list.includes(licence.text)) list.push(licence.text);
      texts.set(use.crate.id, list);
    }
  }
  return (about.crates ?? []).map(({ package: pkg, license }) => ({
    kind: 'crate',
    name: pkg.name,
    version: pkg.version,
    license: license || pkg.license || '',
    url: crateUrl(pkg),
    text: (texts.get(pkg.id) ?? []).join('\n\n').trim(),
  }));
}

/**
 * The package a bundled module belongs to: the folder after the last `node_modules`
 * of its id, with the scope (`@vue/runtime-core`). `null` for the app's own modules.
 */
export function packageDir(moduleId) {
  const id = String(moduleId).replace(/^\0+/, '').split('?')[0].replace(/\\/g, '/');
  const at = id.lastIndexOf('/node_modules/');
  if (at < 0) return null;
  const parts = id.slice(at + '/node_modules/'.length).split('/');
  const take = parts[0]?.startsWith('@') ? 2 : 1;
  if (parts.length <= take) return null;
  return id.slice(0, at) + '/node_modules/' + parts.slice(0, take).join('/');
}

/** The licence text a package ships: its licence files, joined; `''` when it has none. */
export function packageLicenseText(dir) {
  const files = readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f))
    .sort();
  return files
    .map((f) => readFileSync(join(dir, f), 'utf8').trim())
    .filter(Boolean)
    .join('\n\n');
}

/** A repository field of package.json as a web address. */
function repositoryUrl(repository) {
  const raw = typeof repository === 'string' ? repository : repository?.url;
  if (!raw) return null;
  if (/^[\w.-]+\/[\w.-]+$/.test(raw)) return `https://github.com/${raw}`;
  return raw
    .replace(/^git\+/, '')
    .replace(/^git:\/\//, 'https://')
    .replace(/^ssh:\/\/git@/, 'https://')
    .replace(/\.git$/, '');
}

/** The entry of the npm package in `dir`. */
export function npmEntry(dir) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const license =
    typeof pkg.license === 'string'
      ? pkg.license
      : (pkg.license?.type ?? pkg.licenses?.[0]?.type ?? '');
  return {
    kind: 'npm',
    name: pkg.name,
    version: pkg.version,
    license,
    url:
      pkg.homepage || repositoryUrl(pkg.repository) || `https://www.npmjs.com/package/${pkg.name}`,
    text: packageLicenseText(dir),
  };
}

/**
 * The vite plugin that records the npm packages of the bundle in `out` (NPM_FILE by
 * default) when the bundle is written. Used by apps/desktop/vite.config.ts.
 */
export function npmLicenses({ out = NPM_FILE } = {}) {
  return {
    name: 'fm-npm-licenses',
    apply: 'build',
    generateBundle() {
      // Every module the frontend imports, a re-export only (the `vue` package) included.
      const dirs = new Set();
      for (const id of this.getModuleIds()) {
        const dir = packageDir(id);
        if (dir) dirs.add(dir);
      }
      const entries = [...dirs].map(npmEntry);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, `${JSON.stringify(sorted(entries), null, 1)}\n`);
    },
  };
}

/** One entry per kind, name and version, sorted by name (case-insensitive), then version. */
export function sorted(entries) {
  const seen = new Map();
  for (const e of entries) seen.set(`${e.kind}\0${e.name}\0${e.version}`, e);
  return [...seen.values()].sort(
    (a, b) =>
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) ||
      a.name.localeCompare(b.name) ||
      a.version.localeCompare(b.version) ||
      a.kind.localeCompare(b.kind),
  );
}

/** What is wrong with a list: one line per library without a licence, a text or a version. */
export function problems(entries) {
  const out = [];
  for (const e of entries) {
    const who = `${e.kind} ${e.name || '?'} ${e.version || '?'}`;
    if (!e.name || !e.version) out.push(`${who}: no name or version`);
    if (!e.license) out.push(`${who}: no licence`);
    if (!e.text) out.push(`${who}: no licence text`);
  }
  return out;
}

/** The release's text file: every library with its licence and text. */
export function toText(entries) {
  const rule = '-'.repeat(72);
  const head = [
    'Font Fu: the libraries shipped in the app and their licences.',
    `${entries.length} libraries.`,
    '',
  ];
  const body = entries.map((e) =>
    [
      rule,
      `${e.name} ${e.version} (${e.kind === 'crate' ? 'Rust crate' : 'npm package'})`,
      `Licence: ${e.license}`,
      `Project page: ${e.url}`,
      '',
      e.text,
      '',
    ].join('\n'),
  );
  return `${[...head, ...body].join('\n')}\n`;
}

/** The target the app is built for: Tauri's, else the host's. */
function target() {
  if (process.env.TAURI_ENV_TARGET_TRIPLE) return process.env.TAURI_ENV_TARGET_TRIPLE;
  const host = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/^host:\s*(\S+)/m);
  if (!host) throw new Error('rustc -vV names no host');
  return host[1];
}

/** The crates of the app for `triple`, from cargo-about. */
function cargoAbout(triple) {
  // To a file: cargo-about refuses to write to a redirected stdout on Windows.
  const file = join(OUT_DIR, 'cargo-about.json');
  mkdirSync(OUT_DIR, { recursive: true });
  execFileSync(
    'cargo',
    [
      'about',
      'generate',
      '--format',
      'json',
      '--locked',
      // The from-source Flatpak builds with no network (E36.7): the crates are vendored.
      ...(process.env.CARGO_NET_OFFLINE === 'true' ? ['--offline'] : []),
      '-c',
      join(ROOT, 'about.toml'),
      '-m',
      join(ROOT, 'apps', 'desktop', 'src-tauri', 'Cargo.toml'),
      '--target',
      triple,
      '-o',
      file,
    ],
    { cwd: ROOT, stdio: 'inherit' },
  );
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Fails (throws) unless `entries` is complete and lists tauri and vue. */
export function checkList(entries) {
  const wrong = problems(entries);
  for (const [kind, name] of [
    ['crate', 'tauri'],
    ['npm', 'vue'],
  ]) {
    if (!entries.some((e) => e.kind === kind && e.name === name))
      wrong.push(`${kind} ${name} is not in the list`);
  }
  if (wrong.length)
    throw new Error(`the list of licences is not complete:\n  ${wrong.join('\n  ')}`);
}

/** The release file for the website (E64.6): one list, the same on every release. */
export const RELEASE_NAME = 'fontfu-licenses.json';

/**
 * One list from the lists of several builds (one per OS): each library once, in the
 * order of `sorted`, complete (`checkList`). Each entry keeps its kind, name, version,
 * licence (SPDX), project page (`url`) and licence text.
 */
export function mergeLists(lists) {
  if (!lists.length) throw new Error('no list of licences to merge');
  const entries = sorted(lists.flat());
  checkList(entries);
  return entries;
}

function main([cmd, ...rest]) {
  if (cmd === 'build') {
    if (!existsSync(NPM_FILE))
      throw new Error(`${NPM_FILE} is missing: run the frontend build (vite build) first`);
    const triple = rest[0] === '--target' && rest[1] ? rest[1] : target();
    const npm = JSON.parse(readFileSync(NPM_FILE, 'utf8'));
    const entries = sorted([...crateEntries(cargoAbout(triple)), ...npm]);
    checkList(entries);
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(LIST_FILE, `${JSON.stringify(entries)}\n`);
    writeFileSync(TEXT_FILE, toText(entries));
    console.log(`licenses: ${entries.length} libraries for ${triple} → ${LIST_FILE}`);
  } else if (cmd === 'check') {
    checkList(JSON.parse(readFileSync(LIST_FILE, 'utf8')));
    console.log('licenses: complete');
  } else if (cmd === 'merge') {
    const at = rest.indexOf('--out');
    if (at < 0 || !rest[at + 1]) throw new Error('usage: licenses.mjs merge --out <file> <licenses.json>...');
    const out = rest[at + 1];
    const files = rest.filter((_, i) => i !== at && i !== at + 1);
    const entries = mergeLists(files.map((f) => JSON.parse(readFileSync(f, 'utf8'))));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(entries)}\n`);
    console.log(`licenses: ${entries.length} libraries from ${files.length} lists → ${out}`);
  } else {
    throw new Error('usage: licenses.mjs build [--target <triple>] | check | merge --out <file> <licenses.json>...');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  }
}
