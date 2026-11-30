import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

// E59.12: every language fits. For each catalog in src/locales (a catalog added later is
// swept by being there) and at the default interface size and at 150 per cent, the sweep
// opens the library, the family page, Settings (every section), Duplicates, Problems, the
// Studio and the first-run setup, and asserts on each:
// - no horizontal overflow of the page;
// - no button or tab whose label is cut off (wider than its box, or ellipsed);
// - every control of a toolbar (the top bar, a `role="toolbar"`) inside the window and
//   inside every box that clips it, so it can be seen and reached.
// A finding is fixed in the layout (room for a longer word), never by a shorter translation.

const font = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

const TAGS = readdirSync(fileURLToPath(new URL('../src/locales/', import.meta.url)))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.slice(0, -'.json'.length))
  .sort();

const SIZES = [
  { size: 'default', label: '100 %' },
  { size: 'extraLarge', label: '150 %' },
] as const;

const SETTINGS_SECTIONS = [
  'sources',
  'activation',
  'appearance',
  'languages',
  'catalogs',
  'advanced',
  'localApi',
  'mcp',
  'about',
];

/** The views of the sweep: a name and the address that opens it. */
const VIEWS: { name: string; url: string; ready: string }[] = [
  { name: 'library', url: '/#/', ready: '[data-top-bar]' },
  { name: 'family page', url: '/#/family/1?face=1', ready: '[data-section]' },
  ...SETTINGS_SECTIONS.map((section) => ({
    name: `Settings › ${section}`,
    url: `/#/settings?section=${section}`,
    ready: '.panel [data-section-heading]',
  })),
  { name: 'Duplicates', url: '/#/duplicates', ready: 'h1' },
  { name: 'Problems', url: '/#/problems', ready: '[data-testid="problem-row"]' },
  { name: 'Studio', url: '/#/studio?face=1', ready: 'section[aria-label], [role="region"]' },
  { name: 'first-run setup', url: '/?mockSetup=first#/', ready: '[data-testid="setup"]' },
];

interface Finding {
  kind: 'overflow' | 'cut' | 'unreachable';
  what: string;
}

/** What does not fit on the page now. Runs in the page. */
function findings(page: Page): Promise<Finding[]> {
  return page.evaluate(() => {
    const out: { kind: 'overflow' | 'cut' | 'unreachable'; what: string }[] = [];
    // Boxes that scroll sideways on purpose, in every language: library data (the font
    // list, a glyph grid) and the Studio's paper, a page at its printed size (`.paged`).
    const DATA_BOXES =
      '[role="tree"], [role="grid"], [role="listbox"], .fm-true-size, .layout.paged';
    const root = document.documentElement;
    const width = root.clientWidth;
    if (root.scrollWidth > width + 1) {
      // Name the outermost element that reaches past the window, so the finding says where.
      const past = [...document.body.querySelectorAll('*')].filter(
        (el) => el.getBoundingClientRect().right > width + 1,
      );
      const outer = past.find((el) => !past.includes(el.parentElement!));
      const where = outer ? `${outer.tagName.toLowerCase()}.${[...outer.classList].join('.')}` : '';
      out.push({ kind: 'overflow', what: `page ${root.scrollWidth} > ${width} at ${where}` });
    }

    const shown = (el: Element): boolean => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return false;
      const style = getComputedStyle(el);
      return style.visibility !== 'hidden' && !el.closest('[hidden], [inert]');
    };
    const where = (el: Element) => `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}`;

    // A pane that scrolls on its own (Settings', Duplicates' and Problems' `.main` scroll
    // vertically, so they scroll sideways too) hides an overflow from the page: every box
    // that scrolls, and every view's main pane even when it clips, must be as wide as its content.
    for (const el of document.body.querySelectorAll('*')) {
      if (!shown(el) || el.closest(DATA_BOXES)) continue;
      const x = getComputedStyle(el).overflowX;
      const scrolls = x === 'auto' || x === 'scroll';
      const pane = el.matches('main, .main') && (x === 'hidden' || x === 'clip');
      if ((scrolls || pane) && el.scrollWidth > el.clientWidth + 1)
        out.push({
          kind: 'overflow',
          what: `${where(el)} ${el.scrollWidth} > ${el.clientWidth}`,
        });
    }
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''} "${(
        el.getAttribute('aria-label') ??
        el.textContent ??
        ''
      )
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 60)}"`;

    // Library data is not UI text: font names, samples and previews may be ellipsed.
    const DATA = '[role="tree"], [role="grid"], [role="listbox"], .fm-true-size, [data-face], bdi';

    // A label is cut when an element that holds its text is wider inside than its box
    // and clips (overflow hidden or an ellipsis).
    const clipped = (el: Element): boolean => {
      const style = getComputedStyle(el);
      const clips =
        style.overflowX === 'hidden' ||
        style.overflowX === 'clip' ||
        style.textOverflow === 'ellipsis';
      return clips && el.scrollWidth > el.clientWidth + 1;
    };
    for (const el of document.querySelectorAll(
      'button, [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="combobox"], a[href]',
    )) {
      if (!shown(el) || el.closest(DATA)) continue;
      if (!el.textContent?.trim()) continue;
      const parts = [el, ...el.querySelectorAll('*')].filter(
        // Text for screen readers only (`sr-only`) is clipped on purpose.
        (p) =>
          !p.closest(DATA) &&
          !p.closest('.sr-only') &&
          p.getBoundingClientRect().width > 1 &&
          p.textContent?.trim(),
      );
      if (parts.some(clipped)) out.push({ kind: 'cut', what: name(el) });
    }

    // Every control of a toolbar is inside the window and inside every box that clips it.
    for (const bar of document.querySelectorAll('[data-top-bar], [role="toolbar"]')) {
      if (!shown(bar)) continue;
      for (const el of bar.querySelectorAll(
        'button, input, select, [role="combobox"], [role="slider"], [role="radio"], a[href]',
      )) {
        if (!shown(el)) continue;
        const r = el.getBoundingClientRect();
        let inside = r.left >= -1 && r.right <= width + 1;
        for (let a = el.parentElement; inside && a && a !== document.body; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
          const b = a.getBoundingClientRect();
          inside = r.left >= b.left - 1 && r.right <= b.right + 1;
        }
        if (!inside) out.push({ kind: 'unreachable', what: name(el) });
      }
    }
    return out;
  });
}

for (const tag of TAGS) {
  for (const { size, label } of SIZES) {
    test(`${tag} at ${label}: every view fits, no label is cut, every toolbar control is reachable`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.route('**/fmfont/*', (route) =>
        route.fulfill({ status: 200, contentType: 'font/ttf', body: font }),
      );
      await page.addInitScript(
        ([language, interfaceSize]) =>
          sessionStorage.setItem(
            'fm.mock.settings.v1',
            JSON.stringify({ language, interfaceSize }),
          ),
        [tag, size] as const,
      );
      const all: string[] = [];
      for (const view of VIEWS) {
        await page.goto(view.url);
        await expect(page.locator('html')).toHaveAttribute('lang', tag);
        await expect(page.locator(view.ready).first(), view.name).toBeVisible();
        // The fonts and a transition settle.
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(150);
        for (const f of await findings(page)) all.push(`${view.name}: ${f.kind} ${f.what}`);
      }
      expect(all).toEqual([]);
    });
  }
}

// The sweep's checks can fail (E59.12 review): each one reports a defect planted on a page.
test('the sweep reports an overflow inside a pane, a cut label and an unreachable toolbar control', async ({
  page,
}) => {
  await page.goto('/#/settings?section=appearance');
  await expect(page.locator('.panel [data-section-heading]')).toBeVisible();
  expect(await findings(page)).toEqual([]);
  await page.evaluate(() => {
    // A line wider than Settings' own scrolling pane: the page itself stays as wide as the window.
    const wide = document.createElement('p');
    wide.style.whiteSpace = 'nowrap';
    wide.textContent = 'Überbreite '.repeat(60);
    document.querySelector('.panel [data-section-heading]')!.after(wide);
    // A button whose label is ellipsed.
    const cut = document.createElement('button');
    cut.style.cssText =
      'width: 40px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap';
    cut.textContent = 'Einstellungen speichern';
    wide.after(cut);
    // A toolbar whose last control is past the window.
    const bar = document.createElement('div');
    bar.setAttribute('role', 'toolbar');
    bar.style.cssText =
      'position: fixed; inset-block-start: 0; inset-inline-start: 0; width: 100px';
    const far = document.createElement('button');
    far.textContent = 'Weit';
    far.style.cssText = 'position: relative; inset-inline-start: 5000px';
    bar.append(far);
    document.body.append(bar);
  });
  const kinds = (await findings(page)).map((f) => f.kind);
  expect(kinds).toContain('overflow');
  expect(kinds).toContain('cut');
  expect(kinds).toContain('unreachable');
  // The page itself did not widen: only the pane check sees the long line.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
});
