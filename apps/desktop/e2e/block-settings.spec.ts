// E60.9: the Layout pane's block settings (board 19, state "Block settings open"). Every block has
// a size chip at its start that stays in view whenever the block is, also in a pane narrower than
// the page; a chip opens the block's settings in a popover that floats over the page (no text
// moves) and stays inside the pane.
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { selectOption } from './select';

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
const picker = (page: Page) => page.getByRole('combobox', { name: 'Preset' });
const chips = (page: Page) => region(page).getByTestId('block-size-badge');
const blocks = (page: Page) => region(page).getByTestId('layout-block');
const settings = (page: Page) => page.getByTestId('block-properties');

async function preset(page: Page, id: string) {
  await selectOption(picker(page), id);
  await expect(region(page)).toHaveAttribute('data-preset', id);
  await expect(region(page)).toHaveAttribute('data-state', 'ready');
}

/** The pane at `px` wide (its height stays): the layout region is given that width, as a
 *  narrower split would. */
async function paneWidth(page: Page, px: number) {
  await region(page).evaluate((el, w) => {
    el.style.boxSizing = 'border-box';
    el.style.width = `${w}px`;
  }, px);
  await expect.poll(() => region(page).evaluate((el) => el.clientWidth)).toBeLessThanOrEqual(px);
}

/** Scrolls the pane so block `i`'s row is at its top, and sideways to the page's far end. */
async function scrollTo(page: Page, i: number) {
  await region(page).evaluate((el, n) => {
    const row = el.querySelectorAll<HTMLElement>('[data-testid="layout-page"] > .row')[n]!;
    el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - 16;
    el.scrollLeft = el.scrollWidth;
  }, i);
}

const inside = async (inner: Locator, outer: Locator) => {
  const a = (await inner.boundingBox())!;
  const b = (await outer.boundingBox())!;
  return {
    x: a.x >= b.x - 0.5 && a.x + a.width <= b.x + b.width + 0.5,
    y: a.y >= b.y - 0.5 && a.y + a.height <= b.y + b.height + 0.5,
  };
};

const PRESETS = ['book', 'columns', 'magazine', 'quote', 'characters', 'waterfall'];
/** Layouts with a page, as the Studio saves them (one wider than every pane, one narrower). */
const PAGED = ['studio-web-hero', 'studio-magazine'];

/** The popover's layer: what must stay inside the pane. */
const layer = (page: Page) => page.locator('.ui-popover:has([data-testid="block-properties"])');

/**
 * At pane widths of 480, 720 and 1,200 px, with the pane scrolled to the page's far end, every
 * chip is in the pane and shown, and opens its block's settings inside the pane.
 */
async function everyChip(page: Page, id: string) {
  const count = await blocks(page).count();
  await expect(chips(page)).toHaveCount(count);
  for (const px of [480, 720, 1200]) {
    await paneWidth(page, px);
    for (let i = 0; i < count; i++) {
      const step = `${id} at ${px} px, block ${i + 1}`;
      await scrollTo(page, i);
      const chip = chips(page).nth(i);
      // The chip stays at the pane's start edge, over the page, when the page scrolls away.
      expect(await inside(chip, region(page)), step).toEqual({ x: true, y: true });
      const shown = await chip.evaluate((el) => getComputedStyle(el.closest('.tools')!).opacity);
      expect(shown, step).toBe('1');
      await chip.click();
      await expect(settings(page), step).toBeVisible();
      await expect(settings(page)).toHaveAttribute('aria-label', `Block ${i + 1} properties`);
      // The popover stays inside the pane: it scrolls its own content when the pane is short.
      expect(await inside(layer(page), region(page)), step).toEqual({ x: true, y: true });
      await page.keyboard.press('Escape');
      await expect(settings(page)).toBeHidden();
      await expect(chip).toBeFocused();
    }
  }
  await region(page).evaluate((el) => {
    el.style.boxSizing = '';
    el.style.width = '';
  });
}

test("every preset's every chip is in view and opens its settings at pane widths of 480, 720 and 1,200 px", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await open(page, 1800, 900);
  for (const id of PRESETS) {
    await preset(page, id);
    await everyChip(page, id);
  }
});

test('a layout with a page shows every chip at rest and keeps it in view as the pane scrolls', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, 1800, 900);
  for (const id of PAGED) {
    await selectOption(picker(page), id);
    await expect(region(page)).toHaveClass(/paged/);
    await expect(region(page)).toHaveAttribute('data-state', 'ready');
    await everyChip(page, id);
  }
});

test('Tab past the last control or Shift+Tab before the first closes the settings at the chip', async ({
  page,
}) => {
  await open(page, 1600, 900);
  await preset(page, 'book');
  const chip = chips(page).first();
  await chip.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Block 1 properties' });
  await expect(dialog).toBeVisible();
  // To the last segment, Cut off, then one more Tab: back at the chip, the popover closed.
  await dialog.getByRole('button', { name: 'Cut off', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(dialog).toBeHidden();
  await expect(chip).toBeFocused();
  // Shift+Tab from the first control (Reset) does the same.
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Reset' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog).toBeHidden();
  await expect(chip).toBeFocused();
  // Inside, Tab still moves from control to control.
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('textbox', { name: 'Size', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('slider', { name: 'Line height slider' })).toBeFocused();
});

/** Every block's text box, rounded: what "no text moved" compares. */
const textBoxes = (page: Page) =>
  blocks(page).evaluateAll((bs) =>
    bs.map((b) => {
      const r = b.getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map((n) => Math.round(n));
    }),
  );

for (const id of ['waterfall', 'book']) {
  test(`${id}: the popover opens without moving the text; the field sets the size, the segments the columns`, async ({
    page,
  }) => {
    await open(page, 1600, 900);
    await preset(page, id);
    const before = await textBoxes(page);
    const chip = chips(page).nth(1);
    await chip.click();
    const dialog = page.getByRole('dialog', { name: 'Block 2 properties' });
    await expect(dialog).toBeVisible();
    await expect(chip).toHaveAttribute('aria-expanded', 'true');
    // Board 19: a title with the block's number, Reset, three groups.
    await expect(dialog.getByRole('button', { name: 'Reset' })).toBeVisible();
    await expect(dialog.getByRole('heading')).toHaveText([
      'Size and spacing',
      'Paragraph',
      'Layout',
    ]);
    expect(await textBoxes(page)).toEqual(before);

    const size = dialog.getByRole('textbox', { name: 'Size', exact: true });
    await expect(size).toBeFocused();
    await size.fill('20');
    await size.press('Enter');
    await expect(blocks(page).nth(1)).toHaveAttribute('data-size', '20');
    await expect(chip).toHaveText('20 pt');
    await expect(size).toHaveValue('20');

    const columns = dialog.getByRole('group', { name: 'Columns', exact: true });
    await columns.getByRole('button', { name: '2', exact: true }).click();
    await expect(blocks(page).nth(1)).toHaveCSS('column-count', '2');
    await expect(columns.getByRole('button', { name: '2', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    // Reset: the block as the layout was last saved.
    await dialog.getByRole('button', { name: 'Reset' }).click();
    await expect(blocks(page).nth(1)).toHaveAttribute('data-columns', '1');
    await expect(chip).not.toHaveText('20 pt');
  });
}

test('the chip shows the size live while the block is dragged; no second badge at its end', async ({
  page,
}) => {
  await open(page, 1600, 900);
  await preset(page, 'quote');
  const block = blocks(page).first();
  const chip = chips(page).first();
  await expect(chip).toHaveText('36 pt');
  await expect(region(page).getByTestId('size-badge')).toHaveCount(0);
  const box = (await block.boundingBox())!;
  const x = box.x + 60;
  const y = box.y + 10;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 20, y, { steps: 4 });
  await page.mouse.move(x + 40, y, { steps: 4 });
  await expect(chip).toHaveText('56 pt');
  await page.mouse.up();
  await expect(chip).toHaveText('56 pt');
  await expect(block).toHaveAttribute('data-size', '56');
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the open block settings pass the WCAG checks (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, 1600, 900);
    await chips(page).first().click();
    await expect(settings(page)).toBeVisible();
    const result = await new AxeBuilder({ page })
      .include('[data-testid="block-properties"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(
      result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')}`)),
    ).toEqual([]);
  });
}
