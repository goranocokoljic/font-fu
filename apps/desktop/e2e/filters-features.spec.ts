import { expect, test, type Page } from '@playwright/test';
import { openFilters } from './filters';

// E61.4 (board 20): Features is one folded row in the filters drawer; a chosen feature
// stays shown while it is folded, and the fold is a view preference kept across restarts.

async function open(page: Page) {
  await page.goto('/#/');
  await expect(page.getByRole('tree', { name: 'Font list' })).toBeVisible();
}

const features = (drawer: ReturnType<Page['locator']>) =>
  drawer.getByRole('group', { name: 'Features', exact: true });
const featuresRow = (drawer: ReturnType<Page['locator']>) =>
  features(drawer).getByRole('button', { name: /^Features/ });
const innerRow = (drawer: ReturnType<Page['locator']>) =>
  features(drawer).getByRole('button', { name: /^Stylistic sets and variants/ });
const liga = (drawer: ReturnType<Page['locator']>) =>
  features(drawer).getByRole('button', { name: /^Standard ligatures/ });

test('Features is folded at first, opens, keeps a chosen chip shown when folded, and the fold survives a restart', async ({
  page,
}) => {
  await open(page);
  let drawer = await openFilters(page);
  const row = featuresRow(drawer);
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await expect(row).toHaveAttribute('aria-controls', /.+/);
  await expect(row.getByTestId('fold-note')).toHaveText(/^\d+$/);
  await expect(liga(drawer)).toBeHidden();

  // Enter opens it; under it the named chips, then the inner row, also folded.
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(liga(drawer)).toBeVisible();
  await expect(innerRow(drawer)).toHaveAttribute('aria-expanded', 'false');
  await expect(features(drawer).getByRole('button', { name: /^Stylistic set 1/ })).toBeHidden();
  // Space opens the inner row.
  await innerRow(drawer).focus();
  await page.keyboard.press('Space');
  await expect(innerRow(drawer)).toHaveAttribute('aria-expanded', 'true');
  await expect(features(drawer).getByRole('button', { name: /^Stylistic set 1/ })).toBeVisible();

  // Choose a feature, fold Features: the row says "1 chosen" and the chip stays.
  await liga(drawer).click();
  await expect(liga(drawer)).toHaveAttribute('aria-pressed', 'true');
  await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await expect(row.getByTestId('fold-note')).toHaveText('1 chosen');
  await expect(liga(drawer)).toBeVisible();
  await expect(innerRow(drawer)).toHaveCount(0);

  // Unchoosing it from the keyboard takes the chip away: focus goes to the row, in the drawer.
  await liga(drawer).focus();
  await page.keyboard.press('Enter');
  await expect(liga(drawer)).toBeHidden();
  await expect(row).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();

  // A restart keeps the fold: Features opens folded again, the inner row stays open.
  await page.reload();
  await expect(page.getByRole('tree', { name: 'Font list' })).toBeVisible();
  drawer = await openFilters(page);
  await expect(featuresRow(drawer)).toHaveAttribute('aria-expanded', 'false');
  await featuresRow(drawer).click();
  await page.reload();
  await expect(page.getByRole('tree', { name: 'Font list' })).toBeVisible();
  drawer = await openFilters(page);
  await expect(featuresRow(drawer)).toHaveAttribute('aria-expanded', 'true');
  await expect(innerRow(drawer)).toHaveAttribute('aria-expanded', 'true');
});
