import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { buildSite, PAGES, SOURCE_DIR } from './build-site.mjs';
import { WEB_GROUPS, buildWeb, describe, pictureSize, renderWebPage, unlisted } from './build-web.mjs';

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

test('docs.json gives each page its address and its place in the reading order', () => {
  const index = JSON.parse(readFileSync(join(out, 'docs.json'), 'utf8'));
  assert.deepEqual(index.pages.map((p) => p.slug), WEB_GROUPS.flatMap((g) => g.pages));
  index.pages.forEach((p, i) => {
    assert.equal(p.address, `/docs/${p.slug}/`);
    assert.equal(p.order, i + 1);
  });
});

test('every link between pages of the website leads to a page and a heading it has', () => {
  const index = JSON.parse(readFileSync(join(out, 'docs.json'), 'utf8'));
  const bySlug = new Map(index.pages.map((p) => [p.slug, readFileSync(join(out, p.file), 'utf8')]));
  for (const [slug, html] of bySlug) {
    for (const [, target, part] of html.matchAll(/href="\/docs\/([a-z0-9-]+)\/(?:#([^"]+))?"/g)) {
      assert.ok(bySlug.has(target), `${slug} links to missing /docs/${target}/`);
      if (part) assert.ok(bySlug.get(target).includes(`id="${part}"`), `${slug} links to missing /docs/${target}/#${part}`);
    }
  }
});

test('links between pages lead to /docs/<page>/, with the part of the page', () => {
  const html = readFileSync(join(out, 'install.html'), 'utf8');
  assert.match(html, /<a href="\/docs\/first-start\/">The first start<\/a>/);
  assert.match(html, /<a href="\/docs\/updates\/">Updates<\/a>/);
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

// ---- pictures (dev-docs/docs-screenshots.md) ------------------------------------------

/** The first bytes of a PNG of that size: all that the build reads of a picture. */
function png(width, height) {
  const b = Buffer.alloc(33);
  b.write('\x89PNG\r\n\x1a\n', 0, 'latin1');
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

/** A folder of pages with one page `one.md` and the pictures of `files`. */
function site(name, page, files = {}) {
  const src = join(tmp, name);
  mkdirSync(join(src, 'img'), { recursive: true });
  writeFileSync(join(src, 'one.md'), page);
  for (const [file, data] of Object.entries(files)) writeFileSync(join(src, 'img', file), data);
  return { src, out: join(tmp, `${name}-out`), groups: [{ title: 'G', pages: ['one'] }] };
}

test('a picture line becomes a figure with the size at half the pixels, and the file is copied', () => {
  const s = site(
    'pic',
    '# One\n\nText of the page.\n\n![Three "folders" & more](img/a-b.png "Each <one> shows its count.")\n',
    { 'a-b.png': png(2880, 1800) },
  );
  buildWeb(s);
  const html = readFileSync(join(s.out, 'one.html'), 'utf8');
  assert.ok(
    html.includes(
      '<figure><img src="/docs/img/a-b.png" alt="Three &quot;folders&quot; &amp; more" width="1440" height="900" loading="lazy">' +
        '<figcaption>Each &lt;one&gt; shows its count.</figcaption></figure>',
    ),
    html,
  );
  assert.deepEqual(readFileSync(join(s.out, 'img', 'a-b.png')), png(2880, 1800));
});

test('a picture without a caption has no figcaption', () => {
  const s = site('nocap', '# One\n\nText of the page.\n\n![The list](img/list.png)\n', { 'list.png': png(100, 51) });
  buildWeb(s);
  const html = readFileSync(join(s.out, 'one.html'), 'utf8');
  assert.match(html, /<figure><img src="\/docs\/img\/list\.png" alt="The list" width="50" height="26" loading="lazy"><\/figure>/);
});

test('the build stops when a page names a picture that is not in img/', () => {
  const s = site('missing', '# One\n\nText of the page.\n\n![The list](img/not-there.webp)\n');
  assert.throws(() => buildWeb(s), /one\.md: the picture img\/not-there\.webp is not in docs\/user\/img\//);
  assert.equal(existsSync(s.out), false);
});

test('the build stops when a picture has no description', () => {
  const s = site('noalt', '# One\n\nText of the page.\n\n![ ](img/list.png "A caption.")\n', { 'list.png': png(10, 10) });
  assert.throws(() => buildWeb(s), /one\.md: the picture img\/list\.png has no description/);
});

test('the build stops when a file in img/ is used by no page', () => {
  const s = site('unused', '# One\n\nText of the page.\n\n![The list](img/list.png)\n', {
    'list.png': png(10, 10),
    'left-over.png': png(10, 10),
  });
  assert.throws(() => buildWeb(s), /pictures that no page shows: left-over\.png/);
});

test('the build stops on a picture outside img/ or with a name that is not lower case with dashes', () => {
  for (const src of ['../secret.png', 'https://example.com/a.png', 'img/My Shot.png', 'img/a.gif']) {
    assert.throws(() => renderWebPage(`# T\n\n![x](${src})\n`, []), /is not img\/<name>\.webp/, src);
  }
});

test('the size of a picture is read from PNG and from the three kinds of WebP', () => {
  assert.deepEqual(pictureSize(png(2880, 1800)), { width: 2880, height: 1800 });
  const webp = (kind, fill) => {
    const b = Buffer.alloc(40);
    b.write('RIFF', 0, 'latin1');
    b.write('WEBP', 8, 'latin1');
    b.write(kind, 12, 'latin1');
    fill(b);
    return b;
  };
  // Lossy: 14 bits each at bytes 26 and 28.
  assert.deepEqual(pictureSize(webp('VP8 ', (b) => (b.writeUInt16LE(2880, 26), b.writeUInt16LE(1800, 28)))), { width: 2880, height: 1800 });
  // Lossless: width-1 and height-1 in 14 bits each from byte 21.
  assert.deepEqual(pictureSize(webp('VP8L', (b) => b.writeUInt32LE((2880 - 1) | ((1800 - 1) << 14), 21))), { width: 2880, height: 1800 });
  // Extended: width-1 and height-1 in 3 bytes each from byte 24.
  assert.deepEqual(pictureSize(webp('VP8X', (b) => (b.writeUIntLE(2879, 24, 3), b.writeUIntLE(1799, 27, 3)))), { width: 2880, height: 1800 });
  assert.equal(pictureSize(Buffer.from('not a picture at all, only some text here')), null);
});

test('the pages of docs/user show every picture of docs/user/img, each with its real size', () => {
  const files = readdirSync(join(SOURCE_DIR, 'img'));
  assert.ok(files.length > 0);
  assert.deepEqual(readdirSync(join(out, 'img')).sort(), [...files].sort());
  const html = built.pages.map((p) => readFileSync(join(out, p.file), 'utf8')).join('\n');
  for (const f of files) {
    const size = pictureSize(readFileSync(join(SOURCE_DIR, 'img', f)));
    const tag = new RegExp(`<img src="/docs/img/${f}" alt="[^"]{20,}" width="${Math.round(size.width / 2)}" height="${Math.round(size.height / 2)}" loading="lazy">`);
    assert.match(html, tag, f);
  }
});

test('the Help of the app has no trace of the pictures', () => {
  const help = join(tmp, 'help');
  buildSite({ out: help });
  assert.equal(existsSync(join(help, 'img')), false);
  const withPictures = PAGES.filter((slug) => /^!\[/m.test(readFileSync(join(SOURCE_DIR, `${slug}.md`), 'utf8')));
  assert.ok(withPictures.length > 0, 'a Help page has a picture line in its source');
  for (const f of readdirSync(help)) {
    assert.doesNotMatch(readFileSync(join(help, f), 'utf8'), /<img|<figure|figcaption|img\/|\.webp|!\[/, f);
  }
});
