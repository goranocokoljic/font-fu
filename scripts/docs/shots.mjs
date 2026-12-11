#!/usr/bin/env node
// The pictures of the website's docs (dev-docs/docs-screenshots.md).
//
//   node scripts/docs/shots.mjs                       every picture
//   node scripts/docs/shots.mjs first-start-folders   one (or several) by name
//
// In the manner of scripts/redesign/shots.mjs: a table of scenes and a runner. Each scene
// runs the `@screens` Playwright spec (apps/desktop/e2e/screens.spec.ts) once, through the
// FM_SCREENS_* variables: the app in a browser on the mock, the wall library (the free fonts
// of fixtures/fonts), 1440 x 900 at device scale 2, the Paper theme in light, English. The
// spec writes a PNG into .harness/docs/shots/ (git-ignored); this file turns it into
// docs/user/img/<scene>.webp with `sharp` (a dev dependency of the workspace root, used
// here only) and leaves a file alone when its bytes would not change.
//
// A picture is the app's content only: no window frame, and nothing drawn into it.
//
// Scene keys are the keys of scripts/redesign/shots.mjs (see the spec's header for what
// each does) and, for the docs:
//   steps   FM_SCREENS_STEPS   what to do before the shot, in order (pick, click, fill, …)
//   clip    FM_SCREENS_CLIP    a detail: the elements of that selector with 16 px around them
//   scheme  FM_SCREENS_SCHEMES `dark` for the one picture of the dark theme
//   page    the page of docs/user that shows the picture (web.test.mjs checks the use)

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Where the pictures go: beside the pages that show them. */
export const IMG_DIR = join(ROOT, 'docs', 'user', 'img');

/** The most a picture may weigh, in bytes: a whole window and a detail. */
export const MAX_BYTES = { window: 300 * 1024, detail: 150 * 1024 };

/** The viewport in CSS px and the device scale: a whole window is a 2880 x 1800 file. */
export const VIEWPORT = '1440x900';
export const SCALE = 2;

/** The page's clock starts here, so "Read 2 days ago" reads the same in every run. */
export const CLOCK = '2026-12-01T10:00:00Z';

// The home view's key in fm.views.v1 is `all` (ALL_FONTS_VIEW in stores/preview.ts).
const views = (mode) => JSON.stringify({ 'fm.views.v1': JSON.stringify({ all: { mode } }) });
const button = (name) => `role=button[name="${name}"]`;
// A toast stays 10 s (TOAST_MS): the clock stops and those seconds pass at once.
const TOASTS_GONE = [{ freeze: true }, { run: 11_000 }, { wait: 400 }];
const DRAWER = 'role=dialog[name="Filter options"]';
const PREVIEW = 'role=group[name="Preview settings"]';
const PRESET = `${PREVIEW} >> role=group[name="Preset"] >> role=button`;
const ROW = '[role="tree"][aria-label="Font list"] [role="treeitem"][aria-level="1"]';

// The setup: `?mockSetup=first` is a first start. The mock's folder picker returns the
// folders a `pick` step queues; the first folder added "finds" the library's fonts.
const SETUP = { query: '?mockSetup=first', routes: '/' };
const FOLDERS = ['/Users/demo/Fonts/Client work', '/Users/demo/Fonts/Type foundries', '/Users/demo/Dropbox/Shared fonts'];

/** @type {Record<string, Record<string, unknown>>} */
export const SCENES = {
  'first-start-folders-empty': { page: 'first-start', ...SETUP },
  // Three folders. The clock stops before the first click, so each scan runs exactly as
  // far as its `run` step says: two are read to the end, the third is on its way.
  'first-start-folders': {
    page: 'first-start',
    ...SETUP,
    steps: [
      { pick: FOLDERS },
      { freeze: true },
      { click: button('Add folder…') },
      { run: 20_000 },
      { click: button('Add another folder…') },
      { run: 20_000 },
      { click: button('Add another folder…') },
      { run: 1_000 },
    ],
  },
  'first-start-catalogs': {
    page: 'first-start',
    ...SETUP,
    steps: [{ click: button('Skip for now') }, { see: 'role=heading[name="Use the online catalogs?"]' }, { click: 'role=switch >> nth=0' }, { wait: 400 }],
  },
  'first-start-updates': {
    page: 'first-start',
    ...SETUP,
    steps: [
      { click: button('Skip for now') },
      { see: 'role=heading[name="Use the online catalogs?"]' },
      { click: button('Continue') },
      { see: 'role=heading[name="Keep Font Fu up to date?"]' },
      { wait: 400 },
    ],
  },
  'tour-window': { page: 'getting-started', routes: '/', storage: views('list') },
  'find-filters': {
    page: 'getting-started',
    routes: '/',
    storage: views('list'),
    click: 'Filters',
    steps: [{ click: `${DRAWER} >> role=button[name=/^Serif,/]` }, { click: `${DRAWER} >> role=button[name=/^Polish/]` }, { wait: 400 }],
  },
  // The Letters preset: each typed letter is a button, and R opens the menu of its shapes.
  'find-letters': {
    page: 'getting-started',
    routes: '/',
    storage: views('grid'),
    steps: [
      { click: `${PRESET}[name="Letters"]` },
      { fill: [`${PREVIEW} >> role=textbox[name="Type to preview"]`, 'ROag'] },
      { press: 'Escape' },
      { click: `${PREVIEW} >> role=group[name="Letters"] >> role=button[name="R, choose its shape"]` },
      { see: 'data-testid=letter-picker' },
      { wait: 600 },
    ],
  },
  // A grid card is a thumbnail: `mockThumbs=font` makes the mock draw it in the face's font.
  'views-grid': { page: 'getting-started', query: '?mockThumbs=font', routes: '/', storage: views('grid'), steps: [{ see: '[data-testid="thumbnail"][data-state="ready"] >> nth=19' }, { wait: 400 }] },
  'views-table': { page: 'getting-started', routes: '/', storage: views('table') },
  'views-waterfall': { page: 'getting-started', routes: '/', storage: views('waterfall') },
  'views-layout': {
    page: 'getting-started',
    routes: '/?face=1',
    storage: views('layout'),
    steps: [{ click: 'role=combobox[name="Preset"]' }, { click: 'role=option[name="Magazine"]' }, { wait: 600 }],
  },
  'family-page': { page: 'getting-started', routes: '/family/500' },
  'compare-overlay': { page: 'getting-started', routes: '/?face=1', pin: '2', pinMode: 'Overlay', steps: TOASTS_GONE },
  'studio-magazine': { page: 'getting-started', routes: '/studio?face=1', steps: [{ see: 'data-testid=studio-roles' }, { wait: 600 }] },
  // Session, permanent and inactive fonts: A activates a row for the session, Shift+A for good.
  'activation-list': {
    page: 'activation',
    routes: '/',
    storage: views('list'),
    steps: [
      { click: `${ROW} >> nth=0` },
      { press: 'a' },
      { see: `${ROW} >> nth=0 >> [data-activation="session"]` },
      { click: `${ROW} >> nth=2` },
      { press: 'Shift+A' },
      { see: `${ROW} >> nth=2 >> [data-activation="permanent"]` },
      { click: `${ROW} >> nth=3` },
      { press: 'a' },
      { see: `${ROW} >> nth=3 >> [data-activation="session"]` },
      ...TOASTS_GONE,
    ],
    clip: `${ROW} >> nth=0 | ${ROW} >> nth=4`,
  },
  'duplicates-set': { page: 'duplicates', query: '?mockDuplicates=1&mockLibrary=small', routes: '/duplicates?section=sets' },
  'sources-problems': { page: 'sources', routes: '/problems' },
  'settings-appearance': { page: 'getting-started', routes: '/settings?section=appearance' },
  'settings-appearance-dark': { page: 'getting-started', routes: '/settings?section=appearance', scheme: 'dark' },
  'catalog-google': { page: 'sources', query: '?mockCatalog=1', routes: '/', click: 'Google Fonts' },
};

/** Scenes of the brief's first batch that the script does not make, with the reason. */
export const SKIPPED = {
  'tour-inspector':
    'the library has no inspector since E41.5: what it showed is on the family page, which `family-page` shows',
};

const ENV_KEY = {
  routes: 'FM_SCREENS_ROUTES',
  tab: 'FM_SCREENS_TAB',
  click: 'FM_SCREENS_CLICK',
  open: 'FM_SCREENS_OPEN',
  row: 'FM_SCREENS_ROW',
  select: 'FM_SCREENS_SELECT',
  hover: 'FM_SCREENS_HOVER',
  pin: 'FM_SCREENS_PIN',
  pinMode: 'FM_SCREENS_PIN_MODE',
  storage: 'FM_SCREENS_STORAGE',
  session: 'FM_SCREENS_SESSION',
  command: 'FM_SCREENS_COMMAND',
  query: 'FM_SCREENS_QUERY',
  clip: 'FM_SCREENS_CLIP',
  scheme: 'FM_SCREENS_SCHEMES',
};

/** The FM_SCREENS_* variables of a scene. `dir` is where the spec writes its PNG. */
export function sceneEnv(name, dir) {
  const scene = SCENES[name];
  if (!scene) throw new Error(`no scene ${name}`);
  const env = {
    FM_SCREENS_DIR: dir,
    FM_SCREENS_PREFIX: name,
    FM_SCREENS_VIEWPORTS: VIEWPORT,
    FM_SCREENS_SCALE: String(SCALE),
    FM_SCREENS_SCHEMES: 'light',
    FM_SCREENS_CLOCK: CLOCK,
  };
  for (const [k, v] of Object.entries(scene)) {
    if (k === 'steps') env.FM_SCREENS_STEPS = JSON.stringify(v);
    else if (ENV_KEY[k]) env[ENV_KEY[k]] = String(v);
    else if (k !== 'page') throw new Error(`scene ${name}: no key ${k}`);
  }
  return env;
}

/** The PNG the spec writes for a scene. */
export function shotFile(name, dir) {
  return join(dir, `${name}-${SCENES[name].scheme ?? 'light'}-${VIEWPORT}.png`);
}

/** A whole window or a detail: a detail has a `clip`. */
export const kindOf = (name) => (SCENES[name].clip ? 'detail' : 'window');

/**
 * The PNG as WebP, under `maxBytes`. Lossless when that fits (interface pictures are flat
 * color and often do); else the highest quality of the steps that fits. The same PNG gives
 * the same bytes, so a run that changed nothing rewrites nothing.
 */
export async function toWebp(png, maxBytes) {
  const { default: sharp } = await import('sharp');
  const tries = [{ lossless: true }, ...[92, 86, 80, 74, 68, 60, 50].map((quality) => ({ quality, smartSubsample: true }))];
  let last;
  for (const options of tries) {
    last = await sharp(png).webp({ effort: 6, ...options }).toBuffer();
    if (last.length <= maxBytes) return { data: last, options };
  }
  return { data: last, options: tries.at(-1), over: true };
}

async function main(argv) {
  const wanted = argv.length ? argv : Object.keys(SCENES);
  const unknown = wanted.filter((n) => !SCENES[n]);
  if (unknown.length) {
    console.error(`unknown scene(s): ${unknown.join(', ')}\nknown: ${Object.keys(SCENES).join(', ')}`);
    return 2;
  }
  const tmp = join(ROOT, '.harness', 'docs', 'shots');
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  mkdirSync(IMG_DIR, { recursive: true });

  const failed = [];
  const report = [];
  for (const name of wanted) {
    process.stdout.write(`\n=== ${name}\n`);
    const r = spawnSync(
      'pnpm',
      // Only this spec: other specs also carry the @screens tag and would write extra files.
      ['--filter', '@fm/desktop', 'exec', 'playwright', 'test', 'e2e/screens.spec.ts', '--grep', '@screens'],
      { cwd: ROOT, env: { ...process.env, ...sceneEnv(name, tmp) }, stdio: 'inherit', shell: process.platform === 'win32' },
    );
    const png = shotFile(name, tmp);
    if (r.status !== 0 || !existsSync(png)) {
      failed.push(name);
      continue;
    }
    const kind = kindOf(name);
    const { data, options, over } = await toWebp(readFileSync(png), MAX_BYTES[kind]);
    const file = join(IMG_DIR, `${name}.webp`);
    const same = existsSync(file) && readFileSync(file).equals(data);
    if (!same) writeFileSync(file, data);
    const how = options.lossless ? 'lossless' : `quality ${options.quality}`;
    report.push(`${same ? 'same   ' : 'written'}  ${name}.webp  ${(data.length / 1024).toFixed(0)} KB  ${kind}, ${how}${over ? '  OVER THE LIMIT' : ''}`);
    if (over) failed.push(name);
  }
  console.log(`\n${report.join('\n')}`);
  if (failed.length) console.error(`\nfailed: ${failed.join(', ')}`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
