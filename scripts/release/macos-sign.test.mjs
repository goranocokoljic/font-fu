// node --test scripts/release/macos-sign.test.mjs — macOS signing and notarisation,
// switched on by the Apple secrets (E64.4): all secrets sign, none builds as before, a
// part warns and builds unsigned; the release notes name an unsigned build; the workflow
// signs inside the build and checks the app, the updater artifact and the .dmg.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  APPLE_SECRETS,
  UNSIGNED_NOTE,
  appleSigning,
  dmgSteps,
  hasHardenedRuntime,
  keychainSteps,
  notesFor,
  pickIdentity,
  verifySteps,
  withoutEmptyApple,
} from './macos-sign.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const SCRIPT = join(HERE, 'macos-sign.mjs');
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');

const ALL = Object.fromEntries(APPLE_SECRETS.map((s) => [s.name, `value-of-${s.name}`]));

/** Runs the script with `env` as the only APPLE_* variables. */
function cli(args, env = {}) {
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('APPLE_')));
  delete base.GITHUB_STEP_SUMMARY;
  return spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...base, ...env }, encoding: 'utf8' });
}

describe('the Apple secrets switch signing on', () => {
  test('all five secrets: on', () => {
    assert.deepEqual(appleSigning(ALL), { enabled: true, missing: [] });
  });

  test('none (a workflow passes an absent secret as ""): off, no warning', () => {
    const empty = Object.fromEntries(APPLE_SECRETS.map((s) => [s.name, '']));
    assert.deepEqual(appleSigning(empty), { enabled: false, missing: [] });
    assert.deepEqual(appleSigning({}), { enabled: false, missing: [] });
  });

  test('a part: off, and the missing ones are named', () => {
    const part = { ...ALL, APPLE_PASSWORD: '', APPLE_ID: '   ' };
    assert.deepEqual(appleSigning(part), { enabled: false, missing: ['APPLE_ID', 'APPLE_PASSWORD'] });
  });

  test('the secrets are the certificate, its password, the team and the notarisation login', () => {
    assert.deepEqual(
      APPLE_SECRETS.map((s) => s.name),
      ['APPLE_CERTIFICATE', 'APPLE_CERTIFICATE_PASSWORD', 'APPLE_TEAM_ID', 'APPLE_ID', 'APPLE_PASSWORD'],
    );
  });

  test('status prints signed=true with every secret and exits 0', () => {
    const r = cli(['status'], ALL);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'signed=true');
    assert.doesNotMatch(r.stderr, /warning/);
  });

  test('status prints signed=false without secrets and exits 0 (nothing fails because of Apple)', () => {
    const r = cli(['status']);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'signed=false');
    assert.doesNotMatch(r.stderr, /warning/);
  });

  test('status with a part warns, names the missing secret, and still exits 0', () => {
    const r = cli(['status'], { ...ALL, APPLE_TEAM_ID: '' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim(), 'signed=false');
    assert.match(r.stderr, /::warning::.*APPLE_TEAM_ID/);
  });
});

describe('an unsigned build does not see empty Apple variables', () => {
  test('empty APPLE_* variables are dropped, others are kept', () => {
    const env = { APPLE_SIGNING_IDENTITY: '', APPLE_ID: ' ', APPLE_TEAM_ID: 'ABCDE12345', PATH: '/bin', EMPTY: '' };
    assert.deepEqual(withoutEmptyApple(env), { APPLE_TEAM_ID: 'ABCDE12345', PATH: '/bin', EMPTY: '' });
  });

  test('build.mjs runs every build step with that environment', () => {
    const src = read('scripts', 'release', 'build.mjs');
    assert.match(src, /const env = withoutEmptyApple\(process\.env\);/);
  });
});

describe('the signing identity comes from the certificate', () => {
  const OUT = [
    '  1) 0123456789ABCDEF0123456789ABCDEF01234567 "Developer ID Application: Jane Doe (ABCDE12345)"',
    '  2) 89ABCDEF0123456789ABCDEF0123456789ABCDEF "Apple Development: Jane Doe (ZZZZZ99999)"',
    '     2 valid identities found',
  ].join('\n');

  test('the Developer ID Application identity of the team', () => {
    assert.equal(pickIdentity(OUT, 'ABCDE12345'), 'Developer ID Application: Jane Doe (ABCDE12345)');
  });

  test('a certificate of another team is an error, not a silent pick', () => {
    assert.throws(() => pickIdentity(OUT, 'QQQQQ11111'), /no Developer ID Application identity for team QQQQQ11111/);
  });

  test('two identities of the team are an error', () => {
    const two = `${OUT}\n  3) FEDCBA9876543210FEDCBA9876543210FEDCBA98 "Developer ID Application: Other (ABCDE12345)"`;
    assert.throws(() => pickIdentity(two, 'ABCDE12345'), /more than one/);
  });

  test('a name with a non-ASCII letter is kept whole', () => {
    const out = '  1) 0123456789ABCDEF0123456789ABCDEF01234567 "Developer ID Application: Goran Ćosić (ABCDE12345)"';
    assert.equal(pickIdentity(out, 'ABCDE12345'), 'Developer ID Application: Goran Ćosić (ABCDE12345)');
  });

  test('the keychain is new, unlocked, reachable for codesign and searched', () => {
    const steps = keychainSteps({ keychain: '/t/k.keychain-db', kcPass: 'kp', p12: '/t/c.p12', p12Pass: 'pp' });
    const verbs = steps.map((s) => s[1]);
    assert.deepEqual(verbs, [
      'create-keychain',
      'set-keychain-settings',
      'unlock-keychain',
      'import',
      'set-key-partition-list',
      'list-keychains',
    ]);
    assert.ok(steps[3].includes('/usr/bin/codesign'));
    assert.ok(steps[5].includes('/t/k.keychain-db'));
  });
});

describe('sign, notarise, staple, check', () => {
  test('the .dmg is signed with a timestamp, notarised (waiting) and stapled, in that order', () => {
    const steps = dmgSteps('/b/dmg/Font Fu_1.0.0_aarch64.dmg', {
      identity: 'Developer ID Application: X (ABCDE12345)',
      appleId: 'a@b.c',
      password: 'pw',
      team: 'ABCDE12345',
    });
    assert.deepEqual(steps[0].slice(0, 4), ['codesign', '--force', '--timestamp', '--sign']);
    assert.deepEqual(steps[1].slice(0, 3), ['xcrun', 'notarytool', 'submit']);
    assert.ok(steps[1].includes('--wait') && steps[1].includes('ABCDE12345'));
    assert.deepEqual(steps[2], ['xcrun', 'stapler', 'staple', '/b/dmg/Font Fu_1.0.0_aarch64.dmg']);
  });

  test('spctl --assess and stapler validate run on the app, the updater app and the .dmg', () => {
    const steps = verifySteps({ app: 'A.app', dmg: 'D.dmg', updaterApp: 'U.app' });
    for (const target of ['A.app', 'U.app', 'D.dmg']) {
      const on = steps.filter((s) => s.at(-1) === target);
      assert.ok(on.some((s) => s[0] === 'spctl' && s[1] === '--assess'), `spctl on ${target}`);
      assert.ok(on.some((s) => s.join(' ').startsWith('xcrun stapler validate')), `stapler on ${target}`);
      assert.ok(on.some((s) => s[0] === 'codesign' && s.includes('--strict')), `codesign on ${target}`);
    }
    assert.ok(steps.some((s) => s.includes('execute') && s.at(-1) === 'U.app'));
    assert.ok(steps.some((s) => s.includes('open') && s.at(-1) === 'D.dmg'));
  });

  test('the hardened runtime flag is read from codesign --display', () => {
    assert.ok(hasHardenedRuntime('CodeDirectory v=20500 size=1 flags=0x10000(runtime) hashes=1'));
    assert.ok(hasHardenedRuntime('flags=0x12000(library-validation,runtime)'));
    assert.ok(!hasHardenedRuntime('CodeDirectory v=20400 size=1 flags=0x2(adhoc) hashes=1'));
    assert.ok(!hasHardenedRuntime('flags=0x0(none)'));
  });
});

describe('the release notes say when the macOS build is not signed', () => {
  test('unsigned: the note is added after the tag message', () => {
    assert.equal(notesFor('Fixes.\n\n', 'unsigned'), `Fixes.\n\n${UNSIGNED_NOTE}\n`);
    assert.equal(notesFor('', 'unsigned'), `${UNSIGNED_NOTE}\n`);
    assert.match(UNSIGNED_NOTE, /macOS.*not signed/);
  });

  test('signed: the notes are unchanged', () => {
    assert.equal(notesFor('Fixes.\n', 'signed'), 'Fixes.\n');
  });

  test('an unknown status is an error (an empty status file never passes as signed)', () => {
    assert.throws(() => notesFor('x', ''), /unknown signing status/);
    assert.throws(() => notesFor('x', 'maybe'), /unknown signing status/);
  });

  test('the notes command rewrites the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'macos-sign-'));
    const file = join(dir, 'release-notes.md');
    writeFileSync(file, 'Release.\n');
    const r = cli(['notes', '--status', 'unsigned', '--file', file]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readFileSync(file, 'utf8'), `Release.\n\n${UNSIGNED_NOTE}\n`);
  });
});

describe('release.yml signs inside the build', () => {
  const wf = read('.github', 'workflows', 'release.yml');
  const at = (needle) => {
    const i = wf.indexOf(needle);
    assert.ok(i >= 0, `release.yml has: ${needle}`);
    return i;
  };

  test('the status step sees every Apple secret', () => {
    const step = wf.slice(at('id: apple'), at('id: keychain'));
    for (const { name } of APPLE_SECRETS) assert.match(step, new RegExp(`${name}: \\$\\{\\{ secrets\\.${name} \\}\\}`));
  });

  test('keychain, build, dmg, check, then the installers are gathered', () => {
    const order = [
      'macos-sign.mjs status',
      'macos-sign.mjs keychain',
      'build.mjs installer',
      'macos-sign.mjs dmg',
      'macos-sign.mjs verify',
      'update-manifest.mjs collect',
    ].map(at);
    assert.deepEqual([...order].sort((a, b) => a - b), order);
  });

  test('the keychain, dmg and check steps run only when signing is on', () => {
    assert.match(wf, /id: keychain\n\s+if: runner\.os == 'macOS' && steps\.apple\.outputs\.signed == 'true'/);
    const dmg = wf.slice(at('Sign, notarise and staple the .dmg'), at('macos-sign.mjs dmg'));
    assert.match(dmg, /if: steps\.keychain\.outputs\.identity != ''/);
    const check = wf.slice(at('Check the signatures as a Mac does'), at('macos-sign.mjs verify'));
    assert.match(check, /if: steps\.keychain\.outputs\.identity != ''/);
  });

  test('the build gets the identity and the notarisation login only when signing is on', () => {
    const build = wf.slice(at('Release build with signed updater artifacts'), at('build.mjs installer'));
    assert.match(build, /APPLE_SIGNING_IDENTITY: \$\{\{ steps\.keychain\.outputs\.identity \}\}/);
    for (const n of ['APPLE_ID', 'APPLE_PASSWORD', 'APPLE_TEAM_ID']) {
      assert.match(build, new RegExp(`${n}: \\$\\{\\{ steps\\.keychain\\.outputs\\.identity != '' && secrets\\.${n} \\|\\| '' \\}\\}`));
    }
    // Tauri would import APPLE_CERTIFICATE itself; the job's keychain does that.
    assert.doesNotMatch(build, /APPLE_CERTIFICATE/);
  });

  test('the job records "signed" only when the keychain gave an identity', () => {
    const step = wf.slice(at('Record whether the macOS build is signed'), at('Gather the installers'));
    assert.match(
      step,
      /if \[ -n "\$\{\{ steps\.keychain\.outputs\.identity \}\}" \]; then echo signed; else echo unsigned; fi > signing\/macos\.txt/,
    );
    assert.match(step, /path: signing\/macos\.txt/);
  });

  test('the notes step reads the recorded status, not a fixed one', () => {
    const release = wf.slice(at('\n  release:\n'));
    assert.match(release, /name: signing-macos\n\s+path: signing\n/);
    assert.match(
      release,
      /macos-sign\.mjs notes --status "\$\(cat signing\/macos\.txt\)" --file release-notes\.md/,
    );
  });

  test('the signing status is not a release file, and the notes get it before the upload', () => {
    // The release files are the artifacts named release-*; the status artifact is not one.
    const release = wf.slice(at('\n  release:\n'));
    assert.match(release, /pattern: release-\*/);
    const names = [...wf.matchAll(/^\s+name: (signing-\S+)$/gm)].map((m) => m[1]);
    // E64.3 adds the Windows signer's name the same way.
    assert.deepEqual([...new Set(names)].sort(), ['signing-macos', 'signing-windows']);
    for (const n of names) assert.doesNotMatch(n, /^release-/);
    const notes = at('macos-sign.mjs notes');
    assert.ok(at('update-manifest.mjs manifest') < notes, 'after latest.json');
    assert.ok(notes < at('gh release create'), 'before the release is made');
  });
});

describe('docs/building.md says which secrets are needed and where each comes from', () => {
  const doc = read('docs', 'building.md');
  test('every secret has a row with its source', () => {
    const section = doc.slice(doc.indexOf('## Signing the macOS build'));
    assert.ok(section.length > 30, 'the section exists');
    for (const { name } of APPLE_SECRETS) {
      assert.match(section, new RegExp(`\\| \`${name}\` \\|[^\\n]+\\|[^\\n]+\\|`), name);
    }
  });
});
