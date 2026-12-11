#!/usr/bin/env node
// Builds the user docs (docs/user/*.md) for the website (fontfu.app/docs/).
//
//   node scripts/docs/build-web.mjs --out <dir>
//
// The website shows more pages than the Help menu of the app, in groups, and wraps them
// in its own header and navigation. So this writes no whole pages: one HTML fragment per
// page and a `docs.json` that lists the groups, and for each page its title, its
// description (the first paragraph) and its `##` headings. The site repository's
// build.mjs reads that folder (`--docs <dir>`), or the same files zipped on a release.
//
// The Help pages of the app are built by build-site.mjs and are not changed by this.
// What differs here: links to other pages become `/docs/<slug>/`, and links to web
// addresses stay links (the app's Help shows them as plain text, to stay offline).

import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCE_DIR } from './build-site.mjs';
import { escapeHtml, renderMarkdown } from './markdown.mjs';

/**
 * The pages of the website's docs, in reading order, by group. Every file of
 * docs/user is in exactly one group (web.test.mjs checks it), so a new page
 * cannot be forgotten here.
 */
export const WEB_GROUPS = [
  { title: 'Start', pages: ['install', 'first-start', 'getting-started'] },
  { title: 'Your library', pages: ['sources', 'duplicates'] },
  { title: 'Using fonts', pages: ['activation', 'adobe-plugins', 'shared-libraries'] },
  { title: 'Settings and more', pages: ['keyboard-shortcuts', 'cli', 'mcp'] },
];

const text = (html) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

/** At most 155 characters, cut at a word, for search engines and link previews. */
export function describe(html) {
  const first = /<p>([\s\S]*?)<\/p>/.exec(html);
  const s = first ? text(first[1]) : '';
  if (s.length <= 155) return s;
  return `${s.slice(0, 153).replace(/\s+\S*$/, '').replace(/[,;:]$/, '')}…`;
}

/** Renders one page for the web. `slugs` are the pages that exist. */
export function renderWebPage(source, slugs) {
  // Web links are taken out before the Help renderer sees them (it would drop them)
  // and put back as real links afterwards.
  const links = [];
  const marked = source.replace(/\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (_, label, href) => {
    links.push({ label, href });
    return `⟦${links.length - 1}⟧`;
  });
  const { html, title } = renderMarkdown(marked);
  let out = html.replace(/href="([a-z0-9-]+)\.html(#[\w-]*)?"/g, (all, slug, part) => {
    if (!slugs.includes(slug)) throw new Error(`a link leads to ${slug}.md, which is not a page of the website's docs`);
    return `href="/docs/${slug}/${part ?? ''}"`;
  });
  out = out.replace(/⟦(\d+)⟧/g, (_, n) => {
    const { label, href } = links[Number(n)];
    return `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
  });
  const headings = [...out.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)].map((m) => ({ id: m[1], text: text(m[2]) }));
  // A title is text: the code marks of a heading such as The `fm` command line go.
  return { html: out, title: title?.replaceAll('`', '') ?? null, headings, description: describe(out) };
}

/**
 * Writes `<slug>.html` for every page of `groups` and `docs.json` into `out`
 * (emptied first). Returns what `docs.json` holds.
 */
export function buildWeb({ src = SOURCE_DIR, out, groups = WEB_GROUPS } = {}) {
  const slugs = groups.flatMap((g) => g.pages);
  const pages = slugs.map((slug) => {
    let page;
    try {
      page = renderWebPage(readFileSync(join(src, `${slug}.md`), 'utf8'), slugs);
    } catch (e) {
      throw new Error(`docs/user/${slug}.md: ${e.message}`);
    }
    if (!page.title) throw new Error(`docs/user/${slug}.md has no "# Title" line`);
    if (!page.description) throw new Error(`docs/user/${slug}.md has no first paragraph to describe it`);
    return { slug, ...page };
  });
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const p of pages) writeFileSync(join(out, `${p.slug}.html`), `${p.html}\n`);
  const index = {
    groups,
    pages: pages.map(({ slug, title, description, headings }) => ({ slug, title, description, file: `${slug}.html`, headings })),
  };
  writeFileSync(join(out, 'docs.json'), `${JSON.stringify(index, null, 2)}\n`);
  return index;
}

/** The pages of docs/user that no group lists. */
export function unlisted(src = SOURCE_DIR, groups = WEB_GROUPS) {
  const listed = new Set(groups.flatMap((g) => g.pages));
  return readdirSync(src)
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.slice(0, -3))
    .filter((slug) => !listed.has(slug));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const at = process.argv.indexOf('--out');
  if (at < 0 || !process.argv[at + 1]) {
    console.error('usage: node scripts/docs/build-web.mjs --out <dir>');
    process.exit(2);
  }
  const out = resolve(process.argv[at + 1]);
  const built = buildWeb({ out });
  console.log(`docs for the website: ${built.pages.length} pages in ${built.groups.length} groups -> ${out}`);
}
