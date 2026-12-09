#!/usr/bin/env node
// ci-scope.mjs — does this change need the three-OS CI matrix?
//
//   node scripts/harness/ci-scope.mjs        # prints `scope=light|frontend|linux|full` and `web=true|false`
//
// Run by the `scope` job of .github/workflows/ci.yml, which appends the lines to
// $GITHUB_OUTPUT. Four answers for `scope`:
//   light    — every changed file is a harness script or a developer doc, which
//              the app, the CLI and the plugins never read. ci.yml runs the
//              `light` job alone (ESLint and the script tests on Linux).
//   frontend — every changed file is Vue/TypeScript frontend code, its tests or
//              its static files (or light). ci.yml runs the web jobs alone
//              (`frontend`: lint:js, Vitest, the desktop build; `e2e-1`..`e2e-4`:
//              Playwright in four parts; all on Linux, no Rust).
//   linux    — a change that would be full, on a pull request labelled
//              `ci:defer` (E59.14), that touches no code that differs by
//              system (SYSTEM below). ci.yml runs the Linux job of the matrix
//              alone; Windows and macOS see the commit at the keeper's full run
//              at the end of the epic.
//   full     — anything else: lint, Rust tests, script tests and a Tauri build
//              on Windows, macOS and Linux.
//
// `web` says if a `linux` or `full` change also needs the web jobs (Vitest and
// Playwright, once, on Linux: they run in a browser on the mock API and use no
// Rust). `false` only when every changed file is Rust code or light
// (RUST_ONLY below): what the web tests cannot read. Anything else, and
// everything this script cannot tell, is `true`.
//
// A pull request labelled `ci:full` is always full (it wins over `ci:defer`),
// and so is a push to main whose merged pull request carries it; a push whose
// merged pull request carries `ci:defer` follows the same rule as the PR. The
// labels are read from the API when the job runs, so a re-run after adding the
// label sees it.
//
// A pull request whose newest pushes changed light files only, on top of a
// commit its own scope already proved (the three OS jobs green for full, the
// Linux job for linux, each with the web jobs that ran; the web jobs for
// frontend), is light for this run:
// the code is the code that passed. go-harness pushes such a commit after a
// review (the parking-lot notes), and it must not cost another hour of the
// matrix. A merge of main into the branch brings code, so it is never light.
//
// Everything this script cannot tell (no file list, an API error, a push of
// 300 files or more, a manual run) is "full": the careful answer.

import { execFileSync } from 'node:child_process';
import { isMain } from './lib.mjs';

/**
 * Paths that cannot change what ships or what the OS jobs test.
 * Not light on purpose: `docs/user` (the in-app help), `README.md` (the docs
 * site), `scripts/bench` and `scripts/release` (they run on all three OS),
 * `.github/` (a workflow change must prove itself on the matrix).
 */
const LIGHT = [
  /^scripts\/harness\//,
  /^dev-docs\//,
  /^docs\/adr\//,
  /^\.claude\//,
  /^go-harness\.(ps1|config\.json)$/,
  /^CLAUDE\.md$/,
];

export function isLightPath(path) {
  return LIGHT.some((re) => re.test(path));
}

/** The label that forces the three-OS matrix on a pull request. */
export const FULL_LABEL = 'ci:full';

/** The label that runs the Linux job alone for a change that would be full. */
export const DEFER_LABEL = 'ci:defer';

/**
 * Code that differs by system: a change here stays `full` whatever the labels
 * say. fm-platform (the one place with OS code), the workflows, the release
 * scripts, and the Tauri shell: its per-system files, its config, capabilities,
 * icons, sidecar binaries and tests. A new file under src-tauri/ is per system
 * until it is put on SYSTEM_NEUTRAL.
 */
const SYSTEM = [
  /^crates\/fm-platform\//,
  /^\.github\//,
  /^scripts\/release\//,
  /^scripts\/release\.sh$/,
  /^apps\/desktop\/src-tauri\//,
];

/**
 * Files under src-tauri/ whose logic is the same on every system, so a
 * `ci:defer` change may touch them: E59.1's plural rules in shell_text.rs and
 * the build script that embeds the catalogs (its Windows branch, the manifest
 * resource, is not what E59.1 changes). A person adds a file here per story.
 */
export const SYSTEM_NEUTRAL = [
  'apps/desktop/src-tauri/src/shell_text.rs',
  'apps/desktop/src-tauri/build.rs',
];

/** The per-system files of apps/desktop/src-tauri/src/ as they are today (the test names them). */
export const PER_SYSTEM_TAURI = [
  'apps/desktop/src-tauri/src/auto_update.rs',
  'apps/desktop/src-tauri/src/help.rs',
  'apps/desktop/src-tauri/src/interface_size.rs',
  'apps/desktop/src-tauri/src/lib.rs',
  'apps/desktop/src-tauri/src/main.rs',
  'apps/desktop/src-tauri/src/menu.rs',
  'apps/desktop/src-tauri/src/quit_install.rs',
  'apps/desktop/src-tauri/src/single_instance.rs',
  'apps/desktop/src-tauri/src/tray.rs',
  'apps/desktop/src-tauri/src/updater.rs',
  'apps/desktop/src-tauri/src/window_raise.rs',
];

export function isSystemPath(path) {
  if (SYSTEM_NEUTRAL.includes(path)) return false;
  return SYSTEM.some((re) => re.test(path));
}

/**
 * Frontend files the `frontend` job proves on Linux: the Vue/TypeScript code,
 * its tests and its static files. Never frontend: `src/api/types.ts` (generated
 * from fm-api, so a Rust change), `src-tauri/`, every `package.json`, the lock
 * file and the Vite, Playwright and TypeScript configs (they sit outside these
 * folders, and NEVER_FRONTEND names them again so a later pattern cannot let
 * them in).
 */
const FRONTEND = [
  /^apps\/desktop\/src\//,
  /^apps\/desktop\/e2e\//,
  /^apps\/desktop\/public\//,
  /^apps\/desktop\/index\.html$/,
];

const NEVER_FRONTEND = [
  /^apps\/desktop\/src\/api\/types\.ts$/,
  /^apps\/desktop\/src-tauri\//,
  /^crates\//,
  /(^|\/)Cargo\.[^/]+$/,
  /(^|\/)package\.json$/,
  /(^|\/)pnpm-(lock|workspace)\.yaml$/,
  /(^|\/)(vite|vitest|playwright)\.config\.[cm]?[jt]s$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^\.github\//,
];

export function isFrontendPath(path) {
  return !NEVER_FRONTEND.some((re) => re.test(path)) && FRONTEND.some((re) => re.test(path));
}

/**
 * Rust code and its settings: files the web tests (Vitest, Playwright on the
 * mock API) never read. Not here on purpose: `data/` and `fixtures/` (the mock
 * and the tests import them), `apps/desktop/src/api/types.ts` (generated, but
 * the frontend compiles against it), every `package.json` and config.
 */
const RUST_ONLY = [
  /^crates\//,
  /^apps\/desktop\/src-tauri\//,
  /^Cargo\.(toml|lock)$/,
  /^(deny|about|clippy|rustfmt|rust-toolchain)\.toml$/,
];

export function isRustOnlyPath(path) {
  return RUST_ONLY.some((re) => re.test(path));
}

/**
 * Does the change need the web jobs (`frontend` and `e2e-*` in ci.yml)? No
 * only when every changed file is Rust-only or light. `ci:full` and an
 * unknown file list are yes.
 */
export function needsWeb(paths, { labels = [] } = {}) {
  if (!paths || paths.length === 0 || labels.includes(FULL_LABEL)) return true;
  return !paths.every((p) => isLightPath(p) || isRustOnlyPath(p));
}

/**
 * `paths`: the changed files (old and new name of a rename), or null when unknown.
 * `labels`: the labels of the pull request (or of the merged one, for a push).
 */
export function ciScope(paths, { labels = [] } = {}) {
  if (!paths || paths.length === 0 || labels.includes(FULL_LABEL)) return 'full';
  if (paths.every(isLightPath)) return 'light';
  if (paths.every((p) => isLightPath(p) || isFrontendPath(p))) return 'frontend';
  if (labels.includes(DEFER_LABEL) && !paths.some(isSystemPath)) return 'linux';
  return 'full';
}

/** The jobs that prove a scope on a commit, by check name; null for light. */
export function provingJobs(scope) {
  return { full: ['windows', 'macos', 'linux'], linux: ['linux'], frontend: ['frontend'] }[scope] ?? null;
}

/** A web job of ci.yml: `frontend` or a part of the end-to-end tests (`e2e-1` ...). */
const isWebJob = (name) => /^(frontend|e2e-\d+)$/.test(String(name).toLowerCase());

/** The newest run per check name (a re-run leaves the old one behind). */
function newestPerName(runs) {
  const byName = new Map();
  for (const r of runs ?? []) {
    const name = String(r.name).toLowerCase();
    const prev = byName.get(name);
    if (!prev || new Date(r.started_at ?? 0) > new Date(prev.started_at ?? 0)) byName.set(name, r);
  }
  return byName;
}

/**
 * Did the jobs of `scope` pass on a commit? `runs`: its check runs
 * ({ name, conclusion, started_at }). The newest run of a name counts, so a
 * re-run that failed takes the proof away. The web jobs count too: for
 * `frontend` every one must have passed and a part of the end-to-end tests must
 * be there (a commit from before the split, whose `frontend` job ran them
 * itself, has none and is proved by `frontend` alone when no `e2e-*` run
 * exists at all); for `full` and `linux` a web job that ran must have passed
 * (ci.yml skips them for a Rust-only change).
 */
export function proves(scope, runs) {
  const jobs = provingJobs(scope);
  if (!jobs) return false;
  const newest = newestPerName(runs);
  if (!jobs.every((job) => newest.get(job)?.conclusion === 'success')) return false;
  const web = [...newest.values()].filter((r) => isWebJob(r.name));
  if (scope === 'frontend') return web.every((r) => r.conclusion === 'success');
  return web.every((r) => r.conclusion === 'success' || r.conclusion === 'skipped');
}

/**
 * Does a comparison `proved...head` (the GitHub compare API) hold light files
 * only? The head must be ahead of the proved commit and nothing else (a
 * rebase or a force push is "diverged"), and the list must be complete.
 */
export function onlyLightSince(cmp) {
  const files = cmp?.files ?? [];
  if (cmp?.status !== 'ahead' || files.length === 0 || files.length >= 300) return false;
  return files.every((f) => [f.filename, f.previous_filename].filter(Boolean).every(isLightPath));
}

/** How many commits back the proved commit is looked for. */
const PROOF_DEPTH = 10;

function api(args) {
  return execFileSync('gh', ['api', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/** The labels of the pull request, or of the pull requests a pushed commit came from. */
function prLabels(env) {
  const repo = env.GITHUB_REPOSITORY;
  if (env.GITHUB_EVENT_NAME === 'pull_request' && env.PR_NUMBER) {
    return api([`repos/${repo}/pulls/${env.PR_NUMBER}`, '--jq', '.labels[].name']).split('\n').filter(Boolean);
  }
  if (env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_SHA) {
    return api([`repos/${repo}/commits/${env.GITHUB_SHA}/pulls`, '--jq', '.[].labels[].name']).split('\n').filter(Boolean);
  }
  return [];
}

function changedFiles(env) {
  const repo = env.GITHUB_REPOSITORY;
  const names = '.filename, (.previous_filename // empty)';
  if (env.GITHUB_EVENT_NAME === 'pull_request' && env.PR_NUMBER) {
    const out = api(['--paginate', `repos/${repo}/pulls/${env.PR_NUMBER}/files?per_page=100`, '--jq', `.[] | ${names}`]);
    return out.split('\n').filter(Boolean);
  }
  if (env.GITHUB_EVENT_NAME === 'push' && env.PUSH_BEFORE && !/^0+$/.test(env.PUSH_BEFORE)) {
    const cmp = JSON.parse(api([`repos/${repo}/compare/${env.PUSH_BEFORE}...${env.GITHUB_SHA}`]));
    const files = cmp.files ?? [];
    if (files.length >= 300) return null; // the API lists 300 files at most
    return files.flatMap((f) => [f.filename, f.previous_filename].filter(Boolean));
  }
  return null;
}

/**
 * The commit of this pull request that already proved `scope`, when every
 * push after it changed light files only; null otherwise. The newest proved
 * commit decides: if code came after it, the answer is null.
 */
function provedBefore(env, scope) {
  const repo = env.GITHUB_REPOSITORY;
  const head = env.PR_HEAD;
  if (env.GITHUB_EVENT_NAME !== 'pull_request' || !env.PR_NUMBER || !head || !provingJobs(scope)) return null;
  const out = api(['--paginate', `repos/${repo}/pulls/${env.PR_NUMBER}/commits?per_page=100`, '--jq', '.[].sha']);
  const shas = out.split('\n').filter(Boolean);
  const at = shas.lastIndexOf(head);
  if (at < 1) return null;
  for (const sha of shas.slice(Math.max(0, at - PROOF_DEPTH), at).reverse()) {
    const runs = JSON.parse(api([`repos/${repo}/commits/${sha}/check-runs?per_page=100`])).check_runs ?? [];
    // The three OS jobs prove more than the frontend or the Linux job alone.
    if (!proves(scope, runs) && !proves('full', runs)) continue;
    const cmp = JSON.parse(api([`repos/${repo}/compare/${sha}...${head}`]));
    return onlyLightSince(cmp) ? sha : null;
  }
  return null;
}

function main() {
  let paths;
  let names = [];
  try {
    paths = changedFiles(process.env);
    names = prLabels(process.env);
  } catch (e) {
    console.error(`ci-scope: cannot list the changed files or the labels, running everything: ${e.message}`);
    paths = null;
  }
  let scope = ciScope(paths, { labels: names });
  let proved = null;
  if (scope !== 'light' && !names.includes(FULL_LABEL)) {
    try {
      proved = provedBefore(process.env, scope);
    } catch (e) {
      console.error(`ci-scope: cannot look for a proved commit, keeping ${scope}: ${e.message}`);
    }
  }
  if (proved) {
    console.error(`ci-scope: ${scope} was proved at ${proved.slice(0, 8)} and only light files changed since`);
    scope = 'light';
  }
  const forced = [FULL_LABEL, DEFER_LABEL].filter((l) => names.includes(l)).map((l) => `, label ${l}`).join('');
  const web = needsWeb(paths, { labels: names });
  console.error(`ci-scope: ${scope}, web ${web} (${paths ? paths.length : 'unknown'} changed files${forced})`);
  process.stdout.write(`scope=${scope}\nweb=${web}\n`);
}

if (isMain(import.meta.url)) main();
