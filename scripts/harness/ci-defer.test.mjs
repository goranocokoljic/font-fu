// node --test scripts/harness/ — E59.14: `ci:defer` runs the Linux job of the
// matrix alone for a change that would be full; code that differs by system
// stays full; the harness reads `ci / linux` alone; main counts the commit as
// not covered by a full run. No network.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';

import { DEFAULT_CONFIG, withLight, HARNESS_LABELS, loadConfig, deferCheck, labelsToCopy } from './lib.mjs';
import { ciScope, DEFER_LABEL, isSystemPath, SYSTEM_NEUTRAL, PER_SYSTEM_TAURI } from './ci-scope.mjs';
import { missingLabels } from './issue.mjs';
import { matchCheck, verdictChecks } from './ci-wait.mjs';
import { prVerdict, runScope, mainState } from './main-check.mjs';
import { decideFullRun } from './full-run.mjs';

const REQ = ['ci / windows', 'ci / macos', 'ci / linux'];
const STANDS = ['ci / light', 'ci / frontend'];
const DEFER = 'ci / linux';
const RUST = ['crates/fm-core/src/error.rs', 'crates/fm-api/src/settings.rs', 'apps/desktop/src/api/types.ts'];
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

describe('ci-scope: the linux answer', () => {
  test('a change that would be full, labelled ci:defer, is linux', () => {
    assert.equal(DEFER_LABEL, 'ci:defer');
    assert.equal(ciScope(RUST), 'full', 'no label: full');
    assert.equal(ciScope(RUST, { labels: ['ci:defer'] }), 'linux');
    assert.equal(ciScope([...RUST, 'apps/desktop/src/App.vue', 'dev-docs/a.md'], { labels: ['launch', 'ci:defer'] }), 'linux');
  });

  test('ci:full wins over ci:defer', () => {
    assert.equal(ciScope(RUST, { labels: ['ci:defer', 'ci:full'] }), 'full');
    assert.equal(ciScope(RUST, { labels: ['ci:full', 'ci:defer'] }), 'full');
  });

  test('light and frontend changes are as before, with or without ci:defer', () => {
    assert.equal(ciScope(['dev-docs/a.md'], { labels: ['ci:defer'] }), 'light');
    assert.equal(ciScope(['apps/desktop/src/App.vue'], { labels: ['ci:defer'] }), 'frontend');
    assert.equal(ciScope(null, { labels: ['ci:defer'] }), 'full', 'unknown files stay full');
  });

  test('code that differs by system stays full whatever the label: fm-platform, .github, release scripts, the Tauri shell', () => {
    for (const p of ['crates/fm-platform/src/windows/mod.rs', 'crates/fm-platform/Cargo.toml', '.github/workflows/ci.yml',
      'scripts/release/build.mjs', 'scripts/release.sh', 'apps/desktop/src-tauri/tauri.conf.json',
      'apps/desktop/src-tauri/capabilities/default.json', 'apps/desktop/src-tauri/Cargo.toml', 'apps/desktop/src-tauri/src/new_file.rs',
      ...PER_SYSTEM_TAURI]) {
      assert.equal(isSystemPath(p), true, p);
      assert.equal(ciScope([...RUST, p], { labels: ['ci:defer'] }), 'full', p);
    }
  });

  test("E59.1's shell_text.rs and the build script are on the allow-list", () => {
    assert.deepEqual(SYSTEM_NEUTRAL, ['apps/desktop/src-tauri/src/shell_text.rs', 'apps/desktop/src-tauri/build.rs']);
    for (const p of SYSTEM_NEUTRAL) assert.equal(isSystemPath(p), false, p);
    assert.equal(ciScope(['apps/desktop/src-tauri/src/shell_text.rs', 'apps/desktop/src-tauri/build.rs', 'crates/fm-api/src/settings.rs'],
      { labels: ['ci:defer'] }), 'linux');
    assert.equal(ciScope(['apps/desktop/src-tauri/src/shell_text.rs']), 'full', 'without the label it is full');
  });

  test('every file in src-tauri/src is on exactly one of the two lists', () => {
    const dir = new URL('../../apps/desktop/src-tauri/src/', import.meta.url);
    const files = readdirSync(dir).filter((n) => n.endsWith('.rs')).map((n) => `apps/desktop/src-tauri/src/${n}`);
    assert.ok(files.length > 5);
    for (const p of files) assert.ok(PER_SYSTEM_TAURI.includes(p) !== SYSTEM_NEUTRAL.includes(p), p);
  });
});

describe('the ci:defer label', () => {
  test('a harness label; the issue passes it on to the PR; issues.json carries it on E59.1-3', () => {
    const mine = HARNESS_LABELS.find((l) => l.name === 'ci:defer');
    assert.ok(mine && /^[0-9A-F]{6}$/i.test(mine.color) && mine.description);
    assert.deepEqual(missingLabels(HARNESS_LABELS.map((l) => l.name).filter((n) => n !== 'ci:defer')).map((l) => l.name), ['ci:defer']);
    assert.deepEqual(labelsToCopy(['type:story', 'ci:defer'], []), ['ci:defer']);
    assert.deepEqual(labelsToCopy(['CI:DEFER'], []), ['ci:defer']);
    assert.deepEqual(labelsToCopy(['ci:defer'], ['ci:defer']), [], 'already there');
    assert.deepEqual(labelsToCopy(['ci:full', 'launch'], []), [], 'only ci:defer is copied');
    const data = JSON.parse(read('../../dev-docs/redesign/issues.json'));
    const label = data.labels.find((l) => l.name === 'ci:defer');
    assert.equal(label?.description, mine.description, 'the import creates the same label');
    const stories = data.epics.flatMap((e) => e.stories);
    for (const id of ['E59.1', 'E59.2', 'E59.3']) assert.ok(stories.find((x) => x.id === id).labels.includes('ci:defer'), id);
    assert.match(read('../../go-harness.ps1'), /issue\.mjs' @\('copy-labels'/);
    assert.match(read('../../.claude/skills/go-cycle/SKILL.md'), /gh pr create [^\n]*--label ci:defer/);
  });
});

describe('ci.yml and the config', () => {
  test('scope linux builds the matrix with the Linux entry alone; anything else gets all three', () => {
    const yml = read('../../.github/workflows/ci.yml');
    const m = /include: \$\{\{ fromJSON\(needs\.scope\.outputs\.scope == 'linux' && '(.*?)' \|\| '(.*?)'\) \}\}/.exec(yml);
    assert.ok(m, 'the matrix depends on the scope');
    assert.deepEqual(JSON.parse(m[1]).map((e) => `${e.name} ${e.os}`), ['linux ubuntu-latest']);
    assert.deepEqual(JSON.parse(m[2]).map((e) => `${e.name} ${e.os}`), ['windows windows-latest', 'macos macos-latest', 'linux ubuntu-latest']);
    assert.match(yml, /needs\.scope\.outputs\.scope != 'light' && needs\.scope\.outputs\.scope != 'frontend'/, 'linux runs the check job');
  });

  test('ci.defer_check is ci / linux', () => {
    assert.equal(DEFAULT_CONFIG.ci.defer_check, DEFER);
    assert.equal(deferCheck(loadConfig()), DEFER);
    assert.equal(deferCheck({ ci: {} }), null);
  });
});

describe('the harness reads ci / linux alone for a deferred run', () => {
  const deferred = (conclusion, status = 'completed') => [{ name: 'scope', id: 1, status: 'completed', conclusion: 'success' },
    { name: 'light', id: 2, status: 'completed', conclusion: 'skipped' }, { name: 'frontend', id: 3, status: 'completed', conclusion: 'skipped' },
    { name: 'linux', id: 4, status, conclusion }];

  test('ci-wait: the linux run stands in for windows and macos; a red one is one linux failure', () => {
    const ok = withLight(deferred('success'), REQ, STANDS, 'conclusion', DEFER);
    for (const r of REQ) assert.equal(matchCheck(r, ok).id, 4, r);
    const red = withLight(deferred('failure'), REQ, STANDS, 'conclusion', DEFER);
    const rows = verdictChecks(REQ.map((want) => ({ want, run: matchCheck(want, red) })));
    assert.deepEqual([...new Set(rows.map((r) => `${r.name} ${r.os} ${r.conclusion} ${r.id}`))], ['ci / linux linux failure 4']);
    assert.equal(withLight(deferred('success'), REQ, STANDS).length, 4, 'without defer_check the OS jobs stay required');
  });

  test('a full run never reads as deferred: a Windows or macOS run, even a pending one, is its own', () => {
    const full = [...deferred('success'), { name: 'windows', id: 5, status: 'in_progress', conclusion: null },
      { name: 'macos', id: 6, status: 'completed', conclusion: 'success' }];
    const out = withLight(full, REQ, STANDS, 'conclusion', DEFER);
    assert.equal(out, full);
    assert.equal(matchCheck('ci / windows', out).id, 5);
    const halfMissing = [...deferred('success'), { name: 'windows', id: 5, status: 'completed', conclusion: 'success' }];
    assert.equal(matchCheck('ci / macos', withLight(halfMissing, REQ, STANDS, 'conclusion', DEFER)), null, 'a missing macos in a full run stays missing');
  });

  test('the keeper reads a PR the same way (gh pr checks states)', () => {
    const checks = (state) => [{ name: 'scope', state: 'SUCCESS' }, { name: 'light', state: 'SKIPPED' }, { name: 'linux', state }];
    assert.equal(prVerdict(checks('SUCCESS'), REQ, STANDS, DEFER), 'green');
    assert.equal(prVerdict(checks('FAILURE'), REQ, STANDS, DEFER), 'red');
    assert.equal(prVerdict(checks('IN_PROGRESS'), REQ, STANDS, DEFER), 'pending');
    assert.equal(prVerdict(checks('SUCCESS'), REQ, STANDS), 'pending');
  });
});

describe('main: a deferred commit waits for the full run at the end of the epic', () => {
  const run = (id, jobs, conclusion = 'success') => ({ databaseId: id, headSha: `sha${id}`, status: 'completed', conclusion, event: 'push', jobs });
  const linuxOnly = (id, c = 'success') => run(id, [{ name: 'scope', conclusion: 'success' }, { name: 'light', conclusion: 'skipped' },
    { name: 'linux', conclusion: c }], c);
  const full = (id, c = 'success') => run(id, [{ name: 'windows', conclusion: c }, { name: 'macos', conclusion: 'success' },
    { name: 'linux', conclusion: 'success' }], c);

  test('runScope: the Linux job alone is short, the three are full', () => {
    assert.equal(runScope(linuxOnly(2), REQ, STANDS, DEFER), 'short');
    assert.equal(runScope(full(1), REQ, STANDS, DEFER), 'full');
    assert.equal(runScope({ event: 'workflow_dispatch' }, REQ, STANDS, DEFER), 'full', 'the keeper run is full');
  });

  test('deferred commits are uncovered; a red full run after them decides, suspects from the last green full run', () => {
    let s = mainState([linuxOnly(3), linuxOnly(2), full(1)], REQ, STANDS, DEFER);
    assert.equal(s.fullAny.databaseId, 1, 'the newest full run is before the deferred commits');
    assert.equal(s.via, 'newest');
    s = mainState([linuxOnly(5), full(4, 'failure'), linuxOnly(3), linuxOnly(2), full(1)], REQ, STANDS, DEFER);
    assert.equal(s.via, 'full');
    assert.equal(s.run.databaseId, 4);
    assert.equal(s.lastGreenFull.databaseId, 1);
    assert.equal(decideFullRun({ uncovered: [{ sha: 'sha2' }, { sha: 'sha3' }], oldestHours: 1, epicsDone: ['E59'] }, 24).action, 'start');
  });
});

describe('the manual and the preflight', () => {
  test('the manual names the row and what is given up; the local preflight still runs Rust', () => {
    const manual = read('../../dev-docs/harness/go-harness.md');
    assert.match(manual, /\| `linux` \| it would be `full`, the PR carries `ci:defer`/);
    assert.match(manual, /a break that only Windows or macOS shows is found at the end\s+of the epic, among its commits/);
    assert.match(manual, /a person decides that per story/);
    const skill = read('../../.claude/skills/go-cycle/SKILL.md');
    assert.match(skill, /pnpm lint\r?\ncargo nextest run --workspace\r?\npnpm test\r?\n/);
  });
});
