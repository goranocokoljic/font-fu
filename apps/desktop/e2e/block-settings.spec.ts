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

/** The pane at `px` wide: the layout region is given that width, as a narrower split would. */
async function paneWidth(page: Page, px: number) {
  await region(page).evaluate((el, w) => {
    el.style.flex = 'none';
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

test("every preset's every chip is in view and opens its settings at pane widths of 480, 720 and 1,200 px", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await open(page, 1800, 900);
  for (const id of PRESETS) {
    await preset(page, id);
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
        await chip.click();
        await expect(settings(page), step).toBeVisible();
        await expect(settings(page)).toHaveAttribute('aria-label', `Block ${i + 1} properties`);
        // The popover stays inside the pane, sideways at least (a short pane scrolls it).
        expect((await inside(settings(page), region(page))).x, step).toBe(true);
        await page.keyboard.press('Escape');
        await expect(settings(page)).toBeHidden();
        await expect(chip).toBeFocused();
      }
    }
    await region(page).evaluate((el) => {
      el.style.flex = '';
      el.style.width = '';
    });
  }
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
