// node --test scripts/harness/ — CI by part: the web jobs (Vitest and the
// end-to-end tests) run once, on Linux, beside the OS jobs; ci-scope.mjs says
// when a change needs them; the harness counts every one that ran. No network.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readFileSync } from 'node:fs';

import { DEFAULT_CONFIG, loadConfig, withLight, standIns, webChecks, webRuns } from './lib.mjs';
import { ciScope, needsWeb, isRustOnlyPath, proves } from './ci-scope.mjs';
import { matchCheck, verdictChecks, withWeb } from './ci-wait.mjs';
import { prVerdict } from './main-check.mjs';

const REQ = ['ci / windows', 'ci / macos', 'ci / linux'];
const WEB = ['ci / frontend', 'ci / e2e'];
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const done = (name, conclusion, id) => ({ name, id, status: 'completed', conclusion });

describe('ci-scope: the web answer', () => {
  test('Rust code alone needs no web jobs; anything the web tests read does', () => {
    for (const p of ['crates/fm-core/src/index/mod.rs', 'crates/fm-api/src/event.rs', 'apps/desktop/src-tauri/src/lib.rs', 'apps/desktop/src-tauri/tauri.conf.json', 'Cargo.toml', 'Cargo.lock', 'deny.toml', 'rust-toolchain.toml']) {
      assert.equal(isRustOnlyPath(p), true, p);
      assert.equal(needsWeb([p]), false, p);
    }
    // The mock and the tests import data/ and fixtures/; types.ts is what the frontend compiles against.
    for (const p of ['apps/desktop/src/App.vue', 'apps/desktop/src/api/types.ts', 'apps/desktop/e2e/a.spec.ts', 'apps/desktop/package.json', 'data/themes/moss.json', 'fixtures/shuffle/cases.json', 'plugins/sketch/src/a.ts', 'pnpm-lock.yaml', 'package.json', 'README.md', 'docs/user/index.md', '.github/workflows/ci.yml', 'scripts/release/sidecar.mjs', 'crates.md', 'plugins/x/Cargo.toml']) {
      assert.equal(isRustOnlyPath(p), false, p);
      assert.equal(needsWeb([p]), true, p);
    }
    assert.equal(needsWeb(['crates/fm-core/src/lib.rs', 'dev-docs/a.md']), false, 'Rust and light');
    assert.equal(needsWeb(['crates/fm-api/src/event.rs', 'apps/desktop/src/api/types.ts']), true, 'an fm-api change brings types.ts');
    assert.equal(needsWeb(['crates/fm-core/src/lib.rs', 'apps/desktop/src/App.vue']), true, 'mixed');
  });

  test('unknown files and ci:full need the web jobs; the scope answer does not change', () => {
    assert.equal(needsWeb(null), true);
    assert.equal(needsWeb([]), true);
    assert.equal(needsWeb(['crates/fm-core/src/lib.rs'], { labels: ['ci:full'] }), true);
    assert.equal(needsWeb(['crates/fm-core/src/lib.rs'], { labels: ['ci:defer'] }), false);
    assert.equal(ciScope(['crates/fm-core/src/lib.rs']), 'full');
    assert.equal(ciScope(['apps/desktop/src/App.vue']), 'frontend');
    assert.equal(needsWeb(['apps/desktop/src/App.vue']), true, 'the frontend scope always has the web jobs');
  });

  test('a commit proves its scope only with the web jobs that ran', () => {
    const run = (name, conclusion, started_at = '2026-12-09T10:00:00Z') => ({ name, conclusion, started_at });
    const os = [run('windows', 'success'), run('macos', 'success'), run('linux', 'success')];
    const parts = (c) => [1, 2, 3, 4].map((n) => run(`e2e-${n}`, c));
    assert.equal(proves('full', [...os, run('frontend', 'success'), ...parts('success')]), true);
    assert.equal(proves('full', [...os, run('frontend', 'skipped'), ...parts('skipped')]), true, 'Rust only: the web jobs were skipped');
    assert.equal(proves('full', [...os, run('frontend', 'success'), ...parts('success').slice(1), run('e2e-1', 'failure')]), false, 'a red part');
    assert.equal(proves('full', [...os, run('frontend', 'failure'), ...parts('success')]), false);
    assert.equal(proves('full', [...os, run('frontend', 'success'), ...parts('success').slice(1), run('e2e-1', null)]), false, 'a part still runs');
    assert.equal(proves('linux', [run('linux', 'success'), run('frontend', 'success'), ...parts('success')]), true);
    assert.equal(proves('frontend', [run('frontend', 'success'), ...parts('success')]), true);
    assert.equal(proves('frontend', [run('frontend', 'success'), ...parts('success').slice(1), run('e2e-1', 'failure')]), false);
    assert.equal(proves('frontend', [run('frontend', 'success'), ...parts('skipped')]), false, 'a skipped part proves nothing for frontend');
    assert.equal(proves('frontend', [run('frontend', 'success'), run('e2e-2', 'failure', '2026-12-09T09:00:00Z'), ...parts('success')]), true, 'a later re-run passed');
    assert.equal(proves('frontend', [run('frontend', 'success')]), true, 'a commit from before the split: the frontend job ran the end-to-end tests itself');
  });
});

describe('the web jobs the harness reads', () => {
  test('config: ci.web_checks, with the default in lib.mjs', () => {
    assert.deepEqual(DEFAULT_CONFIG.ci.web_checks, WEB);
    assert.deepEqual(loadConfig().ci.web_checks, WEB);
    assert.deepEqual(webChecks(DEFAULT_CONFIG), WEB);
    assert.deepEqual(webChecks({ ci: {} }), []);
  });

  test('webRuns: frontend and every e2e part that ran; never a skipped one or a stand-in copy', () => {
    const runs = [done('windows', 'success', 1), done('frontend', 'success', 2), done('e2e-1', 'success', 3), done('e2e-2', 'failure', 4),
      done('e2e-3', 'skipped', 5), { name: 'e2e-4', id: 6, status: 'in_progress', conclusion: null }, done('e2e', 'success', 7), done('e2extra', 'success', 8)];
    assert.deepEqual(webRuns(runs, WEB).map((r) => r.id), [2, 3, 4, 6, 7]);
    assert.deepEqual(webRuns(runs, []), []);
    assert.deepEqual(webRuns(null, WEB), []);
    const front = withLight([done('frontend', 'success', 2)], REQ, standIns(DEFAULT_CONFIG));
    assert.deepEqual(webRuns(front, WEB).map((r) => r.name), ['frontend'], 'the copies under the OS names are not web runs');
    assert.deepEqual(webRuns([{ name: 'e2e-1', state: 'SKIPPED' }, { name: 'e2e-2', state: 'SUCCESS' }], WEB, 'state').map((r) => r.name), ['e2e-2']);
  });

  const found = (runs) => {
    const all = withLight(runs, REQ, standIns(DEFAULT_CONFIG), 'conclusion', 'ci / linux');
    return withWeb(REQ.map((want) => ({ want, run: matchCheck(want, all) })), all, WEB);
  };
  const os = (c = 'success') => [done('windows', c, 1), done('macos', c, 2), done('linux', c, 3)];
  const parts = (c = 'success') => [1, 2, 3, 4].map((n) => done(`e2e-${n}`, c, 10 + n));

  test('a full run: the OS jobs and every web job that ran are verdict rows', () => {
    const rows = verdictChecks(found([...os(), done('frontend', 'success', 4), ...parts()]));
    assert.deepEqual(rows.map((r) => r.name), [...REQ, 'ci / frontend', 'ci / e2e-1', 'ci / e2e-2', 'ci / e2e-3', 'ci / e2e-4']);
    assert.ok(rows.every((r) => r.conclusion === 'success'));
    assert.deepEqual(rows.slice(3).map((r) => r.os), ['linux', 'linux', 'linux', 'linux', 'linux']);
  });

  test('a red end-to-end part is red beside three green OS jobs, under its own name', () => {
    const rows = verdictChecks(found([...os(), done('frontend', 'success', 4), ...parts().slice(0, 3), done('e2e-4', 'failure', 14)]));
    assert.deepEqual(rows.filter((r) => r.conclusion !== 'success').map((r) => `${r.name} ${r.os} ${r.id}`), ['ci / e2e-4 linux 14']);
  });

  test('a part that still runs is waited for; a skipped one is not', () => {
    const waiting = found([...os(), done('frontend', 'success', 4), ...parts().slice(0, 3), { name: 'e2e-4', id: 14, status: 'in_progress', conclusion: null }]);
    assert.equal(waiting.every((f) => f.run && f.run.status === 'completed'), false);
    const rustOnly = found([...os(), done('frontend', 'skipped', 4), ...parts('skipped')]);
    assert.deepEqual(rustOnly.map((f) => f.want), REQ, 'Rust only: the OS jobs alone');
  });

  test('a frontend PR: frontend stands in for the OS jobs once, and the parts are rows of their own', () => {
    // A skipped matrix job has one check run, named by the expression.
    const runs = [done('${{ matrix.name }}', 'skipped', 1), done('frontend', 'success', 4), ...parts()];
    const rows = verdictChecks(found(runs));
    assert.deepEqual(rows.map((r) => r.name), ['ci / frontend', 'ci / frontend', 'ci / frontend', 'ci / e2e-1', 'ci / e2e-2', 'ci / e2e-3', 'ci / e2e-4']);
    assert.deepEqual(rows.slice(0, 3).map((r) => r.stands_for), REQ);
  });

  test('prVerdict (the keeper fix PR) counts the web jobs that ran', () => {
    const c = (state) => [{ name: 'windows', state: 'SUCCESS' }, { name: 'macos', state: 'SUCCESS' }, { name: 'linux', state: 'SUCCESS' },
      { name: 'frontend', state: 'SUCCESS' }, { name: 'e2e-1', state: 'SUCCESS' }, { name: 'e2e-2', state }];
    assert.equal(prVerdict(c('SUCCESS'), REQ, standIns(DEFAULT_CONFIG), 'ci / linux', WEB), 'green');
    assert.equal(prVerdict(c('FAILURE'), REQ, standIns(DEFAULT_CONFIG), 'ci / linux', WEB), 'red');
    assert.equal(prVerdict(c('IN_PROGRESS'), REQ, standIns(DEFAULT_CONFIG), 'ci / linux', WEB), 'pending');
    assert.equal(prVerdict(c('SKIPPED'), REQ, standIns(DEFAULT_CONFIG), 'ci / linux', WEB), 'green');
    assert.equal(prVerdict(c('FAILURE'), REQ, standIns(DEFAULT_CONFIG), 'ci / linux'), 'green', 'no web checks configured: as before');
  });
});

describe('ci.yml: the web jobs', () => {
  const yml = read('../../.github/workflows/ci.yml');
  const block = (job) => new RegExp(`^  ${job}:\\n([\\s\\S]*?)(?=^  [a-z0-9]+:\\n)`, 'm').exec(yml)?.[1];
  const WEB_IF = "if: ${{ !cancelled() && needs.scope.outputs.scope != 'light' && needs.scope.outputs.web != 'false' }}";

  test('the scope job gives the web answer', () => {
    assert.ok(yml.includes('web: ${{ steps.scope.outputs.web }}'));
  });

  test('the end-to-end tests run in four parts on Linux, named as the config reads them', () => {
    const e2e = block('e2e');
    assert.ok(e2e, 'the e2e job exists');
    const prefix = DEFAULT_CONFIG.ci.web_checks[1].split('/').pop().trim();
    assert.ok(e2e.includes(`name: ${prefix}-\${{ matrix.part }}`));
    assert.match(e2e, /runs-on: ubuntu-latest/);
    assert.match(e2e, /fail-fast: false/);
    assert.match(e2e, /part: \[1, 2, 3, 4\]/);
    assert.ok(e2e.includes('pnpm test:e2e --shard=${{ matrix.part }}/4'));
    assert.ok(e2e.includes(WEB_IF), 'a failed scope job does not skip the parts');
    assert.doesNotMatch(e2e, /rustup|cargo|rust-cache|tauri build/);
  });

  test('the frontend job has the same condition and no end-to-end tests', () => {
    const front = block('frontend');
    assert.ok(front.includes(WEB_IF));
    assert.doesNotMatch(front, /test:e2e|playwright/);
  });

  test('the OS jobs run the script tests, Vitest only in a manual run, and no end-to-end tests', () => {
    const check = yml.slice(yml.indexOf('\n  check:\n'));
    assert.match(check, /if \[ "\$GITHUB_EVENT_NAME" = workflow_dispatch \]; then\n\s+pnpm test\n\s+else\n\s+pnpm test:scripts\n/);
    assert.doesNotMatch(check, /test:e2e|playwright install/);
  });

  test('a manual run has the end-to-end tests on Windows and macOS in four parts each, counted as web jobs', () => {
    const os = block('e2eos');
    assert.ok(os, 'the e2eos job exists');
    assert.ok(os.includes("if: github.event_name == 'workflow_dispatch'\n"));
    assert.ok(os.includes('name: e2e-${{ matrix.os }}-${{ matrix.part }}'));
    assert.match(os, /os: \[windows, macos\]/);
    assert.match(os, /part: \[1, 2, 3, 4\]/);
    assert.match(os, /fail-fast: false/);
    assert.ok(os.includes('pnpm test:e2e --shard=${{ matrix.part }}/4'));
    assert.doesNotMatch(os, /rustup|cargo|rust-cache|tauri build/);
    const runs = [{ name: 'e2e-windows-3', conclusion: 'failure' }, { name: 'e2e-macos-1', conclusion: 'success' }, { name: 'windows', conclusion: 'success' }];
    assert.deepEqual(webRuns(runs, WEB).map((r) => r.name), ['e2e-windows-3', 'e2e-macos-1']);
  });

  test('the preflight runs the end-to-end tests, and ci-fix reproduces a web failure first', () => {
    const skill = read('../../.claude/skills/go-cycle/SKILL.md');
    const preflight = skill.slice(skill.indexOf('### preflight'), skill.indexOf('**Numeric criteria**'));
    assert.match(preflight, /^pnpm test:e2e$/m);
    const fix = skill.slice(skill.indexOf('## Stage `ci-fix`'), skill.indexOf('## Stage `sync`'));
    assert.match(fix, /Never push a fix you did not see pass/);
    assert.match(fix, /GOCYCLE_BLOCKED: ci-fix: cannot reproduce/);
    assert.match(read('../../dev-docs/harness/go-harness.md'), /\*\*The web jobs \(CI by part\)\.\*\*/);
  });
});
