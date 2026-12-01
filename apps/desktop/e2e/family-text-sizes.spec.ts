import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { WALL_FAMILIES, WALL_FAMILY_BASE } from '../src/api/mockWall';
import { openSection, sectionPanel } from './family-page';

// E60.6 (board 17): each column of the Text section has its own size, a small field in its
// label (8 to 72 px). The ink block follows the middle column; "Reset sizes" puts the three
// back. Sizes are read as drawn: the computed font size times the effective zoom (E58.7).
const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

const serveFonts = (page: Page) =>
  page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );

async function open(page: Page) {
  await serveFonts(page);
  await openSection(page, 1, 'Text');
}

const ROLES = ['captions, UI', 'body', 'lead, pull quote'];
const column = (page: Page, i: number) => page.getByTestId('family-text-column').nth(i);
const field = (page: Page, i: number) =>
  page.getByRole('textbox', { name: `Size of the ${ROLES[i]} column, in pixels` });
const passage = (page: Page, i: number) =>
  page.locator(`[data-testid="family-text-passage"][data-column="${i}"]`);
const ink = (page: Page) => page.getByTestId('family-text-ink-passage');
const inkLabel = (page: Page) => page.getByTestId('family-text-ink').locator('.ink-label');
const reset = (page: Page) => page.getByRole('button', { name: 'Reset sizes' });
const row = (page: Page) => page.getByTestId('family-text-row');

/** The text size this element is drawn at, in screen pixels. */
const drawnPx = (el: Locator) =>
  el.evaluate((node) => {
    const zoom = (node as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    return parseFloat(getComputedStyle(node).fontSize) * zoom;
  });

async function expectSizes(page: Page, sizes: [number, number, number]) {
  for (const [i, px] of sizes.entries()) {
    await expect(field(page, i)).toHaveValue(String(px));
    await expect.poll(() => drawnPx(passage(page, i))).toBeCloseTo(px, 1);
  }
  await expect.poll(() => drawnPx(ink(page))).toBeCloseTo(sizes[1], 1);
  await expect(inkLabel(page)).toContainText(`(${sizes[1]} px)`);
}

async function typeSize(page: Page, i: number, value: string) {
  await field(page, i).fill(value);
  await field(page, i).press('Enter');
}

test.describe('the size of each column', () => {
  test('starts at 12, 17 and 24 px with each role in the label, and no Reset sizes', async ({
    page,
  }) => {
    await open(page);
    await expectSizes(page, [12, 17, 24]);
    for (const [i, role] of ROLES.entries()) {
      await expect(column(page, i).locator('.label')).toContainText(role);
      await expect(column(page, i).locator('.label')).toContainText('px');
    }
    await expect(reset(page)).toHaveCount(0);
  });

  test('each field shows its whole number, up to two digits', async ({ page }) => {
    await open(page);
    await typeSize(page, 1, '72');
    for (const i of [0, 1, 2]) {
      const [scroll, client] = await field(page, i).evaluate((n) => [n.scrollWidth, n.clientWidth]);
      expect(scroll, `column ${i}`).toBeLessThanOrEqual(client);
    }
  });

  test('typing a number and Enter changes the middle column alone, and the ink with it', async ({
    page,
  }) => {
    await open(page);
    await typeSize(page, 1, '20');
    await expectSizes(page, [12, 20, 24]);
  });

  test('the minus and plus buttons and the arrow keys change one column a pixel at a time', async ({
    page,
  }) => {
    await open(page);
    const buttons = column(page, 1).locator('.label');
    await buttons.getByRole('button', { name: 'Increase' }).click();
    await buttons.getByRole('button', { name: 'Increase' }).click();
    await expectSizes(page, [12, 19, 24]);
    await buttons.getByRole('button', { name: 'Decrease' }).click();
    await expectSizes(page, [12, 18, 24]);
    await field(page, 1).focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expectSizes(page, [12, 21, 24]);
    await page.keyboard.press('ArrowDown');
    await expectSizes(page, [12, 20, 24]);
  });

  test('keeps a size between 8 and 72 px on whole pixels', async ({ page }) => {
    await open(page);
    await typeSize(page, 1, '100');
    await expectSizes(page, [12, 72, 24]);
    await typeSize(page, 1, '3');
    await expectSizes(page, [12, 8, 24]);
    await column(page, 1).locator('.label').getByRole('button', { name: 'Decrease' }).click();
    await expectSizes(page, [12, 8, 24]);
    await typeSize(page, 1, '18.6');
    await expectSizes(page, [12, 19, 24]);
  });

  test('the columns keep their order whatever the numbers are', async ({ page }) => {
    await open(page);
    await typeSize(page, 0, '30');
    await typeSize(page, 2, '9');
    await expectSizes(page, [30, 17, 9]);
    for (const [i, role] of ROLES.entries())
      await expect(column(page, i).locator('.label')).toContainText(role);
  });

  test('opsz follows each column size in a family that has the axis', async ({ page }) => {
    await serveFonts(page);
    const id = WALL_FAMILY_BASE + WALL_FAMILIES.findIndex((f) => f.name === 'Hedvig Letters Serif');
    await page.goto(`/?mockLibrary=wall#/family/${id}`);
    await page
      .getByRole('group', { name: 'Section' })
      .getByRole('button', { name: 'Text', exact: true })
      .click();
    await expect(sectionPanel(page, 'Text')).toBeVisible();
    await typeSize(page, 1, '20');
    await expect(passage(page, 1)).toHaveCSS('font-variation-settings', '"opsz" 20');
    await expect(ink(page)).toHaveCSS('font-variation-settings', '"opsz" 20');
    // Hedvig's opsz runs 12 to 24: a larger size holds it at the end of the axis.
    await typeSize(page, 2, '40');
    await expect(passage(page, 2)).toHaveCSS('font-variation-settings', '"opsz" 24');
  });

  test('the sizes stay across a reload, the same for every family', async ({ page }) => {
    await open(page);
    await typeSize(page, 1, '22');
    await page.reload();
    await page
      .getByRole('group', { name: 'Section' })
      .getByRole('button', { name: 'Text', exact: true })
      .click();
    await expectSizes(page, [12, 22, 24]);
  });
});

test.describe('Reset sizes', () => {
  test('stands before Paper and Ink only while a size is off its default, and puts the three back', async ({
    page,
  }) => {
    await open(page);
    await typeSize(page, 0, '14');
    await typeSize(page, 2, '30');
    await expect(reset(page)).toBeVisible();
    const button = (await reset(page).boundingBox())!;
    const paper = (await page
      .getByRole('group', { name: 'Ground' })
      .getByRole('button', { name: 'Paper' })
      .boundingBox())!;
    expect(button.x + button.width).toBeLessThanOrEqual(paper.x);
    expect(Math.abs(button.y + button.height / 2 - (paper.y + paper.height / 2))).toBeLessThan(4);

    await reset(page).click();
    await expectSizes(page, [12, 17, 24]);
    await expect(reset(page)).toHaveCount(0);

    // Back on the default by hand: no Reset either.
    await typeSize(page, 1, '18');
    await expect(reset(page)).toBeVisible();
    await typeSize(page, 1, '17');
    await expect(reset(page)).toHaveCount(0);
  });
});

test.describe('the measure and the width of the columns', () => {
  test('the measure is counted in ch at the first column size', async ({ page }) => {
    await open(page);
    await typeSize(page, 0, '10');
    const width = () => passage(page, 0).evaluate((n) => n.getBoundingClientRect().width);
    const ch = () =>
      passage(page, 0).evaluate((n) => {
        const probe = document.createElement('span');
        probe.style.cssText = 'display: block; width: 100ch; height: 0';
        n.append(probe);
        const w = probe.getBoundingClientRect().width / 100;
        probe.remove();
        return w;
      });
    await expect.poll(async () => (await width()) / (await ch())).toBeCloseTo(45, 0);
    // The other columns share the first column's width, whatever their own size.
    const others = await Promise.all(
      [1, 2].map((i) => passage(page, i).evaluate((n) => n.getBoundingClientRect().width)),
    );
    for (const w of others) expect(w).toBeCloseTo(await width(), 0);
  });

  for (const [width, height] of [
    [1280, 800],
    [1000, 700],
  ] as const) {
    test(`sizes too wide for three columns stack them, the text whole, at ${width}x${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      // At the defaults: side by side.
      let boxes = await Promise.all([0, 1, 2].map((i) => passage(page, i).boundingBox()));
      expect(boxes[1]!.x).toBeGreaterThan(boxes[0]!.x + boxes[0]!.width);
      await expect(row(page)).not.toHaveClass(/stacked/);

      await typeSize(page, 0, '40');
      await expect(row(page)).toHaveClass(/stacked/);
      boxes = await Promise.all([0, 1, 2].map((i) => passage(page, i).boundingBox()));
      // One under the other, in their order, each inside the row: nothing cut or out of sight.
      expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y + boxes[0]!.height);
      expect(boxes[2]!.y).toBeGreaterThan(boxes[1]!.y + boxes[1]!.height);
      const rowBox = (await row(page).boundingBox())!;
      for (const b of boxes)
        expect(b!.x + b!.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1);
      const [scrollWidth, clientWidth] = await row(page).evaluate((el) => [
        el.scrollWidth,
        el.clientWidth,
      ]);
      expect(scrollWidth).toBe(clientWidth);

      await reset(page).click();
      await expect(row(page)).not.toHaveClass(/stacked/);
    });
  }

  test('a longer measure at the default sizes still scrolls the row sideways', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    await open(page);
    await page.getByRole('slider', { name: 'Measure' }).fill('90');
    await expect(row(page)).not.toHaveClass(/stacked/);
    const [scrollWidth, clientWidth] = await row(page).evaluate((el) => [
      el.scrollWidth,
      el.clientWidth,
    ]);
    expect(scrollWidth).toBeGreaterThan(clientWidth);
  });
});

test.describe('@screens', () => {
  const dir = process.env.FM_SCREENS_DIR;
  test.skip(!dir, 'FM_SCREENS_DIR is not set');
  for (const [width, height] of [
    [1280, 800],
    [1000, 700],
  ] as const) {
    test(`the three sizes changed and stacked at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      await typeSize(page, 1, '20');
      await page.getByTestId('family-text').scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${dir}/text-sizes-${width}x${height}.png` });
      await typeSize(page, 0, '40');
      await expect(row(page)).toHaveClass(/stacked/);
      await page.getByTestId('family-text').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${dir}/text-stacked-${width}x${height}.png` });
    });
  }
});
