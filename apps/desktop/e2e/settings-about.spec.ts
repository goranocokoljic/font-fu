// E57.7: Settings › About as on board 15 — the quiet panel with the logotype and the version,
// the state of updates as the title of one row, the levels as cards, the platform notes.
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
});

test('About opens with the logotype, one line and the version from app_info', async ({ page }) => {
  await page.goto('/#/settings?section=about');
  const hero = page.getByTestId('app-info');
  await expect(hero.getByRole('img', { name: 'Font Fu' })).toBeVisible();
  await expect(hero).toContainText(
    'A free, open-source font manager for Windows, macOS and Linux.',
  );
  await expect(hero).toContainText(/API \d+\.\d+ ·/);
  // The logotype stands at the size of the board's wordmark.
  const logo = await hero.getByRole('img', { name: 'Font Fu' }).boundingBox();
  expect(logo?.height).toBe(72);
  // The platform notes sit in a quiet panel under their heading.
  await expect(page.getByRole('heading', { name: 'Platform notes' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Platform notes' }).locator('li')).not.toHaveCount(0);
});

test('the state of updates is the row title, announced as a status, by keyboard alone', async ({
  page,
}) => {
  await page.goto('/#/settings?section=about');
  const updates = page.getByRole('region', { name: 'Updates' });
  const state = updates.getByRole('status');
  await expect(state).toHaveText('Font Fu has not checked for updates yet.');
  const check = updates.getByRole('button', { name: 'Check for updates' });
  // After the tiles under the panel (E62.7): the first stop of Updates.
  await page.getByTestId('about-tile-licenses').focus();
  await page.keyboard.press('Tab');
  await expect(check).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(state).toHaveText('Font Fu is up to date.');
  await expect(updates).toContainText('Font Fu was up to date.');
  // One region, one status: the line under the title is not announced again.
  await expect(updates.getByRole('status')).toHaveCount(1);
  // Next stop: the chosen level card, in one column with its line.
  await page.keyboard.press('Tab');
  const off = updates.getByRole('radio', { name: 'Off' });
  await expect(off).toBeFocused();
  await expect(off).toHaveAccessibleDescription('Font Fu checks only when you ask.');
  await expect(
    updates.getByRole('radio', { name: 'Tell me when there is an update' }),
  ).toHaveAccessibleDescription(
    'Checks at start and once a day. Nothing installs until you confirm.',
  );
});

test('a failed check is said on the status row', async ({ page }) => {
  await page.goto('/?mockUpdate=3#/settings?section=about');
  const updates = page.getByRole('region', { name: 'Updates' });
  await updates.getByRole('button', { name: 'Check for updates' }).click();
  await expect(updates.getByRole('status')).toHaveText('The last check failed.');
  const check = updates.getByRole('button', { name: 'Check for updates' });
  await expect(updates.getByRole('alert')).toContainText('could not reach its release server');
  await expect(check).toBeEnabled();
});

test('a found version shows "Show version x" on the row, and it opens the dialog', async ({
  page,
}) => {
  await page.goto('/?mockUpdate=1#/settings?section=about');
  const updates = page.getByRole('region', { name: 'Updates' });
  await updates.getByRole('button', { name: 'Check for updates' }).click();
  const dialog = page.getByRole('dialog', { name: 'Font Fu 0.1.1 is available' });
  await dialog.getByRole('button', { name: 'Later' }).click();
  await expect(updates.getByRole('status')).toHaveText('Version 0.1.1 is available.');
  await updates.getByRole('button', { name: 'Show version 0.1.1' }).click();
  await expect(dialog).toBeVisible();
});

// E36.2: the privacy line — Font Fu collects no data — and a link that opens PRIVACY.md in the
// browser through open_url. The browser-mode mock opens it in a new tab; the page is stubbed.
test('the privacy line says no data is collected; its link opens the policy', async ({
  page,
  context,
}) => {
  await context.route('https://github.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>PRIVACY.md</title>' }),
  );
  await page.goto('/#/settings?section=about');
  const privacy = page.getByRole('region', { name: 'Privacy' });
  await expect(privacy).toContainText('Font Fu collects no data.');
  const link = privacy.getByRole('link', { name: 'Read the privacy policy' });
  await expect(link).toHaveAttribute(
    'href',
    'https://github.com/goranocokoljic/font-manager/blob/main/PRIVACY.md',
  );
  await link.focus();
  const [policy] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Enter')]);
  expect(new URL(policy.url()).pathname).toBe('/goranocokoljic/font-manager/blob/main/PRIVACY.md');
  await expect(page, 'the app stays where it was').toHaveURL(/#\/settings/);
});

// E62.7: who made Font Fu and under which licence, the six tiles and their addresses (they
// open in the browser on a click only), "Copy details", and the licences dialog.
test('the panel says who made Font Fu and its licence, and copies the details', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/#/settings?section=about');
  const hero = page.getByTestId('app-info');
  await expect(hero).toContainText(/API \d+\.\d+ · .*Linux/);
  await expect(hero.getByTestId('about-author')).toHaveText('Made by Goran Ocokoljic');
  await expect(hero.getByTestId('about-copyright')).toHaveText(
    '© 2026 · Free and open source · MIT or Apache-2.0',
  );
  // The author at the start, the licence at the end, under a hairline.
  const author = await hero.getByTestId('about-author').boundingBox();
  const copyright = await hero.getByTestId('about-copyright').boundingBox();
  expect(author!.x).toBeLessThan(copyright!.x);
  await expect(hero.getByTestId('about-credits')).toHaveCSS('border-top-style', 'solid');
  await hero.getByRole('button', { name: 'Copy details' }).click();
  await expect(hero.getByRole('status')).toHaveText('Copied');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  // The Windows clipboard gives the lines back with CRLF.
  expect(copied.split(/\r?\n/)).toEqual([
    'Font Fu (mock) 0.1.0',
    'Commit: 1a2b3c4',
    'Built: 2026-12-05T12:00:00Z',
    expect.stringMatching(/^API: \d+\.\d+\.\d+$/),
    'System: Linux x86_64',
  ]);
});

test('six tiles in three columns; the links open their address on a click only', async ({
  page,
  context,
}) => {
  const opened: string[] = [];
  await context.route(/^https:\/\/(github\.com|fontfu\.app)\//, (route) => {
    opened.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<title>page</title>' });
  });
  await page.goto('/#/settings?section=about');
  const tiles = page.getByRole('navigation', { name: 'Font Fu on the web' });
  const repo = 'https://github.com/goranocokoljic/font-manager';
  const links = [
    ['Website', 'https://fontfu.app'],
    ['Source code', repo],
    ["What's new", `${repo}/releases/tag/v0.1.0`],
    [
      'Report a problem',
      new RegExp(
        `^${repo}/issues/new\\?template=bug_report\\.yml&os=Linux&app-version=0\\.1\\.0&api-version=\\d+\\.\\d+\\.\\d+$`,
      ),
    ],
    ['Help translate', `${repo}/blob/main/apps/desktop/src/locales/README.md`],
  ] as const;
  for (const [name, href] of links) {
    await expect(tiles.getByRole('link', { name: new RegExp(`^${name}`) })).toHaveAttribute(
      'href',
      href,
    );
  }
  await expect(tiles.getByRole('button', { name: /^Licenses/ })).toBeVisible();
  await expect(tiles.locator('a, button')).toHaveCount(6);
  // Three columns: the first three tiles share a row, the fourth starts the next.
  const boxes = await tiles
    .locator('a, button')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
  expect(new Set(boxes.slice(0, 3)).size).toBe(1);
  expect(boxes[3]).toBeGreaterThan(boxes[0]!);
  expect(opened, 'nothing opens before a click').toEqual([]);
  const [report] = await Promise.all([
    context.waitForEvent('page'),
    tiles.getByRole('link', { name: /^Report a problem/ }).click(),
  ]);
  const url = new URL(report.url());
  expect([...url.searchParams.keys()]).toEqual(['template', 'os', 'app-version', 'api-version']);
  await expect(page, 'the app stays where it was').toHaveURL(/#\/settings/);
});

test('the app never requests the site by itself (E64.8, rule 7)', async ({ page, context }) => {
  const asked: string[] = [];
  await context.route(/^https?:\/\/([^/]+\.)?fontfu\.app(\/|$)/, (route) => {
    asked.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: '<title>site</title>' });
  });
  for (const route of [
    '/#/',
    '/#/studio',
    '/#/problems',
    '/#/settings',
    '/#/settings?section=about',
  ]) {
    await page.goto(route);
    await expect(page.locator('#app')).not.toBeEmpty();
    await page.waitForLoadState('networkidle');
  }
  expect(asked, 'no request to the site without a click').toEqual([]);
  // The Website tile opens the site in the browser on a click.
  const tiles = page.getByRole('navigation', { name: 'Font Fu on the web' });
  const [site] = await Promise.all([
    context.waitForEvent('page'),
    tiles.getByRole('link', { name: /^Website/ }).click(),
  ]);
  await site.waitForLoadState();
  expect(asked).toEqual(['https://fontfu.app/']);
});

test('the licences dialog: own licence, the count, the filter and a library text', async ({
  page,
}) => {
  await page.goto('/#/settings?section=about');
  const tile = page.getByRole('button', { name: /^Licenses/ });
  await tile.click();
  const dialog = page.getByRole('dialog', { name: 'Licenses' });
  await expect(dialog).toBeFocused();
  await expect(dialog.getByTestId('licenses-count')).toHaveText('5 libraries ship with Font Fu.');
  await dialog.getByRole('button', { name: 'Show the Apache-2.0 text' }).click();
  await expect(dialog.getByTestId('own-license-text')).toContainText('Apache License');
  await expect(dialog.getByTestId('license-row')).toHaveCount(5);
  await dialog.getByRole('searchbox', { name: 'Filter by name' }).fill('vu');
  await expect(dialog.getByTestId('license-row')).toHaveCount(1);
  const row = dialog.getByTestId('license-row');
  await expect(row).toContainText('vue');
  await expect(row).toContainText('3.5.44');
  await expect(row).toContainText('MIT');
  await row.click();
  await expect(row).toHaveAttribute('aria-expanded', 'true');
  await expect(dialog.getByTestId('license-text')).toHaveText('vue 3.5.44 is licensed under MIT.');
  await expect(dialog.getByRole('button', { name: 'Project page' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Copy the license' })).toBeEnabled();
  await dialog.getByRole('searchbox', { name: 'Filter by name' }).fill('nothing');
  await expect(dialog).toContainText('No library matches “nothing”.');
  // Focus stays in the dialog: Tab from the last stop comes back to the first.
  const close = dialog.getByRole('button', { name: 'Close' });
  await close.focus();
  await page.keyboard.press('Tab');
  await expect(close).not.toBeFocused();
  expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  // Esc closes it, and the focus goes back to the tile.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(tile).toBeFocused();
  // The text Close button in the foot closes it too.
  await tile.click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();
});
