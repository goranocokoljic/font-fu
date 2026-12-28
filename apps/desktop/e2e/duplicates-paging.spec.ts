import { expect, test, type Locator, type Page } from '@playwright/test';

// The lists of the Duplicates module ask for a page once, and only for the page in view
// (E65.9). `?mockDuplicateSets=400` lists 400 sets to decide, `?mockFolderPairs=2` a few
// hundred folder pairs; the mock keeps the offsets it was asked for.
type Offsets = '__fmMockDuplicateSetOffsets' | '__fmMockFolderPairOffsets';
const asked = (page: Page, key: Offsets) =>
  page.evaluate((k) => (window as unknown as Record<string, number[]>)[k] ?? [], key);
const forget = (page: Page, key: Offsets) =>
  page.evaluate((k) => {
    (window as unknown as Record<string, number[]>)[k] = [];
  }, key);
/**
 * One move from the top to `to`, as a drag of the scroll bar: 30 scroll events. The page
 * renders after each, and no timer can run between them, so a slow machine is no rest.
 */
const dragScroll = (list: Locator, to: number) =>
  list.evaluate(async (el, end) => {
    for (let i = 1; i <= 30; i++) {
      el.scrollTop = (end * i) / 30;
      el.dispatchEvent(new Event('scroll'));
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
    }
  }, to);

test('a scroll to row 300 in one move asks for two pages at most, and the rows have names', async ({
  page,
}) => {
  const KEY = '__fmMockDuplicateSetOffsets';
  await page.goto('/?mockDuplicateSets=400#/duplicates?section=sets');
  const rows = page.getByRole('listbox', { name: 'Sets to decide' });
  await expect(rows.getByRole('option').first()).toContainText('Sample');
  await expect(rows.getByRole('option').first()).toHaveAttribute('aria-setsize', '400');
  await forget(page, KEY);

  await dragScroll(rows, 300 * 64);
  const target = rows.locator('[data-index="300"]');
  await expect(target).toBeInViewport();
  await expect(target.locator('.row-name')).toHaveText(/^Sample/);
  await expect(rows.getByText('Loading…')).toHaveCount(0);
  for (const row of await rows.getByRole('option').all()) {
    await expect(row.locator('.row-name')).toHaveText(/^Sample/);
    expect((await row.boundingBox())!.height).toBe(64);
  }
  const offsets = await asked(page, KEY);
  expect(offsets).toContain(300);
  expect(offsets.length).toBeLessThanOrEqual(2);
  // Page 1 was only scrolled past.
  expect(offsets).not.toContain(100);
});

test('the Folders view asks only for the pairs it rests on', async ({ page }) => {
  const KEY = '__fmMockFolderPairOffsets';
  await page.goto('/?mockFolderPairs=2#/duplicates?section=folders');
  const view = page.getByTestId('duplicates-folders');
  await expect(view.getByTestId('folder-pair').first()).toBeVisible();
  await forget(page, KEY);
  await dragScroll(view, await view.evaluate((el) => el.scrollHeight - el.clientHeight));
  await expect(view.getByTestId('folder-pair').last()).toBeInViewport();
  const offsets = await asked(page, KEY);
  expect(offsets).toEqual([200]);
});
