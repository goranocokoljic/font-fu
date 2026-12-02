// The Adobe plugin packages (E30.3): each opened again and its manifest checked.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  PLUGINS,
  ROOT,
  SIGNERS,
  appVersion,
  check,
  fetchSigner,
  inspect,
  pack,
  packageName,
  signZxp,
  stampCepManifest,
  unzip,
  zip,
} from './pack.mjs';

const CEP_MANIFEST = readFileSync(join(ROOT, 'plugins/adobe-cep-illustrator/CSXS/manifest.xml'), 'utf8');

/** A repository root with the three dist folders as the builds write them. */
function fakeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'fm-pack-test-'));
  writeFileSync(join(root, 'Cargo.toml'), '[workspace]\n\n[workspace.package]\nversion = "0.7.2"\nedition = "2024"\n');
  for (const [folder, id, app] of [
    ['photoshop', '8d1a4073', 'PS'],
    ['indesign', '50f93fdc', 'ID'],
  ]) {
    const dir = join(root, 'plugins/adobe-uxp/dist', folder);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify({ manifestVersion: 5, id, name: `Font Fu for ${folder}`, version: '0.1.0', host: { app, minVersion: '1.0.0' } }),
    );
    writeFileSync(join(dir, 'index.html'), '<script src="index.js"></script>');
    writeFileSync(join(dir, 'index.js'), 'console.log("x");'.repeat(50));
  }
  const cep = join(root, 'plugins/adobe-cep-illustrator/dist');
  mkdirSync(join(cep, 'CSXS'), { recursive: true });
  mkdirSync(join(cep, 'jsx'), { recursive: true });
  writeFileSync(join(cep, 'CSXS/manifest.xml'), CEP_MANIFEST);
  writeFileSync(join(cep, 'index.html'), '<html></html>');
  writeFileSync(join(cep, 'jsx/host.jsx'), '// host');
  return root;
}

/** A signer that stands in for ZXPSignCmd: the zipped folder plus a signature file. */
function fakeSign(staged, file) {
  const entries = [
    ...['CSXS/manifest.xml', 'index.html', 'jsx/host.jsx'].map((name) => ({
      name,
      data: readFileSync(join(staged, name)),
    })),
    { name: 'META-INF/signatures.xml', data: Buffer.from('<signatures/>') },
  ];
  writeFileSync(file, zip(entries));
}

test('the version is the Cargo workspace version', () => {
  const root = fakeRoot();
  try {
    assert.equal(appVersion(root), '0.7.2');
    assert.match(appVersion(), /^\d+\.\d+\.\d+$/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the package names follow the release names', () => {
  assert.deepEqual(
    PLUGINS.map((p) => packageName(p, '1.2.3')),
    ['font-fu-photoshop_1.2.3.ccx', 'font-fu-indesign_1.2.3.ccx', 'font-fu-illustrator_1.2.3.zxp'],
  );
});

test('a zip round-trips through the reader, stored and deflated', () => {
  const big = Buffer.from('a'.repeat(5000));
  const files = unzip(zip([
    { name: 'manifest.json', data: Buffer.from('{}') },
    { name: 'dir/big.txt', data: big },
  ]));
  assert.deepEqual([...files.keys()], ['manifest.json', 'dir/big.txt']);
  assert.equal(files.get('dir/big.txt').toString(), big.toString());
  assert.throws(() => unzip(Buffer.from('not a zip at all, just text....')), /not a zip/);
});

test('each package opens with its id, the app version and its host', () => {
  const root = fakeRoot();
  const out = mkdtempSync(join(tmpdir(), 'fm-pack-out-'));
  try {
    const written = pack({ out, root, version: appVersion(root), sign: fakeSign });
    assert.equal(written.length, 3);
    assert.deepEqual(inspect(join(out, 'font-fu-photoshop_0.7.2.ccx')), {
      id: '8d1a4073',
      version: '0.7.2',
      host: 'PS',
      signed: false,
    });
    assert.deepEqual(inspect(join(out, 'font-fu-indesign_0.7.2.ccx')), {
      id: '50f93fdc',
      version: '0.7.2',
      host: 'ID',
      signed: false,
    });
    assert.deepEqual(inspect(join(out, 'font-fu-illustrator_0.7.2.zxp')), {
      id: 'org.fontmanager.illustrator',
      version: '0.7.2',
      host: 'ILST',
      signed: true,
    });
    // manifest.json sits at the root of a .ccx, as Adobe's packaging page wants.
    const ccx = unzip(readFileSync(join(out, 'font-fu-photoshop_0.7.2.ccx')));
    assert.deepEqual([...ccx.keys()].sort(), ['index.html', 'index.js', 'manifest.json']);
    assert.deepEqual(check(out, '0.7.2'), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('the check names a wrong id, a wrong version, an unsigned zxp and a missing file', () => {
  const root = fakeRoot();
  const out = mkdtempSync(join(tmpdir(), 'fm-pack-bad-'));
  try {
    pack({ out, root, version: '0.7.2' }); // no signer: the .zxp is unsigned
    assert.deepEqual(check(out, '0.7.2', { signed: false }), []);
    assert.deepEqual(check(out, '0.7.2'), ['font-fu-illustrator_0.7.2.zxp: not signed']);
    assert.deepEqual(check(out, '0.7.3', { signed: false }).length, 3, 'every file is missing for another version');
    const ps = join(out, 'font-fu-photoshop_0.7.2.ccx');
    writeFileSync(
      ps,
      zip([{ name: 'manifest.json', data: Buffer.from(JSON.stringify({ id: 'org.fontmanager.photoshop', version: '0.1.0', host: { app: 'PS' } })) }]),
    );
    assert.deepEqual(check(out, '0.7.2', { signed: false }), [
      'font-fu-photoshop_0.7.2.ccx: id org.fontmanager.photoshop, expected 8d1a4073',
      'font-fu-photoshop_0.7.2.ccx: version 0.1.0, expected 0.7.2',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('the CEP manifest takes the app version for the bundle and its extension', () => {
  const stamped = stampCepManifest(CEP_MANIFEST, '2.3.4');
  assert.match(stamped, /ExtensionBundleVersion="2\.3\.4"/);
  assert.match(stamped, /<Extension Id="org\.fontmanager\.illustrator\.watcher" Version="2\.3\.4"/);
  assert.match(stamped, /ExtensionBundleName="Font Fu for Illustrator"/);
});

test('signing tries the timestamp servers, then verifies', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fm-sign-'));
  const file = join(dir, 'x.zxp');
  const calls = [];
  const run = (program, args) => {
    calls.push(args);
    if (args[0] === '-verify') return { ok: true, text: 'Signature verified successfully' };
    if (args.includes('-tsa') && calls.length < 2) return { ok: false, text: 'could not be verified' };
    writeFileSync(file, 'zxp');
    return { ok: true, text: 'Signed successfully' };
  };
  try {
    const result = signZxp('staged', file, { signer: 'zxp', cert: 'c.p12', password: 'pw', run });
    assert.deepEqual(result, { timestamped: true });
    assert.equal(calls.length, 3, 'one refused server, one that signed, the verify');
    assert.equal(calls[1].at(-2), '-tsa');
    assert.deepEqual(calls[2], ['-verify', file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('without a timestamp server the release refuses and the nightly warns', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fm-sign-'));
  const file = join(dir, 'x.zxp');
  const run = (program, args) => {
    if (args[0] === '-verify') return { ok: true, text: 'Signature verified successfully' };
    if (args.includes('-tsa')) return { ok: false, text: 'segmentation violation' };
    writeFileSync(file, 'zxp');
    return { ok: true, text: 'Signed successfully' };
  };
  try {
    assert.throws(
      () => signZxp('s', file, { signer: 'z', cert: 'c', password: 'p', requireTimestamp: true, run }),
      /no timestamp server/,
    );
    assert.deepEqual(signZxp('s', file, { signer: 'z', cert: 'c', password: 'p', run }), { timestamped: false });
    const refused = (program, args) =>
      args[0] === '-verify' ? { ok: false, text: 'Failed to verify signature' } : run(program, args);
    assert.throws(() => signZxp('s', file, { signer: 'z', cert: 'c', password: 'p', run: refused }), /-verify refused/);
    assert.throws(() => signZxp('s', file, { signer: 'z', cert: 'c', run }), /ZXP_CERT_PASSWORD/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the signer download is refused when its hash is not the pinned one', async () => {
  const dest = mkdtempSync(join(tmpdir(), 'fm-signer-'));
  const fetchImpl = async () => ({ ok: true, arrayBuffer: async () => new TextEncoder().encode('evil').buffer });
  try {
    await assert.rejects(fetchSigner('macos', dest, { fetchImpl }), /SHA-256/);
    await assert.rejects(fetchSigner('linux', dest, { fetchImpl }), /Windows and macOS only/);
    assert.match(SIGNERS.windows.sha256, /^[0-9a-f]{64}$/);
  } finally {
    rmSync(dest, { recursive: true, force: true });
  }
});
