import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, it } from 'node:test';

import {
  RELEASE_NAME,
  checkList,
  crateEntries,
  mergeLists,
  npmEntry,
  npmLicenses,
  packageDir,
  problems,
  sorted,
  toText,
} from './licenses.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'fm-licenses-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

/** A package folder with package.json and the given files. */
function pkg(name, json, files = {}) {
  const dir = join(tmp, 'node_modules', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version: '1.2.3', ...json }));
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
  return dir;
}

const crate = (name, version, id) => ({
  name,
  version,
  id: id ?? `registry#${name}@${version}`,
  repository: `https://github.com/x/${name}`,
});

describe('crateEntries', () => {
  it('gives each crate its licence, its texts and its project page', () => {
    const tauri = crate('tauri', '2.12.4');
    const serde = { ...crate('serde', '1.0.0'), repository: null, homepage: null };
    const about = {
      licenses: [
        { id: 'MIT', text: 'MIT text', used_by: [{ crate: tauri }, { crate: serde }] },
        { id: 'Apache-2.0', text: 'Apache text', used_by: [{ crate: tauri }] },
      ],
      crates: [
        { package: tauri, license: 'Apache-2.0 OR MIT' },
        { package: serde, license: 'MIT' },
      ],
    };
    assert.deepEqual(crateEntries(about), [
      {
        kind: 'crate',
        name: 'tauri',
        version: '2.12.4',
        license: 'Apache-2.0 OR MIT',
        url: 'https://github.com/x/tauri',
        text: 'MIT text\n\nApache text',
      },
      {
        kind: 'crate',
        name: 'serde',
        version: '1.0.0',
        license: 'MIT',
        url: 'https://crates.io/crates/serde',
        text: 'MIT text',
      },
    ]);
  });

  it('leaves the text empty when cargo-about found none', () => {
    const lone = crate('lone', '0.1.0');
    const [entry] = crateEntries({ licenses: [], crates: [{ package: lone, license: 'MIT' }] });
    assert.equal(entry.text, '');
    assert.deepEqual(problems([entry]), ['crate lone 0.1.0: no licence text']);
  });
});

describe('packageDir', () => {
  it('finds the package of a bundled module, scoped or not, on any system', () => {
    assert.equal(
      packageDir(
        'D:\\app\\node_modules\\.pnpm\\vue@3.5.44\\node_modules\\@vue\\runtime-dom\\dist\\x.js',
      ),
      'D:/app/node_modules/.pnpm/vue@3.5.44/node_modules/@vue/runtime-dom',
    );
    assert.equal(packageDir('/a/node_modules/pinia/dist/pinia.mjs?v=1'), '/a/node_modules/pinia');
    assert.equal(packageDir('\0/a/node_modules/vue/index.js'), '/a/node_modules/vue');
  });

  it('skips the app own modules', () => {
    assert.equal(packageDir('/a/apps/desktop/src/main.ts'), null);
    assert.equal(packageDir('/a/node_modules/@scope'), null);
  });
});

describe('npmEntry', () => {
  it('reads the licence, the project page and the licence files', () => {
    const dir = pkg(
      'demo',
      { license: 'MIT', repository: { type: 'git', url: 'git+https://github.com/x/demo.git' } },
      { LICENSE: 'Demo licence\n', 'README.md': 'not a licence' },
    );
    assert.deepEqual(npmEntry(dir), {
      kind: 'npm',
      name: 'demo',
      version: '1.2.3',
      license: 'MIT',
      url: 'https://github.com/x/demo',
      text: 'Demo licence',
    });
  });

  it('takes a homepage first and a licence spelled LICENCE.md', () => {
    const dir = pkg(
      'home',
      { license: 'ISC', homepage: 'https://home.example' },
      { 'LICENCE.md': 'ISC text' },
    );
    const entry = npmEntry(dir);
    assert.equal(entry.url, 'https://home.example');
    assert.equal(entry.text, 'ISC text');
  });

  it('a package without a licence file fails the check', () => {
    const entry = npmEntry(pkg('bare', { license: 'MIT' }));
    assert.equal(entry.url, 'https://www.npmjs.com/package/bare');
    assert.deepEqual(problems([entry]), ['npm bare 1.2.3: no licence text']);
  });
});

describe('npmLicenses', () => {
  it('records the packages of the module graph when the bundle is written', () => {
    const dir = pkg('graph', { license: 'MIT' }, { LICENSE: 'text' });
    const out = join(tmp, 'out', 'npm.json');
    const plugin = npmLicenses({ out });
    plugin.generateBundle.call({
      getModuleIds: () => [join(dir, 'index.js'), '/a/src/main.ts'][Symbol.iterator](),
    });
    const list = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual(
      list.map((e) => e.name),
      ['graph'],
    );
  });
});

describe('the list', () => {
  const entry = (kind, name, extra = {}) => ({
    kind,
    name,
    version: '1.0.0',
    license: 'MIT',
    url: 'https://x',
    text: 'text',
    ...extra,
  });

  it('is sorted by name, one entry per library', () => {
    const list = sorted([
      entry('npm', 'vue'),
      entry('crate', 'Tauri'),
      entry('crate', 'anyhow'),
      entry('npm', 'vue'),
    ]);
    assert.deepEqual(
      list.map((e) => e.name),
      ['anyhow', 'Tauri', 'vue'],
    );
  });

  it('fails without tauri or vue, or with a library without a text', () => {
    assert.doesNotThrow(() => checkList([entry('crate', 'tauri'), entry('npm', 'vue')]));
    assert.throws(() => checkList([entry('crate', 'tauri')]), /npm vue is not in the list/);
    assert.throws(
      () => checkList([entry('crate', 'tauri'), entry('npm', 'vue', { text: '' })]),
      /npm vue 1.0.0: no licence text/,
    );
    assert.throws(
      () => checkList([entry('crate', 'tauri', { license: '' }), entry('npm', 'vue')]),
      /crate tauri 1.0.0: no licence$/m,
    );
  });

  it('becomes the release text file with every library and its text', () => {
    const text = toText([entry('crate', 'tauri', { text: 'TAURI LICENCE' }), entry('npm', 'vue')]);
    assert.match(
      text,
      /^Font Fu: the libraries shipped in the app and their licences\.\n2 libraries\./,
    );
    assert.match(
      text,
      /tauri 1\.0\.0 \(Rust crate\)\nLicence: MIT\nProject page: https:\/\/x\n\nTAURI LICENCE/,
    );
    assert.match(text, /vue 1\.0\.0 \(npm package\)/);
  });
});

describe('the release file for the website (E64.6)', () => {
  const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'licenses.mjs');
  const entry = (kind, name, version, license = 'MIT') => ({
    kind,
    name,
    version,
    license,
    url: `https://example.org/${name}`,
    text: `${license} text of ${name}`,
  });
  const windows = [entry('crate', 'tauri', '2.0.0'), entry('crate', 'windows-sys', '0.59.0'), entry('npm', 'vue', '3.5.0')];
  const macos = [entry('crate', 'tauri', '2.0.0'), entry('crate', 'objc2', '0.6.0'), entry('npm', 'vue', '3.5.0')];

  it('lists every library of every build once, with name, version, licence, text and project page', () => {
    const merged = mergeLists([windows, macos]);
    assert.deepEqual(
      merged.map((e) => `${e.name} ${e.version}`),
      ['objc2 0.6.0', 'tauri 2.0.0', 'vue 3.5.0', 'windows-sys 0.59.0'],
    );
    for (const e of merged) assert.deepEqual(Object.keys(e).sort(), ['kind', 'license', 'name', 'text', 'url', 'version']);
  });

  it('fails on a library without a licence text, and on no list at all', () => {
    assert.throws(() => mergeLists([[...windows, { ...entry('crate', 'bad', '1.0.0'), text: '' }]]), /bad 1\.0\.0: no licence text/);
    assert.throws(() => mergeLists([]), /no list/);
  });

  it('merge writes the file under its fixed name', () => {
    const dir = join(tmp, 'merge');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'windows.json'), JSON.stringify(windows));
    writeFileSync(join(dir, 'macos.json'), JSON.stringify(macos));
    const out = join(dir, 'out', RELEASE_NAME);
    execFileSync(process.execPath, [SCRIPT, 'merge', '--out', out, join(dir, 'windows.json'), join(dir, 'macos.json')]);
    assert.equal(JSON.parse(readFileSync(out, 'utf8')).length, 4);
    assert.equal(RELEASE_NAME, 'fontfu-licenses.json');
    assert.notEqual(spawnSync(process.execPath, [SCRIPT, 'merge', join(dir, 'windows.json')]).status, 0);
  });
});
