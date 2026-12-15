#!/usr/bin/env node
// The home-page installers under names without a version (E64.2). The release workflow
// (.github/workflows/release.yml) copies each of them a second time under its fixed name,
// so that https://github.com/<repo>/releases/latest/download/<fixed name> always answers
// with the newest release's file: the website links there and never changes (E64).
// These names are the one place that holds them; fixed-names.test.mjs keeps the
// workflow and docs/building.md in step with them.
//
//   node scripts/release/fixed-names.mjs copy --dir release-assets --version <x.y.z>
//       copies font-fu_<version>_<os>_<arch>.<ext> of each home-page installer in <dir>
//       to its fixed name in <dir>; fails when one is missing or ambiguous, and for a
//       version that is not a release (a nightly never carries the fixed names)
//   node scripts/release/fixed-names.mjs list
//       prints the fixed names, one per line

import { copyFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The three installers of the home page (decided in E64.1): the fixed name, the OS and
 * the release-file extension (`as ?? ext` of BUNDLES) it copies. `arch` is the one CPU it
 * copies; macOS has none because its release builds one architecture only, whichever
 * the runner has (macos-latest), so the one .dmg of the release is the home page's.
 */
export const FIXED_NAMES = [
  { name: 'FontFu-windows-x64.exe', os: 'windows', arch: 'x64', ext: '.exe' },
  { name: 'FontFu-macos.dmg', os: 'macos', arch: null, ext: '.dmg' },
  { name: 'FontFu-linux-x86_64.AppImage', os: 'linux', arch: 'x64', ext: '.AppImage' },
];

/** A release version: plain X.Y.Z. A nightly (`0.1.0-abc1234`) is not one. */
const RELEASE_VERSION = /^\d+\.\d+\.\d+$/;

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The copies to make in `dir` for release `version`, as `{ from, name }` (file names in
 * `dir`). Throws for a version that is not a release, and when a home-page installer is
 * missing or there is more than one candidate: a release without one of them must not
 * be published.
 */
export function fixedCopies(dir, version) {
  if (!RELEASE_VERSION.test(String(version ?? ''))) {
    throw new Error(`not a release version (X.Y.Z): ${version}; only a release carries the fixed names`);
  }
  const files = readdirSync(dir);
  return FIXED_NAMES.map(({ name, os, arch, ext }) => {
    const cpu = arch ? escape(arch) : '(x64|arm64)';
    const re = new RegExp(`^font-fu_${escape(version)}_${os}_${cpu}${escape(ext)}$`);
    const hits = files.filter((f) => re.test(f));
    if (hits.length !== 1) {
      throw new Error(`${name}: expected one font-fu_${version}_${os}_${arch ?? '<arch>'}${ext} in ${dir}, found ${hits.length}`);
    }
    return { from: hits[0], name };
  });
}

/** `--name value` pairs. */
function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument: ${argv[i]}`);
    out[argv[i].slice(2)] = argv[++i];
  }
  return out;
}

function main([cmd, ...rest]) {
  const a = args(rest);
  if (cmd === 'copy') {
    if (!a.dir || !a.version) throw new Error('copy needs --dir <dir> --version <x.y.z>');
    for (const { from, name } of fixedCopies(a.dir, a.version)) {
      copyFileSync(join(a.dir, from), join(a.dir, name));
      console.log(`${from} -> ${name}`);
    }
  } else if (cmd === 'list') {
    for (const { name } of FIXED_NAMES) console.log(name);
  } else {
    throw new Error('usage: fixed-names.mjs copy --dir <dir> --version <x.y.z> | list');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`fixed-names: ${e.message}`);
    process.exit(1);
  }
}
