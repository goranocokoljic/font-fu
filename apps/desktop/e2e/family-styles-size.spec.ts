import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

// E60.5 (board 17): the Size control at the end of the Styles section's own line sets the size
// of every row's sample, named and ramp alike, in true pixels (`fm-true-size`, E58.7): measured
// as the computed font size times the element's effective zoom (`currentCSSZoom`).
const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

// The small MockApi's family 1 (Inter, variable: Named styles and a Weight ramp) and the wall's
// 501 (Crimson Pro, static: Named only, no switch).
const INTER = '/#/family/1?face=1';
const CRIMSON = '/?mockLibrary=wall#/family/501';

type Size = 'default' | 'extraLarge';

async function pageAt(browser: Browser, url: string, size: Size = 'default'): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  await page.addInitScript(
    (s) => sessionStorage.setItem('fm.mock.settings.v1', JSON.stringify({ interfaceSize: s })),
    size,
  );
  await page.goto(url);
  await expect(list(page)).toBeVisible();
  return page;
}

const list = (page: Page) => page.getByTestId('family-styles');
const control = (page: Page) => page.getByTestId('family-styles-size');
const slider = (page: Page) => control(page).getByRole('slider', { name: 'Size of Styles' });
const field = (page: Page) =>
  control(page).getByRole('textbox', { name: 'Size of Styles in pixels' });
const views = (page: Page) => page.getByRole('group', { name: 'Show the styles as' });
const rows = (page: Page) => list(page).getByRole('row');
const sample = (row: Locator) => row.locator('.family-sample');

/** The text size this element is drawn at, in screen pixels. */
const drawnPx = (el: Locator) =>
  el.evaluate((node) => {
    const zoom = (node as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    return parseFloat(getComputedStyle(node).fontSize) * zoom;
  });
/** The row's height and its name column's width, in screen pixels. */
const box = async (row: Locator) => {
  const b = (await row.boundingBox())!;
  const label = (await row.locator('.label').boundingBox())!;
  return { height: b.height, label: label.width };
};

async function setSize(page: Page, px: number): Promise<void> {
  await field(page).fill(String(px));
  await field(page).press('Enter');
  await expect(slider(page)).toHaveValue(String(px));
}

/** Every row's sample is drawn at `px`, the rows hold at least 72 px, the names keep 150 px. */
async function expectRowsAt(page: Page, px: number, zoom: number): Promise<number> {
  const count = await rows(page).count();
  expect(count).toBeGreaterThan(0);
  let tallest = 0;
  for (let i = 0; i < count; i++) {
    const row = rows(page).nth(i);
    await expect.poll(() => drawnPx(sample(row))).toBeCloseTo(px, 1);
    const { height, label } = await box(row);
    expect(height).toBeGreaterThanOrEqual(72 * zoom - 0.5);
    expect(label).toBeCloseTo(150 * zoom, 0);
    tallest = Math.max(tallest, height);
  }
  return tallest;
}

test('the control stands at the end of the section line, after Named and Ramp: 16 to 120, default 38', async ({
  browser,
}) => {
  const page = await pageAt(browser, INTER);
  await expect(slider(page)).toHaveAttribute('min', '16');
  await expect(slider(page)).toHaveAttribute('max', '120');
  await expect(slider(page)).toHaveValue('38');
  await expect(field(page)).toHaveValue('38');
  const switchBox = (await views(page).boundingBox())!;
  const controlBox = (await control(page).boundingBox())!;
  const listBox = (await list(page).boundingBox())!;
  // On the switch's line, after it, ending where the list ends.
  expect(controlBox.x).toBeGreaterThan(switchBox.x + switchBox.width);
  expect(controlBox.y).toBeLessThan(switchBox.y + switchBox.height);
  expect(controlBox.y + controlBox.height).toBeGreaterThan(switchBox.y);
  expect(Math.abs(controlBox.x + controlBox.width - (listBox.x + listBox.width))).toBeLessThan(2);
  await page.close();
});

for (const size of ['default', 'extraLarge'] as const) {
  const label = size === 'default' ? 'the default interface size' : '150 per cent';
  const zoom = size === 'default' ? 1 : 1.5;

  test(`at ${label}: the size draws every named row and every ramp step in true pixels`, async ({
    browser,
  }) => {
    const page = await pageAt(browser, INTER, size);
    // The default: 38 px, and the rows as they were (72 px at least).
    const atDefault = await expectRowsAt(page, 38, zoom);

    // Small: the rows never drop below 72 px.
    await setSize(page, 16);
    await expectRowsAt(page, 16, zoom);

    // Large: the rows grow with their sample; the name column keeps its width.
    await setSize(page, 120);
    const atLarge = await expectRowsAt(page, 120, zoom);
    expect(atLarge).toBeGreaterThan(atDefault);
    // The sample is in true px at every interface size: its line is 120 × 1.3 screen px.
    expect(atLarge).toBeGreaterThanOrEqual(120 * 1.3 - 1);

    // The ramp's steps take the same size.
    await views(page).getByRole('button', { name: 'Weight ramp' }).click();
    await expect(list(page).getByTestId('family-ramp-row').first()).toBeVisible();
    await expectRowsAt(page, 120, zoom);
    await setSize(page, 54);
    await expectRowsAt(page, 54, zoom);
    await page.close();
  });
}

test('a static family has no Named and Ramp switch, but the Size control is there', async ({
  browser,
}) => {
  const page = await pageAt(browser, CRIMSON);
  await expect(views(page)).toHaveCount(0);
  await setSize(page, 64);
  await expectRowsAt(page, 64, 1);
  await page.close();
});

test("the size is its own, apart from the hero's, the same for every family and kept across a reload", async ({
  browser,
}) => {
  const page = await pageAt(browser, INTER);
  const hero = page.getByTestId('family-specimen');
  await setSize(page, 80);
  await expect(hero).toHaveCSS('font-size', '132px');
  await expect(page.getByTestId('family-hero-size').getByRole('slider')).toHaveValue('132');

  await page.goto(CRIMSON);
  await expect(field(page)).toHaveValue('80');
  await expect(sample(rows(page).first())).toHaveCSS('font-size', '80px');
  await page.reload();
  await expect(field(page)).toHaveValue('80');
  await expect(sample(rows(page).first())).toHaveCSS('font-size', '80px');
  await expect(hero).toHaveCSS('font-size', '132px');
  await page.close();
});

test.describe('@screens', () => {
  const dir = process.env.FM_SCREENS_DIR;
  test.skip(!dir, 'FM_SCREENS_DIR is not set');
  for (const [width, height] of [
    [1280, 800],
    [1000, 700],
  ] as const) {
    test(`the Styles rows at the default and at 80 px, ${width}x${height}`, async ({ browser }) => {
      const page = await pageAt(browser, INTER);
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: `${dir}/styles-size-default-${width}x${height}.png` });
      await setSize(page, 80);
      await control(page).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${dir}/styles-size-80-${width}x${height}.png` });
      await views(page).getByRole('button', { name: 'Weight ramp' }).click();
      await expect(list(page).getByTestId('family-ramp-row').first()).toBeVisible();
      await page.screenshot({ path: `${dir}/styles-size-ramp-80-${width}x${height}.png` });
      await page.close();
    });
  }
});
