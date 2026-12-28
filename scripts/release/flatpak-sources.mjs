#!/usr/bin/env node
// The source lists of the from-source Flatpak (E36.7, ADR 0034). Flathub builds an app
// inside flatpak-builder with no network, so every crate, npm package and tool the build
// uses is a source with a checksum that flatpak-builder downloads before the build:
//
//   packaging/flatpak/flathub/sources/cargo-sources.json       the crates of Cargo.lock
//                                                              (flatpak-cargo-generator)
//   packaging/flatpak/flathub/sources/node-sources.json        the packages of pnpm-lock.yaml
//                                                              and the pnpm store they fill
//                                                              (flatpak-node-generator)
//   packaging/flatpak/flathub/sources/rust-sources.json        Rust of rust-toolchain.toml
//   packaging/flatpak/flathub/sources/pnpm-sources.json        pnpm of packageManager (native)
//   packaging/flatpak/flathub/sources/cargo-about-sources.json cargo-about and its crates: the
//                                                              build lists the app's licences
//                                                              with it (scripts/licenses)
//   packaging/flatpak/flathub/sources/inputs.json              what the lists were made from
//
// The generators are the Flatpak builder tools (github.com/flatpak/flatpak-builder-tools,
// pinned to TOOLS_COMMIT). They run here and in CI only, in a Python virtual environment
// under the user's cache folder; nothing is added to the app. `write` runs on Linux or
// macOS (on Windows, in WSL): on Windows the generators write `\` into the lists' paths.
//
//   node scripts/release/flatpak-sources.mjs write [--tag vX.Y.Z]
//       writes the lists (network, git, and uv or Python 3.11+); --tag also points the
//       manifest at that release tag and its commit
//   node scripts/release/flatpak-sources.mjs check
//       fails when the lists are older than Cargo.lock, pnpm-lock.yaml,
//       rust-toolchain.toml or packageManager (offline, no Python)
//   node scripts/release/flatpak-sources.mjs checkout-manifest <out.yml>
//       the manifest with the app's source replaced by this checkout (CI, flatpak-source.sh)

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The folder of the from-source manifest, laid out as Flathub's repository of the app. */
export const FLATHUB_DIR = join(ROOT, 'packaging', 'flatpak', 'flathub');

/** The from-source manifest. */
export const MANIFEST = join(FLATHUB_DIR, 'app.fontfu.desktop.yml');

/** Where the lists go. */
export const SOURCES_DIR = join(FLATHUB_DIR, 'sources');

/** The commit of flatpak-builder-tools the lists are made with. */
export const TOOLS_COMMIT = '9d86d336a39b9af38b86f114b6ce5820fe260f91';

/** The cargo-about the build lists the licences with (CI installs the same for ci.yml). */
export const CARGO_ABOUT = '0.9.3';

/** The machines Flathub builds for, as Flatpak and Rust name them. */
export const ARCHES = { x86_64: 'x86_64-unknown-linux-gnu', aarch64: 'aarch64-unknown-linux-gnu' };

/**
 * The npm packages of pnpm's native program per Flatpak arch. The `pnpm` package (pnpm 12)
 * only runs this program and downloads it on first use, which the build cannot.
 */
export const PNPM_ARCHES = { x86_64: '@pnpm/exe.linux-x64', aarch64: '@pnpm/exe.linux-arm64' };

/** The registry tarball of `pkg` (a scoped name) at `version`. */
export function pnpmExeUrl(pkg, version) {
  return `https://registry.npmjs.org/${pkg}/-/${pkg.split('/')[1]}-${version}.tgz`;
}

/** The Rust components the build installs: compiler, cargo, standard library. */
export const RUST_COMPONENTS = ['rustc', 'cargo', 'rust-std'];

/** The pnpm store layout pnpm 11 and newer read (flatpak-node-generator README). */
export const PNPM_STORE_VERSION = 'v11';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/**
 * The crates of Cargo.lock that come from outside the repository, one line each
 * (`name version source checksum`), sorted. The workspace's own crates are left out:
 * a version bump of Font Fu changes Cargo.lock but not a downloaded crate.
 */
export function externalCrates(lock) {
  const lines = [];
  for (const block of lock.replace(/\r\n/g, '\n').split(/^\[\[package\]\]$/m).slice(1)) {
    const field = (key) => new RegExp(`^${key} = "([^"]*)"`, 'm').exec(block)?.[1];
    const source = field('source');
    if (!source) continue;
    lines.push([field('name'), field('version'), source, field('checksum') ?? ''].join(' '));
  }
  return lines.sort();
}

/** The Rust channel of rust-toolchain.toml and the pnpm version of packageManager. */
export function pins(root = ROOT) {
  const rust = /^channel\s*=\s*"([^"]+)"/m.exec(readFileSync(join(root, 'rust-toolchain.toml'), 'utf8'));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const pnpm = /^pnpm@(.+)$/.exec(pkg.packageManager ?? '');
  if (!rust || !pnpm) throw new Error('rust-toolchain.toml channel or packageManager is not pinned');
  return { rust: rust[1], pnpm: pnpm[1] };
}

/** What the lists are made from, as `inputs.json` records it. */
export function inputs(root = ROOT) {
  const lock = readFileSync(join(root, 'Cargo.lock'), 'utf8');
  const pnpmLock = readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8').replace(/\r\n/g, '\n');
  const { rust, pnpm } = pins(root);
  return {
    tools: TOOLS_COMMIT,
    cargoLock: sha256(externalCrates(lock).join('\n')),
    pnpmLock: sha256(pnpmLock),
    rust,
    pnpm,
    cargoAbout: CARGO_ABOUT,
  };
}

/** The names of the inputs whose recorded value differs from `current`; [] when fresh. */
export function staleInputs(recorded, current) {
  return Object.keys(current).filter((k) => recorded?.[k] !== current[k]);
}

/**
 * The sources of the Rust toolchain and of pnpm, from their checksums (`sums`, by URL):
 * `{ rust, pnpm }`, the lists of rust-sources.json and pnpm-sources.json.
 */
export function toolchainSources({ rust, pnpm }, sums) {
  const list = [];
  for (const [arch, triple] of Object.entries(ARCHES)) {
    for (const c of RUST_COMPONENTS) {
      const url = `https://static.rust-lang.org/dist/${c}-${rust}-${triple}.tar.xz`;
      list.push({ type: 'archive', url, sha256: sums[url], dest: `rust/${c}`, 'only-arches': [arch] });
    }
  }
  // pnpm itself as its native program: the `pnpm` package is a wrapper that downloads it.
  const pnpmList = Object.entries(PNPM_ARCHES).map(([arch, pkg]) => {
    const url = pnpmExeUrl(pkg, pnpm);
    return { type: 'archive', url, sha256: sums[url], dest: 'pnpm', 'only-arches': [arch] };
  });
  for (const s of [...list, ...pnpmList])
    if (!/^[0-9a-f]{64}$/.test(s.sha256 ?? '')) throw new Error(`no sha256 for ${s.url}`);
  return { rust: list, pnpm: pnpmList };
}

/** `manifest` with the git source of the app pointing at `tag` and `commit`. */
export function pointAtTag(manifest, tag, commit) {
  const re = /(url: https:\/\/github\.com\/\S+\.git\n( +)tag: )\S+(\n +commit: \S+)?/;
  if (!re.test(manifest)) throw new Error('the manifest has no git source with a tag');
  return manifest.replace(re, (_, head, indent) => `${head}${tag}\n${indent}commit: ${commit}`);
}

/** What a build of this checkout leaves out of the copy: build output and installed packages. */
/**
 * The folder, beside the manifest, that holds the checkout's files for a build of the
 * checkout. flatpak-builder --sandbox refuses a source outside the manifest's folder, so
 * flatpak-source.sh copies the commit there (`git archive`).
 */
export const CHECKOUT_DIR = '.checkout-src';

/**
 * `manifest` with the app's git source replaced by the copy of the checkout in
 * CHECKOUT_DIR: CI builds a pull request with it.
 */
export function checkoutManifest(manifest) {
  const re = /( +)- type: git\n +url: https:\/\/github\.com\/\S+\.git\n +tag: \S+\n(?: +commit: \S+\n)?/;
  const m = re.exec(manifest);
  if (!m) throw new Error('the manifest has no git source of the app');
  return manifest.replace(re, `${m[1]}- type: dir\n${m[1]}  path: ${CHECKOUT_DIR}\n`);
}

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

function run(cmd, args, opts = {}) {
  execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT, ...opts });
}

const PY_PACKAGES = [
  'aiohttp>=3.9.5,<4',
  'PyYAML>=6.0.2,<7',
  'tomlkit>=0.13.3,<1',
  `flatpak_node_generator @ git+https://github.com/flatpak/flatpak-builder-tools.git@${TOOLS_COMMIT}#subdirectory=node`,
];

function onPath(cmd) {
  try {
    execFileSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * A virtual environment with both generators, under the user's cache folder: made by uv
 * when it is there, else by `python3 -m venv` and pip. Linux or macOS only: on Windows
 * the generators write `\` into the paths of the lists (run it in WSL).
 */
function generators() {
  if (process.platform === 'win32') {
    throw new Error('the generators write Windows paths into the lists: run `write` on Linux, macOS or in WSL');
  }
  const cache = process.env.XDG_CACHE_HOME || join(homedir(), '.cache');
  const venv = join(cache, 'fontfu-flatpak-tools', TOOLS_COMMIT.slice(0, 12));
  const python = join(venv, 'bin', 'python');
  const cargoGen = join(venv, 'flatpak-cargo-generator.py');
  if (!existsSync(cargoGen)) {
    if (onPath('uv')) {
      run('uv', ['venv', '--python', '3.12', venv]);
      run('uv', ['pip', 'install', '--python', python, ...PY_PACKAGES]);
    } else {
      run(process.env.PYTHON || 'python3', ['-m', 'venv', venv]);
      run(python, ['-m', 'pip', 'install', '--quiet', ...PY_PACKAGES]);
    }
    const url = `https://raw.githubusercontent.com/flatpak/flatpak-builder-tools/${TOOLS_COMMIT}/cargo/flatpak-cargo-generator.py`;
    run('curl', ['-fsSL', '-o', cargoGen, url]);
  }
  return { python, cargoGen, nodeGen: join(venv, 'bin', 'flatpak-node-generator') };
}

async function fetchText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

async function fetchSha256(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return sha256(Buffer.from(await res.arrayBuffer()));
}

/** The published sha256 of every toolchain archive (Rust's `.sha256` files; pnpm hashed here). */
async function toolchainSums({ rust, pnpm }) {
  const sums = {};
  for (const triple of Object.values(ARCHES)) {
    for (const c of RUST_COMPONENTS) {
      const url = `https://static.rust-lang.org/dist/${c}-${rust}-${triple}.tar.xz`;
      sums[url] = (await fetchText(`${url}.sha256`)).trim().split(/\s+/)[0];
    }
  }
  for (const pkg of Object.values(PNPM_ARCHES)) {
    const url = pnpmExeUrl(pkg, pnpm);
    sums[url] = await fetchSha256(url);
  }
  return sums;
}

/** cargo-about's crate as an archive source, then the crates of its own Cargo.lock. */
async function cargoAboutSources(gen) {
  const url = `https://static.crates.io/crates/cargo-about/cargo-about-${CARGO_ABOUT}.crate`;
  const tmp = mkdtempSync(join(tmpdir(), 'fontfu-cargo-about-'));
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    writeFileSync(join(tmp, 'cargo-about.tar.gz'), bytes);
    run('tar', ['-xzf', 'cargo-about.tar.gz'], { cwd: tmp });
    const lock = join(tmp, `cargo-about-${CARGO_ABOUT}`, 'Cargo.lock');
    if (!existsSync(lock)) throw new Error(`cargo-about ${CARGO_ABOUT} ships no Cargo.lock`);
    const out = join(tmp, 'crates.json');
    run(gen.python, [gen.cargoGen, lock, '-o', out]);
    const crates = JSON.parse(readFileSync(out, 'utf8'));
    return [
      { type: 'archive', 'archive-type': 'tar-gzip', url, sha256: sha256(bytes) },
      ...crates,
    ];
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function write(tag) {
  mkdirSync(SOURCES_DIR, { recursive: true });
  const gen = generators();
  const p = pins();
  run(gen.python, [gen.cargoGen, join(ROOT, 'Cargo.lock'), '-o', join(SOURCES_DIR, 'cargo-sources.json')]);
  run(gen.nodeGen, [
    'pnpm',
    join(ROOT, 'pnpm-lock.yaml'),
    '--pnpm-store-version',
    PNPM_STORE_VERSION,
    // The browsers of the end-to-end tests: the build runs none.
    '--no-playwright-browsers',
    '-o',
    join(SOURCES_DIR, 'node-sources.json'),
  ]);
  const tools = toolchainSources(p, await toolchainSums(p));
  writeFileSync(join(SOURCES_DIR, 'rust-sources.json'), json(tools.rust));
  writeFileSync(join(SOURCES_DIR, 'pnpm-sources.json'), json(tools.pnpm));
  writeFileSync(join(SOURCES_DIR, 'cargo-about-sources.json'), json(await cargoAboutSources(gen)));
  writeFileSync(join(SOURCES_DIR, 'inputs.json'), json(inputs()));
  if (tag) {
    const commit = execFileSync('git', ['rev-list', '-n', '1', tag], { cwd: ROOT, encoding: 'utf8' }).trim();
    writeFileSync(MANIFEST, pointAtTag(readFileSync(MANIFEST, 'utf8'), tag, commit));
  }
  console.log(`flatpak-sources: written to ${SOURCES_DIR}`);
}

function check() {
  const file = join(SOURCES_DIR, 'inputs.json');
  const recorded = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const stale = staleInputs(recorded, inputs());
  if (stale.length) {
    throw new Error(
      `the Flatpak source lists are older than ${stale.join(', ')}: run ` +
        '`node scripts/release/flatpak-sources.mjs write` and commit packaging/flatpak/flathub/sources',
    );
  }
  console.log('flatpak-sources: the source lists match the lockfiles');
}

async function main([cmd, ...rest]) {
  if (cmd === 'write') {
    const at = rest.indexOf('--tag');
    await write(at >= 0 ? rest[at + 1] : null);
  } else if (cmd === 'check') {
    check();
  } else if (cmd === 'checkout-manifest' && rest[0]) {
    writeFileSync(rest[0], checkoutManifest(readFileSync(MANIFEST, 'utf8')));
  } else {
    throw new Error('usage: flatpak-sources.mjs write [--tag vX.Y.Z] | check | checkout-manifest <out.yml>');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`flatpak-sources: ${e.message}`);
    process.exit(1);
  });
}
