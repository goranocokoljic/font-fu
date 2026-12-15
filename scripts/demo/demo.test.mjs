// The demo build's scripts (E64.5): the font copy and its licence gate, the sfnt reader
// that proves the demo's claims, the size limits of the zip, the sub-path server.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { demoFontFiles, FIXTURES, licenseFileName, readManifest } from './demo-fonts.mjs';
import { FILE_MAX, ZIP_MAX, limitProblems } from './package.mjs';
import { fileFor } from './serve.mjs';
import { cmapCodePoints, fvarAxes } from './sfnt.mjs';

const UBUNTU = 'google-repo/ubuntu/Ubuntu-Regular.ttf';
const BEBAS = 'google-repo/bebasneue/BebasNeue-Regular.ttf';
const COMFORTAA = 'google-repo/comfortaa/Comfortaa[wght].ttf';
const ROBOTO_SLAB = 'google-static/robotoslab/RobotoSlab-ExtraBold.ttf';
const bytes = (file) => readFileSync(join(FIXTURES, file));
const sha = (b) => createHash('sha256').update(b).digest('hex');

test('the sfnt reader finds Serbian Cyrillic and Greek in Ubuntu, Latin only in Bebas Neue', () => {
  const ubuntu = cmapCodePoints(bytes(UBUNTU));
  for (const c of 'AzЉњЂћЏџΩά') assert.ok(ubuntu.has(c.codePointAt(0)), c);
  const bebas = cmapCodePoints(bytes(BEBAS));
  assert.ok(bebas.has(0x41));
  assert.ok(!bebas.has('Љ'.codePointAt(0)));
});

test('the sfnt reader gives a variable file its fvar axes and a static file none', () => {
  assert.deepEqual(fvarAxes(bytes(COMFORTAA)), [{ tag: 'wght', min: 300, default: 400, max: 700 }]);
  assert.deepEqual(fvarAxes(bytes(UBUNTU)), []);
});

test('the sfnt reader refuses a file that is no TTF/OTF', () => {
  assert.throws(() => cmapCodePoints(Buffer.from('wOF2 not a font at all')), /not a TTF\/OTF/);
});

test('every demo font is copied to fmfont/<id> unchanged, with its licence and licenses.json', () => {
  const out = demoFontFiles([
    { id: 1, family: 'Ubuntu', file: UBUNTU, chars: 'AЉΩ' },
    { id: 2, family: 'Comfortaa', file: COMFORTAA, axes: fvarAxes(bytes(COMFORTAA)) },
    { id: 3, family: 'Roboto Slab', file: ROBOTO_SLAB },
  ]);
  const by = new Map(out.map((f) => [f.fileName, f.source]));
  assert.equal(sha(by.get('fmfont/1')), sha(bytes(UBUNTU)));
  assert.equal(sha(by.get('fmfont/2')), sha(bytes(COMFORTAA)));
  assert.match(String(by.get('licenses/ubuntu.txt')), /UBUNTU FONT LICENCE/i);
  assert.match(String(by.get('licenses/comfortaa.txt')), /SIL OPEN FONT LICENSE/i);
  assert.match(String(by.get('licenses/roboto-slab.txt')), /Apache License/i);
  assert.deepEqual(JSON.parse(by.get('licenses.json')), [
    {
      family: 'Comfortaa',
      license: 'OFL-1.1',
      file: 'licenses/comfortaa.txt',
      fonts: ['Comfortaa[wght].ttf'],
    },
    {
      family: 'Roboto Slab',
      license: 'Apache-2.0',
      file: 'licenses/roboto-slab.txt',
      fonts: ['RobotoSlab-ExtraBold.ttf'],
    },
    {
      family: 'Ubuntu',
      license: 'UFL-1.0',
      file: 'licenses/ubuntu.txt',
      fonts: ['Ubuntu-Regular.ttf'],
    },
  ]);
});

test('a family whose licence is not OFL, Apache or UFL fails the build', () => {
  const manifest = new Map(readManifest());
  manifest.set(BEBAS, 'GPL-3.0-only');
  assert.throws(
    () => demoFontFiles([{ id: 1, family: 'Bebas Neue', file: BEBAS }], { manifest }),
    /Bebas Neue: .* is under GPL-3.0-only, not OFL, Apache or UFL/,
  );
});

test('a font the fixture manifest does not list fails the build', () => {
  assert.throws(
    () => demoFontFiles([{ id: 1, family: 'Nowhere', file: 'google-repo/nowhere/Nowhere.ttf' }]),
    /Nowhere: .* is not in fixtures\/fonts\/manifest.tsv/,
  );
});

test('a letter or an axis the file does not have fails the build', () => {
  assert.throws(
    () => demoFontFiles([{ id: 1, family: 'Bebas Neue', file: BEBAS, chars: 'AЉ' }]),
    /Bebas Neue: .* lacks Љ/,
  );
  assert.throws(
    () =>
      demoFontFiles([
        {
          id: 1,
          family: 'Comfortaa',
          file: COMFORTAA,
          axes: [{ tag: 'wght', min: 100, default: 400, max: 900 }],
        },
      ]),
    /Comfortaa: axes \[wght 100 400 900\], the file has \[wght 300 400 700\]/,
  );
});

test('a licence file name is the family in lower case with dashes', () => {
  assert.equal(licenseFileName('Plus Jakarta Sans'), 'plus-jakarta-sans.txt');
  assert.equal(licenseFileName('Press Start 2P'), 'press-start-2p.txt');
});

test('the zip limits: no file over 20 MB, the zip under 40 MB, an index.html', () => {
  const ok = [
    { path: 'index.html', size: 1000 },
    { path: 'fmfont/1', size: FILE_MAX },
  ];
  assert.deepEqual(limitProblems(ok, ZIP_MAX), []);
  assert.match(
    limitProblems([...ok, { path: 'assets/big.js', size: FILE_MAX + 1 }])[0],
    /assets\/big.js is 20.0 MB/,
  );
  assert.match(limitProblems(ok, ZIP_MAX + 1)[0], /the zip is 40.0 MB, over 40.0 MB/);
  assert.deepEqual(limitProblems([{ path: 'fmfont/1', size: 1 }]), ['the build has no index.html']);
});

test('the server serves the build under its base only, never outside the folder', () => {
  const root = resolve('dist-demo');
  assert.equal(fileFor(root, '/demo/', '/demo/'), join(root, 'index.html'));
  assert.equal(fileFor(root, '/demo/', '/demo/fmfont/3?x=1'), join(root, 'fmfont', '3'));
  assert.equal(fileFor(root, '/demo/', '/fmfont/3'), null);
  assert.equal(fileFor(root, '/demo/', '/demo/../../secret'), null);
});
