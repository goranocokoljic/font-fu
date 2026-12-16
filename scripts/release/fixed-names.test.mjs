// node --test scripts/release/fixed-names.test.mjs — the home-page installers under names
// without a version (E64.2): the script copies them, release.yml runs it at the right
// place and publishes a draft only after every job, docs/building.md and the README's
// first paragraph name the three addresses (E64.8), and a nightly never carries the names.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { BUNDLES } from './dev-build.mjs';
import { FIXED_NAMES, fixedCopies } from './fixed-names.mjs';
import { MANIFEST } from './update-manifest.mjs';
import { sumsFor } from './build.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const SCRIPT = join(HERE, 'fixed-names.mjs');
const V = '1.2.3';
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const workflow = (name) => read('.github', 'workflows', name);

/** A release folder as the release job downloads it (installers, .sig files, plugins). */
function releaseDir() {
  const dir = mkdtempSync(join(tmpdir(), 'fixed-names-'));
  for (const f of [
    `font-fu_${V}_windows_x64.msi`,
    `font-fu_${V}_windows_x64.exe`,
    `font-fu_${V}_windows_x64.exe.sig`,
    `font-fu_${V}_macos_arm64.dmg`,
    `font-fu_${V}_macos_arm64.app.tar.gz`,
    `font-fu_${V}_macos_arm64.app.tar.gz.sig`,
    `font-fu_${V}_linux_x64.AppImage`,
    `font-fu_${V}_linux_x64.AppImage.sig`,
    `font-fu_${V}_linux_x64.flatpak`,
    `font-fu_${V}_sketch-plugin.zip`,
  ]) {
    writeFileSync(join(dir, f), f);
  }
  return dir;
}

/** The text of one job of a workflow: from `  <name>:` to the next top-level job. */
function job(yml, name) {
  const start = yml.indexOf(`\n  ${name}:\n`);
  assert.ok(start >= 0, `no job ${name}`);
  const rest = yml.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[\w-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

describe('the fixed names', () => {
  test('are the three home-page installers of E64.1', () => {
    assert.deepEqual(
      FIXED_NAMES.map((f) => f.name),
      ['FontFu-windows-x64.exe', 'FontFu-macos.dmg', 'FontFu-linux-x86_64.AppImage'],
    );
  });

  test('each copies a kind of installer the release build makes, one per OS', () => {
    for (const { name, os, ext } of FIXED_NAMES) {
      assert.ok(BUNDLES[os]?.some((b) => (b.as ?? b.ext) === ext), `${name}: ${os} builds no ${ext}`);
    }
    assert.deepEqual(FIXED_NAMES.map((f) => f.os).sort(), Object.keys(BUNDLES).sort());
  });

  test('none has a version in it, so the address never changes', () => {
    for (const { name } of FIXED_NAMES) assert.doesNotMatch(name, /\d+\.\d+\.\d+/);
  });
});

describe('fixedCopies', () => {
  test('picks the NSIS .exe (not the .msi), the one .dmg and the AppImage (not the .sig)', () => {
    assert.deepEqual(fixedCopies(releaseDir(), V), [
      { from: `font-fu_${V}_windows_x64.exe`, name: 'FontFu-windows-x64.exe' },
      { from: `font-fu_${V}_macos_arm64.dmg`, name: 'FontFu-macos.dmg' },
      { from: `font-fu_${V}_linux_x64.AppImage`, name: 'FontFu-linux-x86_64.AppImage' },
    ]);
  });

  test('takes the macOS .dmg of either CPU', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fixed-names-'));
    for (const f of [`font-fu_${V}_windows_x64.exe`, `font-fu_${V}_macos_x64.dmg`, `font-fu_${V}_linux_x64.AppImage`]) {
      writeFileSync(join(dir, f), f);
    }
    assert.equal(fixedCopies(dir, V)[1].from, `font-fu_${V}_macos_x64.dmg`);
  });

  test('fails when an installer is missing', () => {
    const dir = releaseDir();
    const other = mkdtempSync(join(tmpdir(), 'fixed-names-'));
    for (const f of readdirSync(dir).filter((f) => !f.endsWith('.dmg'))) writeFileSync(join(other, f), f);
    assert.throws(() => fixedCopies(other, V), /FontFu-macos\.dmg: expected one .* found 0/);
  });

  test('fails when two .dmg files could be the home page one', () => {
    const dir = releaseDir();
    writeFileSync(join(dir, `font-fu_${V}_macos_x64.dmg`), 'x');
    assert.throws(() => fixedCopies(dir, V), /FontFu-macos\.dmg: expected one .* found 2/);
  });

  test('ignores the files of another version', () => {
    assert.throws(() => fixedCopies(releaseDir(), '1.2.4'), /found 0/);
  });

  test('refuses a nightly version: a nightly never carries the fixed names', () => {
    for (const v of ['1.2.3-abc1234', 'v1.2.3', '', undefined]) {
      assert.throws(() => fixedCopies(releaseDir(), v), /not a release version/, String(v));
    }
  });
});

describe('the command line', () => {
  test('copy writes each fixed name as a byte copy, and SHA256SUMS then lists both names', () => {
    const dir = releaseDir();
    execFileSync(process.execPath, [SCRIPT, 'copy', '--dir', dir, '--version', V]);
    for (const { from, name } of fixedCopies(dir, V)) {
      assert.equal(readFileSync(join(dir, name), 'utf8'), readFileSync(join(dir, from), 'utf8'));
    }
    const sums = sumsFor(dir);
    for (const { name } of FIXED_NAMES) assert.match(sums, new RegExp(` {2}${name.replace(/\./g, '\\.')}\n`));
    assert.match(sums, new RegExp(` {2}font-fu_${V.replace(/\./g, '\\.')}_windows_x64\\.exe\n`));
  });

  test('copy fails without a release version and copies nothing', () => {
    const dir = releaseDir();
    const r = spawnSync(process.execPath, [SCRIPT, 'copy', '--dir', dir, '--version', `${V}-abc1234`]);
    assert.notEqual(r.status, 0);
    assert.ok(!readdirSync(dir).some((f) => f.startsWith('FontFu-')));
  });

  test('list prints the names', () => {
    const out = execFileSync(process.execPath, [SCRIPT, 'list'], { encoding: 'utf8' });
    assert.deepEqual(out.trim().split(/\r?\n/), FIXED_NAMES.map((f) => f.name));
  });
});

describe('release.yml', () => {
  const yml = workflow('release.yml');
  const release = job(yml, 'release');

  test('the release job copies the installers after latest.json and before SHA256SUMS', () => {
    const manifest = release.indexOf('update-manifest.mjs manifest ');
    const copy = release.indexOf(
      'node scripts/release/fixed-names.mjs copy --dir release-assets --version "${{ needs.plan.outputs.version }}"',
    );
    const sums = release.indexOf('node scripts/release/build.mjs sums --dir release-assets');
    const upload = release.indexOf('gh release create "$TAG" release-assets/*');
    assert.ok(manifest >= 0 && copy > manifest, 'the copies come after latest.json (it stays unchanged)');
    assert.ok(sums > copy, 'SHA256SUMS lists the copies');
    assert.ok(upload > sums, 'the upload has every file');
  });

  test('no fixed name is spelled out in a workflow: the script is the one place', () => {
    for (const file of readdirSync(join(ROOT, '.github', 'workflows'))) {
      const text = workflow(file);
      for (const { name } of FIXED_NAMES) assert.ok(!text.includes(name), `${file} names ${name}`);
    }
  });

  test('the release job only makes a draft and never marks it latest', () => {
    assert.match(release, /gh release create "\$TAG" release-assets\/\* --verify-tag --draft /);
    assert.doesNotMatch(release, /--latest|--draft=false/);
    assert.match(release, /gh release upload "\$TAG" release-assets\/\* --clobber/);
  });

  test('the publish job is the last: it needs every other job, then publishes the draft as latest', () => {
    const jobs = [...yml.slice(yml.indexOf('\njobs:\n')).matchAll(/^ {2}([\w-]+):\n/gm)].map((m) => m[1]);
    assert.ok(jobs.length >= 6, jobs.join(' '));
    const publish = job(yml, 'publish');
    const needs = /needs: \[([^\]]*)\]/.exec(publish)?.[1].split(',').map((s) => s.trim());
    assert.deepEqual(needs?.sort(), jobs.filter((j) => j !== 'publish').sort());
    assert.match(publish, /run: gh release edit "\$TAG" --draft=false --latest\n/);
    assert.match(publish, /contents: write/);
    // Nothing else publishes: one place makes a release public.
    assert.equal(yml.match(/--draft=false/g).length, 1);
  });

  test('the release has the docs and one list of licences under fixed names, before SHA256SUMS (E64.6)', () => {
    const docs = job(yml, 'docs');
    assert.match(docs, /node scripts\/docs\/build-site\.mjs --web docs-web\n/);
    assert.match(docs, /zip -q -r -X \.\.\/release-assets\/fontfu-docs\.zip \./);
    assert.match(docs, /name: release-docs\n/);
    const installer = job(yml, 'installer');
    assert.match(installer, /name: licenses-\$\{\{ matrix\.name \}\}\n\s+path: apps\/desktop\/src-tauri\/gen\/licenses\/licenses\.json\n/);
    const merge = release.indexOf(
      'node scripts/licenses/licenses.mjs merge --out release-assets/fontfu-licenses.json licenses/*/licenses.json',
    );
    assert.ok(merge > release.indexOf('pattern: licenses-*'), 'the lists are downloaded first');
    assert.ok(release.indexOf('node scripts/release/build.mjs sums --dir release-assets') > merge, 'SHA256SUMS lists it');
    assert.match(/needs: \[([^\]]*)\]/.exec(release)?.[1] ?? '', /\bdocs\b/);
  });

  test('latest.json and the updater endpoint are unchanged (ADR 0012)', () => {
    assert.match(release, /update-manifest\.mjs check --file release-assets\/latest\.json/);
    const conf = JSON.parse(read('apps', 'desktop', 'src-tauri', 'tauri.conf.json'));
    assert.equal(
      conf.plugins.updater.endpoints[0],
      `https://github.com/goranocokoljic/font-manager/releases/latest/download/${MANIFEST}`,
    );
  });
});

describe('nightly.yml', () => {
  const yml = workflow('nightly.yml');

  test('a nightly is a pre-release and never latest', () => {
    const at = yml.indexOf('gh release create');
    assert.ok(at >= 0);
    const create = yml.slice(at, yml.indexOf('--title', at));
    assert.match(create, /--prerelease --latest=false/);
    assert.doesNotMatch(yml, /gh release edit/);
  });

  test('a nightly never runs the fixed-names copy', () => {
    assert.doesNotMatch(yml, /fixed-names/);
  });
});

describe('docs/building.md', () => {
  test('names the three addresses under the updater endpoint\'s releases/latest/download', () => {
    const doc = read('docs', 'building.md');
    const conf = JSON.parse(read('apps', 'desktop', 'src-tauri', 'tauri.conf.json'));
    const base = conf.plugins.updater.endpoints[0].replace(/\/latest\.json$/, '');
    for (const { name } of FIXED_NAMES) assert.ok(doc.includes(`${base}/${name}`), `${base}/${name}`);
    assert.match(doc, /newest release/);
    assert.match(doc, /draft/);
  });
});

describe('README.md', () => {
  // E64.8: the first paragraph (the one GitHub and package pages show) links the site
  // and the three addresses that never change.
  test('links the site and the three download addresses in its first paragraph', () => {
    const readme = read('README.md');
    const first = readme.replace(/^# .*\n+/, '').split(/\n\s*\n/)[0];
    const conf = JSON.parse(read('apps', 'desktop', 'src-tauri', 'tauri.conf.json'));
    assert.equal(conf.bundle.homepage, 'https://fontfu.app');
    assert.ok(first.includes(`(${conf.bundle.homepage})`), first);
    const base = conf.plugins.updater.endpoints[0].replace(/\/latest\.json$/, '');
    for (const { name } of FIXED_NAMES) assert.ok(first.includes(`(${base}/${name})`), `${base}/${name}`);
  });
});
