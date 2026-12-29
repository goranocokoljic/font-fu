import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Two fonts under one name (E65.6) on the browser mock with `?mockSeveralFonts=1`: Sample 1
// has six converted copies that draw alike and one file that draws differently, Sample 2 was
// not compared, and the character guard keeps the older copy of Sample 3.
const font = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);
const NOTE = 'Converted from D:\\ARCHIVE\\1993\\SAMPLE01.PFB by a font converter 1.0';
const SAMPLES = '/Users/demo/Fonts/Samples';

const open = async (page: Page, section = '') => {
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ contentType: 'font/ttf', body: font }),
  );
  await page.goto(`/?mockSeveralFonts=1#/duplicates${section ? `?section=${section}` : ''}`);
  await expect(page.getByRole('navigation', { name: 'Duplicates' })).toBeVisible();
};
const overview = (page: Page) => page.getByTestId('duplicates-overview');
const rows = (page: Page) =>
  page.getByRole('listbox', { name: 'Sets to decide' }).getByRole('option');
const setPanel = (page: Page) => page.getByTestId('duplicate-set');
const copies = (page: Page) => setPanel(page).getByTestId('duplicate-copy');
const title = (page: Page) => setPanel(page).getByRole('heading', { level: 2 });
const outcome = (page: Page, n: number, name: string) =>
  copies(page)
    .nth(n - 1)
    .getByRole('button', { name, exact: true });
/** The outcome of each copy, in the order of the cards. */
const choices = (page: Page) =>
  copies(page).evaluateAll((els) => els.map((el) => el.getAttribute('data-choice')));

test('the overview has a row for one name on several fonts, which opens the queue with those sets', async ({
  page,
}) => {
  await open(page);
  const levels = overview(page).locator('button[data-level]');
  await expect(levels).toHaveCount(2);
  const row = levels.nth(1);
  await expect(row).toHaveAttribute('data-level', 'severalFonts');
  await expect(row).toContainText('Same name, another font');
  await expect(row).toContainText('1 font');
  await expect(row).toContainText('5 files');
  await expect(row).toContainText(
    'One name on fonts that draw differently. No copy is recommended for removal for a copy of another font.',
  );
  await row.click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText('Sample1-Regular');
  await expect(rows(page).first()).toContainText('Same name, another font');
  await expect(
    page.getByRole('button', { name: 'Same name, another font · 1', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  // A level lists the sets its row counts: the set of several fonts is not one of them.
  await page.getByRole('button', { name: 'Another version · 2', exact: true }).click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.getByRole('listbox', { name: 'Sets to decide' })).not.toContainText('Sample1');
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(rows(page)).toHaveCount(3);
});

test('the overview has no such row without such a set', async ({ page }) => {
  await page.goto('/?mockDuplicates=1#/duplicates');
  await expect(overview(page).locator('[data-level="otherVersion"]')).toBeVisible();
  await expect(overview(page).locator('[data-level="severalFonts"]')).toHaveCount(0);
});

test('a set stands in its groups, and each font keeps a copy of its own', async ({ page }) => {
  await open(page, 'sets');
  await expect(title(page)).toHaveText('Sample1-Regular');
  await expect(setPanel(page).locator('.set-sub')).toHaveText(
    '7 copies · Same name, another font · set 1 of 3',
  );
  const alike = setPanel(page).getByRole('group', { name: 'These 6 copies draw alike' });
  const other = setPanel(page).getByRole('group', { name: 'This copy draws differently' });
  await expect(alike.getByTestId('duplicate-copy')).toHaveCount(6);
  await expect(other.getByTestId('duplicate-copy')).toHaveCount(1);
  // By path the seventh copy stands among the others; its number follows the groups.
  await expect(other).toContainText(`${SAMPLES}/Sample1-Regular.ttf`);
  await expect(other.locator('.key')).toHaveText('7');
  // One "Keep" badge and its reason in each group.
  for (const [group, reason] of [
    [alike, 'Stays: it is the copy that is kept.'],
    [other, 'Kept: it draws differently from the other copies of this name.'],
  ] as const) {
    const keeper = group.locator('[data-recommended="true"]');
    await expect(keeper).toHaveCount(1);
    await expect(keeper.locator('.ui-badge')).toHaveText('Keep');
    await expect(keeper.locator('.line')).toHaveText(reason);
  }
  expect(await choices(page)).toEqual([
    'keep',
    'trash',
    'trash',
    'trash',
    'trash',
    'trash',
    'keep',
  ]);
  await expect(setPanel(page).locator('.summary')).toHaveText('5 files to the Trash');
  await expect(setPanel(page).getByTestId('set-not-compared')).toHaveCount(0);
});

test('a string that is no version stands after "No readable version", whole in its tooltip', async ({
  page,
}) => {
  await open(page, 'sets');
  const version = copies(page).first().getByTestId('copy-version');
  await expect(version).toContainText('No readable version');
  const raw = version.getByTestId('copy-version-raw');
  await expect(raw).toHaveText(NOTE);
  await expect(raw).toHaveAttribute('title', NOTE);
  expect(
    await raw.evaluate((el) => [
      getComputedStyle(el).textOverflow,
      el.scrollWidth > el.clientWidth,
    ]),
  ).toEqual(['ellipsis', true]);
  const readable = copies(page).nth(6).getByTestId('copy-version');
  await expect(readable).toContainText(/^Version \d/);
  await expect(readable.getByTestId('copy-version-raw')).toHaveCount(0);
  // Compare copies says it too, and numbers the copies as the cards do.
  await rows(page).first().focus();
  await page.keyboard.press('c');
  const first = page.getByTestId('compare-half').first();
  await expect(first.getByTestId('copy-version')).toContainText('No readable version');
  await page.getByRole('combobox', { name: 'Second copy' }).click();
  await expect(page.getByRole('option', { name: /^7\. Samples\/Sample1-Regular/ })).toBeVisible();
});

test('the keys work across the groups', async ({ page }) => {
  await open(page, 'sets');
  await expect(copies(page)).toHaveCount(7);
  await rows(page).first().focus();
  // 3 keeps the third copy of its font; the other font keeps its own copy.
  await page.keyboard.press('3');
  expect(await choices(page)).toEqual([
    'trash',
    'trash',
    'keep',
    'trash',
    'trash',
    'trash',
    'keep',
  ]);
  // 7 is the other font's only copy: the six are left as they were.
  await page.keyboard.press('7');
  expect(await choices(page)).toEqual([
    'trash',
    'trash',
    'keep',
    'trash',
    'trash',
    'trash',
    'keep',
  ]);
  // T, H and K act on the copy chosen by number, or on the card with the focus.
  await page.keyboard.press('h');
  await expect(outcome(page, 7, 'Hide')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('t');
  await expect(outcome(page, 7, 'Trash')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('k');
  await expect(outcome(page, 7, 'Keep')).toHaveAttribute('aria-pressed', 'true');
  await outcome(page, 4, 'Trash').focus();
  await page.keyboard.press('k');
  await expect(outcome(page, 4, 'Keep')).toHaveAttribute('aria-pressed', 'true');
  // C compares the focused copy with the keeper; Escape closes it.
  await page.keyboard.press('c');
  await expect(page.locator('[data-testid="compare-half"][data-side="b"]')).toHaveAttribute(
    'data-copy-index',
    '3',
  );
  await page.keyboard.press('Escape');
  // B keeps all and N answers "not duplicates"; the queue moves on.
  await rows(page).first().focus();
  await page.keyboard.press('b');
  await expect(title(page)).toHaveText('Sample2-Regular');
  await page.keyboard.press('n');
  await expect(title(page)).toHaveText('Sample3-Regular');
  await page.getByRole('button', { name: /^Plan/ }).click();
  const plan = page.getByTestId('duplicates-plan');
  await expect(plan.locator('[data-set="name:Sample1-Regular"]')).toContainText('Keep all');
  await expect(plan.locator('[data-set="name:Sample2-Regular"]')).toContainText('Not duplicates');
});

test('the count at the foot is what the plan removes, not what was pressed', async ({ page }) => {
  await open(page, 'sets');
  await expect(copies(page)).toHaveCount(7);
  const summary = setPanel(page).locator('.summary');
  await rows(page).first().focus();
  // A copy of the first font is hidden instead: the plan has four in the trash and one hidden.
  await outcome(page, 4, 'Hide').click();
  await expect(summary).toHaveText('4 files to the Trash · 1 hidden');
  await outcome(page, 4, 'Trash').click();
  await expect(summary).toHaveText('5 files to the Trash');
  // The only copy of the other font stays in every plan. The kept copy of the six changes in
  // the same step, so the foot has a new count to wait for.
  await outcome(page, 7, 'Trash').click();
  await outcome(page, 4, 'Keep').click();
  await expect(outcome(page, 7, 'Trash')).toHaveAttribute('aria-pressed', 'true');
  await expect(summary).toHaveText('4 files to the Trash');
  await setPanel(page)
    .getByRole('button', { name: /^Add to plan and go on/ })
    .click();
  await page.getByRole('button', { name: /^Plan/ }).click();
  await expect(page.getByTestId('plan-apply')).toContainText('4 files');
});

test('a set whose drawing was not compared says so and has no groups', async ({ page }) => {
  await open(page, 'sets');
  await rows(page).nth(1).click();
  await expect(title(page)).toHaveText('Sample2-Regular');
  await expect(setPanel(page).getByTestId('set-not-compared')).toHaveText(
    'These copies have no Latin letters to compare; they are listed by name.',
  );
  await expect(setPanel(page).getByRole('heading', { level: 3 })).toHaveCount(0);
  await expect(copies(page)).toHaveCount(2);
});

test('a copy the character guard keeps shows its first characters in its own face', async ({
  page,
}) => {
  await open(page, 'sets');
  await rows(page).nth(2).click();
  await expect(title(page)).toHaveText('Sample3-Regular');
  const guarded = copies(page).filter({ hasText: `${SAMPLES}/Sample3-Regular.ttf` });
  await expect(guarded).toHaveAttribute('data-choice', 'keep');
  await expect(guarded.locator('.line')).toHaveText(
    'Kept: it has 30 characters the kept copy does not have.',
  );
  const glyphs = guarded.getByTestId('copy-characters');
  await expect(glyphs.getByRole('img')).toHaveCount(10);
  await expect(glyphs.getByRole('img', { name: 'а (U+0430)' })).toHaveText('а');
  await expect(glyphs).toContainText('+20 more');
  const family = (el: Element) => getComputedStyle(el).fontFamily;
  const own = await guarded.getByTestId('duplicate-specimen').evaluate(family);
  expect(own).toMatch(/fm-face-\d+/);
  expect(await glyphs.getByRole('img').first().evaluate(family)).toBe(own);
  await expect(page.getByTestId('copy-characters')).toHaveCount(1);
});

for (const colorScheme of ['light', 'dark'] as const)
  for (const size of ['default', 'large', 'extraLarge'] as const)
    test(`the row, the groups and the guard pass a WCAG 2.2 AA scan and fit (${colorScheme}, ${size})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.addInitScript(
        (interfaceSize) =>
          sessionStorage.setItem('fm.mock.settings.v1', JSON.stringify({ interfaceSize })),
        size,
      );
      const scan = async () => {
        const result = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
        // Nothing is wider than its pane.
        expect(
          await page
            .locator('main, [data-testid="duplicate-set"]')
            .evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).length),
        ).toBe(0);
      };
      await open(page);
      await expect(overview(page).locator('[data-level="severalFonts"]')).toBeVisible();
      // The size of the setting is the size on the page.
      const factor = { default: 1, large: 1.25, extraLarge: 1.5 }[size];
      await expect
        .poll(() =>
          page.evaluate(() =>
            Number(
              getComputedStyle(document.documentElement).getPropertyValue('--fm-interface-factor'),
            ),
          ),
        )
        .toBe(factor);
      await scan();
      await page.getByRole('button', { name: /^Sets/ }).click();
      await expect(copies(page)).toHaveCount(7);
      await scan();
      await rows(page).nth(2).click();
      await expect(page.getByTestId('copy-characters').getByRole('img')).toHaveCount(10);
      await scan();
    });
