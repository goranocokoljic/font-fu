// node --test scripts/release/winget.test.mjs — the winget manifests of a release (E18.3):
// written from a sample SHA256SUMS with the versioned installers' URLs and hashes, refused
// for a nightly tag or a release without its installers, validated by `winget validate`
// in ci.yml on Windows, and submitted by a maintainer only (dev-docs/winget.md).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FIXED_NAMES } from './fixed-names.mjs';
import {
  MANIFEST_VERSION,
  PACKAGE_IDENTIFIER,
  appMeta,
  parseSums,
  versionOf,
  wingetManifests,
  writeManifests,
} from './winget.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const SCRIPT = join(HERE, 'winget.mjs');
const SAMPLE = join(HERE, 'testdata', 'SHA256SUMS');
const REPO = 'goranocokoljic/font-fu';
const TAG = 'v1.2.3';
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const sample = () => readFileSync(SAMPLE, 'utf8');

const EXE_SHA = '5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e';
const MSI_SHA = '718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60';

describe('SHA256SUMS', () => {
  test('reads both the text and the binary marker, hashes in lower case', () => {
    const sums = parseSums(`${'A'.repeat(64)}  a.exe\n${'b'.repeat(64)} *b.msi\r\n\n`);
    assert.equal(sums.get('a.exe'), 'a'.repeat(64));
    assert.equal(sums.get('b.msi'), 'b'.repeat(64));
  });

  test('refuses a line that is not a checksum, and a file listed twice', () => {
    assert.throws(() => parseSums('not a hash  a.exe\n'), /not a SHA256SUMS line/);
    assert.throws(() => parseSums(`${'a'.repeat(64)}  a.exe\n${'b'.repeat(64)}  a.exe\n`), /listed twice/);
  });
});

describe('the manifests of a release', () => {
  const m = wingetManifests({ tag: TAG, sums: sample(), repo: REPO });
  const installer = m.files[`${PACKAGE_IDENTIFIER}.installer.yaml`];
  const locale = m.files[`${PACKAGE_IDENTIFIER}.locale.en-US.yaml`];
  const version = m.files[`${PACKAGE_IDENTIFIER}.yaml`];

  test('three files in the folder layout of winget-pkgs', () => {
    assert.equal(m.dir, 'manifests/g/GoranOcokoljic/FontFu/1.2.3');
    assert.deepEqual(Object.keys(m.files).sort(), [
      'GoranOcokoljic.FontFu.installer.yaml',
      'GoranOcokoljic.FontFu.locale.en-US.yaml',
      'GoranOcokoljic.FontFu.yaml',
    ]);
    for (const [kind, text] of [['version', version], ['installer', installer], ['defaultLocale', locale]]) {
      assert.match(text, /^PackageIdentifier: GoranOcokoljic\.FontFu$/m);
      assert.match(text, /^PackageVersion: 1\.2\.3$/m);
      assert.match(text, new RegExp(`^ManifestType: ${kind}$`, 'm'));
      assert.match(text, new RegExp(`^ManifestVersion: ${MANIFEST_VERSION.replace(/\./g, '\\.')}$`, 'm'));
    }
    assert.match(version, /^DefaultLocale: en-US$/m);
  });

  test('the installer URLs are the versioned files of the tag, with their SHA256 from SHA256SUMS', () => {
    const base = `https://github.com/${REPO}/releases/download/${TAG}`;
    assert.ok(installer.includes(`InstallerUrl: "${base}/font-fu_1.2.3_windows_x64.exe"`));
    assert.ok(installer.includes(`InstallerUrl: "${base}/font-fu_1.2.3_windows_x64.msi"`));
    assert.ok(installer.includes(`InstallerSha256: ${EXE_SHA.toUpperCase()}`));
    assert.ok(installer.includes(`InstallerSha256: ${MSI_SHA.toUpperCase()}`));
    // The exe entry carries the exe's hash, the msi entry the msi's.
    const entries = installer.split('\n- Architecture').slice(1);
    assert.equal(entries.length, 2);
    assert.match(entries[0], /InstallerType: nullsoft[\s\S]*Scope: user[\s\S]*\.exe"[\s\S]*5F607182/);
    assert.match(entries[1], /InstallerType: wix[\s\S]*Scope: machine[\s\S]*\.msi"[\s\S]*718293A4/);
  });

  test('never a fixed home-page name: its file changes with the next release', () => {
    for (const { name } of FIXED_NAMES) assert.ok(!installer.includes(name), name);
  });

  test('the name, publisher and descriptions come from tauri.conf.json', () => {
    const meta = appMeta();
    assert.ok(locale.includes(`PackageName: ${JSON.stringify(meta.name)}`));
    assert.ok(locale.includes(`Publisher: ${JSON.stringify(meta.publisher)}`));
    assert.ok(locale.includes(`ShortDescription: ${JSON.stringify(meta.shortDescription)}`));
    assert.ok(locale.includes(`PackageUrl: ${JSON.stringify(meta.homepage)}`));
    assert.match(locale, /^License: MIT OR Apache-2\.0$/m);
  });

  test('a description with a quote or a colon stays one YAML string', () => {
    const meta = { ...appMeta(), shortDescription: 'Fonts: "all" of them\nand more' };
    const text = wingetManifests({ tag: TAG, sums: sample(), repo: REPO, meta }).files[
      `${PACKAGE_IDENTIFIER}.locale.en-US.yaml`
    ];
    assert.ok(text.includes('ShortDescription: "Fonts: \\"all\\" of them\\nand more"'));
  });
});

describe('what has no manifests', () => {
  test('a nightly tag or a plain version is not a release', () => {
    for (const tag of ['nightly-0.1.0-abc1234', '1.2.3', 'v1.2', 'v1.2.3-rc1', undefined]) {
      assert.throws(() => versionOf(tag), /not a release tag/, String(tag));
    }
    assert.equal(versionOf('v10.20.30'), '10.20.30');
  });

  test('a release whose SHA256SUMS lacks a Windows installer', () => {
    const noMsi = sample()
      .split('\n')
      .filter((l) => !l.endsWith('.msi'))
      .join('\n');
    assert.throws(() => wingetManifests({ tag: TAG, sums: noMsi, repo: REPO }), /font-fu_1\.2\.3_windows_x64\.msi is not in/);
    // Another version's installers do not count.
    assert.throws(() => wingetManifests({ tag: 'v1.2.4', sums: sample(), repo: REPO }), /font-fu_1\.2\.4_windows_x64\.exe is not in/);
  });

  test('a repository that is not <owner>/<name>', () => {
    assert.throws(() => wingetManifests({ tag: TAG, sums: sample(), repo: 'font-fu' }), /not an <owner>\/<name>/);
  });
});

describe('the command', () => {
  test('write --sums puts the three files into the winget-pkgs folder', () => {
    const out = mkdtempSync(join(tmpdir(), 'winget-'));
    const r = spawnSync(process.execPath, [SCRIPT, 'write', '--tag', TAG, '--repo', REPO, '--out', out, '--sums', SAMPLE], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    const dir = join(out, 'manifests', 'g', 'GoranOcokoljic', 'FontFu', '1.2.3');
    assert.equal(r.stdout.trim(), dir);
    assert.equal(readdirSync(dir).length, 3);
    assert.ok(readFileSync(join(dir, 'GoranOcokoljic.FontFu.installer.yaml'), 'utf8').includes(EXE_SHA.toUpperCase()));
  });

  test('writeManifests returns the folder it wrote', () => {
    const out = mkdtempSync(join(tmpdir(), 'winget-'));
    const dir = writeManifests(out, wingetManifests({ tag: TAG, sums: sample(), repo: REPO }));
    assert.equal(dir, join(out, 'manifests', 'g', 'GoranOcokoljic', 'FontFu', '1.2.3'));
  });

  test('a nightly tag fails before anything is downloaded', () => {
    const out = mkdtempSync(join(tmpdir(), 'winget-'));
    const r = spawnSync(process.execPath, [SCRIPT, 'write', '--tag', 'nightly-0.1.0-abc', '--repo', REPO, '--out', out], {
      encoding: 'utf8',
    });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /not a release tag/);
  });
});

describe('CI and the maintainer', () => {
  test('ci.yml validates the sample manifests with winget on Windows', () => {
    const ci = read('.github', 'workflows', 'ci.yml');
    const at = ci.indexOf('scripts/release/winget.mjs write');
    assert.ok(at > 0, 'ci.yml writes the winget manifests');
    const step = ci.slice(ci.lastIndexOf('- name:', at), ci.indexOf('\n      - ', at));
    assert.match(step, /if: runner\.os == 'Windows'/);
    assert.match(step, /--sums scripts\/release\/testdata\/SHA256SUMS/);
    assert.match(step, /winget validate --manifest/);
    assert.match(step, /\$LASTEXITCODE/);
  });

  test('no workflow submits to winget-pkgs; dev-docs/winget.md tells the maintainer how', () => {
    const dir = join(ROOT, '.github', 'workflows');
    for (const f of readdirSync(dir)) {
      const text = read('.github', 'workflows', f);
      assert.doesNotMatch(text, /wingetcreate|komac|winget-releaser|microsoft\/winget-pkgs/i, f);
    }
    const doc = read('dev-docs', 'winget.md');
    assert.ok(doc.includes('node scripts/release/winget.mjs write --tag'));
    assert.ok(doc.includes('winget validate --manifest'));
    assert.ok(doc.includes('microsoft/winget-pkgs'));
  });
});
