#!/usr/bin/env node
// Windows code signing in the release workflow (E64.3, ADR 0035). The certificate is
// the owner's Certum cloud certificate; SimplySign Desktop mounts it on the runner after
// the owner types a code from their phone (scripts/release/simplysign-ci.ps1 and
// give-code.ps1). Signing happens inside the build: Tauri calls `sign` below through
// `bundle.windows.signCommand` for fm-app.exe, the fm-mcp-stdio sidecar, the NSIS
// plugins and uninstaller, the NSIS installer and the .msi, and only then writes the
// updater artifact and its .sig from the signed installer.
//
// The certificate is picked by its SHA-1 thumbprint (`signtool /sha1`), from the
// variable CERTUM_THUMBPRINT of the `release` environment. Never by name: the name holds
// a 'ć' that a workflow file or a shell can mangle. No thumbprint and no name is written
// in this repository.
//
//   node scripts/release/windows-sign.mjs check
//       fails, naming each one, when a variable or secret signing needs is missing
//   node scripts/release/windows-sign.mjs config [--out target/windows-sign.conf.json]
//       writes the Tauri config with the signCommand; prints its path
//   node scripts/release/windows-sign.mjs sign <file>
//       signtool sign /sha1 $CERTUM_THUMBPRINT /fd SHA256 /tr http://time.certum.pl /td SHA256
//   node scripts/release/windows-sign.mjs verify [--signer-out <file>]
//       signtool verify /pa /all on every file that must be signed; checks the signer's
//       thumbprint and the timestamp; writes the signer's name to <file>
//   node scripts/release/windows-sign.mjs notes --signer-file <file> --file <notes.md>
//       appends the line that names the signer to the release notes

import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(import.meta.url);
const ROOT = join(dirname(SCRIPT), '..', '..');

/** The RFC 3161 timestamp server of Certum. */
export const TIMESTAMP_URL = 'http://time.certum.pl';

/** The name of the environment whose variables and secrets signing reads. */
export const ENVIRONMENT = 'release';

/**
 * What the Windows signing job needs, and where each one lives. The thumbprint is a
 * variable (it is not secret); the two secrets cannot sign by themselves (criterion 6).
 */
export const SIGNING_INPUTS = [
  {
    name: 'CERTUM_THUMBPRINT',
    kind: 'variable',
    what: "the SHA-1 thumbprint of the Certum code signing certificate (40 hex digits, no spaces; the certificate's Details tab, Thumbprint)",
  },
  { name: 'SIMPLYSIGN_LOGIN', kind: 'secret', what: 'the e-mail address the SimplySign app logs in with' },
  {
    name: 'MAILBOX_TOKEN',
    kind: 'secret',
    what: 'a fine-grained token with "Environments: read and write" on this repository only; it carries the phone code to the job',
  },
];

/** A thumbprint: 40 hex digits. */
const THUMBPRINT = /^[0-9A-Fa-f]{40}$/;

/**
 * The lines that say what to set, one per missing or malformed input of `env`; empty
 * when signing can start.
 */
export function missingInputs(env) {
  const lines = [];
  for (const { name, kind, what } of SIGNING_INPUTS) {
    const value = String(env[name] ?? '').trim();
    const where = `the ${kind} ${name} of the GitHub environment "${ENVIRONMENT}" (Settings → Environments → ${ENVIRONMENT})`;
    if (!value) lines.push(`Set ${where}: ${what}.`);
    else if (name === 'CERTUM_THUMBPRINT' && !THUMBPRINT.test(value)) {
      lines.push(`Fix ${where}: it must be 40 hex digits with no spaces.`);
    }
  }
  return lines;
}

/** The thumbprint in `env`, or a thrown error that says which variable to set. */
export function thumbprintOf(env) {
  const value = String(env.CERTUM_THUMBPRINT ?? '').trim();
  if (!THUMBPRINT.test(value)) {
    throw new Error(`set the variable CERTUM_THUMBPRINT of the "${ENVIRONMENT}" environment to the certificate's 40-digit thumbprint`);
  }
  return value.toUpperCase();
}

/**
 * The Tauri config that makes `tauri build` sign every file with this script. The script
 * path is absolute: Tauri runs the command from its own folder, and the NSIS uninstaller
 * is signed from inside makensis.
 */
export function signConfig(script = SCRIPT) {
  return {
    bundle: {
      windows: {
        // Forward slashes: Tauri hands the command to makensis for the uninstaller.
        signCommand: { cmd: 'node', args: [resolve(script).replace(/\\/g, '/'), 'sign', '%1'] },
      },
    },
  };
}

/** The signtool arguments that sign `file` with the certificate `thumbprint`. */
export function signArgs(file, thumbprint) {
  return [
    'sign',
    '/sha1', thumbprint,
    '/fd', 'SHA256',
    '/tr', TIMESTAMP_URL,
    '/td', 'SHA256',
    '/d', 'Font Fu',
    file,
  ];
}

/** The signtool arguments that check `file` the way Windows does. */
export function verifyArgs(file) {
  return ['verify', '/pa', '/all', file];
}

/**
 * The newest x64 signtool.exe of the Windows SDK under `kits` (…\Windows Kits\10\bin),
 * or the SIGNTOOL variable when it is set.
 */
export function findSigntool(env = process.env, kits = join(env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Windows Kits', '10', 'bin')) {
  if (env.SIGNTOOL && existsSync(env.SIGNTOOL)) return env.SIGNTOOL;
  const versions = existsSync(kits)
    ? readdirSync(kits)
        .filter((v) => /^\d+(\.\d+)+$/.test(v) && existsSync(join(kits, v, 'x64', 'signtool.exe')))
        .sort((a, b) => {
          const pa = a.split('.').map(Number);
          const pb = b.split('.').map(Number);
          for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
            if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
          }
          return 0;
        })
    : [];
  if (!versions.length) throw new Error(`signtool.exe was not found under ${kits} (the Windows SDK)`);
  return join(kits, versions.at(-1), 'x64', 'signtool.exe');
}

/**
 * The files the release must carry signed, as paths under `root`: fm.exe, the sidecar and
 * the two installers. fm.exe is not in an installer yet; the job signs it with the same
 * command after the build. fm-app.exe is not here: Tauri signs a copy per installer and
 * leaves target/release/fm-app.exe unsigned, so the check reads the programs inside each
 * installer instead (programsInside).
 */
export function filesToVerify(root = ROOT) {
  const one = (dir, test, what) => {
    const hits = existsSync(dir) ? readdirSync(dir).filter(test) : [];
    if (hits.length !== 1) throw new Error(`expected one ${what} in ${dir}, found ${hits.length}`);
    return join(dir, hits[0]);
  };
  const bundle = join(root, 'target', 'release', 'bundle');
  return [
    join(root, 'target', 'release', 'fm.exe'),
    one(join(root, 'apps', 'desktop', 'src-tauri', 'binaries'), (f) => /^fm-mcp-stdio-.+\.exe$/.test(f), 'fm-mcp-stdio sidecar'),
    one(join(bundle, 'nsis'), (f) => f.endsWith('-setup.exe'), 'NSIS installer'),
    one(join(bundle, 'msi'), (f) => f.endsWith('.msi'), '.msi'),
  ];
}

/** The programs an installer carries, as Windows installs them. */
export const INSTALLED_PROGRAMS = ['fm-app.exe', 'fm-mcp-stdio.exe'];

/**
 * The paths of INSTALLED_PROGRAMS in the unpacked installer `dir`, searched in every
 * folder. Throws when one is missing or found twice: an unchecked program is a failure.
 */
export function programsInside(dir, what) {
  const found = new Map(INSTALLED_PROGRAMS.map((n) => [n, []]));
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (found.has(name.toLowerCase())) found.get(name.toLowerCase()).push(p);
    }
  };
  walk(dir);
  return INSTALLED_PROGRAMS.map((n) => {
    const hits = found.get(n);
    if (hits.length !== 1) throw new Error(`expected one ${n} in the unpacked ${what}, found ${hits.length}`);
    return hits[0];
  });
}

/**
 * Every file the verify step checks: filesToVerify, then the programs inside each
 * installer. `unpack(installer)` returns the folder it unpacked the installer into.
 */
export function allFilesToVerify(root, unpack) {
  const files = filesToVerify(root);
  const installers = files.filter((f) => f.endsWith('-setup.exe') || f.endsWith('.msi'));
  return [...files, ...installers.flatMap((installer) => programsInside(unpack(installer), installer))];
}

/** The commands that unpack an installer into `dir`, as argv lists. */
export function unpackArgs(installer, dir) {
  return installer.endsWith('.msi')
    ? ['msiexec', ['/a', installer, '/qn', `TARGETDIR=${dir}`]]
    : ['7z', ['x', `-o${dir}`, '-y', installer]];
}

/**
 * Throws, naming every file, unless each `results` row (`{ file, verified, status,
 * thumbprint, timestamped }`) is a valid signature by `thumbprint` with a timestamp.
 */
export function checkResults(results, thumbprint) {
  const bad = [];
  for (const r of results) {
    if (!r.verified) bad.push(`${r.file}: signtool verify /pa /all failed`);
    else if (r.status !== 'Valid') bad.push(`${r.file}: the signature is ${r.status}`);
    else if (String(r.thumbprint).toUpperCase() !== thumbprint) bad.push(`${r.file}: signed by another certificate`);
    else if (!r.timestamped) bad.push(`${r.file}: the signature has no timestamp`);
  }
  if (bad.length) throw new Error(`not signed as a release must be: ${bad.join('; ')}`);
}

/** The line the release notes get: who signed the Windows files and how to check it. */
export function signerNote(signer) {
  const name = String(signer ?? '').trim();
  if (!name) throw new Error('no signer name: the verify step did not run or wrote nothing');
  return (
    `**Windows:** the installers and the programs in them are signed by ${name} ` +
    '(Certum code signing certificate). To check a file: right-click it, Properties, Digital Signatures.'
  );
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function sign(file) {
  const thumbprint = thumbprintOf(process.env);
  const signtool = findSigntool();
  // The timestamp server is a network call and fails at times; try it three times.
  for (let attempt = 1; ; attempt++) {
    const r = run(signtool, signArgs(file, thumbprint));
    if (r.status === 0) {
      console.log(`signed ${file}`);
      return;
    }
    if (attempt >= 3) throw new Error(`signtool sign failed on ${file}: ${r.out.trim()}`);
    console.error(`signtool sign failed on ${file} (attempt ${attempt}); trying again`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000);
  }
}

// What Windows says of one file's signature, as JSON (the signer's name holds a 'ć').
const DESCRIBE = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$s = Get-AuthenticodeSignature -LiteralPath $env:FM_SIGNED_FILE
[pscustomobject]@{
  status = "$($s.Status)"
  thumbprint = "$($s.SignerCertificate.Thumbprint)"
  signer = if ($s.SignerCertificate) { $s.SignerCertificate.GetNameInfo('SimpleName', $false) } else { '' }
  timestamped = [bool]$s.TimeStamperCertificate
} | ConvertTo-Json -Compress`;

function describe(file) {
  const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', DESCRIBE], {
    encoding: 'utf8',
    env: { ...process.env, FM_SIGNED_FILE: file },
  });
  if (r.status !== 0) throw new Error(`Get-AuthenticodeSignature failed on ${file}: ${r.stderr}`);
  return JSON.parse(r.stdout.trim());
}

/** The installer `file` unpacked into a new folder (msiexec /a, or 7-Zip for NSIS). */
function unpack(file) {
  const dir = mkdtempSync(join(process.env.RUNNER_TEMP ?? tmpdir(), 'fm-unpacked-'));
  const [cmd, argv] = unpackArgs(file, dir);
  const r = spawnSync(cmd, argv, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${cmd} could not unpack ${file}: ${r.error?.message ?? r.stderr ?? r.status}`);
  return dir;
}

function verifyAll(signerOut) {
  const thumbprint = thumbprintOf(process.env);
  const signtool = findSigntool();
  const results = allFilesToVerify(ROOT, unpack).map((file) => {
    const v = run(signtool, verifyArgs(file));
    console.log(`${v.status === 0 ? 'ok  ' : 'FAIL'} ${file}`);
    if (v.status !== 0) console.log(v.out.trim());
    return { file, verified: v.status === 0, ...describe(file) };
  });
  checkResults(results, thumbprint);
  const signer = results[0].signer;
  console.log(`every file is signed by ${signer}, with a timestamp`);
  if (signerOut) {
    mkdirSync(dirname(signerOut), { recursive: true });
    writeFileSync(signerOut, `${signer}\n`, 'utf8');
  }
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
  if (cmd === 'check') {
    const lines = missingInputs(process.env);
    if (lines.length) throw new Error(`Windows signing cannot start.\n${lines.join('\n')}`);
    console.log('the variables and secrets of Windows signing are set');
  } else if (cmd === 'config') {
    const out = resolve(args(rest).out ?? join(ROOT, 'target', 'windows-sign.conf.json'));
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(signConfig(), null, 2)}\n`);
    // Forward slashes: the path passes through bash and cmd on its way to Tauri.
    console.log(out.replace(/\\/g, '/'));
  } else if (cmd === 'sign') {
    if (rest.length !== 1) throw new Error('sign needs one file');
    sign(rest[0]);
  } else if (cmd === 'verify') {
    verifyAll(args(rest)['signer-out']);
  } else if (cmd === 'notes') {
    const a = args(rest);
    if (!a['signer-file'] || !a.file) throw new Error('notes needs --signer-file and --file');
    appendFileSync(a.file, `\n\n${signerNote(readFileSync(a['signer-file'], 'utf8'))}\n`, 'utf8');
    console.log(readFileSync(a.file, 'utf8'));
  } else {
    throw new Error('usage: windows-sign.mjs check|config|sign|verify|notes [...]');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(`windows-sign: ${e.message}`);
    process.exit(1);
  }
}
