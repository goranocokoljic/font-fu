import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

// E60.3 (board 18, the Table panel): a Rating column after the manufacturer. Its header sorts
// through the API, highest first, then lowest first; unrated families come last both ways. An
// unrated family shows a quiet dash, and five empty stars under the pointer. The Columns menu
// hides it and shows it again.
const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

async function openTable(page: Page): Promise<Locator> {
  await page.setViewportSize({ width: 1600, height: 800 });
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  await page.goto('/#/');
  await page
    .getByRole('group', { name: 'View mode' })
    .getByRole('button', { name: 'Table' })
    .click();
  const grid = page.getByRole('treegrid', { name: 'Font table' });
  await expect(grid.locator('.spacer [role="row"]').first()).toBeVisible();
  return grid;
}

const names = (grid: Locator) =>
  grid.locator('.spacer [role="row"] [data-column="name"] .text').allTextContents();
const headerNames = (grid: Locator) =>
  grid.getByRole('columnheader').evaluateAll((hs) => hs.map((h) => h.getAttribute('data-column')));
const row = (grid: Locator, name: string) =>
  grid.getByRole('row', { name: new RegExp(`^${name},`) });
const cell = (r: Locator) => r.locator('[data-column="rating"]');

/** Rates a family from its Rating cell: under the pointer, its stars show. */
async function rate(grid: Locator, name: string, stars: number): Promise<void> {
  const r = row(grid, name);
  await cell(r).hover();
  await cell(r)
    .getByTestId('cell-rating')
    .getByRole('button', { name: `${stars} star${stars === 1 ? '' : 's'}` })
    .click();
  await expect(cell(r).getByTestId('cell-rating')).toHaveAttribute(
    'aria-label',
    `Rated ${stars} of 5`,
  );
}

test('the Rating column follows the manufacturer, rates from the cell and sorts by rating', async ({
  page,
}) => {
  const grid = await openTable(page);
  const headers = await headerNames(grid);
  expect(headers.indexOf('rating')).toBe(headers.indexOf('manufacturer') + 1);

  // Unrated: a quiet dash at rest; five empty stars under the pointer, in place of the dash.
  const inter = row(grid, 'Inter');
  await page.mouse.move(0, 0);
  await expect(cell(inter).getByTestId('cell-unrated')).toBeVisible();
  await expect(cell(inter).getByTestId('cell-unrated')).toContainText('—');
  await expect(cell(inter).getByTestId('cell-rating')).toHaveCount(0);
  await cell(inter).hover();
  await expect(cell(inter).getByTestId('cell-rating')).toBeVisible();
  await expect(cell(inter).getByTestId('cell-rating')).toHaveAttribute('aria-label', 'Not rated');
  await expect(cell(inter).getByTestId('cell-rating').locator('.star.on')).toHaveCount(0);
  await expect(cell(inter).getByTestId('cell-unrated')).toBeHidden();

  // A click rates the family, as in the list (E60.2): the row is not selected.
  await rate(grid, 'Inter', 4);
  await expect(inter).toHaveAttribute('aria-selected', 'false');
  await rate(grid, 'JetBrains Mono', 2);
  // Rated: the stars show at rest, filled up to the rating.
  await page.mouse.move(0, 0);
  await expect(cell(inter).getByTestId('cell-rating')).toBeVisible();
  await expect(cell(inter).getByTestId('cell-rating').locator('.star.on')).toHaveCount(4);
  await expect(cell(row(grid, 'Legacy Grotesk')).getByTestId('cell-unrated')).toBeVisible();

  // The header: highest first, then lowest first (unrated last both ways), then the default.
  const header = grid.getByRole('columnheader', { name: /Rating/ });
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'descending');
  await expect.poll(() => names(grid)).toEqual(['Inter', 'JetBrains Mono', 'Legacy Grotesk']);
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  await expect.poll(() => names(grid)).toEqual(['JetBrains Mono', 'Inter', 'Legacy Grotesk']);
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'none');
  await expect.poll(() => names(grid)).toEqual(['Inter', 'JetBrains Mono', 'Legacy Grotesk']);
});

test('the keyboard cursor shows an unrated family its five empty stars, in place of the dash', async ({
  page,
}) => {
  const grid = await openTable(page);
  await page.mouse.move(0, 0);
  const cursorRow = grid.locator('.spacer .tr.cursor');
  // Focus the table and move the cursor with the keyboard: the pointer stays away.
  await grid.focus();
  await grid.press('ArrowDown');
  await expect(cursorRow).toHaveCount(1);
  await grid.press('ArrowDown');
  const name = (await cursorRow.locator('[data-column="name"] .text').textContent())!;
  const atCursor = cell(row(grid, name));
  await expect(atCursor.getByTestId('cell-rating')).toBeVisible();
  await expect(atCursor.getByTestId('cell-rating')).toHaveAttribute('aria-label', 'Not rated');
  await expect(atCursor.getByTestId('cell-rating').locator('.star.on')).toHaveCount(0);
  await expect(atCursor.getByTestId('cell-unrated')).toBeHidden();
  // The other unrated rows keep their dash.
  const others = grid.locator('.spacer .tr:not(.cursor) [data-testid="cell-unrated"]');
  await expect(others).toHaveCount(2);
  await expect(others.first()).toBeVisible();

  // Without the focus, the cursor row shows its dash again.
  await grid.evaluate((el) => (el as HTMLElement).blur());
  await expect(atCursor.getByTestId('cell-unrated')).toBeVisible();
  await expect(atCursor.getByTestId('cell-rating')).toBeHidden();
});

test('the Columns menu hides the Rating column and shows it again, at its place', async ({
  page,
}) => {
  const grid = await openTable(page);
  const before = await headerNames(grid);
  await page.getByRole('button', { name: 'Columns' }).click();
  const menu = page.getByRole('group', { name: 'Table columns' });
  const box = menu.getByRole('checkbox', { name: 'Rating', exact: true });
  await expect(box).toBeChecked();
  await box.press('Space');
  await expect(grid.getByRole('columnheader', { name: /Rating/ })).toHaveCount(0);
  await expect(grid.locator('[data-column="rating"]')).toHaveCount(0);
  await box.press('Space');
  await expect(grid.getByRole('columnheader', { name: /Rating/ })).toHaveCount(1);
  expect(await headerNames(grid)).toEqual(before);
});

// Board 18's Table panel, for the UI review: FM_SCREENS_DIR=<dir> pnpm test:e2e --grep @screens
test.describe('@screens', () => {
  const dir = process.env.FM_SCREENS_DIR;
  test.skip(!dir, 'FM_SCREENS_DIR is not set');
  for (const [width, height] of [
    [1280, 800],
    [1000, 700],
  ] as const) {
    test(`board 18: the Rating column at ${width}x${height}`, async ({ page }) => {
      const grid = await openTable(page);
      await rate(grid, 'Inter', 5);
      await rate(grid, 'JetBrains Mono', 2);
      await grid
        .getByRole('columnheader', { name: /Rating/ })
        .getByRole('button')
        .click();
      await expect.poll(() => names(grid)).toEqual(['Inter', 'JetBrains Mono', 'Legacy Grotesk']);
      await page.setViewportSize({ width, height });
      // Rating is past the first screen at these widths: scroll it into view.
      await grid.evaluate((el) => (el.scrollLeft = el.scrollWidth));
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `${dir}/table-rating-${width}x${height}.png` });
      // An unrated family under the pointer shows five empty stars.
      await cell(row(grid, 'Legacy Grotesk')).hover();
      await page.screenshot({ path: `${dir}/table-rating-hover-${width}x${height}.png` });
    });
  }
});
