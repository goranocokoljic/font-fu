import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { openFilters } from './filters';

// The filters drawer of board 20 (E61.3): head, groups under hairlines, and a foot with the
// result, Clear all and Save as smart collection, all on the mock.

const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

async function open(page: Page, size?: 'extraLarge') {
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  if (size) {
    await page.addInitScript(
      (s) => sessionStorage.setItem('fm.mock.settings.v1', JSON.stringify({ interfaceSize: s })),
      size,
    );
  }
  await page.goto('/?mockLibrary=wall#/');
  await expect(page.getByRole('tree', { name: 'Font list' })).toBeVisible();
}

const bar = (page: Page) => page.locator('header.toolbar').getByRole('region', { name: 'Filters' });
const facet = (drawer: Locator, group: string, name: RegExp) =>
  drawer.getByRole('group', { name: group }).getByRole('button', { name });
const result = (drawer: Locator) => drawer.getByTestId('drawer-result');
const clearAll = (drawer: Locator) =>
  drawer.getByRole('button', { name: 'Clear all', exact: true });
const save = (drawer: Locator) => drawer.getByRole('button', { name: 'Save as smart collection' });

test('the head counts the chosen filters and the foot the matching families, live', async ({
  page,
}) => {
  await open(page);
  const drawer = await openFilters(page);
  expect((await drawer.boundingBox())!.width).toBeCloseTo(344, 0);
  await expect(drawer.locator('.head h2')).toHaveText('Filters');
  await expect(drawer.locator('.head .note')).toHaveCount(0);
  await expect(drawer.locator('.head').getByRole('button', { name: 'Close' })).toBeVisible();
  await expect(result(drawer)).toHaveText(/families match\s*of \d+/);
  const all = (await result(drawer).locator('.of').textContent())!.replace(/\D/g, '');
  await expect(result(drawer).locator('b')).toHaveText(`${all} families`);

  await facet(drawer, 'Class', /^Sans serif/).click();
  await expect(drawer.locator('.head')).toContainText('1 chosen');
  await expect(drawer.getByRole('group', { name: 'Class' }).locator('.label-line')).toContainText(
    '1 chosen',
  );
  await expect(result(drawer).locator('b')).not.toHaveText(`${all} families`);
  await expect(result(drawer).locator('.of')).toHaveText(`of ${all}`);
  // The foot's number is the list's own count.
  const shown = await page
    .getByRole('tree', { name: 'Font list' })
    .locator('[role="treeitem"][aria-level="1"]')
    .first()
    .getAttribute('aria-setsize');
  await expect(result(drawer).locator('b')).toHaveText(new RegExp(`^${shown} famil`));
});

test('Clear all in the foot clears every filter and keeps the focus; the top links are gone', async ({
  page,
}) => {
  await open(page);
  const drawer = await openFilters(page);
  await expect(clearAll(drawer)).toBeDisabled();
  await expect(save(drawer)).toBeDisabled();
  await expect(drawer.getByRole('button', { name: 'Clear filters' })).toHaveCount(0);
  await facet(drawer, 'Class', /^Sans serif/).click();
  await drawer.getByRole('button', { name: 'Serbian (Cyrillic)' }).click();
  await expect(drawer.locator('.head .note')).toHaveText('2 chosen');
  await expect(clearAll(drawer)).toBeEnabled();
  await clearAll(drawer).click();
  await expect(drawer.locator('.head .note')).toHaveCount(0);
  await expect(bar(page).getByRole('button', { name: /^Remove filter/ })).toHaveCount(0);
  await expect(clearAll(drawer)).toBeDisabled();
  await expect(clearAll(drawer)).toBeFocused();
  await expect(drawer).toBeVisible();
});

test('a smart collection is named in the foot and listed in the sidebar', async ({ page }) => {
  await open(page);
  const drawer = await openFilters(page);
  await facet(drawer, 'Class', /^Sans serif/).click();
  await save(drawer).click();
  const name = drawer.getByRole('textbox', { name: 'Name of the smart collection' });
  await expect(name).toBeFocused();
  await expect(clearAll(drawer)).toHaveCount(0);
  // Escape cancels and gives the focus back to the button.
  await name.fill('Never');
  await page.keyboard.press('Escape');
  await expect(name).toBeHidden();
  await expect(save(drawer)).toBeFocused();
  await expect(drawer).toBeVisible();

  await save(drawer).click();
  await name.fill('Sans picks');
  await page.keyboard.press('Enter');
  await expect(result(drawer)).toHaveText('Saved “Sans picks” as a smart collection.');
  await drawer.getByRole('button', { name: 'Close' }).click();
  await expect(
    page.getByRole('region', { name: 'Collections' }).getByRole('listitem', { name: 'Sans picks' }),
  ).toBeVisible();
});

for (const size of [undefined, 'extraLarge'] as const) {
  test(`at 667 × 467 ${size ? 'and 150 per cent' : ''}: the body scrolls, the foot never covers the last group`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 667, height: 467 });
    await open(page, size);
    const drawer = await openFilters(page);
    const foot = drawer.locator('footer.foot');
    await expect(foot).toBeVisible();
    // Scrolled to its end, the body shows the last group's last chip above the foot.
    const body = drawer.locator('.body');
    expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await body.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const last = drawer.locator('.body .facet').last().getByRole('button').last();
    const footBox = (await foot.boundingBox())!;
    const lastBox = (await last.boundingBox())!;
    expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(footBox.y + 1);
    // The foot sits at the drawer's bottom edge, its buttons inside the window.
    const drawerBox = (await drawer.boundingBox())!;
    expect(footBox.y + footBox.height).toBeCloseTo(drawerBox.y + drawerBox.height, 0);
    await expect(save(drawer)).toBeInViewport();
  });
}
