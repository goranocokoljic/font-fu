import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

// E60.2 (board 18): the family's stars where the fonts are listed. At the end of the name line
// in List and Waterfall, at the top start of a Grid card, after the activation state on the
// family page. A click rates the family, a click on its rating clears it; 1 to 5 and 0 rate the
// selected families with the focus in a font view.
const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  await page.goto('/#/');
  await expect(tree(page)).toBeVisible();
}

const tree = (page: Page) => page.getByRole('tree', { name: 'Font list' });
const modeButton = (page: Page, name: string) =>
  page.getByRole('group', { name: 'View mode' }).getByRole('button', { name });
const interRow = (page: Page) =>
  tree(page)
    .getByRole('treeitem', { name: /^Inter, 1 style/ })
    .first();
const stars = (scope: Locator) => scope.getByTestId('row-rating');
/** The row's stars when they show a rating: none for an unrated row, shown or not. */
const rated = (scope: Locator) => scope.locator('[data-testid="row-rating"][data-rated="true"]');

/** The row's height and where its sample text starts. */
async function geometry(row: Locator): Promise<{ height: number; sampleTop: number }> {
  const box = (await row.boundingBox())!;
  const sample = (await row.locator('.sample').first().boundingBox())!;
  return { height: Math.round(box.height), sampleTop: Math.round(sample.y - box.y) };
}

test('rates a family in List, sees it in Grid, Waterfall and on its page, and clears it', async ({
  page,
}) => {
  await open(page);
  const row = interRow(page);
  await expect(row.locator('.sample').first()).toBeVisible();
  const key = (await row.getAttribute('data-key'))!;
  const family = key.split(':')[1]!;

  // Unrated: nothing at rest, five empty stars under the pointer; the row does not move.
  await page.mouse.move(0, 0);
  await expect(stars(row)).toBeHidden();
  const atRest = await geometry(row);
  await row.hover();
  await expect(stars(row)).toBeVisible();
  await expect(stars(row)).toHaveAttribute('aria-label', 'Not rated');
  await expect(stars(row).getByRole('button')).toHaveCount(5);
  expect(await geometry(row)).toEqual(atRest);
  // The stars end the name line, after the name.
  const name = (await row.locator('bdi[data-family-name]').boundingBox())!;
  const starBox = (await stars(row).boundingBox())!;
  expect(starBox.x).toBeGreaterThanOrEqual(name.x + name.width);
  expect(Math.abs(starBox.y + starBox.height / 2 - (name.y + name.height / 2))).toBeLessThan(4);

  // A click rates the family; it does not select the row or open the family.
  await stars(row).getByRole('button', { name: '4 stars' }).click();
  await expect(stars(row)).toHaveAttribute('aria-label', 'Rated 4 of 5');
  await expect(row).toHaveAttribute('aria-selected', 'false');
  await expect(page).not.toHaveURL(/#\/family\//);
  // Rated: shown at rest, filled up to the rating; the row still does not move.
  await page.mouse.move(0, 0);
  await expect(stars(row)).toBeVisible();
  await expect(stars(row).locator('.star.on')).toHaveCount(4);
  expect(await geometry(row)).toEqual(atRest);

  // Grid: at the top start of the card (the chevron and the compare icon have its end), shown
  // at rest.
  await modeButton(page, 'Grid').click();
  const card = page.locator(`.corner[data-for="${key}"]`).getByTestId('card-rating');
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('aria-label', 'Rated 4 of 5');
  const cardBox = (await page
    .getByRole('listbox', { name: 'Font grid' })
    .locator(`[data-key="${key}"]`)
    .boundingBox())!;
  const cardStars = (await card.boundingBox())!;
  expect(cardStars.y - cardBox.y).toBeLessThan(40);
  expect(cardStars.x - cardBox.x).toBeGreaterThanOrEqual(0);
  expect(cardStars.x - cardBox.x).toBeLessThan(24);
  // The filled stars are in the accent, and the five are close together.
  const accent = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--fm-accent)';
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  });
  expect(
    await card
      .locator('.star.on .glyph')
      .first()
      .evaluate((g) => getComputedStyle(g).fill),
  ).toBe(accent);
  expect(cardStars.width).toBe(90);

  // Waterfall: the end of the block's name line.
  await modeButton(page, 'Waterfall').click();
  const block = page.getByRole('tree', { name: 'Font waterfall' }).locator(`[data-key="${key}"]`);
  await expect(stars(block)).toBeVisible();
  await expect(stars(block)).toHaveAttribute('aria-label', 'Rated 4 of 5');

  // The family page: after the activation state; a click on the rating clears it.
  await page.goto(`/#/family/${family}`);
  const onPage = page.getByTestId('family-rating');
  await expect(onPage).toHaveAttribute('aria-label', 'Rated 4 of 5');
  await onPage.getByRole('button', { name: '4 stars' }).click();
  await expect(onPage).toHaveAttribute('aria-label', 'Not rated');
  await onPage.getByRole('button', { name: '2 stars' }).click();
  await expect(onPage).toHaveAttribute('aria-label', 'Rated 2 of 5');

  // Back in the list it shows; a click on the rating clears it there too.
  await page.goto('/#/');
  await modeButton(page, 'List').click();
  await expect(stars(interRow(page))).toHaveAttribute('aria-label', 'Rated 2 of 5');
  await interRow(page).hover();
  await stars(interRow(page)).getByRole('button', { name: '2 stars' }).click();
  await expect(stars(interRow(page))).toHaveAttribute('aria-label', 'Not rated');
});

test('an expanded style row shows no stars of its own, in List and Waterfall', async ({ page }) => {
  await open(page);
  await page.goto('/?mockFaces=2&mockStyles=3#/');
  const family = tree(page).locator('[role="treeitem"][aria-level="1"][aria-expanded]').first();
  const key = (await family.getAttribute('data-key'))!;
  await family.hover();
  await stars(family).getByRole('button', { name: '3 stars' }).click();
  await expect(stars(family)).toHaveAttribute('aria-label', 'Rated 3 of 5');
  // Open the family: its styles are listed under it.
  await family.click();
  await page.keyboard.press('ArrowRight');
  await expect(family).toHaveAttribute('aria-expanded', 'true');
  const styles = tree(page).locator('[role="treeitem"][aria-level="2"]');
  await expect(styles.first()).toBeVisible();
  expect(await styles.count()).toBeGreaterThan(1);
  await styles.first().hover();
  await expect(styles.first().locator('.sample').first()).toBeVisible();
  await expect(styles.getByTestId('row-rating')).toHaveCount(0);
  await expect(stars(family)).toHaveAttribute('aria-label', 'Rated 3 of 5');

  // The Waterfall shows the open family's styles as blocks of their own: no stars there either.
  await modeButton(page, 'Waterfall').click();
  const fall = page.getByRole('tree', { name: 'Font waterfall' });
  const blocks = fall.locator('[role="treeitem"][aria-level="2"]');
  await expect(blocks.first()).toBeVisible();
  await blocks.first().hover();
  await expect(blocks.getByTestId('row-rating')).toHaveCount(0);
  await expect(fall.locator(`[data-key="${key}"]`).getByTestId('row-rating')).toHaveAttribute(
    'aria-label',
    'Rated 3 of 5',
  );
});

test('keys 1 to 5 rate the selected families and 0 clears, with the focus in a font view', async ({
  page,
}) => {
  await open(page);
  const rows = tree(page).getByRole('treeitem');
  const first = rows.nth(0);
  const second = rows.nth(1);
  await first.click();
  await second.click({ modifiers: ['Shift'] });
  await expect(first).toHaveAttribute('aria-selected', 'true');
  await expect(second).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('3');
  await expect(stars(first)).toHaveAttribute('aria-label', 'Rated 3 of 5');
  await expect(stars(second)).toHaveAttribute('aria-label', 'Rated 3 of 5');
  // The view stays the list: in a font view the digits rate.
  await expect(modeButton(page, 'List')).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('0');
  await expect(rated(first)).toHaveCount(0);
  await expect(rated(second)).toHaveCount(0);

  // In a text field the keys type.
  const search = page.getByRole('searchbox').first();
  await search.focus();
  await page.keyboard.press('5');
  await expect(search).toHaveValue('5');
  await search.fill('');
  await expect(rated(first)).toHaveCount(0);

  // Grid takes the keys too.
  await modeButton(page, 'Grid').click();
  const grid = page.getByRole('listbox', { name: 'Font grid' });
  await grid.focus();
  await page.keyboard.press('5');
  const key = (await grid.getByRole('option').first().getAttribute('data-key'))!;
  await expect(
    page.locator(`.corner[data-for="${key}"]`).getByTestId('card-rating'),
  ).toHaveAttribute('aria-label', 'Rated 5 of 5');
});

test('the shortcut sheet and the command palette list the rating', async ({ page }) => {
  await open(page);
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toContainText(
    'Rate the selection (0 clears)',
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search commands' }).fill('rate 4');
  await expect(page.getByRole('option', { name: /Rate 4 stars/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Search commands' }).fill('clear the rating');
  await expect(page.getByRole('option', { name: /Clear the rating/ })).toBeVisible();
});

/** Waits until nothing has moved for three frames: the views crossfade when they switch. */
async function settled(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let still = 0;
        const frame = () => {
          const moving = document
            .getAnimations()
            .some((a) => a.playState === 'running' || a.pending);
          still = moving ? 0 : still + 1;
          if (still >= 3) resolve();
          else requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }),
  );
}

test.describe('@screens', () => {
  const dir = process.env.FM_SCREENS_DIR;
  test.skip(!dir, 'FM_SCREENS_DIR is not set');
  for (const [width, height] of [
    [1280, 800],
    [1000, 700],
  ] as const) {
    test(`board 18: stars in List, Grid and Waterfall at ${width}x${height}`, async ({ page }) => {
      await open(page);
      // A longer library than the default three families.
      await page.goto('/?mockFaces=4#/');
      await page.setViewportSize({ width, height });
      const rows = tree(page).getByRole('treeitem');
      for (const [i, n] of [
        [0, 5],
        [1, 4],
        [3, 2],
      ] as const) {
        await rows.nth(i).hover();
        await stars(rows.nth(i))
          .getByRole('button', { name: `${n} star` })
          .click();
        await expect(stars(rows.nth(i))).toHaveAttribute('aria-label', `Rated ${n} of 5`);
      }
      // An unrated row under the pointer shows five empty stars.
      await rows.nth(2).hover();
      await settled(page);
      await page.screenshot({ path: `${dir}/ratings-list-${width}x${height}.png` });
      await modeButton(page, 'Grid').click();
      // The pointer on the third card (a hover() waits for the card itself to take it).
      const card = (await page
        .getByRole('listbox', { name: 'Font grid' })
        .getByRole('option')
        .nth(2)
        .boundingBox())!;
      await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
      await settled(page);
      await page.screenshot({ path: `${dir}/ratings-grid-${width}x${height}.png` });
      await modeButton(page, 'Waterfall').click();
      await page.mouse.move(0, 0);
      await settled(page);
      await page.screenshot({ path: `${dir}/ratings-waterfall-${width}x${height}.png` });
    });
  }
});
