import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { faceHash, hero } from './family-page';

// E60.4 (board 17): the Size control at the end of the hero's title line. The hero is drawn
// at the size set, in true pixels at every interface size (`fm-true-size`, E58.7): measured
// as the computed font size times the element's effective zoom (`currentCSSZoom`).
const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

type Size = 'default' | 'extraLarge';

async function pageAt(
  browser: Browser,
  size: Size,
  viewport = { width: 1280, height: 800 },
): Promise<Page> {
  const page = await browser.newPage({ viewport });
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  await page.addInitScript(
    (s) => sessionStorage.setItem('fm.mock.settings.v1', JSON.stringify({ interfaceSize: s })),
    size,
  );
  await page.goto(`/${faceHash(1)}`);
  await expect(hero(page)).toBeVisible();
  return page;
}

const control = (page: Page) => page.getByTestId('family-hero-size');
const slider = (page: Page) => control(page).getByRole('slider', { name: 'Size of Specimen' });
const field = (page: Page) =>
  control(page).getByRole('textbox', { name: 'Size of Specimen in pixels' });
const reset = (page: Page) => control(page).getByRole('button', { name: /Reset the size/ });

/** The text size this element is drawn at, in screen pixels. */
const drawnPx = (el: Locator) =>
  el.evaluate((node) => {
    const zoom = (node as Element & { currentCSSZoom?: number }).currentCSSZoom ?? 1;
    return parseFloat(getComputedStyle(node).fontSize) * zoom;
  });

for (const size of ['default', 'extraLarge'] as const) {
  const label = size === 'default' ? 'the default interface size' : '150 per cent';

  test(`at ${label}: the field and the slider set the hero's size in true pixels`, async ({
    browser,
  }) => {
    const page = await pageAt(browser, size);
    await expect(slider(page)).toHaveValue('132');
    await expect(field(page)).toHaveValue('132');
    expect(await drawnPx(hero(page))).toBeCloseTo(132, 1);

    // The field saves on commit (Enter), and the slider follows.
    await field(page).fill('200');
    await field(page).press('Enter');
    await expect(slider(page)).toHaveValue('200');
    await expect.poll(() => drawnPx(hero(page))).toBeCloseTo(200, 1);

    // The slider sets it as it moves, and the field follows.
    await slider(page).fill('96');
    await expect(field(page)).toHaveValue('96');
    await expect.poll(() => drawnPx(hero(page))).toBeCloseTo(96, 1);

    // Out of range, the field keeps the size inside 48 to 240 px.
    await field(page).fill('999');
    await field(page).press('Enter');
    await expect(field(page)).toHaveValue('240');
    await expect(slider(page)).toHaveValue('240');
    await page.close();
  });
}

test('Ctrl+wheel over the specimen changes the size by steps; reset shows off the default', async ({
  browser,
}) => {
  const page = await pageAt(browser, 'default');
  await expect(reset(page)).toHaveCount(0);
  const box = (await hero(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect(field(page)).toHaveValue('136');
  await expect(hero(page)).toHaveCSS('font-size', '136px');
  // A plain wheel scrolls and leaves the size alone.
  await page.mouse.wheel(0, 100);
  await expect(field(page)).toHaveValue('136');

  await expect(reset(page)).toBeVisible();
  await reset(page).click();
  await expect(field(page)).toHaveValue('132');
  await expect(hero(page)).toHaveCSS('font-size', '132px');
  await expect(reset(page)).toHaveCount(0);
  await page.close();
});

test('a WebKit pinch (gesture events, as WKWebView sends them) scales the size from its start', async ({
  browser,
}) => {
  const page = await pageAt(browser, 'default');
  const send = (type: string, scale: number) =>
    hero(page).evaluate(
      (el, [t, s]) => {
        const e = Object.assign(new Event(t as string, { cancelable: true }), { scale: s });
        el.dispatchEvent(e);
        return e.defaultPrevented;
      },
      [type, scale] as const,
    );
  // The pinch belongs to the hero: the webview does not zoom the page.
  expect(await send('gesturestart', 1)).toBe(true);
  expect(await send('gesturechange', 1.5)).toBe(true);
  // 132 × 1.5 = 198, on the 4 px steps: 200.
  await expect(field(page)).toHaveValue('200');
  await expect(hero(page)).toHaveCSS('font-size', '200px');
  // Each change scales from where the pinch started, not from the last value.
  await send('gesturechange', 0.5);
  await expect(field(page)).toHaveValue('68');
  await send('gestureend', 0.5);
  // After the end a stray change does nothing.
  await send('gesturechange', 2);
  await expect(field(page)).toHaveValue('68');
  await page.close();
});

test('the size is the same for every family and kept across a reload', async ({ browser }) => {
  const page = await pageAt(browser, 'default');
  await field(page).fill('180');
  await field(page).press('Enter');
  await expect(hero(page)).toHaveCSS('font-size', '180px');
  await page.goto(`/${faceHash(6)}`);
  await expect(hero(page)).toHaveCSS('font-size', '180px');
  await page.reload();
  await expect(hero(page)).toHaveCSS('font-size', '180px');
  await expect(field(page)).toHaveValue('180');
  await page.close();
});

test('with no room on the title line, the control wraps under it and nothing is cut off', async ({
  browser,
}) => {
  const page = await pageAt(browser, 'extraLarge', { width: 1000, height: 700 });
  const line = page.locator('.title-line');
  const lineBox = (await line.boundingBox())!;
  const name = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
  for (const part of [slider(page), field(page), control(page)]) {
    const b = (await part.boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(lineBox.x - 0.5);
    expect(b.x + b.width).toBeLessThanOrEqual(lineBox.x + lineBox.width + 0.5);
  }
  // It sits on a line of its own under the title.
  expect((await control(page).boundingBox())!.y).toBeGreaterThan(name.y + name.height - 1);
  await page.close();
});
