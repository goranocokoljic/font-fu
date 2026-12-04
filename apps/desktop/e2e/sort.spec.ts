import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { shuffleByName } from '../src/api/mockShuffle';

// The Sort button and its menu, and Shuffle (E62.4, board 21): the button at the end of the
// count line, the menu in groups, Shuffle with "Shuffle again", an order that stays until the
// user asks for another, the table, the catalogs and the command palette.

const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

async function open(page: Page, query = '?mockLibrary=wall') {
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  await page.goto(`/${query}#/`);
  await expect(page.getByRole('tree', { name: 'Font list' })).toBeVisible();
}

const line = (page: Page) => page.getByTestId('count-line');
const button = (page: Page) => line(page).getByTestId('sort-button');
const value = (page: Page) => line(page).getByTestId('sort-value');
const again = (page: Page) => line(page).getByTestId('shuffle-again');
const menu = (page: Page) => page.getByRole('menu', { name: 'Sort order' });
const tree = (page: Page) => page.getByRole('tree', { name: 'Font list' });

/** The family names of the list, in order (the rows in the page: the list is virtualized). */
const names = (page: Page) =>
  tree(page)
    .locator('[aria-level="1"]')
    .evaluateAll((rows) => rows.map((r) => r.getAttribute('aria-label')!.split(',')[0]!));

async function shuffle(page: Page): Promise<void> {
  await button(page).click();
  await menu(page)
    .getByRole('menuitemradio', { name: /^Shuffle/ })
    .click();
  await expect(value(page)).toHaveText('Shuffle');
}

/** The names are A to Z, ignoring case, as the core sorts by name. */
function isByName(list: string[]): boolean {
  return list.every((n, i) => i === 0 || list[i - 1]!.toLowerCase() <= n.toLowerCase());
}

/** The names in `now` that are also in `before` keep the order they had in `before`. */
function keepsOrder(before: string[], now: string[]): boolean {
  const shared = now.filter((n) => before.includes(n));
  const at = shared.map((n) => before.indexOf(n));
  return at.every((v, i) => i === 0 || v > at[i - 1]!);
}

test('the menu is in groups; Shuffle changes the order, which holds, and Shuffle again changes it', async ({
  page,
}) => {
  await open(page);
  // The count at the start of the line, the button at its end.
  await expect(line(page).getByRole('status')).toHaveText('60 families');
  await expect(button(page)).toHaveText(/Sort\s*Name, A to Z/);
  const byName = await names(page);

  await button(page).click();
  await expect(button(page)).toHaveAttribute('aria-expanded', 'true');
  const m = menu(page);
  await expect(m.getByRole('menuitemradio', { name: 'Name' })).toBeFocused();
  await expect(m.getByRole('menuitemradio', { name: 'Name' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(m.locator('.heading')).toHaveText(['The font', 'Who made it', 'In your library']);
  for (const [group, keys] of [
    ['The font', ['Name', 'Styles', 'Weight', 'Format', 'Version']],
    ['Who made it', ['Manufacturer', 'License']],
    ['In your library', ['Date added', 'Rating', 'Tags', 'Activation', 'Location']],
  ] as const) {
    await expect(m.getByRole('group', { name: group }).getByRole('menuitemradio')).toHaveText([
      ...keys,
    ]);
  }
  // Shuffle stands alone at the top; the direction pair is in the foot.
  await expect(m.getByRole('menuitemradio').first()).toHaveText(/^Shuffle/);
  await expect(m.getByRole('group', { name: 'Direction' }).getByRole('menuitemradio')).toHaveText([
    'A to Z',
    'Z to A',
  ]);
  // The keyboard: the headings are not stops; Esc gives the focus back to the button.
  await page.keyboard.press('ArrowUp');
  await expect(m.getByRole('menuitemradio', { name: /^Shuffle/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(m.getByRole('menuitemradio', { name: 'Name' })).toBeFocused();
  await page.keyboard.press('End');
  await expect(m.getByRole('menuitemradio', { name: 'Z to A' })).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('m');
  await expect(m.getByRole('menuitemradio', { name: 'Manufacturer' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(m).toBeHidden();
  await expect(button(page)).toBeFocused();

  // Shuffle with Enter: the order changes, the button says so and Shuffle again stands before it.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  await expect(m).toBeHidden();
  await expect(button(page)).toBeFocused();
  await expect(value(page)).toHaveText('Shuffle');
  await expect(again(page)).toHaveText('Shuffle again');
  await expect.poll(() => names(page)).not.toEqual(byName);
  const shuffled = await names(page);

  // In the menu the direction is faded and off, and says why.
  await button(page).click();
  await expect(m.getByText('A shuffled list has no direction.')).toBeVisible();
  await expect(m.getByRole('menuitemradio', { name: 'Z to A' })).toBeDisabled();
  await page.keyboard.press('Escape');

  // Scrolling away and back keeps the order.
  await tree(page).hover();
  await page.mouse.wheel(0, 4000);
  await expect.poll(async () => (await names(page))[0]).not.toBe(shuffled[0]);
  await page.mouse.wheel(0, -8000);
  await expect.poll(() => names(page)).toEqual(shuffled);

  // So does activating a font, and opening a family and coming back.
  await tree(page).locator('[aria-level="1"]').first().click();
  await page.keyboard.press('a');
  await expect.poll(() => names(page)).toEqual(shuffled);
  await tree(page).locator('[aria-level="1"]').nth(1).dblclick();
  await expect(page).toHaveURL(/#\/family\//);
  await page.goBack();
  await expect(tree(page)).toBeVisible();
  await expect.poll(() => names(page)).toEqual(shuffled);

  // A search keeps the shuffled order of the families it finds; clearing it brings it back.
  const search = page.getByRole('searchbox', { name: 'Search fonts' });
  await search.fill('a');
  await expect(value(page)).toHaveText('Shuffle');
  await expect.poll(async () => keepsOrder(shuffled, await names(page))).toBe(true);
  await search.fill('');
  await expect.poll(() => names(page)).toEqual(shuffled);

  // Shuffle again asks for another order.
  await again(page).click();
  await expect.poll(() => names(page)).not.toEqual(shuffled);
  await expect(value(page)).toHaveText('Shuffle');

  // After a restart the view is still set to Shuffle.
  await page.reload();
  await expect(tree(page)).toBeVisible();
  await expect(value(page)).toHaveText('Shuffle');
  await expect(again(page)).toBeVisible();

  // Choosing a key ends Shuffle.
  await button(page).click();
  await menu(page).getByRole('menuitemradio', { name: 'Name' }).click();
  await expect(value(page)).toHaveText('Name, A to Z');
  await expect(again(page)).toHaveCount(0);
  await expect.poll(async () => isByName(await names(page))).toBe(true);
});

test('in Table no header shows a sort arrow while shuffled, and a header click leaves Shuffle', async ({
  page,
}) => {
  await open(page);
  await page
    .getByRole('group', { name: 'View mode' })
    .getByRole('button', { name: 'Table' })
    .click();
  const header = page.getByRole('columnheader', { name: /^Name/ });
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  await shuffle(page);
  await expect(page.locator('[aria-sort="ascending"], [aria-sort="descending"]')).toHaveCount(0);
  await header.getByRole('button').click();
  await expect(header).toHaveAttribute('aria-sort', 'ascending');
  await expect(value(page)).toHaveText('Name, A to Z');
  await expect(again(page)).toHaveCount(0);
});

test('the command palette shuffles the list, and offers Shuffle again only while shuffled', async ({
  page,
}) => {
  await open(page);
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const options = palette.getByRole('option');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('shuffle');
  await expect(options.filter({ hasText: 'Shuffle the list' })).toHaveCount(1);
  await expect(options.filter({ hasText: 'Shuffle again' })).toHaveCount(0);
  await options.filter({ hasText: 'Shuffle the list' }).click();
  await expect(value(page)).toHaveText('Shuffle');
  const shuffled = await names(page);
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('shuffle again');
  await expect(options.first()).toContainText('Shuffle again');
  await page.keyboard.press('Enter');
  await expect.poll(() => names(page)).not.toEqual(shuffled);
});

test('the Google Fonts view has the same button with Name and Shuffle', async ({ page }) => {
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  await page.goto('/');
  const catalogs = page.getByRole('region', { name: 'Catalogs' });
  await catalogs.getByRole('button', { name: 'Google Fonts', exact: true }).click();
  await catalogs.getByRole('button', { name: 'Turn on Google Fonts' }).click();
  const rows = page.getByRole('list', { name: 'Google Fonts families' }).getByRole('listitem');
  await expect(rows).toHaveCount(4);
  const browser = page.locator('.browser');
  const sort = browser.getByTestId('sort-button');
  await expect(sort).toHaveText(/Sort\s*Name, A to Z/);
  const byName = await rows.locator('[data-family-name]').allTextContents();

  await sort.click();
  const m = menu(page);
  await expect(m.getByRole('menuitemradio')).toHaveText([/^Shuffle/, 'Name']);
  // The seed each list request carried (the mock keeps them; `null`: by name).
  const seeds = () =>
    page.evaluate(
      () =>
        (globalThis as { __fmMockCatalogShuffles?: (number | null)[] }).__fmMockCatalogShuffles ??
        [],
    );
  const lastSeed = async () => (await seeds()).at(-1);
  const names = () => rows.locator('[data-family-name]').allTextContents();
  expect(await lastSeed()).toBeNull();

  await m.getByRole('menuitemradio', { name: /^Shuffle/ }).click();
  await expect(browser.getByTestId('sort-value')).toHaveText('Shuffle');
  await expect(browser.getByTestId('shuffle-again')).toBeVisible();
  // Choosing Shuffle asks the core with a seed, and the list is in that seed's order.
  await expect.poll(lastSeed).toEqual(expect.any(Number));
  const first = (await lastSeed()) as number;
  await expect.poll(names).toEqual(shuffleByName(first, byName, (n) => n));

  // Shuffle again asks with another seed, and the list follows it.
  await browser.getByTestId('shuffle-again').click();
  await expect.poll(lastSeed).not.toBe(first);
  const second = (await lastSeed()) as number;
  expect(second).toEqual(expect.any(Number));
  await expect.poll(names).toEqual(shuffleByName(second, byName, (n) => n));

  // Name asks by name again.
  await sort.click();
  await m.getByRole('menuitemradio', { name: 'Name' }).click();
  await expect(browser.getByTestId('sort-value')).toHaveText('Name, A to Z');
  await expect.poll(lastSeed).toBeNull();
  await expect.poll(names).toEqual(byName);
});

// Review screenshots of board 21 at both review sizes (FM_SCREENS_DIR, as screens.spec).
test('@screens the Sort menu, and the list shuffled', async ({ page }) => {
  const dir = process.env.FM_SCREENS_DIR;
  test.skip(!dir, 'FM_SCREENS_DIR is not set');
  await open(page);
  for (const [w, h] of [
    [1280, 800],
    [1000, 700],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await button(page).click();
    await expect(menu(page)).toBeVisible();
    await expect(page.locator('[data-ui-popover]')).toHaveCSS('opacity', '1');
    await page.screenshot({ path: `${dir}/sort-menu-${w}x${h}.png` });
    await page.keyboard.press('Escape');
  }
  await shuffle(page);
  for (const [w, h] of [
    [1280, 800],
    [1000, 700],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.screenshot({ path: `${dir}/sort-shuffled-${w}x${h}.png` });
    await button(page).click();
    await expect(menu(page)).toBeVisible();
    await expect(page.locator('[data-ui-popover]')).toHaveCSS('opacity', '1');
    await page.screenshot({ path: `${dir}/sort-menu-shuffled-${w}x${h}.png` });
    await page.keyboard.press('Escape');
  }
});
