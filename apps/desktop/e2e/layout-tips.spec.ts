// E60.10: the Layout pane's tips (board 19, state "Tips open"). The button at the end of the
// pane's bar, before Open in Studio, opens a floating panel under itself, "Working on the page",
// one line per gesture. It shows on hover and on focus, stays open after a click until Escape, a
// press outside or the button again, and nothing in the pane moves when it opens or closes. The
// page has no sentence and no info button in its head; each block keeps its description for
// screen readers.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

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
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Layout pane' });
const tips = (page: Page) => bar(page).getByTestId('layout-tips');
const panel = (page: Page) => page.getByRole('region', { name: 'Working on the page' });
/** Where the page and its first block are, in client px: they must not move. */
const geometry = (page: Page) =>
  page.evaluate(() => {
    const top = (sel: string) => {
      const r = document.querySelector(sel)!.getBoundingClientRect();
      return [Math.round(r.top), Math.round(r.left), Math.round(r.height)];
    };
    return [
      top('section.layout [data-testid="layout-page"]'),
      top('section.layout [data-testid="layout-block"]'),
    ];
  });

test.describe('Layout pane tips (E60.10)', () => {
  test('a click opens the panel under the button; the page does not move', async ({ page }) => {
    await open(page);
    const before = await geometry(page);
    // The button sits at the end of the bar, right before Open in Studio.
    const order = await bar(page).evaluate((el) => {
      const buttons = [...el.querySelectorAll('button')].map((b) => b.textContent?.trim());
      return buttons.slice(-2);
    });
    expect(order).toEqual(['Tips', 'Open in Studio']);

    await tips(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(tips(page)).toHaveAttribute('aria-expanded', 'true');
    const lines = panel(page).locator('dt');
    await expect(lines).toHaveText([
      'Drag sideways',
      'Drag up or down',
      /^(Ctrl|⌘) \+ wheel or pinch$/,
      'Arrow keys',
      'Double click',
      'The size chip',
      'The page’s edges',
    ]);
    const b = (await tips(page).boundingBox())!;
    const p = (await panel(page).boundingBox())!;
    expect(p.y).toBeGreaterThanOrEqual(b.y + b.height);
    expect(await geometry(page)).toEqual(before);

    // It stays when the pointer leaves, and the button again closes it.
    await page.mouse.move(5, 5);
    await expect(panel(page)).toBeVisible();
    await tips(page).click();
    await expect(panel(page)).toBeHidden();
    expect(await geometry(page)).toEqual(before);

    // A press outside closes it too.
    await tips(page).click();
    await expect(panel(page)).toBeVisible();
    await page.mouse.click(5, 790);
    await expect(panel(page)).toBeHidden();
    expect(await geometry(page)).toEqual(before);
  });

  test('by keyboard: focus shows it, Enter keeps it, Escape closes it', async ({ page }) => {
    await open(page);
    const before = await geometry(page);
    await page.getByRole('button', { name: 'Open in Studio' }).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(tips(page)).toBeFocused();
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(panel(page)).toBeVisible();
    expect(await geometry(page)).toEqual(before);
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    expect(await geometry(page)).toEqual(before);
  });

  test('hover shows it like a tooltip; leaving hides it', async ({ page }) => {
    await open(page);
    await tips(page).hover();
    await expect(panel(page)).toBeVisible();
    await page.mouse.move(5, 5);
    await expect(panel(page)).toBeHidden();
  });

  test('the page has no sentence and no info button; blocks keep their description', async ({
    page,
  }) => {
    await open(page);
    await expect(region(page).locator('header.head')).toHaveCount(0);
    await expect(region(page).getByRole('button', { name: 'How to edit the page' })).toHaveCount(0);
    const hint = region(page).getByTestId('layout-hint');
    await expect(hint).toHaveClass(/sr-only/);
    const id = await hint.getAttribute('id');
    const block = region(page).getByTestId('layout-block').first();
    await expect(block).toHaveAttribute('aria-describedby', new RegExp(`(^| )${id}( |$)`));
    await expect(block).toHaveAccessibleDescription(/Drag a block sideways/);
  });
});

// Screens for the review (FM_SCREENS_DIR): the pane with the tips open, at both viewports.
for (const [w, h] of [
  [1280, 800],
  [1000, 700],
] as const) {
  test(`tips open at ${w}x${h} @screens`, async ({ page }) => {
    const dir = process.env.FM_SCREENS_DIR;
    test.skip(!dir, 'FM_SCREENS_DIR is not set');
    await open(page, w, h);
    await tips(page).click();
    await expect(panel(page)).toBeVisible();
    // The panel's fade (FmSlide, 120 ms) ends before the shot.
    await expect
      .poll(() => panel(page).evaluate((el) => getComputedStyle(el.parentElement!).opacity))
      .toBe('1');
    await page.screenshot({ path: `${dir}/layout-tips-${w}x${h}.png` });
  });
}
