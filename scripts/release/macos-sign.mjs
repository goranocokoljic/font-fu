#!/usr/bin/env node
// macOS signing and notarisation in the release workflow (E64.4), switched on by the
// Apple secrets. Signing happens inside the build: Tauri signs the app with the hardened
// runtime, notarises and staples it, and only then makes the updater artifact
// (.app.tar.gz) and its .sig from it, as on Windows (E64.3). This script prepares the
// keychain for that, then signs, notarises and staples the .dmg (Tauri does not notarise
// the .dmg) and checks the result the way a Mac does.
//
// Without the secrets the build is as before, unsigned, and the release notes say so:
// nothing fails because of Apple.
//
//   node scripts/release/macos-sign.mjs status
//       prints `signed=true|false` (for $GITHUB_OUTPUT); warns when only some secrets exist
//   node scripts/release/macos-sign.mjs keychain --keychain <path>
//       imports APPLE_CERTIFICATE into a new keychain; prints `identity=<signing identity>`
//   node scripts/release/macos-sign.mjs dmg [--bundle target/release/bundle]
//       signs the .dmg, notarises it (notarytool, waits) and staples the ticket
//   node scripts/release/macos-sign.mjs verify [--bundle target/release/bundle]
//       codesign (hardened runtime), spctl --assess and stapler validate on the app, the
//       .dmg and the app inside the updater artifact
//   node scripts/release/macos-sign.mjs notes --status <signed|unsigned> --file <notes.md>
//       appends the "not signed" note to the release notes when the build was not signed

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * The repository secrets that switch macOS signing on, and where each comes from
 * (docs/building.md, "Signing the macOS build"). All of them or none: a part is a
 * warning and an unsigned build.
 */
export const APPLE_SECRETS = [
  { name: 'APPLE_CERTIFICATE', what: 'the Developer ID Application certificate with its private key, as a base64 .p12' },
  { name: 'APPLE_CERTIFICATE_PASSWORD', what: 'the password of that .p12' },
  { name: 'APPLE_TEAM_ID', what: 'the ten-character Team ID of the Apple Developer account' },
  { name: 'APPLE_ID', what: 'the Apple Account e-mail that notarises (notarytool --apple-id)' },
  { name: 'APPLE_PASSWORD', what: 'an app-specific password of that Apple Account (notarytool --password)' },
];

/** The note the release gets when its macOS build is not signed. */
export const UNSIGNED_NOTE =
  '**macOS:** this build is not signed or notarised. macOS blocks it the first time: ' +
  'right-click (or Control-click) the app and choose Open, or run ' +
  '`xattr -cr "/Applications/Font Fu.app"` once.';

const set = (env, name) => typeof env[name] === 'string' && env[name].trim() !== '';

/**
 * Whether the Apple secrets in `env` switch signing on: `{ enabled, missing }`.
 * `missing` lists the secrets that are absent when at least one is there (a part).
 */
export function appleSigning(env) {
  const missing = APPLE_SECRETS.map((s) => s.name).filter((n) => !set(env, n));
  if (missing.length === 0) return { enabled: true, missing: [] };
  if (missing.length === APPLE_SECRETS.length) return { enabled: false, missing: [] };
  return { enabled: false, missing };
}

/**
 * `env` without the APPLE_* variables that are empty. A workflow passes a secret that
 * does not exist as an empty string; Tauri would take an empty APPLE_SIGNING_IDENTITY as
 * an identity and fail, so an unsigned build must not see them at all. build.mjs runs
 * every build step with this environment.
 */
export function withoutEmptyApple(env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith('APPLE_') && (v === undefined || String(v).trim() === '')) continue;
    out[k] = v;
  }
  return out;
}

/**
 * The Developer ID Application identity of `team` in the output of
 * `security find-identity -v -p codesigning`. Throws when there is none, or more than one.
 */
export function pickIdentity(findIdentityOutput, team) {
  const ids = [];
  for (const line of findIdentityOutput.split(/\r?\n/)) {
    const m = /^\s*\d+\)\s+[0-9A-F]{40}\s+"(Developer ID Application: .+ \(([A-Z0-9]{10})\))"\s*$/.exec(line);
    if (m && m[2] === team && !ids.includes(m[1])) ids.push(m[1]);
  }
  if (ids.length !== 1) {
    throw new Error(
      ids.length
        ? `more than one Developer ID Application identity for team ${team}: ${ids.join('; ')}`
        : `APPLE_CERTIFICATE holds no Developer ID Application identity for team ${team}`,
    );
  }
  return ids[0];
}

/**
 * The commands that make `keychain` (a new, unlocked keychain with the certificate) the
 * one codesign searches, as argv lists. `p12` is the certificate file, `kcPass` a random
 * password for the keychain.
 */
export function keychainSteps({ keychain, kcPass, p12, p12Pass }) {
  return [
    ['security', 'create-keychain', '-p', kcPass, keychain],
    ['security', 'set-keychain-settings', '-lut', '21600', keychain],
    ['security', 'unlock-keychain', '-p', kcPass, keychain],
    ['security', 'import', p12, '-k', keychain, '-P', p12Pass, '-T', '/usr/bin/codesign', '-T', '/usr/bin/security'],
    ['security', 'set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', kcPass, keychain],
    ['security', 'list-keychains', '-d', 'user', '-s', keychain, 'login.keychain-db'],
  ];
}

/** The commands that sign, notarise and staple the .dmg, as argv lists. */
export function dmgSteps(dmg, { identity, appleId, password, team }) {
  return [
    ['codesign', '--force', '--timestamp', '--sign', identity, dmg],
    [
      'xcrun', 'notarytool', 'submit', dmg,
      '--apple-id', appleId, '--password', password, '--team-id', team, '--wait',
    ],
    ['xcrun', 'stapler', 'staple', dmg],
  ];
}

/**
 * The checks of a signed build, as argv lists: the app and the app from the updater
 * artifact (`updaterApp`, extracted) are signed with the hardened runtime, accepted by
 * Gatekeeper and carry a stapled ticket; so is the .dmg.
 */
export function verifySteps({ app, dmg, updaterApp }) {
  const appChecks = (a) => [
    ['codesign', '--verify', '--deep', '--strict', '--verbose=2', a],
    ['spctl', '--assess', '--type', 'execute', '--verbose', a],
    ['xcrun', 'stapler', 'validate', a],
  ];
  return [
    ...appChecks(app),
    ...appChecks(updaterApp),
    ['codesign', '--verify', '--strict', '--verbose=2', dmg],
    ['spctl', '--assess', '--type', 'open', '--context', 'context:primary-signature', '--verbose', dmg],
    ['xcrun', 'stapler', 'validate', dmg],
  ];
}

/** True when `codesign -d --verbose` output shows the hardened runtime flag. */
export function hasHardenedRuntime(codesignDisplay) {
  return /flags=0x[0-9a-f]+\([^)]*\bruntime\b[^)]*\)/.test(codesignDisplay);
}

/** The release notes with the unsigned note added when `status` is not `signed`. */
export function notesFor(notes, status) {
  if (status === 'signed') return notes;
  if (status !== 'unsigned') throw new Error(`unknown signing status: ${status} (signed or unsigned)`);
  const body = notes.replace(/\s+$/, '');
  return `${body ? `${body}\n\n` : ''}${UNSIGNED_NOTE}\n`;
}

/** The one file in `dir` whose name ends with `ext`. */
export function onlyFile(dir, ext) {
  const names = readdirSync(dir).filter((n) => n.endsWith(ext));
  if (names.length !== 1) throw new Error(`expected one *${ext} in ${dir}, found ${names.length}`);
  return join(dir, names[0]);
}

/** Runs one argv; `secret` values are masked in the echo. Throws on a non-zero exit. */
function run(argv, { secrets = [], capture = false } = {}) {
  const shown = argv.map((a) => (secrets.includes(a) ? '***' : a));
  console.error(`$ ${shown.join(' ')}`);
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
  if (r.status !== 0) {
    if (capture) process.stderr.write(`${r.stdout ?? ''}${r.stderr ?? ''}`);
    throw new Error(`${argv[0]} exited with ${r.status ?? r.signal}`);
  }
  return capture ? `${r.stdout}${r.stderr}` : '';
}

function needEnv(...names) {
  const missing = names.filter((n) => !set(process.env, n));
  if (missing.length) throw new Error(`missing: ${missing.join(', ')}`);
  return names.map((n) => process.env[n]);
}

/** `--name value` pairs; a `--flag` followed by another option or nothing is `true`. */
function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument: ${argv[i]}`);
    const next = argv[i + 1];
    out[argv[i].slice(2)] = next === undefined || next.startsWith('--') ? true : argv[++i];
  }
  return out;
}

function main([cmd, ...rest]) {
  const a = args(rest);
  const bundle = a.bundle ?? join(ROOT, 'target', 'release', 'bundle');
  if (cmd === 'status') {
    const { enabled, missing } = appleSigning(process.env);
    if (missing.length) {
      console.error(
        `::warning::macOS signing is off: only some Apple secrets exist (missing ${missing.join(', ')}). The macOS build is not signed.`,
      );
    }
    console.log(`signed=${enabled}`);
  } else if (cmd === 'keychain') {
    if (!a.keychain) throw new Error('keychain needs --keychain <path>');
    const [cert, p12Pass, team] = needEnv('APPLE_CERTIFICATE', 'APPLE_CERTIFICATE_PASSWORD', 'APPLE_TEAM_ID');
    const dir = mkdtempSync(join(tmpdir(), 'fm-sign-'));
    const p12 = join(dir, 'certificate.p12');
    writeFileSync(p12, Buffer.from(cert.replace(/\s+/g, ''), 'base64'));
    const kcPass = randomBytes(24).toString('hex');
    for (const step of keychainSteps({ keychain: a.keychain, kcPass, p12, p12Pass })) {
      run(step, { secrets: [kcPass, p12Pass], capture: true });
    }
    const found = run(['security', 'find-identity', '-v', '-p', 'codesigning', a.keychain], { capture: true });
    console.log(`identity=${pickIdentity(found, team)}`);
  } else if (cmd === 'dmg') {
    const [identity, appleId, password, team] = needEnv(
      'APPLE_SIGNING_IDENTITY', 'APPLE_ID', 'APPLE_PASSWORD', 'APPLE_TEAM_ID',
    );
    const dmg = onlyFile(join(bundle, 'dmg'), '.dmg');
    for (const step of dmgSteps(dmg, { identity, appleId, password, team })) {
      run(step, { secrets: [password] });
    }
  } else if (cmd === 'verify') {
    const macos = join(bundle, 'macos');
    const app = onlyFile(macos, '.app');
    const dmg = onlyFile(join(bundle, 'dmg'), '.dmg');
    const out = mkdtempSync(join(tmpdir(), 'fm-updater-'));
    run(['tar', '-xzf', onlyFile(macos, '.app.tar.gz'), '-C', out]);
    const updaterApp = onlyFile(out, '.app');
    for (const a2 of [app, updaterApp]) {
      const shown = run(['codesign', '--display', '--verbose=2', a2], { capture: true });
      if (!hasHardenedRuntime(shown)) throw new Error(`${a2} is not signed with the hardened runtime`);
    }
    for (const step of verifySteps({ app, dmg, updaterApp })) run(step);
    console.log('macOS app, updater artifact and .dmg: signed, notarised, stapled');
  } else if (cmd === 'notes') {
    if (!a.status || !a.file) throw new Error('notes needs --status <signed|unsigned> --file <notes.md>');
    writeFileSync(a.file, notesFor(readFileSync(a.file, 'utf8'), a.status));
    if (a.status !== 'signed' && process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${UNSIGNED_NOTE}\n`);
    }
  } else {
    throw new Error('usage: macos-sign.mjs status|keychain|dmg|verify|notes [...]');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`macos-sign: ${e.message}`);
    process.exit(1);
  }
}
