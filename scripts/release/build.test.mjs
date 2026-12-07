// node --test scripts/release/build.test.mjs — the documented release build (E18.4):
// the doc and the script agree, the commands are locked, the fm-cli build is
// reproducible by construction, and SHA256SUMS is in `sha256sum -c` format.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  closeSync,
  ftruncateSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CLI_BINARY,
  DOC,
  SUMS,
  SYSTEM,
  MAX_APPIMAGE_MB,
  MAX_MB,
  cliSteps,
  debSteps,
  docBlocks,
  fillDoc,
  installerSteps,
  PLUGINS_CONFIG,
  renderStep,
  sameHash,
  reproEnv,
  staleBlocks,
  limitFor,
  sizesFor,
  sumsFor,
  toolchain,
} from './build.mjs';
import { BUNDLES } from './dev-build.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const SCRIPT = join(HERE, 'build.mjs');
const CTX = { root: '/src/fm', cargoHome: '/home/u/.cargo', epoch: '1700000000' };
const OSES = ['windows', 'macos', 'linux'];

const workflow = (name) =>
  readFileSync(join(ROOT, '.github', 'workflows', name), 'utf8').replace(/\r\n/g, '\n');

function tmp() {
  return mkdtempSync(join(tmpdir(), 'fm-build-'));
}

describe('docs/building.md', () => {
  test('its generated blocks match the script', () => {
    assert.deepEqual(staleBlocks(readFileSync(DOC, 'utf8'), docBlocks()), []);
  });

  test('shows the exact installer and fm-cli commands of every OS', () => {
    const doc = readFileSync(DOC, 'utf8');
    for (const os of OSES) {
      const ctx = {
        root: '$PWD',
        cargoHome: '$CARGO_HOME',
        epoch: '$(git log -1 --format=%ct)',
        commit: '$(git rev-parse --short=7 HEAD)',
      };
      for (const step of installerSteps(os, ctx)) {
        assert.ok(doc.includes(renderStep(step)), `${os}: ${renderStep(step)}`);
      }
    }
    assert.ok(doc.includes('node scripts/release/build.mjs cli'));
  });

  test('names the pinned toolchain and every Linux package', () => {
    const doc = readFileSync(DOC, 'utf8');
    const t = toolchain();
    for (const v of [t.rust, t.pnpm, t.tauri, t.node]) assert.ok(doc.includes(v), v);
    for (const p of SYSTEM.linux.packages) assert.ok(doc.includes(p), p);
  });

  test('names what is not reproducible and how to verify a download on each OS', () => {
    const doc = readFileSync(DOC, 'utf8');
    for (const s of [
      'Signed installers',
      'Bundler timestamps',
      'sha256sum -c',
      'shasum -a 256 -c',
      'Get-FileHash',
      'Get-AuthenticodeSignature',
      'codesign --verify',
      'spctl',
      'gpg --verify',
      SUMS,
    ]) {
      assert.ok(doc.includes(s), s);
    }
  });
});

describe('staleBlocks and fillDoc', () => {
  const blocks = { commands: 'cargo build --locked' };
  const fresh = '# t\n<!-- build.mjs:commands -->\ncargo build --locked\n<!-- /build.mjs:commands -->\n';

  test('a doc in step with the script has no stale block, also with CRLF', () => {
    assert.deepEqual(staleBlocks(fresh, blocks), []);
    assert.deepEqual(staleBlocks(fresh.replace(/\n/g, '\r\n'), blocks), []);
  });

  test('an edited command or a missing marker is drift', () => {
    assert.deepEqual(staleBlocks(fresh.replace('--locked', ''), blocks), ['commands']);
    assert.deepEqual(staleBlocks('# t\n', blocks), ['commands']);
  });

  test('fillDoc rewrites the block and keeps the rest', () => {
    const filled = fillDoc(fresh.replace('--locked', '--offline'), blocks);
    assert.equal(filled, fresh);
    assert.throws(() => fillDoc('# t\n', blocks), /no build\.mjs:commands block/);
  });
});

describe('installerSteps', () => {
  test('install with --frozen-lockfile, every cargo and tauri call with --locked', () => {
    for (const os of OSES) {
      const steps = installerSteps(os, CTX);
      assert.deepEqual(steps[0].cmd, ['pnpm', 'install', '--frozen-lockfile']);
      for (const { cmd } of steps.slice(1)) {
        assert.ok(cmd.includes('--locked'), `${os}: ${cmd.join(' ')}`);
      }
    }
  });

  test('builds the installer kinds each OS ships', () => {
    for (const os of OSES) {
      const tauri = installerSteps(os, CTX).at(-1).cmd;
      const bundles = tauri[tauri.indexOf('--bundles') + 1];
      assert.equal(bundles, BUNDLES[os].map((b) => b.dir).join(','));
    }
  });

  test('builds the app with the same reproducibility settings as fm-cli', () => {
    for (const os of OSES) {
      const tauri = installerSteps(os, CTX).at(-1);
      assert.equal(tauri.env.SOURCE_DATE_EPOCH, CTX.epoch);
      assert.deepEqual(tauri.env.RUSTFLAGS, reproEnv(CTX).RUSTFLAGS);
    }
  });

  test('rejects an unknown OS', () => {
    assert.throws(() => installerSteps('beos', CTX), /unknown os/);
  });

  test('carries the Adobe plugin files on Windows and macOS only when asked', () => {
    for (const os of ['windows', 'macos']) {
      const tauri = installerSteps(os, CTX, { plugins: true }).at(-1).cmd;
      assert.equal(tauri[tauri.indexOf(PLUGINS_CONFIG) - 1], '--config', `${os}: ${tauri.join(' ')}`);
      assert.ok(!installerSteps(os, CTX).at(-1).cmd.includes(PLUGINS_CONFIG));
    }
    assert.throws(() => installerSteps('linux', CTX, { plugins: true }), /no Adobe plugins/);
    const config = JSON.parse(readFileSync(join(ROOT, 'apps/desktop', PLUGINS_CONFIG), 'utf8'));
    assert.deepEqual(config.bundle.resources, { 'plugins/*': 'plugins/' });
  });
});

describe('cliSteps and reproEnv', () => {
  test('fm-cli builds locked, at the commit time, with the build paths remapped', () => {
    const [step] = cliSteps(CTX);
    assert.deepEqual(step.cmd, ['cargo', 'build', '--release', '--locked', '-p', 'fm-cli']);
    assert.equal(step.env.SOURCE_DATE_EPOCH, '1700000000');
    assert.equal(step.env.CARGO_INCREMENTAL, '0');
    assert.equal(step.env.FM_COMMIT, undefined, 'no commit given, none set');
    assert.equal(cliSteps({ ...CTX, commit: '1a2b3c4' })[0].env.FM_COMMIT, '1a2b3c4');
    assert.deepEqual(step.env.RUSTFLAGS, [
      '--remap-path-prefix=/src/fm=/build',
      '--remap-path-prefix=/home/u/.cargo=/cargo',
    ]);
  });

  test('looks for the fm-cli binary under the [[bin]] name of crates/fm-cli', () => {
    const toml = readFileSync(join(ROOT, 'crates', 'fm-cli', 'Cargo.toml'), 'utf8');
    const bin = /\[\[bin\]\]\s*\r?\nname\s*=\s*"([^"]+)"/.exec(toml)[1];
    assert.deepEqual(CLI_BINARY, {
      windows: `target/release/${bin}.exe`,
      macos: `target/release/${bin}`,
      linux: `target/release/${bin}`,
    });
  });

  test('renders quoted values for the doc', () => {
    assert.equal(
      renderStep({ env: { A: '1', B: ['x y', 'z'] }, cmd: ['cargo', 'build'] }),
      'A=1 B="x y z" cargo build',
    );
  });
});

describe('sameHash', () => {
  const H1 = 'a'.repeat(64);
  const H2 = 'b'.repeat(64);

  test('returns the hash when both builds agree', () => {
    assert.equal(sameHash(`${H1}  target/release/fm`, `${H1}  target/release/fm\n`), H1);
  });

  test('two different hashes are not reproducible', () => {
    assert.throws(() => sameHash(`${H1}  target/release/fm`, `${H2}  target/release/fm`), /not reproducible/);
  });

  test('a failed build (no hash line) never counts as a match', () => {
    const echo = '$ SOURCE_DATE_EPOCH=1 cargo build --release --locked -p fm-cli';
    assert.throws(() => sameHash(echo, echo), /first build printed no SHA256 line/);
    assert.throws(() => sameHash('', ''), /printed no SHA256 line/);
    assert.throws(() => sameHash(undefined, undefined), /printed no SHA256 line/);
    assert.throws(() => sameHash(`${H1}  target/release/fm`, ''), /second build printed no SHA256 line/);
  });

  test('the same-hash command exits non-zero on a mismatch or a missing line', () => {
    const ok = spawnSync(process.execPath, [SCRIPT, 'same-hash', '--first', `${H1}  fm`, '--second', `${H1}  fm`], {
      encoding: 'utf8',
    });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout.trim(), H1);
    assert.notEqual(spawnSync(process.execPath, [SCRIPT, 'same-hash', '--first', '', '--second', '']).status, 0);
    assert.notEqual(
      spawnSync(process.execPath, [SCRIPT, 'same-hash', '--first', `${H1}  fm`, '--second', `${H2}  fm`]).status,
      0,
    );
  });
});

describe('toolchain', () => {
  test('reads the pins of this repository', () => {
    const t = toolchain();
    assert.match(t.rust, /^\d+\.\d+\.\d+$/);
    assert.match(t.pnpm, /^\d+\.\d+\.\d+$/);
    assert.match(t.tauri, /^\d+\.\d+\.\d+$/);
  });

  test('fails when pnpm is not pinned', () => {
    const root = tmp();
    mkdirSync(join(root, 'apps', 'desktop'), { recursive: true });
    writeFileSync(join(root, 'rust-toolchain.toml'), '[toolchain]\nchannel = "1.99.0"\n');
    writeFileSync(join(root, 'package.json'), JSON.stringify({ engines: { node: '>=22' } }));
    writeFileSync(
      join(root, 'apps', 'desktop', 'package.json'),
      JSON.stringify({ devDependencies: { '@tauri-apps/cli': '2.0.0' } }),
    );
    assert.throws(() => toolchain(root), /not pinned/);
  });
});

describe('SHA256SUMS', () => {
  test('one `<hash>  <name>` line per file, sorted, without itself or folders', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'b.msi'), 'abc');
    writeFileSync(join(dir, 'a.dmg'), '');
    writeFileSync(join(dir, SUMS), 'old');
    mkdirSync(join(dir, 'sub'));
    assert.equal(
      sumsFor(dir),
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  a.dmg\n' +
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  b.msi\n',
    );
  });

  test('an empty folder is an error, not an empty checksum file', () => {
    assert.throws(() => sumsFor(tmp()), /no files/);
  });

  test('the sums command writes the file', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'x.AppImage'), 'abc');
    execFileSync(process.execPath, [SCRIPT, 'sums', '--dir', dir]);
    assert.match(readFileSync(join(dir, SUMS), 'utf8'), /^ba7816bf[0-9a-f]{56} {2}x\.AppImage\n$/);
  });
});

describe('size limits', () => {
  // A sparse file: the size is what is measured, no megabytes are written.
  const file = (dir, name, mb) => {
    const fd = openSync(join(dir, name), 'w');
    ftruncateSync(fd, Math.round(mb * 1048576));
    closeSync(fd);
  };

  test('50 MB for every file, 150 MB for an AppImage and its updater archive', () => {
    assert.equal(MAX_MB, 50);
    for (const name of ['a_x64.msi', 'a_x64.exe', 'a_arm64.dmg', 'a_x64.flatpak', 'a.app.tar.gz', 'SHA256SUMS']) {
      assert.equal(limitFor(name), MAX_MB, name);
    }
    for (const name of ['a_x64.AppImage', 'a_x64.AppImage.sig', 'a_x64.AppImage.tar.gz']) {
      assert.equal(limitFor(name), MAX_APPIMAGE_MB, name);
    }
  });

  test('files at their limit pass; one over it fails and is named with its size', () => {
    const dir = tmp();
    file(dir, 'a_x64.msi', 50);
    file(dir, 'a_x64.AppImage', 104);
    assert.deepEqual(
      sizesFor(dir).map((r) => [r.name, r.mb, r.limit]),
      [
        ['a_x64.AppImage', 104, MAX_APPIMAGE_MB],
        ['a_x64.msi', 50, MAX_MB],
      ],
    );
    file(dir, 'a_x64.flatpak', 50.5);
    assert.throws(() => sizesFor(dir), /too large: a_x64\.flatpak is 50\.5 MB \(limit 50 MB\)$/);
    assert.throws(() => sizesFor(tmp()), /no files/);
  });

  test('the sizes command exits non-zero on a file over its limit', () => {
    const dir = tmp();
    file(dir, 'a_x64.dmg', 1);
    assert.equal(spawnSync(process.execPath, [SCRIPT, 'sizes', '--dir', dir]).status, 0);
    file(dir, 'a_x64.AppImage', 151);
    const r = spawnSync(process.execPath, [SCRIPT, 'sizes', '--dir', dir], { encoding: 'utf8' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /a_x64\.AppImage is 201\.0 MB/);
  });
});

describe('the Flatpak', () => {
  const manifest = readFileSync(join(ROOT, 'packaging', 'flatpak', 'app.fontfu.desktop.yml'), 'utf8');
  const script = readFileSync(join(ROOT, 'scripts', 'release', 'flatpak.sh'), 'utf8');
  const conf = JSON.parse(readFileSync(join(ROOT, 'apps', 'desktop', 'src-tauri', 'tauri.conf.json'), 'utf8'));

  test('the manifest is named for the app identifier and carries it', () => {
    assert.match(manifest, new RegExp(String.raw`^id: ${conf.identifier.replaceAll('.', String.raw`\.`)}$`, 'm'));
    assert.match(script, new RegExp(String.raw`^id=${conf.identifier.replaceAll('.', String.raw`\.`)}$`, 'm'));
    assert.match(script, /packaging\/flatpak"\n/);
    assert.match(script, /app\.fontfu\.desktop\.yml/);
  });

  test('the .deb the manifest unpacks is a Tauri build of the locked sources', () => {
    const [step] = debSteps(CTX);
    assert.deepEqual(step.cmd.slice(step.cmd.indexOf('--bundles'), step.cmd.indexOf('--bundles') + 2), [
      '--bundles',
      'deb',
    ]);
    assert.equal(step.cmd.at(-1), '--locked');
    assert.deepEqual(step.env, reproEnv(CTX));
    // The .deb installs the metainfo the manifest moves into the Flatpak.
    assert.ok(conf.bundle.linux.deb.files[`/usr/share/metainfo/${conf.identifier}.metainfo.xml`]);
    assert.match(manifest, /^ {6}- type: file\n {8}path: font-fu\.deb$/m);
    assert.match(script, /cp "\$\{debs\[0\]\}" "\$dir\/font-fu\.deb"/);
  });

  test('the sandbox reaches the user\'s files, the socket folder and the tray, and nothing asks for the session bus', () => {
    const args = [...manifest.matchAll(/^ {2}- (--\S+)$/gm)].map((m) => m[1]);
    for (const arg of [
      '--filesystem=host',
      '--filesystem=xdg-run/fontfu:create',
      '--talk-name=org.kde.StatusNotifierWatcher',
      '--share=network',
    ]) {
      assert.ok(args.includes(arg), arg);
    }
    assert.ok(!args.includes('--socket=session-bus') && !args.includes('--socket=system-bus'), args.join(' '));
  });

  test('the script checks the bundle inside the sandbox', () => {
    assert.match(script, /flatpak run --command=fm "\$id" version/);
    assert.match(script, /ldd \/app\/bin\/fm-app/);
    assert.match(script, /^set -euo pipefail$/m);
  });

  test('the nightly and the release build it on Linux and check every size', () => {
    for (const [file, dir] of [
      ['nightly.yml', 'nightly-assets'],
      ['release.yml', 'release-assets'],
    ]) {
      const yml = workflow(file);
      const step = yml.slice(yml.indexOf('- name: Flatpak'), yml.indexOf('- name: No installer is over'));
      assert.match(step, /if: runner\.os == 'Linux'/, file);
      assert.match(step, /node scripts\/release\/build\.mjs deb\n/, file);
      assert.match(step, new RegExp(String.raw`scripts/release/flatpak\.sh "${dir}/font-fu_.*_linux_\$\{arch\}\.flatpak"`), file);
      assert.match(yml, new RegExp(String.raw`run: node scripts/release/build\.mjs sizes --dir ${dir}\n`), file);
    }
    assert.match(workflow('nightly.yml'), /- packaging\/flatpak\/\*\*/);
  });
});

describe('command line', () => {
  test('packages prints the Linux list CI installs', () => {
    const out = execFileSync(process.execPath, [SCRIPT, 'packages', '--os', 'linux'], { encoding: 'utf8' });
    assert.equal(out.trim(), SYSTEM.linux.packages.join(' '));
  });

  test('check-doc passes on this checkout', () => {
    const r = spawnSync(process.execPath, [SCRIPT, 'check-doc'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });

  test('an unknown command or OS exits non-zero', () => {
    assert.notEqual(spawnSync(process.execPath, [SCRIPT, 'nope']).status, 0);
    assert.notEqual(spawnSync(process.execPath, [SCRIPT, 'packages', '--os', 'beos']).status, 0);
  });
});

describe('workflows', () => {
  test('reproducible.yml checks the doc and builds every OS with the script, uncached', () => {
    const yml = workflow('reproducible.yml');
    assert.match(yml, /run: node scripts\/release\/build\.mjs check-doc/);
    const oses = [...yml.matchAll(/- name: (\w+)\n\s+os: \S+/g)].map((m) => m[1]);
    assert.deepEqual(oses, OSES);
    assert.match(yml, /run: node scripts\/release\/build\.mjs installer --os \$\{\{ matrix\.name \}\}/);
    assert.match(yml, /build\.mjs packages --os linux/);
    assert.doesNotMatch(yml, /rust-cache|cache: pnpm/);
  });

  test('reproducible.yml builds fm-cli twice from two folders and compares', () => {
    const yml = workflow('reproducible.yml');
    assert.match(yml, /node first\/scripts\/release\/build\.mjs cli/);
    assert.match(yml, /node second-checkout\/scripts\/release\/build\.mjs cli/);
    assert.match(yml, /node first\/scripts\/release\/build\.mjs same-hash --first "\$a" --second "\$b"/);
  });

  test('the compare step fails when a build fails (bash with pipefail, no output filter)', () => {
    const yml = workflow('reproducible.yml');
    const step = yml.slice(yml.indexOf('- name: Build fm-cli twice'));
    assert.match(step, /shell: bash\n/);
    assert.match(step, /set -euo pipefail/);
    assert.doesNotMatch(step, /\| *tail/);
  });

  test('nightly.yml builds with the script and publishes SHA256SUMS', () => {
    const yml = workflow('nightly.yml');
    assert.match(yml, /node scripts\/release\/build\.mjs installer --os \$\{\{ matrix\.name \}\}/);
    assert.match(yml, /node scripts\/release\/build\.mjs sums --dir nightly-assets/);
  });

  test('the nightly and the release attach the Adobe plugin files and put them in the installers', () => {
    // Each workflow uploads the three files under a name its release step downloads
    // (installer-* / release-*), so SHA256SUMS lists them; the installers get them first.
    for (const [file, artifact, pattern] of [
      ['nightly.yml', 'installer-adobe-plugins', 'installer-*'],
      ['release.yml', 'release-adobe-plugins', 'release-*'],
    ]) {
      const yml = workflow(file);
      assert.match(yml, /uses: \.\/\.github\/workflows\/adobe-plugins\.yml/, file);
      assert.match(yml, new RegExp(String.raw`artifact: ${artifact}\r?\n`), file);
      assert.ok(artifact.startsWith(pattern.slice(0, -1)), `${artifact} matches ${pattern}`);
      assert.match(yml, new RegExp(String.raw`pattern: ${pattern.replace('*', String.raw`\*`)}`), file);
      assert.match(yml, /needs: \[plan, adobe-plugins\]/, `${file}: the installers wait for the files`);
      assert.match(yml, new RegExp(String.raw`name: ${artifact}\r?\n\s+path: apps/desktop/src-tauri/plugins`), file);
      assert.match(yml, /build\.mjs installer --os \$\{\{ matrix\.name \}\}.*\$plugins/, file);
    }
    assert.match(workflow('release.yml'), /require-timestamp: true/);
    const pack = workflow('adobe-plugins.yml');
    assert.match(pack, /pack\.mjs check --dir adobe-plugins/);
    assert.match(pack, /runs-on: macos-latest/);
  });
});
