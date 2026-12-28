import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

// A copy the webview does not load (E65.5). Face files come from `/fmfont/<id>`, as from the
// app: every copy gets a plain font but one, which gets the fixture the browser really
// refuses (no `OS/2` table, fixtures/webview/README.md) and the core draws.
const file = (path: string) =>
  readFileSync(fileURLToPath(new URL(`../../../fixtures/${path}`, import.meta.url)));
const good = file('fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf');
const refused = file('webview/agdasima/agdasima-no-os2.ttf');

const NOTE = "Drawn by Font Fu: this system's text engine did not load the file.";
const FG = { light: [0x1a, 0x1a, 0x1a], dark: [0xec, 0xec, 0xec] } as const;

const setPanel = (page: Page) => page.getByTestId('duplicate-set');
const cards = (page: Page) => setPanel(page).getByTestId('duplicate-copy');
const places = (scope: Page | Locator) => scope.getByTestId('specimen-place');

/** Opens the sets with the sample's Inter (face 1) as the refused file. */
async function open(page: Page, query = '') {
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({
      contentType: 'font/ttf',
      body: route.request().url().endsWith('/fmfont/1') ? refused : good,
    }),
  );
  await page.goto(`/?mockDuplicates=1&mockCopyCompare=1${query}#/duplicates?section=sets`);
  await expect(setPanel(page).getByRole('heading', { level: 2 })).toHaveText('Inter-Regular');
}

/** The elements of the specimens that show text, each with its first font family. */
const textFamilies = (page: Page) =>
  places(page).evaluateAll((els) =>
    els.flatMap((el) =>
      [...el.querySelectorAll<HTMLElement>('.specimen, .loading')]
        .filter((s) => s.innerText.trim() !== '')
        .map((s) => getComputedStyle(s).fontFamily.split(',')[0]!.replaceAll('"', '')),
    ),
  );

/** The colour of the most opaque pixel of an image, and whether its corner is clear. */
const inkOf = (img: Locator) =>
  img.evaluate(async (el: HTMLImageElement) => {
    await el.decode();
    const canvas = document.createElement('canvas');
    canvas.width = el.naturalWidth;
    canvas.height = el.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(el, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let best = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > data[best + 3]!) best = i;
    return { ink: [...data.slice(best, best + 3)], corner: data[3] };
  });

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}: a copy the browser refuses is the core's image with its note; no specimen is in the interface's typeface`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    const drawn = cards(page).filter({ has: page.getByTestId('specimen-note') });
    await expect(drawn).toHaveCount(1);
    await expect(drawn.getByTestId('specimen-note')).toHaveText(NOTE);
    const image = drawn.getByTestId('specimen-image');
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute('alt', /\S/);
    const { ink, corner } = await inkOf(image);
    expect(ink).toEqual(FG[scheme]);
    expect(corner).toBe(0);
    // The other copies are text, each in its own face.
    const others = (await cards(page).count()) - 1;
    expect(others).toBeGreaterThan(0);
    await expect(
      setPanel(page).locator('[data-testid="specimen-place"][data-shows="face"]'),
    ).toHaveCount(others);
    const families = await textFamilies(page);
    expect(families).toHaveLength(others);
    for (const family of families) expect(family).toMatch(/^fm-face-\d+$/);
    // The card keeps its three outcomes.
    await expect(drawn.getByTestId('copy-outcome').getByRole('button')).toHaveCount(3);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  });

  test(`${scheme}: Compare copies shows the image and its note, and draws the glyphs`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page);
    await setPanel(page)
      .getByRole('button', { name: /^Compare two copies/ })
      .click();
    const comparison = page.getByTestId('copy-comparison');
    await expect(comparison.getByTestId('specimen-note')).toHaveText(NOTE);
    await expect(comparison.getByTestId('specimen-image')).toBeVisible();
    await expect(comparison.locator('[data-shows="face"]')).toHaveCount(1);
    for (const family of await textFamilies(page)) expect(family).toMatch(/^fm-face-\d+$/);
    // The Cyrillic only the refused copy has: each glyph is the core's image too.
    const second = comparison.getByRole('combobox', { name: 'Second copy' });
    await second.click();
    const list = await second.getAttribute('aria-controls');
    await page
      .locator(`[id="${list}"]`)
      .getByRole('option', { name: /Older\/Inter-Regular\.ttf/ })
      .click();
    const removed = comparison.getByTestId('compare-glyphs').locator('[data-kind="removed"]');
    await expect(removed.getByRole('img', { name: 'а (U+0430)' })).toHaveJSProperty(
      'tagName',
      'IMG',
    );
    await expect(removed.locator('.glyph:not(:has(img))')).toHaveCount(0);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
  });
}

test('the image is asked for again when the theme changes', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page);
  const image = setPanel(page).getByTestId('specimen-image');
  await expect(image).toBeVisible();
  const before = await image.getAttribute('src');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(image).not.toHaveAttribute('src', before!);
  expect((await inkOf(image)).ink).toEqual(FG.dark);
});

test('while a file loads its place is an empty box as high as the specimen', async ({ page }) => {
  let serve = () => {};
  const held = new Promise<void>((resolve) => (serve = resolve));
  await page.route('**/fmfont/*', async (route) => {
    await held;
    await route.fulfill({ contentType: 'font/ttf', body: good });
  });
  // The page's load event waits for the fonts, which wait here.
  await page.goto('/?mockDuplicates=1#/duplicates?section=sets', { waitUntil: 'commit' });
  const place = places(cards(page).first());
  await expect(place).toHaveAttribute('data-shows', 'loading');
  await expect(place).toHaveText('');
  const height = await place.evaluate((el) => el.getBoundingClientRect().height);
  serve();
  await expect(place).toHaveAttribute('data-shows', 'face');
  expect(await place.evaluate((el) => el.getBoundingClientRect().height)).toBe(height);
});

test('a file the core cannot draw either says so, with the reason; the card stays', async ({
  page,
}) => {
  await open(page, '&mockUndrawable=1');
  const card = cards(page).filter({ has: page.getByTestId('specimen-nothing') });
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId('specimen-nothing')).toContainText('This file cannot be drawn.');
  await expect(card.getByTestId('specimen-nothing')).toContainText('its font data is malformed');
  await expect(card.getByTestId('specimen-note')).toHaveCount(0);
  await expect(card.getByTestId('copy-outcome').getByRole('button')).toHaveCount(3);
});
