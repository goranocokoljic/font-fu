import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { optionLabels, showPreviewOptions } from './select';

// E61.1: a catalog family is not in the library, so it has no letter shapes to match. In a
// catalog the sample menus leave Letters out, the palette does not offer "Match by letters…",
// and a catalog saved on Letters starts on the pangram. The library keeps all of it.

const font = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

const PREVIEW_KEY = 'fm.preview.v1';

async function open(page: Page) {
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: font }),
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/?mockCatalog=1');
  await expect(page.getByRole('tree', { name: 'Font list' })).toBeVisible();
}

async function showGoogleFonts(page: Page) {
  await page.getByTestId('catalog-googleFonts').click();
  await expect(page.getByTestId('catalog-list').getByRole('listitem')).toHaveCount(4);
}

const controls = (page: Page) => page.getByRole('group', { name: 'Preview settings' });
const chips = (page: Page) =>
  controls(page).getByRole('group', { name: 'Preset' }).getByRole('button');
const sampleMenu = (page: Page) => page.getByRole('combobox', { name: 'Sample' });
const palette = (page: Page) => page.getByRole('dialog', { name: 'Command palette' });

/** The palette's commands that match `query`, by title. */
async function paletteFinds(page: Page, query: string): Promise<string[]> {
  await page.keyboard.press('ControlOrMeta+k');
  await expect(palette(page)).toBeVisible();
  await page.keyboard.type(query);
  const found = await palette(page).getByRole('option').allTextContents();
  await page.keyboard.press('Escape');
  await expect(palette(page)).toBeHidden();
  return found.map((s) => s.trim());
}

test('a catalog has no Letters in its menus or the palette; the library keeps them', async ({
  page,
}) => {
  await open(page);
  await expect(chips(page)).toHaveText([
    'Word',
    'Pangram',
    'Alphabet',
    'Numerals',
    'Paragraph',
    'Letters',
  ]);
  expect((await paletteFinds(page, 'Match by letters')).join('|')).toContain('Match by letters');

  await showGoogleFonts(page);
  await expect(chips(page)).toHaveText(['Word', 'Pangram', 'Alphabet', 'Numerals', 'Paragraph']);
  await showPreviewOptions(page);
  const samples = await optionLabels(sampleMenu(page));
  expect(samples).toContain('Pangram');
  expect(samples).not.toContain('Letters');
  await page.keyboard.press('Escape');
  expect((await paletteFinds(page, 'Match by letters')).join('|')).not.toContain(
    'Match by letters',
  );

  // The shortcut sheet says the command is for the library.
  await page.locator('body').press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toContainText(
    'Match by letters… (library only, from the command palette)',
  );
});

test('a catalog saved on Letters starts on the pangram, put right once; the library keeps Letters', async ({
  page,
}) => {
  await page.addInitScript((key) => {
    // Only on the first load: the reload below must read what the app saved.
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const letters = { preset: 'letters', sample: 'letters', letters: 'ROag' };
    localStorage.setItem(key, JSON.stringify({ all: letters, catalog: letters }));
  }, PREVIEW_KEY);
  await open(page);
  // The library's own Letters is untouched.
  await expect(controls(page).getByRole('button', { name: 'Letters' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const saved = async () =>
    JSON.parse((await page.evaluate((key) => localStorage.getItem(key), PREVIEW_KEY)) ?? '{}');
  expect((await saved()).catalog).toMatchObject({ preset: 'pangram', sample: 'pangram' });
  expect((await saved()).all).toMatchObject({ preset: 'letters', letters: 'ROag' });

  await showGoogleFonts(page);
  await expect(controls(page).getByRole('button', { name: 'Pangram' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByTestId('letter-row')).toHaveCount(0);
  await expect(page.getByTestId('letter-picker')).toHaveCount(0);
});

// The catalog's preview row and its Sample menu for UI review:
// FM_SCREENS_DIR=<dir> pnpm test:e2e --grep @screens
for (const [width, height] of [
  [1280, 800],
  [1000, 700],
] as const) {
  test(`screens: a catalog's presets and Sample menu at ${width}x${height} @screens`, async ({
    page,
  }) => {
    const dir = process.env.FM_SCREENS_DIR;
    test.skip(!dir, 'FM_SCREENS_DIR is not set');
    await open(page);
    await page.setViewportSize({ width, height });
    await showGoogleFonts(page);
    await page.screenshot({ path: `${dir}/catalog-presets-${width}x${height}.png` });
    await showPreviewOptions(page);
    await sampleMenu(page).click();
    await expect(page.locator('.ui-popover [role="listbox"]')).toBeVisible();
    // Let the menu's rise settle before the picture.
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${dir}/catalog-sample-menu-${width}x${height}.png` });
  });
}
