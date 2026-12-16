#!/usr/bin/env node
// Builds the user docs (docs/user/*.md) for the website (fontfu.app/docs/).
//
//   node scripts/docs/build-web.mjs --out <dir>
//
// The website shows more pages than the Help menu of the app, in groups, and wraps them
// in its own header and navigation. So this writes no whole pages: one HTML fragment per
// page and a `docs.json` that lists the groups, and for each page its title, its
// address (`/docs/<slug>/`), its place in the reading order, its description (the first
// paragraph) and its `##` headings. The site repository's
// build.mjs reads that folder (`--docs <dir>`), or the same files zipped on a release.
//
// The Help pages of the app are built by build-site.mjs and are not changed by this.
// What differs here: links to other pages become `/docs/<slug>/`, and links to web
// addresses stay links (the app's Help shows them as plain text, to stay offline).
//
// Pictures are here only (dev-docs/docs-screenshots.md). A line
// `![description](img/file.webp "caption")` becomes a <figure>, with the width and height
// read from the file, and docs/user/img/ is copied to `img/` of the output; the site serves
// it at /docs/img/. The build stops when a page names a picture that is not there, when a
// description is empty, and when a file of docs/user/img/ is used by no page.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SOURCE_DIR } from './build-site.mjs';
import { escapeHtml, pictureLine, renderMarkdown } from './markdown.mjs';

/**
 * The pages of the website's docs, in reading order, by group. Every file of
 * docs/user is in exactly one group (web.test.mjs checks it), so a new page
 * cannot be forgotten here.
 */
export const WEB_GROUPS = [
  { title: 'Start', pages: ['install', 'first-start', 'getting-started'] },
  { title: 'Find and look', pages: ['find-fonts', 'letters', 'similar', 'views', 'family-page'] },
  { title: 'Try fonts on a page', pages: ['layouts', 'pairing-studio'] },
  { title: 'Your library', pages: ['sources', 'collections', 'catalogs', 'duplicates', 'problems'] },
  { title: 'Using fonts', pages: ['activation', 'adobe-plugins', 'shared-libraries'] },
  { title: 'Settings and more', pages: ['settings', 'updates', 'keyboard-shortcuts', 'cli', 'mcp'] },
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

/** The pictures are made at device scale 2: a file is shown at half its pixel size. */
export const PICTURE_SCALE = 2;

/**
 * The pixel size of a PNG or WebP file, read from its first bytes; `null` for anything
 * else. WebP has three kinds of header: lossy (VP8), lossless (VP8L) and extended (VP8X).
 */
export function pictureSize(data) {
  if (data.length >= 24 && data.toString('latin1', 1, 4) === 'PNG') {
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  if (data.length < 30 || data.toString('latin1', 0, 4) !== 'RIFF' || data.toString('latin1', 8, 12) !== 'WEBP') {
    return null;
  }
  const kind = data.toString('latin1', 12, 16);
  if (kind === 'VP8 ') {
    return { width: data.readUInt16LE(26) & 0x3fff, height: data.readUInt16LE(28) & 0x3fff };
  }
  if (kind === 'VP8L') {
    const bits = data.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === 'VP8X') {
    return { width: data.readUIntLE(24, 3) + 1, height: data.readUIntLE(27, 3) + 1 };
  }
  return null;
}

/** The <figure> of a picture line. `imgDir` holds the files; `used` collects their names. */
function figure({ alt, src, caption }, imgDir, used) {
  const m = /^img\/([a-z0-9-]+\.(?:webp|png))$/.exec(src);
  if (!m) throw new Error(`the picture ${src} is not img/<name>.webp (lower case, words joined by -)`);
  const file = m[1];
  if (!alt) throw new Error(`the picture ${src} has no description in the square brackets`);
  if (!imgDir || !existsSync(join(imgDir, file))) throw new Error(`the picture ${src} is not in docs/user/img/`);
  const size = pictureSize(readFileSync(join(imgDir, file)));
  if (!size) throw new Error(`the picture ${src} is not a WebP or PNG file`);
  used?.add(file);
  const width = Math.round(size.width / PICTURE_SCALE);
  const height = Math.round(size.height / PICTURE_SCALE);
  const img = `<img src="/docs/img/${file}" alt="${escapeHtml(alt)}" width="${width}" height="${height}" loading="lazy">`;
  return `<figure>${img}${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ''}</figure>`;
}

/**
 * Renders one page for the web. `slugs` are the pages that exist; `imgDir` is the folder
 * of the pictures, and `used` (a Set) takes the name of each file the page shows.
 */
export function renderWebPage(source, slugs, { imgDir, used } = {}) {
  // Web links are taken out before the Help renderer sees them (it would drop them)
  // and put back as real links afterwards.
  const links = [];
  // (Not a picture line: `![…](https://…)` stays, so the picture check refuses it.)
  const marked = source.replace(/(?<!!)\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g, (_, label, href) => {
    links.push({ label, href });
    return `⟦${links.length - 1}⟧`;
  });
  // A line that starts like a picture and is not one (a space in the file name, text after
  // it) would show as text: stop instead.
  let fenced = false;
  for (const line of source.split(/\r?\n/)) {
    if (/^```/.test(line)) fenced = !fenced;
    else if (!fenced && /^\s*!\[/.test(line) && !pictureLine(line)) {
      throw new Error(`the picture line ${line.trim()} is not img/<name>.webp with a description, alone on its line`);
    }
  }
  const { html, title } = renderMarkdown(marked, { picture: (p) => figure(p, imgDir, used) });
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
 * (emptied first), and copies the pictures of `<src>/img/` to `<out>/img/`. Returns what
 * `docs.json` holds.
 */
export function buildWeb({ src = SOURCE_DIR, out, groups = WEB_GROUPS } = {}) {
  const slugs = groups.flatMap((g) => g.pages);
  const imgDir = join(src, 'img');
  const used = new Set();
  const pages = slugs.map((slug) => {
    let page;
    try {
      page = renderWebPage(readFileSync(join(src, `${slug}.md`), 'utf8'), slugs, { imgDir, used });
    } catch (e) {
      throw new Error(`docs/user/${slug}.md: ${e.message}`, { cause: e });
    }
    if (!page.title) throw new Error(`docs/user/${slug}.md has no "# Title" line`);
    if (!page.description) throw new Error(`docs/user/${slug}.md has no first paragraph to describe it`);
    return { slug, ...page };
  });
  const files = existsSync(imgDir) ? readdirSync(imgDir).sort() : [];
  const unused = files.filter((f) => !used.has(f));
  if (unused.length) throw new Error(`docs/user/img/ has pictures that no page shows: ${unused.join(', ')}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  if (files.length) mkdirSync(join(out, 'img'));
  for (const f of files) copyFileSync(join(imgDir, f), join(out, 'img', f));
  for (const p of pages) writeFileSync(join(out, `${p.slug}.html`), `${p.html}\n`);
  const index = {
    groups,
    // `address` is where the site shows the page, `order` its place in the reading order.
    pages: pages.map(({ slug, title, description, headings }, i) => ({
      slug,
      title,
      address: `/docs/${slug}/`,
      order: i + 1,
      description,
      file: `${slug}.html`,
      headings,
    })),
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
  const pictures = existsSync(join(out, 'img')) ? readdirSync(join(out, 'img')).length : 0;
  console.log(`docs for the website: ${built.pages.length} pages in ${built.groups.length} groups, ${pictures} pictures -> ${out}`);
}
