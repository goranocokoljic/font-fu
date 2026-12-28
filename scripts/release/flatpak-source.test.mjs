// The from-source Flatpak (E36.7, ADR 0034): the manifest stays the twin of the release
// Flatpak's, builds with no network, and its source lists are not older than the lockfiles.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ARCHES,
  MANIFEST,
  PNPM_ARCHES,
  RUST_COMPONENTS,
  SOURCES_DIR,
  checkoutManifest,
  externalCrates,
  inputs,
  pins,
  pnpmExeUrl,
  pointAtTag,
  staleInputs,
  toolchainSources,
} from './flatpak-sources.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BUNDLE_MANIFEST = join(ROOT, 'packaging', 'flatpak', 'app.fontfu.desktop.yml');
const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const sources = (name) => JSON.parse(read(join(SOURCES_DIR, name)));

/** The top-level scalars of a manifest and its lists (`finish-args`, `sdk-extensions`). */
function topLevel(yaml) {
  const out = {};
  let list = null;
  for (const line of yaml.split('\n')) {
    const key = /^([a-z][\w-]*):\s*(.*)$/.exec(line);
    if (key) {
      list = null;
      if (key[2] === '') out[key[1]] = list = [];
      else out[key[1]] = key[2].replace(/^'(.*)'$/, '$1');
    } else if (list && /^ {2}- /.test(line)) {
      list.push(line.slice(4).trim());
    }
  }
  return out;
}

test('the app id, runtime, command and permissions are those of the release Flatpak', () => {
  const bundle = topLevel(read(BUNDLE_MANIFEST));
  const source = topLevel(read(MANIFEST));
  for (const key of ['id', 'runtime', 'runtime-version', 'sdk', 'command']) {
    assert.ok(bundle[key], `the release manifest has ${key}`);
    assert.equal(source[key], bundle[key], key);
  }
  assert.ok(bundle['finish-args'].includes('--filesystem=host'));
  assert.deepEqual(source['finish-args'], bundle['finish-args']);
});

test('the parser sees a changed permission', () => {
  const yaml = read(MANIFEST).replace('--filesystem=host', '--filesystem=home');
  assert.notDeepEqual(topLevel(yaml)['finish-args'], topLevel(read(BUNDLE_MANIFEST))['finish-args']);
});

test('no build step asks for the network or downloads', () => {
  const yaml = read(MANIFEST);
  assert.doesNotMatch(yaml, /build-args/);
  assert.doesNotMatch(yaml, /\b(curl|wget|rustup|corepack)\b/);
  const commands = yaml.split('\nmodules:\n')[1];
  assert.doesNotMatch(commands, /--share=network/);
  assert.match(commands, /pnpm install --offline --frozen-lockfile/);
  for (const cargo of commands.match(/^\s+- cargo .*$/gm)) assert.match(cargo, /--offline/, cargo);
  assert.match(commands, /CARGO_NET_OFFLINE: 'true'/);
});

test('every list the manifest names exists, and every source has a checksum', () => {
  const named = [...read(MANIFEST).matchAll(/^\s+- (sources\/[\w-]+\.json)$/gm)].map((m) => m[1]);
  assert.deepEqual(
    [...new Set(named)].sort(),
    ['sources/cargo-about-sources.json', 'sources/cargo-sources.json', 'sources/node-sources.json', 'sources/pnpm-sources.json', 'sources/rust-sources.json'],
  );
  for (const name of named) {
    for (const s of sources(name.slice('sources/'.length))) {
      if (s.url) assert.match(s.sha256 ?? s.sha512 ?? '', /^[0-9a-f]{64,128}$/, s.url);
      assert.doesNotMatch(JSON.stringify(s.dest ?? ''), /\\\\/, 'a Windows path in a list');
    }
  }
});

test('the source lists are not older than Cargo.lock, pnpm-lock.yaml and the pins', () => {
  const stale = staleInputs(sources('inputs.json'), inputs());
  assert.deepEqual(
    stale,
    [],
    'run `node scripts/release/flatpak-sources.mjs write` (Linux, macOS or WSL) and commit packaging/flatpak/flathub/sources',
  );
});

test('the toolchain lists are the pinned Rust and pnpm', () => {
  const { rust, pnpm } = pins();
  const rustList = sources('rust-sources.json');
  assert.equal(rustList.length, RUST_COMPONENTS.length * Object.keys(ARCHES).length);
  for (const s of rustList) assert.ok(s.url.includes(`-${rust}-`), s.url);
  // pnpm's native program per arch, never the `pnpm` wrapper package: the wrapper
  // downloads the program on first use, which the build cannot (review E36.7 COR-1).
  const pnpmList = sources('pnpm-sources.json');
  assert.deepEqual(
    pnpmList.map((s) => [s.url, s['only-arches'], s.dest]),
    Object.entries(PNPM_ARCHES).map(([arch, pkg]) => [pnpmExeUrl(pkg, pnpm), [arch], 'pnpm']),
  );
  for (const s of pnpmList) assert.doesNotMatch(s.url, /\/pnpm\/-\/pnpm-/);
  assert.match(read(MANIFEST), /append-path: .*:\/run\/build\/font-fu\/pnpm(:|$)/m);
  assert.doesNotMatch(read(MANIFEST), /pnpm\.mjs/);
});

test('externalCrates leaves out the workspace crates, so a version bump is not stale', () => {
  const lock = (v) =>
    `version = 4\n\n[[package]]\nname = "fm-core"\nversion = "${v}"\n\n[[package]]\nname = "serde"\nversion = "1.0.0"\nsource = "registry+https://github.com/rust-lang/crates.io-index"\nchecksum = "ab"\n`;
  assert.deepEqual(externalCrates(lock('1.0.0')), externalCrates(lock('1.1.0')));
  assert.deepEqual(externalCrates(lock('1.0.0')), ['serde 1.0.0 registry+https://github.com/rust-lang/crates.io-index ab']);
  assert.notDeepEqual(externalCrates(lock('1.0.0')), externalCrates(lock('1.0.0').replace('"ab"', '"cd"')));
});

test('staleInputs names what changed, and everything when nothing is recorded', () => {
  const now = { cargoLock: 'a', pnpmLock: 'b', rust: '1.99.0' };
  assert.deepEqual(staleInputs(now, now), []);
  assert.deepEqual(staleInputs({ ...now, pnpmLock: 'x' }, now), ['pnpmLock']);
  assert.deepEqual(staleInputs(null, now), Object.keys(now));
});

test('the build-only Rust module is installed as shipped, not stripped', () => {
  // flatpak-builder strips and splits debug info by default, which breaks libLLVM.so
  // of the Rust toolchain (CI run 49922719995).
  const rust = read(MANIFEST).split(/^ {2}- name: /m).find((m) => m.startsWith('rust\n'));
  assert.ok(rust, 'no rust module');
  assert.match(rust, /^ {6}no-debuginfo: true$/m);
  assert.match(rust, /^ {6}strip: false$/m);
});

test('pnpmExeUrl is the registry tarball of a scoped package', () => {
  assert.equal(
    pnpmExeUrl('@pnpm/exe.linux-x64', '12.11.2'),
    'https://registry.npmjs.org/@pnpm/exe.linux-x64/-/exe.linux-x64-12.11.2.tgz',
  );
});

test('toolchainSources refuses an archive without a sha256', () => {
  assert.throws(() => toolchainSources({ rust: '1.99.0', pnpm: '12.0.0' }, {}), /no sha256/);
});

test('pointAtTag sets the tag and the commit of the app source', () => {
  const yaml = read(MANIFEST);
  const once = pointAtTag(yaml, 'v1.2.0', 'abc123');
  assert.match(once, /tag: v1\.2\.0\n {8}commit: abc123\n/);
  assert.equal(pointAtTag(once, 'v1.3.0', 'def456').match(/commit:/g).length, 1);
});

test('checkoutManifest builds this checkout and changes nothing else', () => {
  const yaml = read(MANIFEST);
  const out = checkoutManifest(yaml);
  assert.doesNotMatch(out, /type: git/);
  // Inside the manifest's folder: flatpak-builder --sandbox refuses a source outside it.
  assert.match(out, /- type: dir\n {8}path: \.checkout-src\n {6}- sources\//);
  assert.deepEqual(topLevel(out), topLevel(yaml));
});

test('every linter exception is written down with its reason', () => {
  const exceptions = JSON.parse(read(join(dirname(MANIFEST), 'linter-exceptions.json')));
  const readme = read(join(dirname(MANIFEST), 'README.md'));
  assert.deepEqual(Object.keys(exceptions), [topLevel(read(MANIFEST)).id]);
  for (const name of Object.values(exceptions).flat()) {
    assert.match(readme, new RegExp(`^- .*\`${name}\`.* — `, 'm'), `${name} has no reason in README.md`);
  }
});

test('the metainfo names the workspace version as its newest release, with a date', () => {
  const meta = read(join(ROOT, 'apps', 'desktop', 'src-tauri', 'linux', 'app.fontfu.desktop.metainfo.xml'));
  const version = /^version = "([^"]+)"/m.exec(read(join(ROOT, 'Cargo.toml')))[1];
  const newest = /<release version="([^"]+)" date="(\d{4}-\d{2}-\d{2})"/.exec(meta);
  assert.ok(newest, 'the metainfo has no <release> with a version and a date (Flathub: releases-info-missing)');
  assert.equal(newest[1], version);
});

test('the linted metainfo gets the launchable both manifests add', () => {
  const launchable = '<launchable type="desktop-id">app.fontfu.desktop.desktop</launchable>';
  for (const m of [MANIFEST, BUNDLE_MANIFEST]) assert.ok(read(m).includes(launchable), m);
  const script = read(join(ROOT, 'scripts', 'release', 'flatpak-source.sh'));
  assert.ok(script.includes('<launchable type=\\"desktop-id\\">$id.desktop</launchable>'));
  assert.match(script, /org\.flatpak\.Builder \\\n\s+validate --no-net --explain "\$shipped"/);
  assert.match(script, /^lint repo /m);
});
