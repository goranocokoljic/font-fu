#!/usr/bin/env node
// Packs Font Fu's Adobe plugins for users (E30.3, ADR 0018 "Distribution"):
//
//   font-fu-photoshop_<version>.ccx    plugins/adobe-uxp/dist/photoshop/ as a zip
//   font-fu-indesign_<version>.ccx     plugins/adobe-uxp/dist/indesign/ as a zip
//   font-fu-illustrator_<version>.zxp  plugins/adobe-cep-illustrator/dist/, signed by ZXPSignCmd
//
// A .ccx is the plugin folder zipped with manifest.json at its root (Adobe's
// "Package your plugin" page); the version in every manifest is the app's
// (the Cargo workspace version). The .zxp is signed and timestamped with
// Adobe's ZXPSignCmd and checked with its -verify. Zip files are written and
// read here with node:zlib: no package is added for it.
//
//   node scripts/plugins/pack.mjs pack --out <dir> [--zxpsigncmd <path> --cert <p12>] [--require-timestamp]
//        (the certificate's password comes from the ZXP_CERT_PASSWORD environment variable)
//   node scripts/plugins/pack.mjs check --dir <dir> [--unsigned]
//   node scripts/plugins/pack.mjs fetch-signer --os windows|macos --dest <dir>

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * The three plugins: the dist folder, the file name's host part, the id and the host
 * the manifest must carry. The UXP ids come from Adobe's Developer Distribution portal
 * and match `plugins/adobe-uxp/manifests.ts` and `fm_core::adobe_plugins::plugin_facts`.
 */
export const PLUGINS = [
  { slug: 'photoshop', kind: 'ccx', dist: 'plugins/adobe-uxp/dist/photoshop', id: '8d1a4073', host: 'PS' },
  { slug: 'indesign', kind: 'ccx', dist: 'plugins/adobe-uxp/dist/indesign', id: '50f93fdc', host: 'ID' },
  {
    slug: 'illustrator',
    kind: 'zxp',
    dist: 'plugins/adobe-cep-illustrator/dist',
    id: 'org.fontmanager.illustrator',
    host: 'ILST',
  },
];

/**
 * ZXPSignCmd from Adobe's CEP-Resources repository at one commit, with the SHA-256 of
 * each file: the tool carries no code signature of its own, so the hash is the check.
 * There is no Linux build.
 */
export const SIGNER_COMMIT = 'ab5e4e3e53a42fad08e1225a22a991bb1ffe73f6';
export const SIGNERS = {
  windows: {
    path: 'ZXPSignCMD/4.1.103/win64/ZXPSignCmd.exe',
    file: 'ZXPSignCmd.exe',
    sha256: 'dc2e711a46504830062ac1afede1f8ee08c1e21399b6c30d7d38cf907c35bcf5',
  },
  macos: {
    path: 'ZXPSignCMD/4.1.3/macOS/ZXPSignCmd',
    file: 'ZXPSignCmd',
    sha256: 'bc773fae0b97416fc7a462e7dadcc00270428a9913480c9b78b5606ff1cfb095',
  },
};

/** Timestamp servers, tried in order (RFC 3161). */
export const TSA = [
  'http://timestamp.digicert.com',
  'http://timestamp.sectigo.com',
  'http://time.certum.pl',
  'http://timestamp.globalsign.com/tsa/r6advanced1',
];

/** The app's version: `[workspace.package] version` of the root Cargo.toml. */
export function appVersion(root = ROOT) {
  const text = readFileSync(join(root, 'Cargo.toml'), 'utf8');
  const section = text.split(/^\[workspace\.package\]\s*$/m)[1] ?? '';
  const m = section.split(/^\[/m)[0].match(/^version\s*=\s*"([^"]+)"/m);
  if (!m) throw new Error('no [workspace.package] version in Cargo.toml');
  return m[1];
}

/** The file name of one plugin package. */
export function packageName(plugin, version) {
  return `font-fu-${plugin.slug}_${version}.${plugin.kind}`;
}

// --- zip ------------------------------------------------------------------

/** Every file under `dir`, as zip entry names with `/`, sorted, so a pack is repeatable. */
export function filesOf(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(dir, path).split(sep).join('/'));
    }
  };
  walk(dir);
  return out;
}

/**
 * A zip of `entries` (`{ name, data }`), deflated, with a fixed date so the same
 * input gives the same bytes.
 */
export function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const time = 0; // 00:00:00
  const date = (2020 - 1980) << 9 | 1 << 5 | 1; // 2020-01-01
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data);
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const method = stored ? 0 : 8;
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBytes, body);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + body.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

/** The files of a zip, by name (folders left out), from its central directory. */
export function unzip(buffer) {
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a zip file: no end of central directory');
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) throw new Error('broken central directory');
    const method = buffer.readUInt16LE(at + 10);
    const size = buffer.readUInt32LE(at + 20);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    const localAt = buffer.readUInt32LE(at + 42);
    const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith('/')) continue;
    const dataAt =
      localAt + 30 + buffer.readUInt16LE(localAt + 26) + buffer.readUInt16LE(localAt + 28);
    const body = buffer.subarray(dataAt, dataAt + size);
    if (method === 0) files.set(name, Buffer.from(body));
    else if (method === 8) files.set(name, inflateRawSync(body));
    else throw new Error(`${name}: zip method ${method} is not read here`);
  }
  return files;
}

// --- staging: the dist folder with the app's version ------------------------

/** The UXP manifest with `version` set to the app's. */
export function stampUxpManifest(text, version) {
  const manifest = JSON.parse(text);
  manifest.version = version;
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

/** The CEP manifest with the bundle's and every extension's version set to the app's. */
export function stampCepManifest(text, version) {
  return text
    .replace(/ExtensionBundleVersion="[^"]*"/, `ExtensionBundleVersion="${version}"`)
    .replace(/(<Extension Id="[^"]*" Version=")[^"]*"/g, `$1${version}"`);
}

/** A copy of `plugin`'s dist folder under `into`, its manifest at the app's version. */
export function stage(plugin, version, into, root = ROOT) {
  const from = join(root, plugin.dist);
  if (!existsSync(from)) {
    throw new Error(`${plugin.dist} is not built; run pnpm --filter @fm/adobe-uxp build and @fm/adobe-cep-illustrator build`);
  }
  const to = join(into, plugin.slug);
  cpSync(from, to, { recursive: true, dereference: true });
  if (plugin.kind === 'ccx') {
    const path = join(to, 'manifest.json');
    writeFileSync(path, stampUxpManifest(readFileSync(path, 'utf8'), version));
  } else {
    const path = join(to, 'CSXS', 'manifest.xml');
    writeFileSync(path, stampCepManifest(readFileSync(path, 'utf8'), version));
  }
  return to;
}

// --- reading a package back ---------------------------------------------------

/** The value of `name="…"` in the first element that has it. */
function xmlAttribute(text, name) {
  return text.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
}

/**
 * What a package says about itself: `{ id, version, host, signed }` from its manifest
 * (`manifest.json` of a .ccx, `CSXS/manifest.xml` of a .zxp).
 */
export function inspect(file) {
  const files = unzip(readFileSync(file));
  if (file.endsWith('.ccx')) {
    const raw = files.get('manifest.json');
    if (!raw) throw new Error(`${file}: no manifest.json at the root`);
    const m = JSON.parse(raw.toString('utf8'));
    const host = Array.isArray(m.host) ? m.host.map((h) => h.app).join(',') : m.host?.app;
    return { id: m.id, version: m.version, host, signed: false };
  }
  const raw = files.get('CSXS/manifest.xml');
  if (!raw) throw new Error(`${file}: no CSXS/manifest.xml`);
  const text = raw.toString('utf8');
  return {
    id: xmlAttribute(text, 'ExtensionBundleId'),
    version: xmlAttribute(text, 'ExtensionBundleVersion'),
    host: xmlAttribute(text.slice(text.indexOf('<HostList')), 'Name'),
    signed: files.has('META-INF/signatures.xml'),
  };
}

/**
 * Checks the three packages in `dir` against `version`: each file is there, and its
 * manifest carries the plugin's id, the version and the one host. Returns the problems.
 */
export function check(dir, version, { signed = true } = {}) {
  const problems = [];
  for (const plugin of PLUGINS) {
    const name = packageName(plugin, version);
    const file = join(dir, name);
    if (!existsSync(file)) {
      problems.push(`${name}: missing`);
      continue;
    }
    let info;
    try {
      info = inspect(file);
    } catch (e) {
      problems.push(`${name}: ${e.message}`);
      continue;
    }
    if (info.id !== plugin.id) problems.push(`${name}: id ${info.id}, expected ${plugin.id}`);
    if (info.version !== version) problems.push(`${name}: version ${info.version}, expected ${version}`);
    if (info.host !== plugin.host) problems.push(`${name}: host ${info.host}, expected ${plugin.host}`);
    if (plugin.kind === 'zxp' && signed && !info.signed) problems.push(`${name}: not signed`);
  }
  return problems;
}

// --- packing ------------------------------------------------------------------

/** Writes the staged folder as a zip; a .ccx must have its manifest.json at the root. */
export function packFolder(staged, file) {
  const entries = filesOf(staged).map((name) => ({ name, data: readFileSync(join(staged, name)) }));
  if (file.endsWith('.ccx') && !entries.some((e) => e.name === 'manifest.json')) {
    throw new Error(`${staged}: no manifest.json`);
  }
  writeFileSync(file, zip(entries));
}

/**
 * Signs `staged` into `file` with ZXPSignCmd: with a timestamp from the first server
 * that answers; without one only when `requireTimestamp` is off (a warning says so).
 * Then `-verify`. Returns `{ timestamped }`.
 */
export function signZxp(staged, file, { signer, cert, password, requireTimestamp = false, run = runTool }) {
  if (!password) throw new Error('ZXP_CERT_PASSWORD is not set');
  let timestamped = false;
  const tried = [];
  for (const tsa of TSA) {
    rmSync(file, { force: true });
    const result = run(signer, ['-sign', staged, file, cert, password, '-tsa', tsa]);
    if (result.ok && existsSync(file)) {
      timestamped = true;
      break;
    }
    tried.push(`${tsa}: ${result.text.trim().split('\n').at(-1) ?? ''}`);
  }
  if (!timestamped) {
    if (requireTimestamp) throw new Error(`no timestamp server signed the extension:\n${tried.join('\n')}`);
    console.log(`::warning::the Illustrator extension is signed without a timestamp:\n${tried.join('\n')}`);
    rmSync(file, { force: true });
    const result = run(signer, ['-sign', staged, file, cert, password]);
    if (!result.ok || !existsSync(file)) throw new Error(`ZXPSignCmd could not sign: ${result.text}`);
  }
  const verify = run(signer, ['-verify', file]);
  if (!verify.ok || !/verified successfully/i.test(verify.text)) {
    throw new Error(`ZXPSignCmd -verify refused ${file}: ${verify.text}`);
  }
  return { timestamped };
}

/** Runs a program; never throws for an exit status. */
function runTool(program, args) {
  try {
    const text = execFileSync(program, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, text };
  } catch (e) {
    return { ok: false, text: `${e.stdout ?? ''}${e.stderr ?? ''}${e.message}` };
  }
}

/**
 * Packs the three plugins into `out`. `sign(staged, file)` makes the .zxp; without it
 * (a test, a build without the certificate) the .zxp is the zipped folder, unsigned.
 */
export function pack({ out, version = appVersion(), root = ROOT, sign }) {
  mkdirSync(out, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), 'fm-pack-'));
  const written = [];
  try {
    for (const plugin of PLUGINS) {
      const staged = stage(plugin, version, work, root);
      const file = join(out, packageName(plugin, version));
      if (plugin.kind === 'ccx' || !sign) packFolder(staged, file);
      else sign(staged, file);
      written.push(file);
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return written;
}

/** Downloads ZXPSignCmd for `os` into `dest` and checks its SHA-256. */
export async function fetchSigner(os, dest, { fetchImpl = fetch } = {}) {
  const signer = SIGNERS[os];
  if (!signer) throw new Error(`no ZXPSignCmd for ${os} (Windows and macOS only)`);
  const url = `https://raw.githubusercontent.com/Adobe-CEP/CEP-Resources/${SIGNER_COMMIT}/${signer.path}`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== signer.sha256) throw new Error(`${url}: SHA-256 ${sha}, expected ${signer.sha256}`);
  mkdirSync(dest, { recursive: true });
  const path = join(dest, signer.file);
  writeFileSync(path, bytes);
  chmodSync(path, 0o755);
  return path;
}

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument: ${argv[i]}`);
    const next = argv[i + 1];
    out[argv[i].slice(2)] = next === undefined || next.startsWith('--') ? true : argv[++i];
  }
  return out;
}

async function main([cmd, ...rest]) {
  const a = args(rest);
  if (cmd === 'pack') {
    if (!a.out) throw new Error('pack needs --out <dir>');
    const signing = a.zxpsigncmd && a.cert;
    const sign = signing
      ? (staged, file) => {
          const { timestamped } = signZxp(staged, file, {
            signer: a.zxpsigncmd,
            cert: a.cert,
            password: process.env.ZXP_CERT_PASSWORD,
            requireTimestamp: a['require-timestamp'] === true,
          });
          console.log(`signed ${file}${timestamped ? ' with a timestamp' : ' WITHOUT a timestamp'}`);
        }
      : undefined;
    if (!signing) console.log('no --zxpsigncmd/--cert: the .zxp is not signed');
    for (const file of pack({ out: a.out, sign })) console.log(file);
  } else if (cmd === 'check') {
    if (!a.dir) throw new Error('check needs --dir <dir>');
    const version = a.version ?? appVersion();
    const problems = check(a.dir, version, { signed: a.unsigned !== true });
    if (problems.length) throw new Error(problems.join('\n'));
    console.log(`the three plugin packages in ${a.dir} carry their ids, version ${version} and their hosts`);
  } else if (cmd === 'fetch-signer') {
    if (!a.os || !a.dest) throw new Error('fetch-signer needs --os windows|macos --dest <dir>');
    console.log(await fetchSigner(a.os, a.dest));
  } else {
    throw new Error('usage: pack.mjs pack|check|fetch-signer [...]');
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`pack: ${e.message}`);
    process.exit(1);
  });
}
