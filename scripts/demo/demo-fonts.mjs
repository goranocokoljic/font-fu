// The fonts of the browser demo (E64.5). `vite build --mode demo` (apps/desktop/vite.config.ts)
// runs this plugin: it copies every face of the demo library from fixtures/fonts/ to
// `fmfont/<id>` in the build, unchanged, with each family's licence text under
// `licenses/` and one `licenses.json` (family, licence, file). The build fails when
//
//   - a family's licence is not OFL, Apache or UFL (the licence is the one
//     fixtures/fonts/manifest.tsv records for the file), or the folder has no licence text;
//   - the demo claims a letter or an axis its file does not have: the language filter and
//     the pangrams of the demo must show something true.

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cmapCodePoints, fvarAxes } from './sfnt.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The fixture corpus. */
export const FIXTURES = join(ROOT, 'fixtures', 'fonts');

/** The licences a demo font may have (SPDX, as manifest.tsv writes them). */
export const DEMO_LICENSES = ['OFL-1.1', 'Apache-2.0', 'UFL-1.0'];

/** A licence text in a family folder: OFL.txt, LICENSE.txt, UFL.txt. */
const LICENSE_TEXT = /^(ofl|ufl|licen[cs]e)(\.txt|\.md)?$/i;

/** Path under fixtures/fonts/ → its licence, from manifest.tsv. */
export function readManifest(fixtures = FIXTURES) {
  const rows = readFileSync(join(fixtures, 'manifest.tsv'), 'utf8').trim().split(/\r?\n/);
  const [head, ...body] = rows.map((r) => r.split('\t'));
  const lic = head.indexOf('license');
  const path = head.indexOf('path');
  return new Map(body.map((r) => [r[path], r[lic]]));
}

/** A file name for a family's licence text: `Plus Jakarta Sans` → `plus-jakarta-sans.txt`. */
export const licenseFileName = (family) =>
  `${family
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')}.txt`;

/**
 * What the build writes, checked: `fonts` are the demo's faces as
 * `{ id, family, file, chars?, axes? }` (`file` under `fixtures`; `chars` the letters the
 * demo says the face maps; `axes` its variation axes as `{ tag, min, default, max }`).
 * Returns the files as `{ fileName, source }` (bytes, or text) and throws with every
 * problem found.
 */
export function demoFontFiles(
  fonts,
  { fixtures = FIXTURES, manifest = readManifest(fixtures) } = {},
) {
  const problems = [];
  const out = [];
  const families = new Map();
  for (const font of fonts) {
    const license = manifest.get(font.file);
    if (!license) {
      problems.push(`${font.family}: ${font.file} is not in fixtures/fonts/manifest.tsv`);
      continue;
    }
    if (!DEMO_LICENSES.includes(license)) {
      problems.push(`${font.family}: ${font.file} is under ${license}, not OFL, Apache or UFL`);
      continue;
    }
    const bytes = readFileSync(join(fixtures, font.file));
    problems.push(...claimProblems(font, bytes));
    out.push({ fileName: `fmfont/${font.id}`, source: bytes });
    const family = families.get(font.family) ?? { license, folder: dirname(font.file), files: [] };
    if (family.license !== license)
      problems.push(`${font.family}: its files are under ${family.license} and ${license}`);
    family.files.push(font.file.split('/').pop());
    families.set(font.family, family);
  }
  const licenses = [];
  for (const [name, family] of families) {
    const text = readdirSync(join(fixtures, family.folder)).find((f) => LICENSE_TEXT.test(f));
    if (!text) {
      problems.push(`${name}: ${family.folder} has no licence text`);
      continue;
    }
    const fileName = `licenses/${licenseFileName(name)}`;
    out.push({ fileName, source: readFileSync(join(fixtures, family.folder, text)) });
    licenses.push({ family: name, license: family.license, file: fileName, fonts: family.files });
  }
  if (problems.length) throw new Error(`The demo fonts are not right:\n  ${problems.join('\n  ')}`);
  licenses.sort((a, b) => a.family.localeCompare(b.family));
  out.push({ fileName: 'licenses.json', source: `${JSON.stringify(licenses, null, 2)}\n` });
  return out;
}

/** What `font` claims that its file does not have. */
function claimProblems(font, bytes) {
  const problems = [];
  let points;
  try {
    points = cmapCodePoints(bytes);
  } catch (e) {
    return [`${font.family}: ${font.file} cannot be read (${e.message})`];
  }
  const missing = [...(font.chars ?? '')].filter((c) => !points.has(c.codePointAt(0)));
  if (missing.length) problems.push(`${font.family}: ${font.file} lacks ${missing.join(' ')}`);
  const real = fvarAxes(bytes)
    .map((a) => `${a.tag} ${a.min} ${a.default} ${a.max}`)
    .sort();
  const said = (font.axes ?? []).map((a) => `${a.tag} ${a.min} ${a.default} ${a.max}`).sort();
  if (font.axes && real.join() !== said.join())
    problems.push(`${font.family}: axes [${said.join(', ')}], the file has [${real.join(', ')}]`);
  return problems;
}

/** The Vite plugin: emits the demo fonts, their licences and `licenses.json` into the build. */
export function demoFonts(fonts) {
  return {
    name: 'fontfu-demo-fonts',
    apply: 'build',
    generateBundle() {
      for (const { fileName, source } of demoFontFiles(fonts))
        this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
