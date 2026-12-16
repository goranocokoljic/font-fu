#!/usr/bin/env node
// A published release tells the site (E64.7). The last step of the release workflow
// (.github/workflows/release.yml, publish job) sends a `repository_dispatch` named
// `release` with the tag to the site repository (font-fu-site), whose one workflow then
// builds the site from the latest release and deploys it.
//
//   SITE_DISPATCH_TOKEN=… node scripts/release/tell-site.mjs --tag v1.2.3 --site <owner>/font-fu-site
//
// Telling the site never fails the release: the release is already public when this
// runs. When the signal cannot be sent (no token, a refused token, no network), the
// script writes to the job summary ($GITHUB_STEP_SUMMARY) that the site was not told and
// how to run the site's workflow by hand, and still exits 0. A tag that is not a release
// (a nightly, `nightly-…`) tells nobody.
//
// The token (the repository secret SITE_DISPATCH_TOKEN) is a fine-grained personal
// access token for the one repository font-fu-site with the one permission GitHub asks
// for this call, Contents: read and write (docs/building.md, "The site follows every
// release").

import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The name of the signal; the site's workflow listens for `repository_dispatch: types: [release]`. */
export const EVENT = 'release';
/** The site repository's name; its owner is the owner of this repository. */
export const SITE_REPO = 'font-fu-site';
/** The site's one workflow, which a person can also run by hand. */
export const SITE_WORKFLOW = 'deploy.yml';
/** The secret that holds the token. */
export const TOKEN_SECRET = 'SITE_DISPATCH_TOKEN';

/** A release tag: vX.Y.Z. A nightly (`nightly-0.1.0-abc1234`) is not one. */
const RELEASE_TAG = /^v\d+\.\d+\.\d+$/;

/** Whether `tag` is a release that tells the site. */
export function isReleaseTag(tag) {
  return RELEASE_TAG.test(tag ?? '');
}

/** The GitHub API request that sends the signal: `{ url, init }` for fetch. */
export function dispatchRequest({ site, tag, token }) {
  return {
    url: `https://api.github.com/repos/${site}/dispatches`,
    init: {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'font-fu-release',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ event_type: EVENT, client_payload: { tag } }),
    },
  };
}

/** The job summary when the site was not told: why, and how to run its workflow by hand. */
export function notToldSummary({ site, tag, reason }) {
  return [
    `## The site was not told about ${tag}`,
    '',
    `The release is published. The \`${EVENT}\` signal to ${site} was not sent: ${reason}.`,
    'The site still shows the release before this one.',
    '',
    'Run the site\'s workflow by hand. It builds the site from the latest release, so this is the same as the signal:',
    '',
    `- In the browser: https://github.com/${site}/actions/workflows/${SITE_WORKFLOW} → **Run workflow** on \`main\`.`,
    `- Or in a terminal: \`gh workflow run ${SITE_WORKFLOW} --repo ${site} --ref main\``,
    '',
    `If the token is the cause, renew the secret \`${TOKEN_SECRET}\` of this repository (docs/building.md, "The site follows every release").`,
    '',
  ].join('\n');
}

/**
 * Sends the signal. Never throws: returns `{ told: true }`, `{ told: false, skipped: true }`
 * for a tag that is not a release, or `{ told: false, reason }`.
 */
export async function tellSite({ site, tag, token, fetch = globalThis.fetch, timeoutMs = 30_000 }) {
  if (!isReleaseTag(tag)) return { told: false, skipped: true };
  if (!token) return { told: false, reason: `the secret ${TOKEN_SECRET} is not set` };
  const { url, init } = dispatchRequest({ site, tag, token });
  try {
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 204) return { told: true };
    let detail = '';
    try {
      detail = String((await res.json())?.message ?? '');
    } catch {
      // no JSON body: the status says enough
    }
    return { told: false, reason: `GitHub answered ${res.status}${detail ? ` (${detail})` : ''}` };
  } catch (e) {
    return { told: false, reason: `the request failed (${e?.message ?? e})` };
  }
}

function arg(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

async function main(argv) {
  const tag = arg(argv, '--tag');
  const site = arg(argv, '--site');
  if (!tag || !site) {
    console.error('usage: tell-site.mjs --tag <tag> --site <owner>/<repo>  (token in $SITE_DISPATCH_TOKEN)');
    return 2;
  }
  const result = await tellSite({ site, tag, token: process.env[TOKEN_SECRET] });
  if (result.skipped) {
    console.log(`${tag} is not a release: the site is not told.`);
  } else if (result.told) {
    console.log(`Sent the ${EVENT} signal for ${tag} to ${site}.`);
  } else {
    const summary = notToldSummary({ site, tag, reason: result.reason });
    console.log(`::warning title=The site was not told::${result.reason}. See the job summary.`);
    console.log(summary);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2));
}
