import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { compareRows } from './compare-pins';
import { faceHash, hero, showSection } from './family-page';

// A face the webview does not load, wherever a specimen is drawn (E65.7). Face files come
// from `/fmfont/<id>`, as from the app: every third face gets the fixture the browser really
// refuses (no `OS/2` table, fixtures/webview/README.md), the others a plain font.
const file = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../../fixtures/${path}`, import.meta.url)));
const good = file('fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf');
const refused = file('webview/agdasima/agdasima-no-os2.ttf');

const NOTE = "Drawn by Font Fu: this system's text engine did not load the file.";
/** Inter (face 1), and every third face of the mock's extra families. */
const isRefused = (id: number) => id === 1 || (id >= 1000 && id % 3 === 0);

async function serve(page: Page, refuse: (id: number) => boolean = isRefused): Promise<void> {
  await page.route('**/fmfont/*', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    return route.fulfill({ contentType: 'font/ttf', body: refuse(id) ? refused : good });
  });
}

const modeButton = (page: Page, name: string) =>
  page.getByRole('group', { name: 'View mode' }).getByRole('button', { name, exact: true });

/** What the places of a scope's samples hold: the family text is drawn in, or the image. */
interface Sample {
  /** The first computed font family of a sample drawn as text; null for an image. */
  family: string | null;
  title: string | null;
  height: number;
  imageHeight: number;
}
const samplesOf = (scope: Locator, selector = '.sample, .live, .unloaded') =>
  scope.evaluate((root, sel) => {
    const out: Sample[] = [];
    for (const el of root.querySelectorAll<HTMLElement>(sel)) {
      if (el.querySelector(sel)) continue;
      const image = el.querySelector('img');
      // Nothing to read: a face that still loads shows an empty box.
      if (!image && el.innerText.trim() === '') continue;
      out.push({
        family: image
          ? null
          : getComputedStyle(el).fontFamily.split(',')[0]!.replaceAll(/["']/g, ''),
        title: el.closest('[title]')?.getAttribute('title') ?? null,
        height: el.getBoundingClientRect().height,
        imageHeight: image?.getBoundingClientRect().height ?? 0,
      });
    }
    return out;
  }, selector);

/** No sample is in the interface's typeface, and every image says who drew it and fits its place. */
function expectStates(samples: Sample[]): void {
  for (const s of samples) {
    if (s.family === null) {
      expect(s.title).toBe(NOTE);
      expect(s.imageHeight).toBeGreaterThan(1);
      expect(s.imageHeight).toBeLessThanOrEqual(s.height + 0.5);
    } else {
      expect(s.family).toMatch(/^fm-face-\d+$/);
      expect(isRefused(Number(s.family.slice('fm-face-'.length)))).toBe(false);
    }
  }
}

/**
 * What axe finds against WCAG A and AA. `a11y.spec.ts` owns the audit of the views; the rows'
 * short names, which it allows by hand, are left out here.
 */
async function violations(page: Page) {
  // Text that still fades in has less contrast than the design gives it.
  await expect
    .poll(() =>
      page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length),
    )
    .toBe(0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .disableRules(['label-content-name-mismatch'])
    .analyze();
  return violations.map((v) => [v.id, v.nodes.map((n) => n.html)]);
}

/** Every row of the view has settled: no name in place of a sample, no face still loading. */
async function settled(view: Locator): Promise<void> {
  await expect(
    view.locator('[data-state="deferred"], [data-state="loading"], [data-shows="loading"]'),
  ).toHaveCount(0);
}

const VIEWS = {
  List: { role: 'tree', name: 'Font list', row: 'treeitem' },
  Waterfall: { role: 'tree', name: 'Font waterfall', row: 'treeitem' },
  Layout: { role: 'tree', name: 'Font list', row: 'treeitem' },
  Grid: { role: 'listbox', name: 'Font grid', row: 'option' },
} as const;

for (const [mode, view] of Object.entries(VIEWS)) {
  test(`${mode}: scrolled, every sample is in its own face or is the core's image`, async ({
    page,
  }) => {
    await serve(page);
    await page.goto('/?mockFaces=1000#/');
    await modeButton(page, mode).click();
    const list = page.getByRole(view.role, { name: view.name });
    if (mode === 'Grid') await outline(page);
    const row = list.getByRole(view.row);
    await expect(row.first()).toBeVisible();
    let images = 0;
    let texts = 0;
    const heights = new Set<number>();
    for (let screen = 0; screen < 4; screen++) {
      await expect(list.locator('.unloaded img').first()).toBeAttached();
      await settled(list);
      const samples = await samplesOf(list);
      expectStates(samples);
      images += samples.filter((s) => s.family === null).length;
      texts += samples.filter((s) => s.family !== null).length;
      for (const h of await row.evaluateAll((els) =>
        els.map((el) => (el as HTMLElement).offsetHeight),
      ))
        heights.add(h);
      // Until the next rows are drawn the old ones look settled: wait for another first row.
      const before = await row.first().getAttribute('aria-label');
      await list.evaluate((el) => (el.scrollTop += 5 * el.clientHeight));
      await expect(row.first()).not.toHaveAttribute('aria-label', before!);
    }
    expect(images).toBeGreaterThan(8);
    expect(texts).toBeGreaterThan(images);
    // The rows keep their height, and only those in view exist.
    expect(heights.size).toBe(1);
    expect(await row.count()).toBeLessThan(80);
    // The note is the row's accessible description.
    const drawn = row.filter({ has: page.locator('.unloaded img') }).first();
    await expect(drawn).toHaveAccessibleDescription(NOTE);
  });
}

/** Draws the wall's cards as outlines: a thumbnail is a filled mask (E16.1), so each is live text. */
async function outline(page: Page): Promise<void> {
  const options = page.getByRole('button', { name: 'Preview options' });
  await options.click();
  await page.getByRole('switch', { name: 'Outlines' }).click();
  await options.click();
}

test('Table: the strip draws a refused face as the core’s image', async ({ page }) => {
  await serve(page);
  await page.goto('/?mockFaces=30#/');
  await modeButton(page, 'Table').click();
  const strip = page.getByRole('region', { name: 'Preview' });
  await page.getByRole('row').filter({ hasText: 'Inter' }).first().click();
  const image = strip.getByTestId('core-image');
  await expect(image).toBeVisible();
  await expect(image).toHaveAccessibleDescription(NOTE);
  expectStates(await samplesOf(strip, '.row .sample'));
});

test('a refused face is asked for once: scrolled away and back, it is the kept image', async ({
  page,
}) => {
  await serve(page);
  await page.goto('/?mockFaces=1000#/');
  const list = page.getByRole('tree', { name: 'Font list' });
  const image = list.getByRole('treeitem', { name: /^Inter/ }).getByTestId('core-image');
  await expect(image).toBeVisible();
  const src = await image.getAttribute('src');
  await list.evaluate((el) => (el.scrollTop = 40 * el.clientHeight));
  await expect(image).toHaveCount(0);
  await settled(list);
  await list.evaluate((el) => (el.scrollTop = 0));
  await expect(image).toHaveAttribute('src', src!);
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(scheme, () => {
    test.use({ colorScheme: scheme });

    test('the list with refused faces passes axe', async ({ page }) => {
      await serve(page);
      await page.goto('/?mockFaces=30#/');
      const list = page.getByRole('tree', { name: 'Font list' });
      await expect(list.getByTestId('core-image').first()).toBeVisible();
      await settled(list);
      expect(await violations(page)).toEqual([]);
    });

    test('the family page: every section draws the refused face with the core, the note under the specimen', async ({
      page,
    }) => {
      await serve(page);
      await page.goto(`/?mockFaces=30${faceHash(1)}`);
      await expect(hero(page).getByTestId('core-image')).toBeVisible();
      const note = page.getByTestId('face-note').first();
      await expect(note).toHaveText(NOTE);
      const under = await note.evaluate((el) => el.getBoundingClientRect().top);
      expect(under).toBeGreaterThanOrEqual(
        await hero(page).evaluate((el) => el.getBoundingClientRect().bottom),
      );
      for (const section of [
        'Styles',
        'Text',
        'Characters',
        'Waterfall',
        'Features',
        'Pairings',
      ] as const) {
        const panel = await showSection(page, section);
        await expect(panel.locator('.unloaded img').first()).toBeAttached();
        // A long image is cut at the panel's end; it does not push the page wider.
        const columns = page.locator('.family-page .columns');
        expect(await columns.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(1);
        const end = (await panel.boundingBox())!;
        for (const el of await panel.locator('.unloaded').all()) {
          const box = await el.boundingBox();
          if (box) expect(box.x + box.width).toBeLessThanOrEqual(end.x + end.width + 13);
        }
        // Hidden text is not drawn: `innerText` leaves it out.
        const texts = await samplesOf(
          panel,
          '.unloaded, .family-sample, .passage, .char, .specimen-text, .sample, .headline, .pairing-card > .body',
        );
        expect(texts.length).toBeGreaterThan(0);
        for (const s of texts) if (s.family !== null) expect(s.family).toMatch(/^fm-face-\d+$/);
        expect(await violations(page)).toEqual([]);
      }
    });

    test('the family page: the message for a face nothing can draw is readable on Paper and on Ink', async ({
      page,
    }) => {
      await serve(page);
      await page.goto(`/?mockUndrawable=1${faceHash(1)}`);
      const panel = await showSection(page, 'Text');
      const message = panel.getByTestId('family-text-ink').getByText('This file cannot be drawn.');
      for (const ground of ['Paper', 'Ink']) {
        await panel.getByRole('button', { name: ground, exact: true }).click();
        await expect(message).toBeVisible();
        expect(await violations(page)).toEqual([]);
      }
    });

    test('Compare: the image and its note stand in the set and under the overlay', async ({
      page,
    }) => {
      await serve(page);
      await page.goto('/?mockFaces=3#/');
      const tree = page.getByRole('tree', { name: 'Font list' });
      await tree.getByRole('treeitem').first().click();
      await compareRows(page, tree, 2);
      await page.getByRole('button', { name: /^Compare \d\/4$/ }).click();
      const sheet = page.getByRole('dialog', { name: 'Compare' });
      const inter = sheet.locator('.faces [data-face="1"]');
      await expect(inter.getByTestId('core-image')).toBeVisible();
      await expect(inter.getByTestId('face-note')).toHaveText(NOTE);
      await expect(sheet.getByTestId('face-note')).toHaveCount(1);
      await settled(sheet);
      expectStates(await samplesOf(sheet, '.sample, .row-sample, .unloaded'));
      expect(await violations(page)).toEqual([]);
      await sheet.getByRole('radio', { name: 'Overlay' }).check();
      // The stage draws only the face that loaded; the other stands under it.
      await expect(sheet.locator('.overlay-text')).toHaveCount(1);
      const unloaded = sheet.getByTestId('overlay-unloaded');
      await expect(unloaded.getByTestId('core-image')).toBeVisible();
      await expect(unloaded.getByTestId('face-note')).toHaveText(NOTE);
      expect(await violations(page)).toEqual([]);
    });
  });
}

test('Similar: a refused result is the core’s image, described with why it is similar', async ({
  page,
}) => {
  await serve(page, (id) => id >= 1000);
  await page.goto('/?mockFaces=3&mockStyles=4#/');
  await page.getByRole('tree', { name: 'Font list' }).getByRole('treeitem').first().click();
  await page.keyboard.press('s');
  const panel = page.getByRole('region', { name: /^Similar to / });
  const result = panel
    .getByRole('list', { name: 'Similar fonts' })
    .getByRole('button')
    .filter({ has: page.getByTestId('core-image') })
    .first();
  await expect(result).toBeVisible();
  await expect(result).toHaveAccessibleDescription(
    /\S.*Drawn by Font Fu: this system's text engine did not load the file\.$/,
  );
  await settled(panel);
  for (const s of await samplesOf(panel, '.row .sample'))
    if (s.family !== null) expect(s.family).toMatch(/^fm-face-\d+$/);
});

test('the Pairing Studio: the page and the pickers draw a refused face with the core, and say so', async ({
  page,
}) => {
  await serve(page);
  await page.goto('/#/');
  await page.getByRole('tree', { name: 'Font list' }).getByRole('treeitem').first().click();
  await modeButton(page, 'Layout').click();
  const pane = page.getByRole('region', { name: /layout$/ });
  await expect(pane.getByTestId('layout-block').first().getByTestId('core-image')).toBeVisible();
  await expect(pane.getByTestId('layout-face-note')).toHaveText(NOTE);
  await page.getByRole('button', { name: 'Open in Studio', exact: true }).click();
  const studio = page.getByRole('region', { name: /^Pairing Studio: / });
  await expect(studio.getByTestId('layout-face-note')).toHaveText(NOTE);
  await settled(studio);
  const blocks = await samplesOf(studio, '.paragraph .unloaded, .paragraph');
  expect(blocks.length).toBeGreaterThan(0);
  for (const s of blocks) if (s.family !== null) expect(s.family).toMatch(/^fm-face-\d+$/);
  // The Studio's own page has the rail. The picker's button shows the family's name as the core draws it, and keeps its name.
  await page.goto('/#/studio?face=1');
  const picker = page.getByTestId('studio-role-font').first();
  await expect(picker.getByTestId('core-image')).toHaveAttribute('alt', 'Inter');
});
