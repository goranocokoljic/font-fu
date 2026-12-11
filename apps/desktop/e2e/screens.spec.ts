import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { wallFixtures } from '../src/api/mockWall';
import { compareRows } from './compare-pins';

const fixture = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../../fixtures/fonts/${path}`, import.meta.url)));
// Preview rows load face files from `/fmfont/<id>`. The wall library (the default here)
// serves each face its own fixture; other faces and libraries get one fixture for all.
const font = fixture('google-repo/asapsharp/AsapSharp[wdth,wght].ttf');
const wallFiles = wallFixtures();
const fontFiles = new Map<string, Buffer>();
const contentType = (path: string) => `font/${path.split('.').pop()}`;

// Screenshots for UI reviews (page.screenshot creates the folder): FM_SCREENS_DIR=<dir> FM_SCREENS_ROUTES=/,/other pnpm test:e2e --grep @screens
// A route may end in `@<key>` (e.g. `/?face=1@ControlOrMeta+k`): the key is pressed before the shot.
const dir = process.env.FM_SCREENS_DIR;
const routes = (process.env.FM_SCREENS_ROUTES ?? '/')
  .split(',')
  .map((r) => r.trim())
  .filter(Boolean);
// FM_SCREENS_TAB=Characters opens that section of the family page (a /family/1 route) before the shot.
const tab = process.env.FM_SCREENS_TAB;
// FM_SCREENS_GLYPH=U+0061 then searches the Characters section for it, opening its detail.
const glyph = process.env.FM_SCREENS_GLYPH;
// FM_SCREENS_COMPARE=JetBrains then opens "Compare with…" on that glyph, picks the first font found
// and closes the overlay, so the glyph popover shows the comparison.
const compareWith = process.env.FM_SCREENS_COMPARE;
// FM_SCREENS_COVERAGE=Polish then opens that language in the Characters section's coverage list and scrolls to it.
const coverageOf = process.env.FM_SCREENS_COVERAGE;
// FM_SCREENS_STORAGE='{"fm.views.v1":"..."}' seeds localStorage (view preferences) before the page loads.
const storage: Record<string, string> = JSON.parse(process.env.FM_SCREENS_STORAGE ?? '{}');
// FM_SCREENS_SESSION='{"fm.mock.settings.v1":"{\"theme\":\"dark\"}"}' seeds sessionStorage (the mock's saved settings).
const session: Record<string, string> = JSON.parse(process.env.FM_SCREENS_SESSION ?? '{}');
// FM_SCREENS_CLICK='Block 1 properties' clicks the first button whose name starts with it before the shot.
const click = process.env.FM_SCREENS_CLICK;
// FM_SCREENS_OPEN=Language opens the Select (a combobox) of that name, so its menu is in the shot.
const openSelect = process.env.FM_SCREENS_OPEN;
// FM_SCREENS_TEXT_MENU='Search fonts' types in that text field, selects a word and right-clicks it,
// so the text fields' own menu (E54.2) is in the shot.
const textMenu = process.env.FM_SCREENS_TEXT_MENU;
// FM_SCREENS_PIN=3 pins the first 3 list rows with C and opens Compare; FM_SCREENS_PIN_MODE=Overlay picks a mode.
const pinRows = Number(process.env.FM_SCREENS_PIN ?? 0);
const pinMode = process.env.FM_SCREENS_PIN_MODE;
// FM_SCREENS_QUICK=3 adds the first 3 list rows to the Quick Collection with B and opens its review.
const quickRows = Number(process.env.FM_SCREENS_QUICK ?? 0);
// FM_SCREENS_TAGS=Display,Body makes those tags on the first list row with T, then opens the
// multi-tagging panel for the first two rows (one mixed tag each).
const tagNames = (process.env.FM_SCREENS_TAGS ?? '').split(',').filter(Boolean);
// FM_SCREENS_COMMAND="Check a document's fonts" runs that command palette action before the shot.
const command = process.env.FM_SCREENS_COMMAND;
// FM_SCREENS_QUERY='?mockColor=1' sets MockApi options (the page URL before the hash).
/** The list's rows, or the grid's cards when the view is the grid. */
const listRows = (page: import('@playwright/test').Page) =>
  page.locator('[role="tree"][aria-label="Font list"] [role="treeitem"], .slot[role="option"]');

// The wall library (60 families, E40.2) unless the query names one: `?mockLibrary=small`
// keeps the three sample families.
const query = withWall(process.env.FM_SCREENS_QUERY ?? '');
const wall = new URLSearchParams(query).get('mockLibrary') === 'wall';

/** `query` with `mockLibrary=wall` added when it names no library. */
function withWall(q: string): string {
  const params = new URLSearchParams(q);
  if (!params.has('mockLibrary')) params.set('mockLibrary', 'wall');
  return `?${params.toString()}`;
}
// FM_SCREENS_LOCALE=ar-XB sets the browser's (the OS's) language: `ar-XB` shows the RTL chrome.
const locale = process.env.FM_SCREENS_LOCALE;
// FM_SCREENS_ROW=1 clicks that list row (1-based) after the page loads, before the route's key
// is pressed, so a key meant for the list (ArrowRight expands the family) reaches it.
// FM_SCREENS_TWISTY=4 clicks the open/fold twisty on that grid card (1-based).
const twistyCard = Number(process.env.FM_SCREENS_TWISTY ?? 0);
const rowIndex = Number(process.env.FM_SCREENS_ROW ?? 0);
// FM_SCREENS_SELECT=1,4,8 Ctrl/Cmd-clicks those list rows or grid cards (1-based): a
// multi-selection, with the selection bar (E44.1).
const selectRows = (process.env.FM_SCREENS_SELECT ?? '')
  .split(',')
  .map(Number)
  .filter((n) => n > 0);
// FM_SCREENS_HOVER=2 leaves the pointer over that list row (1-based) for the shot, so hover-only
// row actions (Find similar) are in it.
const hoverRow = Number(process.env.FM_SCREENS_HOVER ?? 0);
// FM_SCREENS_DRAG=Editorial takes the first selected card (or the first card) with the pointer
// and holds it over that sidebar collection for the shot: the drag tag, the faded cards, the
// ring and "31 → 34" (E44.2).
const dragTo = process.env.FM_SCREENS_DRAG;
// FM_SCREENS_COLLECTION=Empty makes a collection of that name in the sidebar and opens it
// (browser mode starts without collections).
const collectionName = process.env.FM_SCREENS_COLLECTION;
// FM_SCREENS_PREFIX=list names the files `<prefix>-<theme>-<w>x<h>.png` instead of using the
// route; only for a single-route run.
const prefix = process.env.FM_SCREENS_PREFIX;
// FM_SCREENS_THEMES=all (or paper,moss) shoots every scene under each of those built-in themes
// (E47.2, the review pass), named `<slug>-<theme id>-<scheme>-<w>x<h>.png`; unset, the saved
// theme (Paper) and the names without a theme id.
const themesDir = new URL('../../../data/themes/', import.meta.url);
/** The built-in themes, Paper (the default) first, from data/themes. */
function builtInThemes(): { id: string; light: { accent: string }; dark: { accent: string } }[] {
  return readdirSync(fileURLToPath(themesDir))
    .filter((f) => f.endsWith('.json') && f !== 'theme.schema.json')
    .map((f) => JSON.parse(readFileSync(fileURLToPath(new URL(f, themesDir)), 'utf8')))
    .sort(
      (a, b) => Number(b.id === 'paper') - Number(a.id === 'paper') || a.id.localeCompare(b.id),
    );
}
/** The themes a value of FM_SCREENS_THEMES names; unknown ids are an error, not a skip. */
function screensThemes(value: string | undefined) {
  const all = builtInThemes();
  const ids = (value ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (ids.includes('all')) return all;
  return ids.map((id) => {
    const theme = all.find((t) => t.id === id);
    if (!theme) throw new Error(`FM_SCREENS_THEMES: no built-in theme ${id}`);
    return theme;
  });
}
const shotThemes = screensThemes(process.env.FM_SCREENS_THEMES);
// The variables below serve the pictures of the website's docs (scripts/docs/shots.mjs).
// FM_SCREENS_SCALE=2 renders at that device scale: a 1440 x 900 viewport gives a 2880 x 1800 file.
const scale = Number(process.env.FM_SCREENS_SCALE ?? 0);
// FM_SCREENS_SCHEMES=light shoots only that color scheme (or `dark`, or both: `light,dark`).
const schemes = screensSchemes(process.env.FM_SCREENS_SCHEMES);
/** The color schemes a value of FM_SCREENS_SCHEMES names; both when it names none. */
function screensSchemes(value: string | undefined): ('light' | 'dark')[] {
  const named = (value ?? '').split(',').map((v) => v.trim());
  const found = (['light', 'dark'] as const).filter((s) => named.includes(s));
  return found.length ? found : ['light', 'dark'];
}
// FM_SCREENS_CLOCK=2026-12-01T10:00:00Z starts the page's clock at that time, so a text such as
// "Read 2 days ago" is the same in every run. The clock runs on until a `freeze` step.
const clock = process.env.FM_SCREENS_CLOCK;
// FM_SCREENS_STEPS='[{"click":"role=button[name=\"Continue\"]"}]' does those steps in order,
// after every other variable's work and before the shot. A step is one of:
//   { "pick": ["/a/folder"] }        the folders the mock's folder picker returns next
//   { "click": "<selector>" }        a Playwright selector (CSS, `role=…`, `text=…`)
//   { "hover": "<selector>" }
//   { "fill": ["<selector>", "text"] }
//   { "press": "Escape" }
//   { "see": "<selector>" }          wait until it is visible
//   { "wait": 300 }                  milliseconds, for a fade
//   { "freeze": true }               stop the page's clock (needs FM_SCREENS_CLOCK)
//   { "run": 450 }                   then let that many milliseconds of timers pass
type ScreenStep =
  | { pick: string[] }
  | { click: string }
  | { hover: string }
  | { fill: [string, string] }
  | { press: string }
  | { see: string }
  | { wait: number }
  | { freeze: true }
  | { run: number };
const steps: ScreenStep[] = JSON.parse(process.env.FM_SCREENS_STEPS ?? '[]');
// FM_SCREENS_CLIP='[data-testid="setup-folders"]' cuts the shot to the elements that selector
// finds (the box around all of them) with 16 px of their surroundings; several selectors are
// joined by ` | `; `x,y,width,height` cuts to that rectangle. Unset, the shot is the whole page.
const clipTo = process.env.FM_SCREENS_CLIP;
const CLIP_MARGIN = 16;
type Box = { x: number; y: number; width: number; height: number };
/** The box around `boxes` with the margin, kept inside a `width` x `height` page. */
function clipBox(boxes: Box[], width: number, height: number, margin = CLIP_MARGIN): Box {
  const left = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.x)) - margin));
  const top = Math.max(0, Math.floor(Math.min(...boxes.map((b) => b.y)) - margin));
  const right = Math.min(width, Math.ceil(Math.max(...boxes.map((b) => b.x + b.width)) + margin));
  const bottom = Math.min(
    height,
    Math.ceil(Math.max(...boxes.map((b) => b.y + b.height)) + margin),
  );
  return { x: left, y: top, width: right - left, height: bottom - top };
}
/** The rectangle FM_SCREENS_CLIP names on this page. */
async function screensClip(page: import('@playwright/test').Page, value: string): Promise<Box> {
  const vp = page.viewportSize()!;
  const rect = /^(\d+),(\d+),(\d+),(\d+)$/.exec(value.trim());
  if (rect) {
    const [x, y, width, height] = rect.slice(1).map(Number) as [number, number, number, number];
    return clipBox([{ x, y, width, height }], vp.width, vp.height, 0);
  }
  const boxes: Box[] = [];
  for (const selector of value.split(' | ')) {
    const found = page.locator(selector);
    await expect(found.first()).toBeVisible();
    for (const el of await found.all()) {
      const box = await el.boundingBox();
      if (box) boxes.push(box);
    }
  }
  return clipBox(boxes, vp.width, vp.height);
}
/** Does one step of FM_SCREENS_STEPS. */
async function doStep(page: import('@playwright/test').Page, step: ScreenStep): Promise<void> {
  if ('pick' in step) {
    await page.evaluate((paths) => {
      const w = window as unknown as { __fmMockPickFolders?: string[] };
      (w.__fmMockPickFolders ??= []).push(...paths);
    }, step.pick);
  } else if ('click' in step) await page.locator(step.click).first().click();
  else if ('hover' in step) await page.locator(step.hover).first().hover();
  else if ('fill' in step) await page.locator(step.fill[0]).first().fill(step.fill[1]);
  else if ('press' in step) await page.keyboard.press(step.press);
  else if ('see' in step) await expect(page.locator(step.see).first()).toBeVisible();
  else if ('wait' in step) await page.waitForTimeout(step.wait);
  else if ('freeze' in step) {
    // The clock runs on while this call travels: stop it one second ahead, never in the past.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  } else await page.clock.runFor(step.run);
}
// FM_SCREENS_VIEWPORTS=1280x800,1440x900 replaces the default viewports.
const defaultViewports = [
  { width: 1280, height: 800 },
  { width: 1000, height: 700 },
];
const viewports = (process.env.FM_SCREENS_VIEWPORTS ?? '')
  .split(',')
  .map((v) =>
    v
      .trim()
      .toLowerCase()
      .match(/^(\d+)x(\d+)$/),
  )
  .flatMap((m) => (m ? [{ width: Number(m[1]), height: Number(m[2]) }] : []));
if (!viewports.length) viewports.push(...defaultViewports);

/** Serves `/fmfont/<id>`: on the wall each face's own fixture, else one fixture for all. */
async function serveFonts(page: import('@playwright/test').Page) {
  await page.route('**/fmfont/*', (r) => {
    const id = Number(new URL(r.request().url()).pathname.split('/').pop());
    const path = wall ? wallFiles.get(id) : undefined;
    if (!path) return r.fulfill({ status: 200, contentType: 'font/ttf', body: font });
    if (!fontFiles.has(path)) fontFiles.set(path, fixture(path));
    return r.fulfill({ status: 200, contentType: contentType(path), body: fontFiles.get(path)! });
  });
}

// CI sets no FM_SCREENS_* and skips the shots below: these prove what the shots rely on.
test.describe('the screenshots default (E40.2)', () => {
  test.skip(!!process.env.FM_SCREENS_QUERY, 'FM_SCREENS_QUERY chooses another library');

  test('uses the wall and serves each face its own fixture', async ({ page }) => {
    await serveFonts(page);
    await page.goto(`/${query}#/`);
    const rows = page.getByRole('tree', { name: 'Font list' }).locator('[aria-level="1"]');
    await expect(rows.first()).toHaveAttribute('aria-label', /^Asap Sharp,/);
    await expect(rows.nth(1)).toHaveAttribute('aria-label', /^Crimson Pro,/);
    const digest = (id: number) =>
      page.evaluate(async (url) => {
        const res = await fetch(url);
        const hash = await crypto.subtle.digest('SHA-256', await res.arrayBuffer());
        const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0'));
        return { type: res.headers.get('content-type'), hash: hex.join('') };
      }, `/fmfont/${id}`);
    const woff2 = [...wallFiles].find(([, path]) => path.endsWith('.woff2'))!;
    for (const [id, path] of [[1, wallFiles.get(1)!], woff2] as const) {
      expect(await digest(id)).toEqual({
        type: contentType(path),
        hash: createHash('sha256').update(fixture(path)).digest('hex'),
      });
    }
  });

  test("with ?mockThumbs=font a grid card of the mock is drawn in the face's own font", async ({
    page,
  }) => {
    await serveFonts(page);
    await page.addInitScript(() =>
      localStorage.setItem('fm.views.v1', JSON.stringify({ all: { mode: 'grid' } })),
    );
    await page.goto(`/${withWall('?mockThumbs=font')}#/`);
    const thumbs = page.getByRole('listbox', { name: 'Font grid' }).getByTestId('thumbnail');
    await expect(thumbs.nth(4)).toHaveAttribute('data-state', 'ready');
    // The same word in Asap Sharp, Crimson Pro, Archivo, Roboto Slab and Clicker Script: in
    // one font the five thumbnails had one size (the card draws a thumbnail as a mask).
    const sizes = await thumbs.evaluateAll((els) =>
      els.slice(0, 5).map((el) => {
        const style = getComputedStyle(el);
        return style.maskSize || style.webkitMaskSize;
      }),
    );
    expect(new Set(sizes).size).toBeGreaterThan(3);
    const own = await page.evaluate(
      () => [...document.fonts].filter((f) => f.family.includes('fm-mock-thumb-')).length,
    );
    expect(own).toBeGreaterThanOrEqual(5);
  });

  test('the theme loop knows every built-in theme, Paper first (E47.2)', () => {
    expect(builtInThemes().map((t) => t.id)).toEqual(['paper', 'graphite', 'indigo', 'moss']);
    expect(screensThemes('all').map((t) => t.id)).toEqual(['paper', 'graphite', 'indigo', 'moss']);
    expect(screensThemes('moss, paper').map((t) => t.id)).toEqual(['moss', 'paper']);
    expect(screensThemes(undefined)).toEqual([]);
    expect(() => screensThemes('nope')).toThrow(/nope/);
  });

  test('a query keeps its options and may name another library', () => {
    expect(withWall('')).toBe('?mockLibrary=wall');
    expect(withWall('?mockColor=1')).toBe('?mockColor=1&mockLibrary=wall');
    expect(withWall('?mockLibrary=small')).toBe('?mockLibrary=small');
  });

  test('the docs pictures: the schemes to shoot and the box of a detail', () => {
    expect(screensSchemes(undefined)).toEqual(['light', 'dark']);
    expect(screensSchemes('light')).toEqual(['light']);
    expect(screensSchemes('dark, light')).toEqual(['light', 'dark']);
    const rows = [
      { x: 300, y: 100.4, width: 800, height: 40 },
      { x: 300, y: 140.4, width: 800, height: 40 },
    ];
    expect(clipBox(rows, 1440, 900)).toEqual({ x: 284, y: 84, width: 832, height: 113 });
    // At the page's edge the margin is cut, not the element.
    expect(clipBox([{ x: 0, y: 880, width: 1440, height: 20 }], 1440, 900)).toEqual({
      x: 0,
      y: 864,
      width: 1440,
      height: 36,
    });
  });
});

test.describe('@screens', () => {
  test.skip(!dir, 'FM_SCREENS_DIR is not set');
  if (locale) test.use({ locale });
  if (scale) test.use({ deviceScaleFactor: scale });

  for (const route of routes) {
    for (const theme of shotThemes.length ? shotThemes : [undefined]) {
      for (const scheme of schemes) {
        for (const vp of viewports) {
          const [path, press] = route.split('@');
          const slug =
            prefix ?? (route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home');
          const themed = theme ? `${slug}-${theme.id}` : slug;
          const name = `${themed}-${scheme}-${vp.width}x${vp.height}.png`;
          test(name, async ({ page }) => {
            await serveFonts(page);
            await page.addInitScript((entries) => {
              for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
            }, storage);
            // The theme is a setting: it goes into the mock's saved settings, over any seeded ones.
            const seeded = { ...session };
            if (theme) {
              const key = 'fm.mock.settings.v1';
              seeded[key] = JSON.stringify({
                ...JSON.parse(seeded[key] ?? '{}'),
                themeId: theme.id,
              });
            }
            await page.addInitScript((entries) => {
              for (const [k, v] of Object.entries(entries)) sessionStorage.setItem(k, v);
            }, seeded);
            await page.setViewportSize(vp);
            await page.emulateMedia({ colorScheme: scheme });
            if (clock) await page.clock.install({ time: new Date(clock) });
            await page.goto(`/${query}#${path}`);
            await expect(page.locator('#app')).not.toBeEmpty();
            if (theme) {
              // The scene is under the theme: its accent for this scheme is on :root.
              await expect
                .poll(() =>
                  page.evaluate(() =>
                    getComputedStyle(document.documentElement)
                      .getPropertyValue('--fm-accent')
                      .trim(),
                  ),
                )
                .toBe(theme[scheme].accent);
            }
            if (collectionName) {
              const sidebar = page.getByRole('region', { name: 'Collections' });
              await sidebar.getByRole('button', { name: 'New collection', exact: true }).click();
              const input = sidebar.getByRole('textbox', { name: 'New collection name' });
              await input.fill(collectionName);
              await input.press('Enter');
              const item = sidebar.getByRole('listitem', { name: collectionName, exact: true });
              await expect(item).toBeVisible();
              await item.getByRole('button', { name: collectionName, exact: true }).click();
            }
            if (rowIndex) {
              await listRows(page)
                .nth(rowIndex - 1)
                .click();
            }
            for (const i of selectRows) {
              await listRows(page)
                .nth(i - 1)
                .click({ modifiers: ['ControlOrMeta'] });
            }
            if (selectRows.length) {
              await expect(page.getByRole('toolbar', { name: 'Selection' })).toBeVisible();
              await page.waitForTimeout(300); // the bar rises (200 ms)
            }
            if (twistyCard) {
              await listRows(page)
                .nth(twistyCard - 1)
                .locator('.twisty')
                .click();
              await page.waitForTimeout(200);
            }
            if (press) await page.keyboard.press(press);
            if (tab) {
              await page
                .getByRole('group', { name: 'Section' })
                .getByRole('button', { name: tab, exact: true })
                .click();
              await expect(
                page.locator(`[data-testid="family-panel"][data-section="${tab.toLowerCase()}"]`),
              ).toBeVisible();
              await page.waitForTimeout(400); // the old section fades out, the new one loads
              if (glyph) {
                await page.getByRole('searchbox', { name: 'Search glyphs' }).fill(glyph);
                const detail = page.getByRole('dialog', { name: 'Selected glyph' });
                await expect(detail).toBeVisible();
                if (compareWith) {
                  await detail.getByRole('button', { name: 'Compare with…' }).click();
                  const dialog = page.getByRole('dialog');
                  await dialog
                    .getByRole('combobox', { name: 'Compare with font' })
                    .fill(compareWith);
                  await expect(dialog.getByRole('option').first()).toContainText(compareWith);
                  await page.keyboard.press('Enter');
                  await expect(dialog.getByRole('list', { name: 'Legend' })).toContainText(
                    compareWith,
                  );
                  // The overlay closes: the popover shows the comparison (E50.9).
                  await page.keyboard.press('Escape');
                  await expect(detail.getByTestId('glyph-metrics')).toBeVisible();
                }
              }
              if (coverageOf) {
                const coverage = page.getByRole('region', { name: 'Coverage' });
                const row = coverage.getByRole('button', { name: new RegExp(`^${coverageOf}:`) });
                await row.click();
                await expect(row).toHaveAttribute('aria-expanded', 'true');
                await row.scrollIntoViewIfNeeded();
              }
            }
            if (pinRows) {
              const rows = page.getByRole('tree', { name: 'Font list' }).getByRole('treeitem');
              await rows.first().click();
              await compareRows(page, page.getByRole('tree', { name: 'Font list' }), pinRows);
              await page.getByRole('button', { name: /^Compare \d\/4$/ }).click();
              const sheet = page.getByRole('dialog', { name: 'Compare' });
              await expect(sheet).toBeVisible();
              // The sheet slides up (E48.1): wait until it rests on the bottom edge.
              await expect
                .poll(() => sheet.evaluate((d) => Math.round(d.getBoundingClientRect().bottom)))
                .toBe(page.viewportSize()!.height);
              if (pinMode) await page.getByRole('radio', { name: pinMode }).check();
            }
            if (quickRows) {
              const rows = page.getByRole('tree', { name: 'Font list' }).getByRole('treeitem');
              await rows.first().click();
              for (let i = 0; i < quickRows; i++) {
                await page.keyboard.press('b');
                await expect(page.getByTestId('quick-count')).not.toHaveText(String(i));
                await page.keyboard.press('ArrowDown');
              }
              await page.getByTestId('quick-collection').click();
            }
            if (tagNames.length) {
              const rows = page.getByRole('tree', { name: 'Font list' }).getByRole('treeitem');
              await rows.first().click();
              const panel = page.getByRole('dialog', { name: /^Tags of / });
              for (const name of tagNames) {
                await page.keyboard.press('t');
                await panel.getByRole('combobox').fill(name);
                await page.keyboard.press('Enter');
                await expect(panel.locator(`[data-tag="${name}"]`)).toBeVisible();
                await page.keyboard.press('Escape');
              }
              await page.keyboard.press('Shift+ArrowDown');
              await page.keyboard.press('t');
              await expect(panel).toBeVisible();
            }
            if (command) {
              await page.keyboard.press('ControlOrMeta+k');
              await page.keyboard.type(command);
              await page.keyboard.press('Enter');
              await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeHidden();
            }
            if (click) {
              await page
                .getByRole('button', { name: new RegExp(`^${click}`) })
                .first()
                .click();
              await page.waitForTimeout(300); // panels and popovers finish their fade
            }
            if (openSelect) {
              await page.getByRole('combobox', { name: openSelect, exact: true }).first().click();
              await expect(page.getByRole('listbox').first()).toBeVisible();
              // The menu fades in (120 ms); the shot waits for it to settle.
              await expect(page.locator('.ui-popover').first()).toHaveCSS('opacity', '1');
            }
            if (textMenu) {
              const field = page
                .getByRole('textbox', { name: textMenu })
                .or(page.getByRole('searchbox', { name: textMenu }));
              await field.first().fill('Grumpy wizards');
              await field.first().evaluate((el: HTMLInputElement) => el.setSelectionRange(0, 6));
              const box = (await field.first().boundingBox())!;
              await field
                .first()
                .click({ button: 'right', position: { x: 40, y: box.height / 2 } });
              await expect(page.locator('.ui-popover').first()).toHaveCSS('opacity', '1');
            }
            if (hoverRow) {
              await listRows(page)
                .nth(hoverRow - 1)
                .hover();
              await page.waitForTimeout(200); // the row's actions fade in
            }
            if (dragTo) {
              const from = (await listRows(page).first().boundingBox())!;
              const to = (await page
                .getByRole('region', { name: 'Collections' })
                .getByRole('listitem', { name: dragTo, exact: true })
                .boundingBox())!;
              // Taken at its top edge and held on the row's lower edge, the tag stands beside the
              // row, as on the board, and the row's "31 → 34" stays in view.
              await page.mouse.move(from.x + 24, from.y + 2);
              await page.mouse.down();
              await page.mouse.move(from.x + 44, from.y + 22, { steps: 4 });
              await page.mouse.move(to.x + 40, to.y + to.height - 2, { steps: 8 });
              await page.mouse.move(to.x + 41, to.y + to.height - 2, { steps: 2 });
              await expect(
                page.getByTestId('collection-count').filter({ hasText: '→' }),
              ).toBeVisible();
              await page.waitForTimeout(300); // the tag grows, the count crossfades
            }
            for (const step of steps) await doStep(page, step);
            // A docs picture waits for the fonts of its previews: no row in a fallback font.
            if (scale) await page.evaluate(() => document.fonts.ready.then(() => undefined));
            await page.screenshot({
              path: `${dir}/${name}`,
              fullPage: true,
              animations: 'disabled',
              ...(clipTo ? { clip: await screensClip(page, clipTo) } : {}),
            });
          });
        }
      }
    }
  }
});
