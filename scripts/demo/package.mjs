#!/usr/bin/env node
// Packs the demo build into the release file `fontfu-demo.zip` (E64.5), after
// `pnpm --filter @fm/desktop build:demo`:
//
//   node scripts/demo/package.mjs [<dir> [<zip>]]     (default apps/desktop/dist-demo, fontfu-demo.zip)
//
// The website unpacks it as it is, so the limits are checked here: no file over 20 MB
// (what the site's host serves) and the zip under 40 MB. Needs `zip` (the Linux runner has it).

import { execFileSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The largest file the zip may hold, in bytes. */
export const FILE_MAX = 20 * 1024 * 1024;
/** The largest the zip may be, in bytes. */
export const ZIP_MAX = 40 * 1024 * 1024;

/** Every file under `dir` with its size. */
export function filesOf(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => {
      const path = join(e.parentPath, e.name);
      return { path: relative(dir, path).replace(/\\/g, '/'), size: statSync(path).size };
    });
}

/** What breaks the limits: a file over `FILE_MAX`, a zip over `ZIP_MAX`, no index.html. */
export function limitProblems(files, zipSize = 0) {
  const problems = files
    .filter((f) => f.size > FILE_MAX)
    .map((f) => `${f.path} is ${mb(f.size)}, over the ${mb(FILE_MAX)} a file may be`);
  if (!files.some((f) => f.path === 'index.html')) problems.push('the build has no index.html');
  if (zipSize > ZIP_MAX) problems.push(`the zip is ${mb(zipSize)}, over ${mb(ZIP_MAX)}`);
  return problems;
}

const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Zips `dir` into `zip` (its contents at the top) and checks the limits; throws on a problem. */
export function packDemo(dir, zip) {
  const files = filesOf(dir);
  const before = limitProblems(files);
  if (before.length) throw new Error(`The demo cannot be packed:\n  ${before.join('\n  ')}`);
  rmSync(zip, { force: true });
  execFileSync('zip', ['-q', '-r', '-X', zip, '.'], { cwd: dir, stdio: 'inherit' });
  const size = statSync(zip).size;
  const after = limitProblems(files, size);
  if (after.length) throw new Error(`The demo zip is too large:\n  ${after.join('\n  ')}`);
  return { files: files.length, size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = resolve(process.argv[2] ?? join(ROOT, 'apps', 'desktop', 'dist-demo'));
  const zip = resolve(process.argv[3] ?? 'fontfu-demo.zip');
  try {
    const { files, size } = packDemo(dir, zip);
    console.log(`${zip}: ${files} files, ${mb(size)}`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
