// E60.8: the Layout pane's Width (board 19, states "Fixed width" and "Fit"). Fit follows the pane
// and the field shows that width, faded; Fixed keeps the field's width, the sheet's two side edges
// drag it (centred, saved once, Escape puts it back, arrow keys too). The page's width is read
// from the text column after every step.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

async function open(page: Page, width = 1280, height = 800) {
  await page.setViewportSize({ width, height });
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/#/');
  await expect(page.getByRole('tree', { name: 'Font list' })).toBeVisible();
  await page
    .getByRole('group', { name: 'View mode' })
    .getByRole('button', { name: 'Layout', exact: true })
    .click();
  await expect(region(page)).toHaveAttribute('data-state', 'ready');
}

const region = (page: Page) => page.locator('section.layout');
const head = (page: Page) => page.getByRole('toolbar', { name: 'Layout pane' });
const segment = (page: Page, name: 'Fit' | 'Fixed') =>
  head(page).getByRole('group', { name: 'Width' }).getByRole('button', { name, exact: true });
const field = (page: Page) => head(page).getByRole('textbox', { name: 'Layout width in pixels' });
const edge = (page: Page, side: 'left' | 'right') =>
  region(page).getByRole('separator', { name: `Page width, ${side} edge` });
/** The width of the text on the page, in CSS px. */
const textWidth = (page: Page) =>
  region(page)
    .locator('[data-testid="layout-page"] .cell')
    .first()
    .evaluate((el) => Math.round(el.getBoundingClientRect().width));
const fieldValue = async (page: Page) => Number(await field(page).inputValue());

/** Drags the centre of `side`'s edge by `dx` px; `escape` presses Escape before the release. */
async function dragEdge(page: Page, side: 'left' | 'right', dx: number, escape = false) {
  const box = (await edge(page, side).boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(box.height / 2, 200);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 4 });
  await page.mouse.move(x + dx, y, { steps: 4 });
  if (escape) await page.keyboard.press('Escape');
  await page.mouse.up();
}

test('Fit, Fixed, a typed width, an edge drag, Fit and Fixed again: the page width each time', async ({
  page,
}) => {
  // Wide enough that a 570 px page and both its edges fit in the pane beside the list.
  await open(page, 1800, 900);
  // Book starts Fixed at its readable width (ADR 0032).
  await expect(segment(page, 'Fixed')).toHaveAttribute('aria-pressed', 'true');
  await expect(edge(page, 'left')).toBeVisible();
  await expect(edge(page, 'right')).toBeVisible();
  // The page's head has no width button any more.
  await expect(region(page).getByTestId('layout-width-lock')).toHaveCount(0);

  // Fit: as wide as the pane allows, the field shows it, faded; no edges to drag.
  await segment(page, 'Fit').click();
  await expect(segment(page, 'Fit')).toHaveAttribute('aria-pressed', 'true');
  await expect(edge(page, 'right')).toHaveCount(0);
  await expect(page.getByTestId('layout-width-field')).toHaveClass(/faded/);
  const fit = await textWidth(page);
  await expect.poll(() => fieldValue(page)).toBe(fit);
  // It follows the pane.
  await page.setViewportSize({ width: 1920, height: 900 });
  await expect.poll(() => textWidth(page)).toBe(fit + 120);
  await expect.poll(() => fieldValue(page)).toBe(fit + 120);
  await page.setViewportSize({ width: 1800, height: 900 });
  await expect.poll(() => textWidth(page)).toBe(fit);

  // The first Fixed of a layout never fixed keeps the width on screen.
  await segment(page, 'Fixed').click();
  await expect(segment(page, 'Fixed')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => textWidth(page)).toBeGreaterThanOrEqual(fit - 1);
  expect(await textWidth(page)).toBeLessThanOrEqual(fit);
  await expect(page.getByTestId('layout-width-field')).not.toHaveClass(/faded/);

  // A typed width.
  await field(page).fill('480');
  await field(page).press('Enter');
  await expect.poll(() => textWidth(page)).toBe(480);
  await expect.poll(() => fieldValue(page)).toBe(480);

  // A drag on the right edge: 40 px out is 80 px of width, and the page stays centred.
  const before = (await region(page).locator('.cell').first().boundingBox())!;
  await dragEdge(page, 'right', 40);
  await expect.poll(() => textWidth(page)).toBe(560);
  await expect.poll(() => fieldValue(page)).toBe(560);
  const after = (await region(page).locator('.cell').first().boundingBox())!;
  expect(Math.round(after.x + after.width / 2)).toBe(Math.round(before.x + before.width / 2));

  // Escape during a drag puts the width back.
  await dragEdge(page, 'left', -60, true);
  await expect.poll(() => textWidth(page)).toBe(560);
  await expect.poll(() => fieldValue(page)).toBe(560);

  // The keyboard: Right on the right edge widens by the core's step.
  await edge(page, 'right').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => textWidth(page)).toBe(570);
  await expect(edge(page, 'right')).toHaveAttribute('aria-valuenow', '570');

  // Fit, then Fixed again: back to the layout's own width, not the pane's.
  await segment(page, 'Fit').click();
  await expect.poll(() => textWidth(page)).toBe(fit);
  await segment(page, 'Fixed').click();
  await expect.poll(() => textWidth(page)).toBe(570);
  await expect.poll(() => fieldValue(page)).toBe(570);

  // Typing in Fit switches to Fixed at the number typed.
  await segment(page, 'Fit').click();
  await expect(page.getByTestId('layout-width-field')).toHaveClass(/faded/);
  await expect.poll(() => fieldValue(page)).toBe(fit);
  await field(page).fill('500');
  await field(page).press('Enter');
  await expect(segment(page, 'Fixed')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => textWidth(page)).toBe(500);
});

test('a fixed page wider than the pane scrolls sideways and its start can be reached', async ({
  page,
}) => {
  await open(page);
  await field(page).fill('2400');
  await field(page).press('Enter');
  await expect.poll(() => textWidth(page)).toBe(2400);
  const scroll = await region(page).evaluate((el) => ({
    width: el.scrollWidth,
    client: el.clientWidth,
    left: el.scrollLeft,
  }));
  expect(scroll.width).toBeGreaterThan(scroll.client);
  // Scrolled to its start, the first block's size chip is inside the pane.
  await region(page).evaluate((el) => (el.scrollLeft = 0));
  const pane = (await region(page).boundingBox())!;
  const chip = (await region(page).getByTestId('block-size-badge').first().boundingBox())!;
  expect(chip.x).toBeGreaterThanOrEqual(pane.x);
  await region(page).getByTestId('block-size-badge').first().click();
  await expect(region(page).getByTestId('block-size-badge').first()).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  // Scrolled to its end, the right edge is there to drag.
  await region(page).evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await expect(edge(page, 'right')).toBeInViewport();
});

test('the bar wraps in a narrow pane and no control is cut off', async ({ page }) => {
  await open(page, 1000, 700);
  const bar = (await head(page).boundingBox())!;
  for (const control of [
    head(page).getByRole('button', { name: 'Fonts', exact: true }),
    head(page).getByRole('combobox', { name: 'Preset' }),
    segment(page, 'Fit'),
    segment(page, 'Fixed'),
    field(page),
    head(page).getByRole('button', { name: 'Open in Studio' }),
  ]) {
    const box = (await control.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(bar.x);
    expect(box.x + box.width).toBeLessThanOrEqual(bar.x + bar.width + 0.5);
  }
});

test.describe('@screens', () => {
  const dir = process.env.FM_SCREENS_DIR;
  test.skip(!dir, 'FM_SCREENS_DIR is not set');
  for (const [width, height] of [
    [1280, 800],
    [1000, 700],
  ] as const) {
    test(`board 19: Fixed width and Fit at ${width}x${height}`, async ({ page }) => {
      await open(page, width, height);
      await field(page).fill('560');
      await field(page).press('Enter');
      await expect.poll(() => textWidth(page)).toBe(560);
      await page.screenshot({ path: `${dir}/layout-width-fixed-${width}x${height}.png` });
      await segment(page, 'Fit').click();
      await expect(edge(page, 'right')).toHaveCount(0);
      await page.screenshot({ path: `${dir}/layout-width-fit-${width}x${height}.png` });
    });
  }
});
