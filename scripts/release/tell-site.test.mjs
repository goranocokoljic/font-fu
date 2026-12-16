// node --test scripts/release/tell-site.test.mjs — a published release tells the site
// (E64.7): the script sends the `release` signal with the tag, a failure never fails the
// release and is written to the job summary with the way to run the site's workflow by
// hand, a nightly tells nobody, and release.yml runs it as the last step.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { EVENT, SITE_REPO, SITE_WORKFLOW, TOKEN_SECRET, dispatchRequest, isReleaseTag, notToldSummary, tellSite } from './tell-site.mjs';
import { devBuild } from './dev-build.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const SCRIPT = join(HERE, 'tell-site.mjs');
const SITE = 'owner/font-fu-site';
const read = (...p) => readFileSync(join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const workflow = (name) => read('.github', 'workflows', name);

/** A fetch that records its calls and answers with `status` (or throws `error`). */
function fakeFetch({ status = 204, body, error } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    if (error) throw error;
    return {
      status,
      json: async () => {
        if (body === undefined) throw new SyntaxError('no body');
        return body;
      },
    };
  };
  fn.calls = calls;
  return fn;
}

describe('the signal', () => {
  test('is a repository_dispatch named release with the tag, to the site repository', () => {
    const { url, init } = dispatchRequest({ site: SITE, tag: 'v1.2.3', token: 't0k' });
    assert.equal(url, `https://api.github.com/repos/${SITE}/dispatches`);
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Bearer t0k');
    assert.deepEqual(JSON.parse(init.body), { event_type: 'release', client_payload: { tag: 'v1.2.3' } });
    assert.equal(EVENT, 'release');
  });

  test('a release is told once and the answer 204 means told', async () => {
    const fetch = fakeFetch();
    assert.deepEqual(await tellSite({ site: SITE, tag: 'v1.2.3', token: 't0k', fetch }), { told: true });
    assert.equal(fetch.calls.length, 1);
    assert.ok(fetch.calls[0].init.signal, 'the request has a timeout');
  });

  test('a nightly tells nobody', async () => {
    for (const tag of ['nightly-0.1.0-abc1234', 'v1.2.3-abc1234', 'v1.2', '', undefined]) {
      const fetch = fakeFetch();
      assert.deepEqual(await tellSite({ site: SITE, tag, token: 't0k', fetch }), { told: false, skipped: true }, String(tag));
      assert.equal(fetch.calls.length, 0, `${tag} sent a request`);
    }
  });

  test('the tag of a real nightly is not a release tag', () => {
    assert.equal(isReleaseTag(devBuild('0.1.0', 'abc1234def').tag), false);
    assert.equal(isReleaseTag('v0.1.0'), true);
  });
});

describe('a failure does not fail the release', () => {
  test('no token, a refused token and no network each give a reason, never a throw', async () => {
    const none = await tellSite({ site: SITE, tag: 'v1.2.3', token: '', fetch: fakeFetch() });
    assert.equal(none.told, false);
    assert.match(none.reason, new RegExp(`${TOKEN_SECRET} is not set`));

    const refused = await tellSite({
      site: SITE,
      tag: 'v1.2.3',
      token: 't0k',
      fetch: fakeFetch({ status: 403, body: { message: 'Resource not accessible by personal access token' } }),
    });
    assert.deepEqual(refused, { told: false, reason: 'GitHub answered 403 (Resource not accessible by personal access token)' });

    const notFound = await tellSite({ site: SITE, tag: 'v1.2.3', token: 't0k', fetch: fakeFetch({ status: 404 }) });
    assert.deepEqual(notFound, { told: false, reason: 'GitHub answered 404' });

    const offline = await tellSite({ site: SITE, tag: 'v1.2.3', token: 't0k', fetch: fakeFetch({ error: new Error('getaddrinfo ENOTFOUND') }) });
    assert.equal(offline.told, false);
    assert.match(offline.reason, /the request failed \(getaddrinfo ENOTFOUND\)/);
  });

  test('the summary says the site was not told and how to run its workflow by hand', () => {
    const text = notToldSummary({ site: SITE, tag: 'v1.2.3', reason: 'GitHub answered 401' });
    assert.match(text, /The site was not told about v1\.2\.3/);
    assert.match(text, /GitHub answered 401/);
    assert.match(text, new RegExp(`https://github\\.com/${SITE}/actions/workflows/${SITE_WORKFLOW.replace('.', '\\.')}`));
    assert.match(text, new RegExp(`gh workflow run ${SITE_WORKFLOW.replace('.', '\\.')} --repo ${SITE} --ref main`));
    assert.match(text, new RegExp(TOKEN_SECRET));
  });

  test('the script exits 0 without a token and writes the summary', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tell-site-'));
    const summary = join(dir, 'summary.md');
    const env = { ...process.env, GITHUB_STEP_SUMMARY: summary };
    delete env[TOKEN_SECRET];
    const r = spawnSync(process.execPath, [SCRIPT, '--tag', 'v1.2.3', '--site', SITE], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /::warning title=The site was not told::/);
    assert.match(readFileSync(summary, 'utf8'), /The site was not told about v1\.2\.3/);
  });

  test('the script tells nobody and writes no summary for a nightly', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tell-site-'));
    const summary = join(dir, 'summary.md');
    const env = { ...process.env, GITHUB_STEP_SUMMARY: summary, [TOKEN_SECRET]: 't0k' };
    const r = spawnSync(process.execPath, [SCRIPT, '--tag', 'nightly-0.1.0-abc1234', '--site', SITE], { env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /is not a release: the site is not told/);
    assert.equal(existsSync(summary), false);
  });
});

describe('release.yml', () => {
  const yml = workflow('release.yml');
  const publish = yml.slice(yml.indexOf('\n  publish:\n'));
  const steps = publish.split(/\n(?= {6}- )/).filter((s) => s.startsWith('      - '));

  test('the last step tells the site, after the release is published', () => {
    const last = steps.at(-1);
    const published = steps.findIndex((s) => s.includes('gh release edit "$TAG" --draft=false --latest'));
    assert.equal(published, steps.length - 2, 'telling the site is the one step after publishing');
    assert.match(
      last,
      /run: node scripts\/release\/tell-site\.mjs --tag "\$\{\{ github\.ref_name \}\}" --site "\$\{\{ github\.repository_owner \}\}\/font-fu-site"\n?$/,
    );
    assert.ok(last.includes(SITE_REPO));
  });

  test('the step cannot fail the release', () => {
    assert.match(steps.at(-1), /\n {8}continue-on-error: true\n/);
  });

  test('the token is a secret of this repository and only this step has it', () => {
    assert.match(steps.at(-1), new RegExp(`${TOKEN_SECRET}: \\$\\{\\{ secrets\\.${TOKEN_SECRET} \\}\\}`));
    assert.equal(yml.split(`secrets.${TOKEN_SECRET}`).length - 1, 1, 'one step has the token');
  });

  test('the release workflow runs on release tags only', () => {
    assert.match(yml, /\non:\n {2}push:\n {4}tags: \['v\*'\]\n/);
  });
});

test('a nightly tells nobody: no other workflow sends the signal or has the token', () => {
  for (const file of readdirSync(join(ROOT, '.github', 'workflows'))) {
    if (file === 'release.yml') continue;
    const text = workflow(file);
    assert.ok(!text.includes('tell-site'), `${file} runs tell-site`);
    assert.ok(!text.includes(TOKEN_SECRET), `${file} has the token`);
    assert.ok(!/repos\/[^\s]+\/dispatches|repository_dispatch/.test(text), `${file} sends a dispatch`);
  }
});

test('docs/building.md names the token, its one repository and the way to run the site by hand', () => {
  const docs = read('docs', 'building.md');
  const section = docs.slice(docs.indexOf('## The site follows every release'));
  assert.ok(docs.includes('## The site follows every release'));
  assert.match(section, new RegExp(`\`${TOKEN_SECRET}\``));
  assert.match(section, new RegExp(`only \`${SITE_REPO}\``));
  assert.match(section, new RegExp(`gh workflow run ${SITE_WORKFLOW.replace('.', '\\.')} --repo [\\w-]+/${SITE_REPO} --ref main`));
});
