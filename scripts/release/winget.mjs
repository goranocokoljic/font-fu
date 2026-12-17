#!/usr/bin/env node
// The winget manifests of a release (E18.3). A maintainer runs this after a release is
// published and submits the folder it writes to microsoft/winget-pkgs by hand
// (dev-docs/winget.md). Nothing here submits anything: the script only writes files.
//
//   node scripts/release/winget.mjs write --tag v1.2.3 --repo <owner/name> --out <dir>
//       [--sums <file>]
//       writes <dir>/manifests/<first letter>/<publisher>/<package>/<version>/ with the
//       version, installer and defaultLocale manifests, in the folder layout of
//       winget-pkgs. The installer URLs and their SHA256 come from the release's
//       SHA256SUMS: from <file> when --sums is given, otherwise downloaded from
//       https://github.com/<repo>/releases/download/<tag>/SHA256SUMS.
//
// The installers are the versioned files of the release (font-fu_<version>_windows_x64.exe
// and .msi), never the fixed names of the home page (fixed-names.mjs): a fixed name
// answers with a newer file after the next release, and its SHA256 would no longer match.
// ci.yml runs `winget validate` on the manifests of a sample SHA256SUMS on Windows.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BUNDLES } from './dev-build.mjs';
import { SUMS } from './build.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The id of the package in winget-pkgs: `<Publisher>.<Package>`. */
export const PACKAGE_IDENTIFIER = 'GoranOcokoljic.FontFu';

/** The schema version of the manifests; `winget validate` checks them against it. */
export const MANIFEST_VERSION = '1.10.0';

/** The language of the defaultLocale manifest. */
export const LOCALE = 'en-US';

/**
 * The Windows installers of a release and how winget runs them, one per BUNDLES kind.
 * The NSIS .exe installs for the current user (Tauri's default installMode); the WiX
 * .msi installs for the machine.
 */
export const INSTALLERS = [
  { ext: '.exe', type: 'nullsoft', scope: 'user' },
  { ext: '.msi', type: 'wix', scope: 'machine' },
];

/** A release tag: vX.Y.Z. A nightly (`nightly-…`) has no winget manifests. */
const RELEASE_TAG = /^v(\d+\.\d+\.\d+)$/;

/** The version of a release tag; throws for a tag that is not a release. */
export function versionOf(tag) {
  const m = RELEASE_TAG.exec(String(tag ?? ''));
  if (!m) throw new Error(`not a release tag (vX.Y.Z): ${tag}`);
  return m[1];
}

/** SHA256SUMS text (`<hash>  <name>` or `<hash> *<name>`) as a Map name → lower-case hash. */
export function parseSums(text) {
  const out = new Map();
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^([0-9a-fA-F]{64}) [ *](.+)$/.exec(line);
    if (!m) throw new Error(`not a ${SUMS} line: "${line}"`);
    if (out.has(m[2])) throw new Error(`${m[2]} is listed twice in ${SUMS}`);
    out.set(m[2], m[1].toLowerCase());
  }
  return out;
}

/** The app's name, publisher and descriptions, from tauri.conf.json (one place for them). */
export function appMeta(root = ROOT) {
  const conf = JSON.parse(readFileSync(join(root, 'apps', 'desktop', 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const b = conf.bundle ?? {};
  for (const [key, value] of Object.entries({
    productName: conf.productName,
    publisher: b.publisher,
    homepage: b.homepage,
    shortDescription: b.shortDescription,
    longDescription: b.longDescription,
    copyright: b.copyright,
  })) {
    if (!value) throw new Error(`tauri.conf.json has no ${key}`);
  }
  return {
    name: conf.productName,
    publisher: b.publisher,
    homepage: b.homepage,
    shortDescription: b.shortDescription,
    description: b.longDescription,
    copyright: b.copyright,
  };
}

/** A YAML scalar: JSON strings are valid double-quoted YAML. */
const q = (s) => JSON.stringify(String(s));

/** The header line every winget manifest starts with, so editors find the schema. */
const header = (kind) =>
  `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${kind}.${MANIFEST_VERSION}.schema.json\n`;

/**
 * The three manifests of release `tag` as `{ dir, files: { <name>: <text> } }`: `dir` is
 * the folder path inside winget-pkgs (`manifests/g/GoranOcokoljic/FontFu/1.2.3`).
 * `sums` is the release's SHA256SUMS text. Throws when a Windows installer is missing
 * from it, so a manifest never names a file the release does not carry.
 */
export function wingetManifests({ tag, sums, repo, meta = appMeta() }) {
  const version = versionOf(tag);
  if (!/^[^/\s]+\/[^/\s]+$/.test(String(repo ?? ''))) throw new Error(`not an <owner>/<name> repository: ${repo}`);
  const hashes = parseSums(sums);
  const kinds = new Set(BUNDLES.windows.map((b) => b.as ?? b.ext));
  const installers = INSTALLERS.map(({ ext, type, scope }) => {
    if (!kinds.has(ext)) throw new Error(`BUNDLES.windows has no ${ext} installer`);
    const file = `font-fu_${version}_windows_x64${ext}`;
    const sha = hashes.get(file);
    if (!sha) throw new Error(`${file} is not in the release's ${SUMS}`);
    return {
      url: `https://github.com/${repo}/releases/download/${tag}/${file}`,
      sha: sha.toUpperCase(),
      type,
      scope,
    };
  });

  const id = PACKAGE_IDENTIFIER;
  const [publisherId, packageId] = id.split('.');
  const dir = ['manifests', publisherId[0].toLowerCase(), publisherId, packageId, version].join('/');
  const common = `PackageIdentifier: ${id}\nPackageVersion: ${version}\n`;

  const versionYaml =
    header('version') +
    common +
    `DefaultLocale: ${LOCALE}\n` +
    `ManifestType: version\nManifestVersion: ${MANIFEST_VERSION}\n`;

  const installerYaml =
    header('installer') +
    common +
    'Platform:\n- Windows.Desktop\n' +
    'MinimumOSVersion: 10.0.17763.0\n' +
    'UpgradeBehavior: install\n' +
    'Installers:\n' +
    installers
      .map(
        (i) =>
          `- Architecture: x64\n` +
          `  InstallerType: ${i.type}\n` +
          `  Scope: ${i.scope}\n` +
          `  InstallerUrl: ${q(i.url)}\n` +
          `  InstallerSha256: ${i.sha}\n`,
      )
      .join('') +
    `ManifestType: installer\nManifestVersion: ${MANIFEST_VERSION}\n`;

  const localeYaml =
    header('defaultLocale') +
    common +
    `PackageLocale: ${LOCALE}\n` +
    `Publisher: ${q(meta.publisher)}\n` +
    `PublisherUrl: ${q(`https://github.com/${repo.split('/')[0]}`)}\n` +
    `PackageName: ${q(meta.name)}\n` +
    `PackageUrl: ${q(meta.homepage)}\n` +
    'License: MIT OR Apache-2.0\n' +
    `LicenseUrl: ${q(`https://github.com/${repo}/blob/${tag}/LICENSE-MIT`)}\n` +
    `Copyright: ${q(meta.copyright)}\n` +
    `ShortDescription: ${q(meta.shortDescription)}\n` +
    `Description: ${q(meta.description)}\n` +
    'Moniker: font-fu\n' +
    'Tags:\n- font-manager\n- fonts\n- typography\n- open-source\n' +
    `ReleaseNotesUrl: ${q(`https://github.com/${repo}/releases/tag/${tag}`)}\n` +
    `ManifestType: defaultLocale\nManifestVersion: ${MANIFEST_VERSION}\n`;

  return {
    dir,
    files: {
      [`${id}.yaml`]: versionYaml,
      [`${id}.installer.yaml`]: installerYaml,
      [`${id}.locale.${LOCALE}.yaml`]: localeYaml,
    },
  };
}

/** Writes the manifests under `out`; returns the folder it wrote. */
export function writeManifests(out, manifests) {
  const dir = join(out, ...manifests.dir.split('/'));
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(manifests.files)) writeFileSync(join(dir, name), text);
  return dir;
}

/** The release's SHA256SUMS text, downloaded (a maintainer's command; never in the app). */
async function downloadSums(repo, tag) {
  const url = `https://github.com/${repo}/releases/download/${tag}/${SUMS}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'font-fu-release' } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.text();
}

/** `--name value` pairs. */
function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--') || i + 1 >= argv.length) throw new Error(`unexpected argument: ${argv[i]}`);
    out[argv[i].slice(2)] = argv[++i];
  }
  return out;
}

async function main([cmd, ...rest]) {
  if (cmd !== 'write') throw new Error('usage: winget.mjs write --tag vX.Y.Z --repo <owner/name> --out <dir> [--sums <file>]');
  const a = args(rest);
  if (!a.tag || !a.repo || !a.out) throw new Error('write needs --tag vX.Y.Z --repo <owner/name> --out <dir>');
  versionOf(a.tag);
  const sums = a.sums ? readFileSync(a.sums, 'utf8') : await downloadSums(a.repo, a.tag);
  const dir = writeManifests(a.out, wingetManifests({ tag: a.tag, sums, repo: a.repo }));
  console.log(dir);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`winget: ${e.message}`);
    process.exit(1);
  });
}
