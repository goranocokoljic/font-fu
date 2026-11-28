import { expect, test, type Locator, type Page } from '@playwright/test';
import { SMALL_VIEWPORTS } from './narrow';

// E58.10: the interface size in the head of the first-run setup. It is the setting Settings ›
// Appearance shows (E58.8), applied at once (E58.7); it is not a step. Browser mode zooms the
// root as the webview's zoom would.

const setup = (page: Page) => page.getByRole('main', { name: 'First-run setup' });
const sizes = (page: Page) => setup(page).getByRole('group', { name: 'Interface size' });
const steps = (page: Page) =>
  setup(page).getByRole('navigation', { name: 'Setup steps' }).getByRole('listitem');

/** The text size this element is drawn at, in screen pixels (font size × effective zoom). */
const drawnPx = (el: Locator) =>
  el.evaluate((node) => {
    const zoom = (node as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    return parseFloat(getComputedStyle(node).fontSize) * zoom;
  });

async function firstStart(page: Page): Promise<void> {
  await page.goto('/?mockSetup=first#/');
  await expect(setup(page)).toBeVisible();
  await expect(sizes(page)).toBeVisible();
}

/** Puts the start of the Tab order on the setup's logo, which takes no focus itself. */
async function fromLogo(page: Page): Promise<void> {
  await setup(page).getByRole('img', { name: 'Font Fu' }).click();
}

/** How far the page itself scrolls sideways, in CSS px (0: no horizontal scroll bar). */
const pageOverflow = (page: Page) =>
  page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    return Math.max(root.scrollWidth - root.clientWidth, document.body.scrollWidth - innerWidth);
  });

/** The setup's controls that lie, even partly, outside the window sideways. */
const cutOff = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const setup = document.querySelector('[data-testid="setup"]');
    for (const el of setup?.querySelectorAll('button, [role=switch], [role=radio], select') ?? []) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      if (r.left < 0 || r.right > innerWidth + 0.5)
        out.push((el.getAttribute('aria-label') ?? el.textContent ?? '').trim());
    }
    return out;
  });

test('the size control in the head: three A segments, the size in use pressed', async ({
  page,
}) => {
  await firstStart(page);
  const segs = sizes(page).getByRole('button');
  await expect(segs).toHaveCount(3);
  await expect(segs).toHaveText(['A', 'A', 'A']);
  for (const [i, name] of ['Default', 'Large', 'Extra large'].entries())
    await expect(segs.nth(i)).toHaveAccessibleName(name);
  await expect(segs.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(segs.nth(1)).toHaveAttribute('aria-pressed', 'false');
  // Each A is drawn at its size: larger from left to right.
  const px = await Promise.all([0, 1, 2].map((i) => drawnPx(segs.nth(i).locator('span'))));
  expect(px[1] / px[0]).toBeCloseTo(1.25, 2);
  expect(px[2] / px[0]).toBeCloseTo(1.5, 2);
  // In the head: above the step indicator.
  const head = await sizes(page).boundingBox();
  const indicator = await setup(page)
    .getByRole('navigation', { name: 'Setup steps' })
    .boundingBox();
  expect(head!.y + head!.height).toBeLessThanOrEqual(indicator!.y);
});

test('the first tab stop of the setup is the size control; the focus stays on the choice', async ({
  page,
}) => {
  await firstStart(page);
  // From the logo (it takes no focus; a click there sets where Tab starts): Default is next.
  await fromLogo(page);
  await page.keyboard.press('Tab');
  const segs = sizes(page).getByRole('button');
  await expect(segs.nth(0)).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveCSS('zoom', '1.25');
  await expect(segs.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(segs.nth(1)).toBeFocused();
  // Back to the default, by the keyboard too.
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  await expect(page.locator('html')).toHaveCSS('zoom', '1');
  await expect(segs.nth(0)).toBeFocused();
});

test('Large chosen in the setup grows its text, is no step, and is the choice in Settings › Appearance', async ({
  page,
}) => {
  await firstStart(page);
  const heading = setup(page).getByRole('heading', { name: 'Where are your fonts?' });
  const before = await drawnPx(heading);
  await expect(steps(page)).toHaveText(['Font folders', 'Online catalogs', 'Updates']);

  const large = sizes(page).getByRole('button', { name: 'Large', exact: true });
  await large.click();
  await expect(page.locator('html')).toHaveCSS('zoom', '1.25');
  await expect(large).toHaveAttribute('aria-pressed', 'true');
  await expect(sizes(page).getByRole('button', { name: 'Default' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  expect(await drawnPx(heading)).toBeCloseTo(before * 1.25, 2);
  // Saved through fm-api.
  const saved = await page.evaluate(async () => {
    const mod = await import('/src/api/client.ts');
    return (await mod.useClient().getSettings()).interfaceSize;
  });
  expect(saved).toBe('large');

  // Not a step: the same steps, the same step current, Skip still there.
  await expect(steps(page)).toHaveText(['Font folders', 'Online catalogs', 'Updates']);
  await expect(steps(page).first()).toHaveAttribute('aria-current', 'step');
  await expect(setup(page).getByRole('button', { name: 'Skip for now' })).toBeVisible();

  // The control is on every step, with the choice kept; Back, Continue, Finish work as before.
  await setup(page).getByRole('button', { name: 'Skip for now' }).click();
  await expect(steps(page).nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(large).toHaveAttribute('aria-pressed', 'true');
  await setup(page).getByRole('button', { name: 'Back' }).click();
  await expect(steps(page).first()).toHaveAttribute('aria-current', 'step');
  await setup(page).getByRole('button', { name: 'Add folder…' }).click();
  await setup(page).getByRole('button', { name: 'Continue' }).click();
  await expect(steps(page).nth(1)).toHaveAttribute('aria-current', 'step');
  await setup(page).getByRole('button', { name: 'Continue' }).click();
  await expect(steps(page).nth(2)).toHaveAttribute('aria-current', 'step');
  await expect(large).toHaveAttribute('aria-pressed', 'true');
  await setup(page).getByRole('button', { name: 'Finish' }).click();
  await expect(setup(page)).toHaveCount(0);

  // Settings › Appearance shows Large chosen: one setting, not asked twice.
  await page.evaluate(() => (location.hash = '#/settings?section=appearance'));
  const cards = page.getByRole('radiogroup', { name: 'Interface size' });
  await expect(cards.getByRole('radio', { name: 'Large', exact: true })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.locator('html')).toHaveCSS('zoom', '1.25');

  // Reopened from Settings, the head shows it again, with Large pressed.
  await page.evaluate(() => (location.hash = '#/settings?section=advanced'));
  await page.getByRole('button', { name: 'Run setup again' }).click();
  await expect(setup(page)).toBeVisible();
  await expect(large).toHaveAttribute('aria-pressed', 'true');
  // After the logo, the size comes before the close button.
  await fromLogo(page);
  await page.keyboard.press('Tab');
  await expect(sizes(page).getByRole('button').first()).toBeFocused();
});

for (const viewport of SMALL_VIEWPORTS) {
  test(`at ${viewport.width} × ${viewport.height} every step fits: no sideways scroll, no control cut off`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await firstStart(page);
    const check = async (step: string) => {
      expect(await pageOverflow(page), step).toBeLessThanOrEqual(0);
      expect(await cutOff(page), step).toEqual([]);
      // The asking pane keeps its content: the step heading and the primary action are there.
      await expect(sizes(page)).toBeInViewport();
    };
    await expect(setup(page).getByRole('heading', { name: 'Where are your fonts?' })).toBeVisible();
    // What the answer leads to folds away; the asking pane takes the width.
    await expect(page.getByTestId('setup-library')).toBeHidden();
    await check('folders, empty');
    await setup(page).getByRole('button', { name: 'Add folder…' }).click();
    await expect(setup(page).getByRole('listitem', { name: 'Added 1' })).toBeVisible();
    await check('folders, one added');
    await setup(page).getByRole('button', { name: 'Continue' }).click();
    await expect(
      setup(page).getByRole('heading', { name: 'Use the online catalogs?' }),
    ).toBeVisible();
    await setup(page).getByRole('switch', { name: 'Google Fonts' }).click();
    await expect(setup(page).getByTestId('setup-landing')).toBeVisible();
    await check('catalogs');
    await setup(page).getByRole('button', { name: 'Continue' }).click();
    await expect(
      setup(page).getByRole('heading', { name: 'Keep Font Fu up to date?' }),
    ).toBeVisible();
    await check('updates');
    // The primary action is reachable by scrolling the asking pane.
    const finish = setup(page).getByRole('button', { name: 'Finish' });
    await finish.scrollIntoViewIfNeeded();
    await expect(finish).toBeInViewport({ ratio: 1 });
  });
}
