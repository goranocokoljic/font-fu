import { expect, test, type Page, type Request } from '@playwright/test';

// The browser demo (E64.5), as the website serves it: the demo build under /demo/, in
// Chromium, WebKit and Firefox (playwright.demo.config.ts). A smoke run: the demo library
// shows, its fonts come from the build, nothing goes to another host, what a browser
// cannot do says so, the address opens a deep link and nothing stays in the browser.

/** Opens the demo at `path` (relative to /demo/) and records every request it makes. */
async function openDemo(page: Page, path = './'): Promise<Request[]> {
  const requests: Request[] = [];
  page.on('request', (r) => requests.push(r));
  await page.goto(path);
  // The list, or the grid a link opens.
  await expect(
    page
      .getByRole('tree', { name: 'Font list' })
      .or(page.getByRole('listbox', { name: 'Font grid' })),
  ).toBeVisible();
  return requests;
}

const field = (page: Page) =>
  page
    .getByRole('group', { name: 'Preview settings' })
    .getByRole('textbox', { name: 'Type to preview' });

test('starts on the demo library from /demo/ and asks no other host for anything', async ({
  page,
  baseURL,
}) => {
  const requests = await openDemo(page);
  const list = page.getByRole('tree', { name: 'Font list' });
  await expect(list).toContainText('Ubuntu');
  await expect(list).toContainText('Crimson Pro');
  await page.waitForLoadState('networkidle');
  const origin = new URL(baseURL!).origin;
  const elsewhere = requests
    .map((r) => r.url())
    .filter(
      (u) => !u.startsWith('data:') && !u.startsWith('blob:') && new URL(u).origin !== origin,
    );
  expect(elsewhere).toEqual([]);
  // Everything came from under /demo/: the build has no absolute path.
  expect(
    requests.map((r) => new URL(r.url()).pathname).filter((p) => !p.startsWith('/demo/')),
  ).toEqual([]);
});

test('grid cards are drawn in each face’s own font, loaded from the build', async ({ page }) => {
  const fonts: { url: string; status: number }[] = [];
  page.on('response', (r) => {
    if (r.url().includes('/fmfont/')) fonts.push({ url: r.url(), status: r.status() });
  });
  await openDemo(page, './?mode=grid');
  const grid = page.getByRole('listbox', { name: 'Font grid' });
  await expect(grid).toBeVisible();
  await expect(grid.getByRole('option').first()).toBeVisible();
  // The thumbnails load the faces' files under a name of their own (api/mock.ts).
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          [...document.fonts].filter(
            (f) => f.family.replace(/"/g, '').startsWith('fm-mock-thumb-') && f.status === 'loaded',
          ).length,
      ),
    )
    .toBeGreaterThanOrEqual(6);
  expect(fonts.length).toBeGreaterThan(0);
  expect(fonts.filter((f) => f.status !== 200)).toEqual([]);
});

test('the address opens Match by letters with ROag typed, and hides nothing', async ({ page }) => {
  await openDemo(page, './?mode=grid&letters=ROag');
  await expect(page.getByRole('listbox', { name: 'Font grid' })).toBeVisible();
  const letters = page
    .getByRole('group', { name: 'Preview settings' })
    .getByRole('group', { name: 'Preset' })
    .getByRole('button', { name: 'Letters' });
  await expect(letters).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: 'Letters' })).toContainText('R');
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await expect(page.locator('header.toolbar')).toBeVisible();
});

test('the language filter finds the Cyrillic families, and the Serbian pangram is drawn', async ({
  page,
}) => {
  await openDemo(page, './?pangram=sr-Cyrl');
  await expect(field(page)).toHaveValue(/Љубазни фењерџија/);
  await page
    .locator('header.toolbar')
    .getByRole('region', { name: 'Filters' })
    .getByRole('button', { name: /^Filters/ })
    .click();
  const drawer = page.getByRole('dialog', { name: 'Filter options' });
  await drawer.getByRole('button', { name: 'Serbian (Cyrillic)' }).click();
  await drawer.getByRole('button', { name: 'Close' }).click();
  // The eleven families whose files map the Serbian Cyrillic letters (mockDemo.ts).
  const list = page.getByRole('tree', { name: 'Font list' });
  await expect(page.getByTestId('count-line')).toContainText('11');
  await expect(list).toContainText('Ubuntu');
  await expect(list).not.toContainText('Crimson Pro');
});

test('what a browser cannot do says so in one line', async ({ page }) => {
  await openDemo(page);
  // Online catalogs install fonts: no catalog group in the sidebar. The sidebar
  // itself is there (Collections), so the missing group is not a missing page.
  await expect(page.getByRole('region', { name: 'Collections', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Catalogs', exact: true })).toHaveCount(0);
  for (const section of ['catalogs', 'localApi', 'mcp', 'adobe']) {
    await page.goto(`./#/settings?section=${section}`);
    await expect(page.getByTestId('demo-unavailable')).toContainText(
      'The browser demo cannot do this.',
    );
  }
  await page.goto('./#/settings?section=activation');
  await expect(page.getByRole('switch', { name: 'Start at login' })).toBeDisabled();
  await page.goto('./#/settings?section=about');
  await expect(page.getByTestId('demo-unavailable')).toContainText('Download Font Fu');
  await expect(page.getByRole('button', { name: 'Check for updates' })).toHaveCount(0);
  // No first-run setup on the way in.
  await expect(page.getByRole('dialog', { name: 'First-run setup' })).toHaveCount(0);
});

test('settings and view preferences stay in memory, not in the browser', async ({
  page,
  context,
}) => {
  await openDemo(page, './?mode=grid&letters=Rag');
  await page.goto('./#/settings?section=activation');
  await page
    .getByRole('switch', { name: 'Keep running in the tray when the window is closed' })
    .click();
  const { origins } = await context.storageState();
  expect(origins.flatMap((o) => o.localStorage)).toEqual([]);
  // A visit without the link starts as the demo always does: the list, no letters.
  await page.goto('./');
  await page.reload();
  await expect(page.getByRole('tree', { name: 'Font list' })).toBeVisible();
  await expect(page.getByRole('listbox', { name: 'Font grid' })).toHaveCount(0);
});

// The demo's screens for the story's PR (go-harness): skipped unless FM_SCREENS_DIR is set.
test('the demo screens at 1280×800 and 1000×700 @screens', async ({ page }, info) => {
  const dir = process.env.FM_SCREENS_DIR;
  test.skip(!dir || info.project.name !== 'chromium', 'FM_SCREENS_DIR is not set');
  const shots = [
    ['list', './'],
    ['grid-letters', './?mode=grid&letters=ROag'],
    ['pangram-sr', './?pangram=sr-Cyrl'],
    ['settings-mcp', './#/settings?section=mcp'],
    ['settings-about', './#/settings?section=about'],
  ] as const;
  for (const [width, height] of [
    [1280, 800],
    [1000, 700],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const [name, path] of shots) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await page.screenshot({ path: `${dir}/demo-${name}-${width}x${height}.png` });
    }
  }
});
