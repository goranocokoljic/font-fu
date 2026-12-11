import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { WEB_GROUPS, buildWeb, describe, renderWebPage, unlisted } from './build-web.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'fm-docs-web-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const out = join(tmp, 'web');
const built = buildWeb({ out });

test('every page of docs/user is in exactly one group of the website', () => {
  assert.deepEqual(unlisted(), []);
  const slugs = WEB_GROUPS.flatMap((g) => g.pages);
  assert.equal(new Set(slugs).size, slugs.length);
});

test('the website starts with the installation and the first start', () => {
  assert.deepEqual(built.pages.slice(0, 2).map((p) => p.title), ['Install Font Fu', 'The first start']);
});

test('docs.json lists every page with a title, a description and its headings', () => {
  const index = JSON.parse(readFileSync(join(out, 'docs.json'), 'utf8'));
  assert.deepEqual(index.groups, WEB_GROUPS);
  for (const p of index.pages) {
    assert.ok(p.title, p.slug);
    assert.ok(p.description.length > 20 && p.description.length <= 156, `${p.slug}: ${p.description.length}`);
    assert.ok(readFileSync(join(out, p.file), 'utf8').startsWith('<h1'), p.slug);
  }
  assert.ok(index.pages.find((p) => p.slug === 'install').headings.some((h) => h.id === 'windows'));
});

test('links between pages lead to /docs/<page>/, with the part of the page', () => {
  const html = readFileSync(join(out, 'install.html'), 'utf8');
  assert.match(html, /<a href="\/docs\/first-start\/">The first start<\/a>/);
  assert.match(html, /<a href="\/docs\/getting-started\/#get-updates">Get updates<\/a>/);
  assert.doesNotMatch(html, /\.html"/);
});

test('a link to a web address stays a link on the website', () => {
  const { html } = renderWebPage('# T\n\nGet it from [fontfu.app](https://fontfu.app) today.\n', []);
  assert.match(html, /Get it from <a href="https:\/\/fontfu\.app">fontfu\.app<\/a> today\./);
});

test('a link to a page that the website does not have stops the build', () => {
  assert.throws(() => renderWebPage('# T\n\nSee [x](nowhere.md).\n', ['install']), /nowhere\.md/);
});

test('a description is the first paragraph, cut at a word', () => {
  assert.equal(describe('<h1>T</h1><p>Short <strong>text</strong>.</p>'), 'Short text.');
  const long = describe(`<p>${'word '.repeat(60)}</p>`);
  assert.ok(long.length <= 156 && long.endsWith('…'));
});
