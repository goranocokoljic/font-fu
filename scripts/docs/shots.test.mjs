import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CLOCK, IMG_DIR, MAX_BYTES, SCENES, SKIPPED, kindOf, sceneEnv, shotFile } from './shots.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const brief = readFileSync(join(ROOT, 'dev-docs', 'docs-screenshots.md'), 'utf8');
/** The scenes of the brief's "First batch" table: name and page. */
const batch = [...brief.split('## First batch')[1].split('\n## ')[0].matchAll(/^\| `([a-z0-9-]+)` \| ([a-z-]+) \|/gm)].map(
  (m) => ({ name: m[1], page: m[2] }),
);

test('every scene of the first batch is made or is skipped with a reason, on the page the brief names', () => {
  assert.equal(batch.length, 21);
  for (const { name, page } of batch) {
    assert.ok(!!SCENES[name] !== !!SKIPPED[name], `${name} is a scene or is skipped, not both and not neither`);
    if (SCENES[name]) assert.equal(SCENES[name].page, page, name);
    else assert.ok(SKIPPED[name].length > 20, `${name} says why`);
  }
  const known = new Set(batch.map((b) => b.name));
  for (const name of [...Object.keys(SCENES), ...Object.keys(SKIPPED)]) assert.ok(known.has(name), `${name} is in the brief`);
});

test('a scene has a lower-case name with dashes and a page of docs/user that shows its picture', () => {
  for (const [name, scene] of Object.entries(SCENES)) {
    assert.match(name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    const page = join(ROOT, 'docs', 'user', `${scene.page}.md`);
    assert.ok(existsSync(page), `${name}: docs/user/${scene.page}.md`);
    assert.ok(readFileSync(page, 'utf8').includes(`](img/${name}.webp`), `${scene.page}.md shows ${name}.webp`);
  }
});

test('every scene has its picture in docs/user/img, within the size for its kind', () => {
  const files = readdirSync(IMG_DIR);
  for (const name of Object.keys(SCENES)) {
    assert.ok(files.includes(`${name}.webp`), `${name}.webp is there (node scripts/docs/shots.mjs ${name})`);
    const bytes = readFileSync(join(IMG_DIR, `${name}.webp`)).length;
    assert.ok(bytes <= MAX_BYTES[kindOf(name)], `${name}.webp: ${bytes} bytes, a ${kindOf(name)}`);
  }
  for (const name of Object.keys(SKIPPED)) assert.ok(!files.includes(`${name}.webp`), `${name} is skipped`);
});

test('a scene runs at 1440 x 900 and scale 2, in light, on a fixed clock', () => {
  const env = sceneEnv('tour-window', '/tmp/x');
  assert.equal(env.FM_SCREENS_DIR, '/tmp/x');
  assert.equal(env.FM_SCREENS_PREFIX, 'tour-window');
  assert.equal(env.FM_SCREENS_VIEWPORTS, '1440x900');
  assert.equal(env.FM_SCREENS_SCALE, '2');
  assert.equal(env.FM_SCREENS_SCHEMES, 'light');
  assert.equal(env.FM_SCREENS_CLOCK, CLOCK);
  assert.equal(env.FM_SCREENS_ROUTES, '/');
  assert.equal(JSON.parse(JSON.parse(env.FM_SCREENS_STORAGE)['fm.views.v1']).all.mode, 'list');
  assert.equal(kindOf('tour-window'), 'window');
  assert.ok(shotFile('tour-window', 'd').endsWith('tour-window-light-1440x900.png'));
});

test('only the appearance page has a dark picture; a detail has a clip; steps go as JSON', () => {
  const dark = Object.keys(SCENES).filter((n) => SCENES[n].scheme === 'dark');
  assert.deepEqual(dark, ['settings-appearance-dark']);
  assert.equal(sceneEnv(dark[0], 'd').FM_SCREENS_SCHEMES, 'dark');
  assert.ok(shotFile(dark[0], 'd').endsWith('settings-appearance-dark-dark-1440x900.png'));
  assert.equal(kindOf('activation-list'), 'detail');
  assert.ok(sceneEnv('activation-list', 'd').FM_SCREENS_CLIP.includes(' | '));
  const steps = JSON.parse(sceneEnv('first-start-folders', 'd').FM_SCREENS_STEPS);
  assert.equal(steps[0].pick.length, 3);
  assert.deepEqual(steps[1], { freeze: true });
  assert.throws(() => sceneEnv('nope', 'd'), /no scene nope/);
});
