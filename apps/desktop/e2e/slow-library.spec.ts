import { expect, test, type Page } from '@playwright/test';

// A large library answers some calls after seconds. `?mockSlow=<ms>` makes the mock's
// list of fonts and its removal of a source take that long, so what the page says
// meanwhile can be seen.
const sources = (page: Page) => page.getByRole('region', { name: 'Sources' });
const row = (page: Page, name: string) =>
  sources(page).getByRole('listitem', { name, exact: true });

test('the font area says that the fonts are loading until the list is there', async ({ page }) => {
  await page.goto('/?mockSlow=1500#/');
  const loading = page.getByTestId('library-loading');
  await expect(loading).toBeVisible();
  await expect(loading).toHaveText('Loading your fonts…');
  await expect(loading).toHaveAttribute('role', 'status');
  // Not the empty library: that is said only once the list was read and has no font.
  await expect(page.getByText('Your library is empty')).toHaveCount(0);
  const tree = page.getByRole('tree', { name: 'Font list' });
  await expect(tree.getByRole('treeitem').first()).toBeVisible();
  await expect(loading).toHaveCount(0);
});

test('a quick list never shows the loading text', async ({ page }) => {
  await page.goto('/');
  const tree = page.getByRole('tree', { name: 'Font list' });
  await expect(tree.getByRole('treeitem').first()).toBeVisible();
  await expect(page.getByTestId('library-loading')).toHaveCount(0);
});

test('a source says that it is being removed, without its actions, until it is gone', async ({
  page,
}) => {
  await page.goto('/?mockSlow=1500#/');
  await sources(page).getByRole('button', { name: 'Add folder' }).click();
  const added = row(page, 'Added 1');
  await expect(added).toBeVisible();
  await added.getByRole('button', { name: 'Remove Added 1 from the library' }).click();
  const removing = added.getByTestId('source-removing');
  await expect(removing).toBeVisible();
  await expect(removing).toContainText('Removing');
  await expect(added.getByRole('progressbar', { name: 'Removing Added 1' })).toBeVisible();
  // No second removal and no rescan of a folder that is on its way out.
  await expect(added.getByRole('button', { name: 'Remove Added 1 from the library' })).toHaveCount(
    0,
  );
  await expect(added.getByRole('button', { name: 'Rescan Added 1' })).toHaveCount(0);
  await expect(added).toHaveCount(0);
  await expect(row(page, 'Fonts')).toBeVisible();
});
