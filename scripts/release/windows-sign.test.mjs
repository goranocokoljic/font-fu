// node --test scripts/release/windows-sign.test.mjs — Windows code signing in the
// release workflow (E64.3, ADR 0035).

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ENVIRONMENT,
  SIGNING_INPUTS,
  TIMESTAMP_URL,
  checkResults,
  allFilesToVerify,
  filesToVerify,
  findSigntool,
  programsInside,
  unpackArgs,
  missingInputs,
  signArgs,
  signConfig,
  signerNote,
  thumbprintOf,
  verifyArgs,
} from './windows-sign.mjs';
import { installerSteps } from './build.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const SCRIPT = join(HERE, 'windows-sign.mjs');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
// A made-up thumbprint: the real one is never written in the repository.
const T = 'ABCDEF0123456789ABCDEF0123456789ABCDEF01';
const FULL = { CERTUM_THUMBPRINT: T, SIMPLYSIGN_LOGIN: 'owner@example.org', MAILBOX_TOKEN: 'github_pat_x' };

function tmp() {
  return mkdtempSync(join(tmpdir(), 'fm-windows-sign-'));
}

/** The text of one step of a workflow (from `- name: <name>` to the next step). */
function step(yml, name) {
  const start = yml.indexOf(`- name: ${name}`);
  assert.ok(start >= 0, `no step named "${name}"`);
  const next = yml.indexOf('\n      - ', start + 1);
  return yml.slice(start, next < 0 ? undefined : next);
}

describe('the inputs signing needs', () => {
  test('a full set passes', () => {
    assert.deepEqual(missingInputs(FULL), []);
  });

  test('each missing or empty input gives a line that names it and where to set it', () => {
    for (const { name, kind } of SIGNING_INPUTS) {
      for (const value of [undefined, '', '   ']) {
        const lines = missingInputs({ ...FULL, [name]: value });
        assert.equal(lines.length, 1, `${name}=${value}`);
        assert.match(lines[0], new RegExp(`^Set the ${kind} ${name} of the GitHub environment "${ENVIRONMENT}"`));
      }
    }
  });

  test('a thumbprint that is not 40 hex digits is refused, a lower-case one is accepted', () => {
    for (const bad of ['AB CD', `${T}0`, T.slice(1), `${T.slice(0, 39)}G`]) {
      assert.match(missingInputs({ ...FULL, CERTUM_THUMBPRINT: bad })[0], /^Fix the variable CERTUM_THUMBPRINT/);
      assert.throws(() => thumbprintOf({ CERTUM_THUMBPRINT: bad }), /CERTUM_THUMBPRINT/);
    }
    assert.equal(thumbprintOf({ CERTUM_THUMBPRINT: T.toLowerCase() }), T);
  });

  test('the check command fails with every missing input on its own line, before any build', () => {
    const env = { ...process.env, CERTUM_THUMBPRINT: '', SIMPLYSIGN_LOGIN: '', MAILBOX_TOKEN: '' };
    const r = spawnSync(process.execPath, [SCRIPT, 'check'], { encoding: 'utf8', env });
    assert.notEqual(r.status, 0);
    for (const { name } of SIGNING_INPUTS) assert.match(r.stderr, new RegExp(`\\n.*${name} of the GitHub`));
    const ok = spawnSync(process.execPath, [SCRIPT, 'check'], { encoding: 'utf8', env: { ...process.env, ...FULL } });
    assert.equal(ok.status, 0, ok.stderr);
  });
});

describe('signing', () => {
  test('signtool picks the certificate by thumbprint, SHA-256, with the Certum timestamp', () => {
    const a = signArgs('C:\\b\\fm-app.exe', T);
    assert.deepEqual(a, [
      'sign', '/sha1', T, '/fd', 'SHA256', '/tr', 'http://time.certum.pl', '/td', 'SHA256', '/d', 'Font Fu',
      'C:\\b\\fm-app.exe',
    ]);
    assert.equal(TIMESTAMP_URL, 'http://time.certum.pl');
    // Never by name: the certificate's name holds a 'ć' (criterion 3).
    assert.ok(!a.includes('/n'));
  });

  test('the check is signtool verify /pa /all', () => {
    assert.deepEqual(verifyArgs('x.msi'), ['verify', '/pa', '/all', 'x.msi']);
  });

  test("Tauri's signCommand calls this script's sign with the file, by an absolute path", () => {
    const { cmd, args } = signConfig().bundle.windows.signCommand;
    assert.equal(cmd, 'node');
    assert.equal(args.length, 3);
    assert.ok(isAbsolute(args[0]), args[0]);
    assert.ok(!args[0].includes('\\'), args[0]);
    assert.match(args[0], /scripts\/release\/windows-sign\.mjs$/);
    assert.deepEqual(args.slice(1), ['sign', '%1']);
  });

  test('config writes that Tauri config and prints its path', () => {
    const out = join(tmp(), 'sign.conf.json');
    const r = spawnSync(process.execPath, [SCRIPT, 'config', '--out', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), out.replace(/\\/g, '/'));
    assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), signConfig());
  });

  test('the Windows release build adds the sign config to tauri build; other systems refuse it', () => {
    const ctx = { root: '/r', cargoHome: '/c', epoch: '1' };
    const cmd = installerSteps('windows', ctx, { updater: true, signConfig: 'D:/t/sign.json' }).at(-1).cmd;
    assert.equal(cmd[0], 'pnpm');
    assert.ok(cmd.includes('tauri') && cmd.includes('build'));
    const configs = cmd.flatMap((a, i) => (a === '--config' ? [cmd[i + 1]] : []));
    assert.ok(configs.includes('D:/t/sign.json'), cmd.join(' '));
    assert.ok(cmd.indexOf('D:/t/sign.json') < cmd.indexOf('--'));
    assert.ok(!installerSteps('windows', ctx).at(-1).cmd.includes('D:/t/sign.json'));
    for (const os of ['macos', 'linux']) {
      assert.throws(() => installerSteps(os, ctx, { signConfig: 'x' }), /Windows build only/);
    }
  });

  test('findSigntool takes the newest SDK version', () => {
    const kits = tmp();
    for (const v of ['10.0.19041.0', '10.0.26100.0', '10.0.22621.0']) {
      mkdirSync(join(kits, v, 'x64'), { recursive: true });
      writeFileSync(join(kits, v, 'x64', 'signtool.exe'), '');
    }
    mkdirSync(join(kits, '10.0.99999.0', 'x64'), { recursive: true }); // no signtool in it
    assert.equal(findSigntool({}, kits), join(kits, '10.0.26100.0', 'x64', 'signtool.exe'));
    assert.throws(() => findSigntool({}, tmp()), /signtool\.exe was not found/);
  });
});

describe('the check of every signed file', () => {
  const good = (file) => ({ file, verified: true, status: 'Valid', thumbprint: T, timestamped: true, signer: 'Owner' });

  test('fm, the sidecar, the NSIS installer and the .msi are checked', () => {
    const root = tmp();
    const files = [
      'target/release/fm.exe',
      'apps/desktop/src-tauri/binaries/fm-mcp-stdio-x86_64-pc-windows-msvc.exe',
      'target/release/bundle/nsis/Font Fu_0.2.0_x64-setup.exe',
      'target/release/bundle/msi/Font Fu_0.2.0_x64_en-US.msi',
    ];
    for (const f of files) {
      mkdirSync(join(root, dirname(f)), { recursive: true });
      writeFileSync(join(root, f), '');
    }
    assert.deepEqual(filesToVerify(root), files.map((f) => join(root, f)));
  });

  // Tauri leaves target/release/fm-app.exe unsigned (it signs a copy per installer), so
  // the programs are checked as each installer carries them.
  test('the programs inside each installer are found and checked, wherever they lie', () => {
    const dir = tmp();
    mkdirSync(join(dir, 'PFiles', 'Font Fu'), { recursive: true });
    writeFileSync(join(dir, 'PFiles', 'Font Fu', 'fm-app.exe'), '');
    writeFileSync(join(dir, 'PFiles', 'Font Fu', 'fm-mcp-stdio.exe'), '');
    writeFileSync(join(dir, 'x.msi'), '');
    assert.deepEqual(programsInside(dir, 'x.msi'), [
      join(dir, 'PFiles', 'Font Fu', 'fm-app.exe'),
      join(dir, 'PFiles', 'Font Fu', 'fm-mcp-stdio.exe'),
    ]);
    const flat = tmp();
    writeFileSync(join(flat, 'fm-app.exe'), '');
    assert.throws(() => programsInside(flat, 'setup.exe'), /expected one fm-mcp-stdio\.exe in the unpacked setup\.exe, found 0/);
  });

  test('the verify step checks the programs inside both installers, as well as the files on disk', () => {
    const root = tmp();
    const onDisk = [
      'target/release/fm.exe',
      'apps/desktop/src-tauri/binaries/fm-mcp-stdio-x86_64-pc-windows-msvc.exe',
      'target/release/bundle/nsis/Font Fu_0.2.0_x64-setup.exe',
      'target/release/bundle/msi/Font Fu_0.2.0_x64_en-US.msi',
    ];
    for (const f of onDisk) {
      mkdirSync(join(root, dirname(f)), { recursive: true });
      writeFileSync(join(root, f), '');
    }
    const unpacked = [];
    const unpack = (installer) => {
      const dir = tmp();
      mkdirSync(join(dir, 'app'), { recursive: true });
      writeFileSync(join(dir, 'app', 'fm-app.exe'), '');
      writeFileSync(join(dir, 'app', 'fm-mcp-stdio.exe'), '');
      unpacked.push({ installer, dir });
      return dir;
    };
    const files = allFilesToVerify(root, unpack);
    assert.deepEqual(unpacked.map((u) => u.installer), [join(root, onDisk[2]), join(root, onDisk[3])]);
    const inside = unpacked.flatMap(({ dir }) => [join(dir, 'app', 'fm-app.exe'), join(dir, 'app', 'fm-mcp-stdio.exe')]);
    assert.deepEqual(files, [...onDisk.map((f) => join(root, f)), ...inside]);
    // An installer without the app inside fails the check, it is not skipped.
    assert.throws(() => allFilesToVerify(root, () => tmp()), /expected one fm-app\.exe in the unpacked/);
  });

  test('an .msi is unpacked by msiexec /a, the NSIS installer by 7-Zip', () => {
    assert.deepEqual(unpackArgs('a.msi', 'D'), ['msiexec', ['/a', 'a.msi', '/qn', 'TARGETDIR=D']]);
    assert.deepEqual(unpackArgs('a-setup.exe', 'D'), ['7z', ['x', '-oD', '-y', 'a-setup.exe']]);
  });

  test('a missing installer is an error, not a skipped check', () => {
    const root = tmp();
    mkdirSync(join(root, 'target/release/bundle/nsis'), { recursive: true });
    mkdirSync(join(root, 'apps/desktop/src-tauri/binaries'), { recursive: true });
    writeFileSync(join(root, 'apps/desktop/src-tauri/binaries/fm-mcp-stdio-x86_64-pc-windows-msvc.exe'), '');
    writeFileSync(join(root, 'target/release/bundle/nsis/a-setup.exe'), '');
    assert.throws(() => filesToVerify(root), /expected one \.msi/);
  });

  test('every file valid, by the thumbprint, with a timestamp: passes', () => {
    checkResults(['a.exe', 'b.msi'].map(good), T);
  });

  test('one unsigned file fails the release, and every bad file is named', () => {
    const rows = [
      good('ok.exe'),
      { ...good('unsigned.exe'), verified: false, status: 'NotSigned', thumbprint: '' },
      { ...good('other.exe'), thumbprint: '0'.repeat(40) },
      { ...good('late.msi'), timestamped: false },
      { ...good('broken.exe'), status: 'HashMismatch' },
    ];
    assert.throws(
      () => checkResults(rows, T),
      (e) =>
        /unsigned\.exe: signtool verify/.test(e.message) &&
        /other\.exe: signed by another certificate/.test(e.message) &&
        /late\.msi: the signature has no timestamp/.test(e.message) &&
        /broken\.exe: the signature is HashMismatch/.test(e.message) &&
        !/ok\.exe/.test(e.message),
    );
  });

  test('the release notes name the signer and how to check a file', () => {
    const note = signerNote('Jane Doe ć\n');
    assert.match(note, /signed by Jane Doe ć \(Certum/);
    assert.match(note, /Properties, Digital Signatures/);
    assert.throws(() => signerNote(''), /no signer name/);
  });

  test('notes appends the line to the release notes, keeping UTF-8', () => {
    const dir = tmp();
    writeFileSync(join(dir, 'signer.txt'), 'Jane Doe ć\n', 'utf8');
    writeFileSync(join(dir, 'notes.md'), '- Faster scans.', 'utf8');
    const r = spawnSync(process.execPath, [
      SCRIPT, 'notes', '--signer-file', join(dir, 'signer.txt'), '--file', join(dir, 'notes.md'),
    ], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const notes = readFileSync(join(dir, 'notes.md'), 'utf8');
    assert.match(notes, /^- Faster scans\.\n\n\*\*Windows:\*\* the installers .* signed by Jane Doe ć /);
  });
});

describe('the release workflow', () => {
  const yml = read('.github/workflows/release.yml');

  test('the installer jobs wait in the release environment and do not cancel each other', () => {
    const installer = yml.slice(yml.indexOf('\n  installer:'), yml.indexOf('\n  sketch-plugin:'));
    assert.match(installer, /\n {4}environment: release\n/);
    assert.match(installer, /\n {6}fail-fast: false\n/);
    // The draft stays a draft: the release and publish jobs need every installer job.
    // Other jobs may join these lists (E64.5 added the demo); installer must stay in both.
    const needs = (job) => {
      const m = new RegExp(`\\n {2}${job}:\\n(?: {4}[^\\n]*\\n)*? {4}needs: \\[([^\\]]*)\\]`).exec(yml);
      assert.ok(m, `${job} has a needs list`);
      return m[1].split(',').map((n) => n.trim());
    };
    assert.ok(needs('release').includes('installer'), `release needs ${needs('release')}`);
    assert.ok(needs('publish').includes('installer'), `publish needs ${needs('publish')}`);
    assert.ok(needs('publish').includes('release'), `publish needs ${needs('publish')}`);
  });

  test('the order: check the inputs, log in with the code, build with the sign config, sign fm, verify, log out', () => {
    const order = [
      'Windows signing — the variables are set',
      'Install SimplySign Desktop',
      'Open the SimplySign login window',
      'Waiting for your SimplySign code',
      'Tauri config that signs inside the build',
      'Release build with signed updater artifacts',
      'Sign fm.exe',
      'Check every Windows signature as Windows does',
      'Log out of SimplySign and empty the mailbox',
      'Gather the installers and updater artifacts under their release names',
    ];
    const at = order.map((name) => yml.indexOf(`- name: ${name}`));
    for (let i = 0; i < order.length; i++) assert.ok(at[i] > 0, order[i]);
    for (let i = 1; i < order.length; i++) assert.ok(at[i - 1] < at[i], `${order[i - 1]} before ${order[i]}`);
    // The check runs before the toolchain and the build.
    assert.ok(at[0] < yml.indexOf('- name: Rust toolchain'));
    assert.match(step(yml, 'Windows signing — the variables are set'), /windows-sign\.mjs check/);
    assert.match(step(yml, 'Waiting for your SimplySign code'), /simplysign-ci\.ps1 -WaitAndLogin/);
    assert.match(step(yml, 'Release build with signed updater artifacts'), /--sign-config \$\{\{ steps\.signconfig\.outputs\.file \}\}/);
    assert.match(step(yml, 'Sign fm.exe'), /windows-sign\.mjs sign target\/release\/fm\.exe/);
    assert.match(step(yml, 'Check every Windows signature as Windows does'), /windows-sign\.mjs verify --signer-out signing\/windows\.txt/);
    assert.match(step(yml, 'Log out of SimplySign and empty the mailbox'), /if: always\(\) && runner\.os == 'Windows'/);
  });

  test('every Windows signing step runs on Windows only', () => {
    for (const name of [
      'Windows signing — the variables are set',
      'Install SimplySign Desktop',
      'Open the SimplySign login window',
      'Waiting for your SimplySign code',
      'Tauri config that signs inside the build',
      'Sign fm.exe',
      'Check every Windows signature as Windows does',
    ]) {
      assert.match(step(yml, name), /\n {8}if: runner\.os == 'Windows'\n/, name);
    }
  });

  test('the only Certum secrets are the login and the mailbox token, read by the steps that need them', () => {
    const secrets = new Set([...yml.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]));
    const certum = [...secrets].filter((s) => /CERTUM|SIMPLYSIGN|MAILBOX|SIGN_?CODE|TOTP|SEED/.test(s));
    // CERTUM_THUMBPRINT is not secret: it is read as a variable, the secret is a fallback.
    assert.deepEqual(certum.sort(), ['CERTUM_THUMBPRINT', 'MAILBOX_TOKEN', 'SIMPLYSIGN_LOGIN']);
    const readers = (s) =>
      [...yml.matchAll(/\n {6}- (?:name: ([^\n]+)|uses: [^\n]+)[\s\S]*?(?=\n {6}- |\n {2}\w|$)/g)]
        .filter((m) => m[0].includes(`secrets.${s}`))
        .map((m) => m[1]);
    assert.deepEqual(readers('SIMPLYSIGN_LOGIN'), ['Windows signing — the variables are set', 'Waiting for your SimplySign code']);
    assert.deepEqual(readers('MAILBOX_TOKEN'), [
      'Windows signing — the variables are set',
      'Waiting for your SimplySign code',
      'Log out of SimplySign and empty the mailbox',
    ]);
    for (const m of yml.matchAll(/CERTUM_THUMBPRINT: \$\{\{([^}]*)\}\}/g)) {
      assert.match(m[1], /vars\.CERTUM_THUMBPRINT \|\| secrets\.CERTUM_THUMBPRINT/);
    }
  });

  test('the release notes name the signer of the Windows files', () => {
    assert.match(step(yml, 'Release notes name the signer of the Windows files'), /windows-sign\.mjs notes --signer-file signing\/windows\.txt --file release-notes\.md/);
    assert.ok(yml.indexOf('update-manifest.mjs manifest') < yml.indexOf('windows-sign.mjs notes'));
    assert.ok(yml.indexOf('windows-sign.mjs notes') < yml.indexOf('gh release create'));
  });

  test('give-code.ps1 follows the job and the step the workflow names', () => {
    const helper = read('scripts/release/give-code.ps1');
    assert.match(yml, /name: installer-\$\{\{ matrix\.name \}\}/);
    assert.match(helper, /\$JobName = 'installer-windows'/);
    assert.match(helper, /\$WaitStep = 'Waiting for your SimplySign code'/);
    assert.match(helper, new RegExp(`\\$Environment = '${ENVIRONMENT}'`));
    assert.match(helper, /\$Workflow = 'release\.yml'/);
  });

  test('the login script reads the names the workflow sets, in the release environment', () => {
    const ps = read('scripts/release/simplysign-ci.ps1');
    for (const name of ['SIMPLYSIGN_LOGIN', 'CERTUM_THUMBPRINT', 'MAILBOX_TOKEN']) assert.match(ps, new RegExp(`\\$env:${name}\\b`));
    assert.match(ps, /else \{ "release" \}/);
    assert.match(ps, /SIMPLYSIGN_CODE_\$\(\$env:GITHUB_RUN_ID\)_\$\(\$env:GITHUB_RUN_ATTEMPT\)/);
    // The copy keeps its source, its pinned commit and its licence.
    assert.match(ps, /kkolodziejczak\/gh-release-signing/);
    assert.match(ps, /6875951716b5b61c365b74ca14560e1bb5a7f203/);
    assert.match(ps, /MIT License/);
    assert.match(ps, /Permission is hereby granted, free of charge/);
    // The MSI is pinned and checked.
    assert.match(ps, /\$MsiVersion = "9\.4\.5\.95"/);
    assert.match(ps, /\$MsiSha256 = "[0-9A-F]{64}"/);
  });
});

describe('nothing of the certificate is in the repository', () => {
  const files = [
    '.github/workflows/release.yml',
    '.github/workflows/nightly.yml',
    'scripts/release/windows-sign.mjs',
    'scripts/release/simplysign-ci.ps1',
    'scripts/release/give-code.ps1',
    'docs/building.md',
    ...readdirSync(join(ROOT, 'docs/adr')).filter((f) => /windows-code-signing/.test(f)).map((f) => `docs/adr/${f}`),
  ];

  test('no 40-digit thumbprint and no signtool /n in the signing files', () => {
    for (const f of files) {
      const text = read(f);
      assert.ok(!/(?<![0-9A-Fa-f])[0-9A-Fa-f]{40}(?![0-9A-Fa-f])/.test(text.replace(/6875951716b5b61c365b74ca14560e1bb5a7f203/g, '')), `${f} holds a thumbprint`);
      assert.ok(!/signtool(\.exe)?[^\n]*\s\/n\s/i.test(text), `${f} picks a certificate by name`);
    }
  });

  test('the ADR exists', () => {
    assert.ok(files.some((f) => f.startsWith('docs/adr/')), 'docs/adr/*-windows-code-signing.md');
  });
});

describe('nightly builds and the docs', () => {
  test('nightly.yml stays unsigned and says so', () => {
    const nightly = read('.github/workflows/nightly.yml');
    assert.ok(!/signCommand|sign-config|windows-sign|simplysign|CERTUM|SIMPLYSIGN|MAILBOX|environment:/i.test(nightly));
    assert.match(nightly, /unsigned/i);
    assert.match(nightly, /E64\.3/);
  });

  test('docs/building.md has "Signed releases" and no longer promises E18.1', () => {
    const doc = read('docs/building.md');
    assert.match(doc, /^## Signed releases$/m);
    const section = doc.slice(doc.indexOf('## Signed releases'));
    const body = section.slice(0, section.indexOf('\n## ', 3) < 0 ? undefined : section.indexOf('\n## ', 3));
    for (const words of [/CERTUM_THUMBPRINT/, /Digital Signatures/, /renew/i, /phone/i, /fm-app\.exe/, /\.msi/]) {
      assert.match(body, words);
    }
    assert.ok(!/Signing comes with\s+E18\.1/.test(doc));
    assert.match(doc, /Signing comes with\s+(epic\s+)?E64/);
  });
});
