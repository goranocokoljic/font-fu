import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

// Dragging families onto collections, tags and the Studio (E44.2, board `4-drag.png`); what
// follows the pointer is the drag tag (E63.2, board 22), from every view. The
// wall's sidebar has Editorial (31 fonts), the smart Variable, and the tags display, body,
// serbian and pitch.
const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

async function openWall(page: Page): Promise<Locator> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  await page.goto('/?mockLibrary=wall#/');
  await expect(page.getByRole('tree', { name: 'Font list' })).toBeVisible();
  await page
    .getByRole('group', { name: 'View mode' })
    .getByRole('button', { name: 'Grid' })
    .click();
  const wall = page.getByRole('listbox', { name: 'Font grid' });
  await expect(wall).toBeVisible();
  return wall;
}

const cards = (wall: Locator) => wall.getByRole('option');
const collections = (page: Page) => page.getByRole('region', { name: 'Collections' });
const collection = (page: Page, name: string) =>
  collections(page).getByRole('listitem', { name, exact: true });
const countOf = (row: Locator) => row.getByTestId('collection-count');
const tag = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Tags' }).locator(`li[data-tag="${name}"]`);
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Selection' });
const dragTag = (page: Page) => page.getByTestId('drag-tag');

/**
 * Checks the tag while the pointer is at `p`: at most 260 px wide, the pointer's tip outside
 * it, beside the tip (16 px to the side, 12 px below, or the other side at an edge).
 */
async function tagBeside(page: Page, p: { x: number; y: number }): Promise<void> {
  await expect(dragTag(page)).toBeVisible();
  await expect
    .poll(async () => {
      const b = (await dragTag(page).boundingBox())!;
      const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
      // The events carry whole pixels; the mouse may be between two.
      const near = (d: number, want: number) => Math.abs(d - want) <= 1;
      const side = near(b.x - p.x, 16) || near(p.x - (b.x + b.width), 16);
      const drop = near(b.y - p.y, 12) || near(p.y - (b.y + b.height), 12);
      return { narrow: b.width <= 260, inside, side, drop };
    })
    .toEqual({ narrow: true, inside: false, side: true, drop: true });
}

/** The centre of `el` in the window. */
async function centre(el: Locator): Promise<{ x: number; y: number }> {
  const box = (await el.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Takes `from` with the pointer and moves it over `to`, without letting go. */
async function dragOver(page: Page, from: Locator, to: Locator): Promise<void> {
  const a = await centre(from);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 20, a.y + 20, { steps: 4 });
  const b = await centre(to);
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.move(b.x + 1, b.y, { steps: 2 });
}

/** Selects the first `n` cards of the wall. */
async function selectFirst(wall: Locator, n: number): Promise<void> {
  await cards(wall).nth(0).click();
  if (n > 1)
    await cards(wall)
      .nth(n - 1)
      .click({ modifiers: ['Shift'] });
}

test.describe('dragging fonts to a target', () => {
  test('the tag grows and follows, the origin fades, Editorial shows 31 → n and takes the drop', async ({
    page,
  }) => {
    const wall = await openWall(page);
    await selectFirst(wall, 3);
    const editorial = collection(page, 'Editorial');
    await expect(countOf(editorial)).toHaveText('31');

    const from = cards(wall).nth(0);
    const start = await centre(from);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x + 40, start.y + 30, { steps: 4 });

    // The tag: 'Aa' in the first card's face and its name, two edges behind it, the count
    // on its corner, "+ 2 more" after the name; level and at full size once it has grown.
    await tagBeside(page, { x: start.x + 40, y: start.y + 30 });
    await expect(dragTag(page)).toHaveAttribute('data-count', '3');
    await expect(page.getByTestId('drag-tag-count')).toHaveText('3');
    await expect(page.getByTestId('drag-tag-edge')).toHaveCount(2);
    await expect(page.getByTestId('drag-tag-more')).toHaveText('+ 2 more');
    const name = (await from.getAttribute('aria-label'))!;
    expect(name.startsWith((await page.getByTestId('drag-tag-name').textContent())!)).toBe(true);
    await expect
      .poll(() =>
        page.getByTestId('drag-tag-sample').evaluate((el) => getComputedStyle(el).fontFamily),
      )
      .toMatch(/^"?fm-face-\d+"?/);
    const grow = page.getByTestId('drag-tag-grow');
    await expect.poll(() => grow.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
    await expect.poll(() => grow.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    // No copy of the card: the tag is 32 px high plus its stack.
    expect((await dragTag(page).boundingBox())!.height).toBeLessThanOrEqual(40);
    // It follows the pointer: its box moves with it.
    const before = (await dragTag(page).boundingBox())!;
    await page.mouse.move(start.x + 140, start.y + 90, { steps: 4 });
    await expect
      .poll(async () => Math.round((await dragTag(page).boundingBox())!.x - before.x))
      .toBe(100);
    // The three dragged cards stay in place at 35 %; the others do not fade.
    for (const i of [0, 1, 2]) await expect(cards(wall).nth(i)).toHaveCSS('opacity', '0.35');
    await expect(cards(wall).nth(3)).toHaveCSS('opacity', '1');

    // Over Editorial: the accent ring and "31 → n".
    const target = await centre(editorial);
    await page.mouse.move(target.x, target.y, { steps: 6 });
    await page.mouse.move(target.x + 1, target.y, { steps: 2 });
    await expect(editorial).toHaveClass(/drop-inside/);
    await expect(editorial).toHaveCSS('outline-style', 'solid');
    await expect(countOf(editorial)).toHaveText(/^31 → \d+$/);
    const after = (await countOf(editorial).textContent())!.split(' → ')[1]!;
    expect(Number(after)).toBeGreaterThan(31);

    // The drop: the tag flies into the row, the drag ends, the count becomes n.
    await page.mouse.up();
    await expect(dragTag(page)).toHaveCount(0);
    await expect(page.getByTestId('drag-tag-flight')).toHaveCount(0);
    await expect(countOf(editorial)).toHaveText(after);
    await expect(editorial).not.toHaveClass(/drop-inside/);
    await expect(cards(wall).nth(0)).toHaveCSS('opacity', '1');
  });

  test('the drop flies the tag into the row', async ({ page }) => {
    const wall = await openWall(page);
    await selectFirst(wall, 1);
    const editorial = collection(page, 'Editorial');
    await dragOver(page, cards(wall).nth(0), editorial);
    await expect(countOf(editorial)).toHaveText(/→/);
    await page.mouse.up();
    // The flight is on screen for the move duration, then lands.
    const flight = page.getByTestId('drag-tag-flight');
    await expect(flight).toBeAttached();
    await expect(flight).toHaveCount(0);
  });

  test('under reduced motion the tag is simply there and the drop is a cut', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const wall = await openWall(page);
    await selectFirst(wall, 1);
    const editorial = collection(page, 'Editorial');
    await dragOver(page, cards(wall).nth(0), editorial);
    const grow = page.getByTestId('drag-tag-grow');
    await expect(grow).toHaveCSS('transform', 'none');
    await expect(grow).toHaveCSS('opacity', '1');
    await expect(grow).toHaveCSS('transition-duration', '0s');
    const flights: number[] = [];
    await page.exposeFunction('sawFlight', () => flights.push(1));
    await page.evaluate(() =>
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="drag-tag-flight"]'))
          (window as unknown as { sawFlight: () => void }).sawFlight();
      }).observe(document.body, { childList: true, subtree: true }),
    );
    await page.mouse.up();
    await expect(countOf(editorial)).not.toHaveText(/→|^31$/);
    expect(flights).toHaveLength(0);
  });

  test('a tag shows its count now and after, and the drop tags the fonts', async ({ page }) => {
    const wall = await openWall(page);
    await selectFirst(wall, 2);
    const display = tag(page, 'display');
    const at = (await display.boundingBox())!;
    await dragOver(page, cards(wall).nth(1), display);
    await expect(display).toHaveClass(/drop/);
    const count = display.getByTestId('tag-drop-count');
    await expect(count).toHaveText(/^1 → \d+$/);
    // The count floats above the chip: the chip under the pointer keeps its place and size, so
    // it cannot wrap to the next line and lose the drop (it did on Linux's wider fonts).
    expect(await display.boundingBox()).toEqual(at);
    const c = (await count.boundingBox())!;
    expect(c.y + c.height).toBeLessThanOrEqual(at.y);
    const after = (await count.textContent())!.split(' → ')[1]!;
    await page.mouse.up();
    await expect(page.getByTestId('toast')).toContainText('display');
    await expect(display.getByLabel(`${after} fonts`, { exact: true })).toBeAttached();
    await expect(count).toHaveCount(0);
  });

  test('the Studio button takes a drop and opens the Studio with the dropped fonts', async ({
    page,
  }) => {
    const wall = await openWall(page);
    // The face the Studio gets for card 3 alone: select it and use the bar's Studio button.
    await cards(wall).nth(2).click();
    await bar(page).getByTestId('bar-studio').click();
    await expect(page).toHaveURL(/#\/studio\?face=\d+$/);
    const alone = new URL(page.url()).hash;
    await page.goBack();
    await expect(wall).toBeVisible();

    // Cards 1 and 2 are selected; card 3, not in the selection, is dragged onto Studio. The
    // drop opens the Studio with card 3's face only, not with the selection's two faces.
    await cards(wall).nth(0).click();
    await cards(wall)
      .nth(1)
      .click({ modifiers: ['Shift'] });
    await expect(cards(wall).nth(2)).toHaveAttribute('aria-selected', 'false');
    const studio = bar(page).getByTestId('bar-studio');
    await dragOver(page, cards(wall).nth(2), studio);
    await expect(studio).toHaveClass(/drop/);
    await expect(studio).toHaveCSS('outline-style', 'solid');
    await page.mouse.up();
    await expect.poll(() => new URL(page.url()).hash).toBe(alone);

    // Dragging a selected card carries the whole selection: face and headline.
    await page.goBack();
    await expect(wall).toBeVisible();
    await cards(wall).nth(0).click();
    await cards(wall)
      .nth(1)
      .click({ modifiers: ['Shift'] });
    await dragOver(page, cards(wall).nth(0), bar(page).getByTestId('bar-studio'));
    await page.mouse.up();
    await expect(page).toHaveURL(/#\/studio\?face=\d+&headline=\d+$/);
  });

  test('a smart collection takes no drop and says why', async ({ page }) => {
    const wall = await openWall(page);
    await selectFirst(wall, 1);
    const variable = collection(page, 'Variable');
    const was = (await countOf(variable).textContent())!;
    await dragOver(page, cards(wall).nth(0), variable);
    const why = variable.getByRole('tooltip');
    await expect(why).toHaveText(
      'A smart collection fills itself from its rules, so fonts cannot be dropped on it.',
    );
    await expect(variable).not.toHaveClass(/drop-inside/);
    await expect(countOf(variable)).toHaveText(was);
    await page.mouse.up();
    await expect(why).toHaveCount(0);
    await expect(countOf(variable)).toHaveText(was);
    await expect(page.getByTestId('toast')).toHaveCount(0);
  });

  test('Esc cancels a drag: the tag goes, the cards come back, nothing is dropped', async ({
    page,
  }) => {
    const wall = await openWall(page);
    await selectFirst(wall, 2);
    const editorial = collection(page, 'Editorial');
    await dragOver(page, cards(wall).nth(0), editorial);
    await expect(countOf(editorial)).toHaveText(/^31 → /);
    await page.keyboard.press('Escape');
    await expect(dragTag(page)).toHaveCount(0);
    await expect(cards(wall).nth(0)).toHaveCSS('opacity', '1');
    await expect(countOf(editorial)).toHaveText('31');
    await page.mouse.up();
    await expect(countOf(editorial)).toHaveText('31');
    await expect(page.getByTestId('drag-tag-flight')).toHaveCount(0);
    // Esc ended the drag, not the selection.
    await expect(bar(page)).toBeVisible();
  });
});

test.describe('the same tag from every view (E63.2)', () => {
  const VIEWS: { mode: string; rows: (page: Page) => Locator }[] = [
    {
      mode: 'Grid',
      rows: (p) => p.getByRole('listbox', { name: 'Font grid' }).getByRole('option'),
    },
    { mode: 'List', rows: (p) => p.getByRole('tree', { name: 'Font list' }).getByRole('treeitem') },
    {
      mode: 'Table',
      rows: (p) =>
        p.getByRole('treegrid', { name: 'Font table' }).locator('[role="row"][data-key]'),
    },
    {
      mode: 'Waterfall',
      rows: (p) => p.getByRole('tree', { name: 'Font waterfall' }).getByRole('treeitem'),
    },
    {
      mode: 'Layout',
      rows: (p) => p.getByRole('tree', { name: 'Font list' }).getByRole('treeitem'),
    },
  ];
  for (const { mode, rows } of VIEWS)
    test(`${mode}: the tag beside the pointer, the row faded in place`, async ({ page }) => {
      await openWall(page);
      await page
        .getByRole('group', { name: 'View mode' })
        .getByRole('button', { name: mode, exact: true })
        .click();
      const row = rows(page).nth(1);
      await expect(row).toBeVisible();
      const at = (await row.boundingBox())!;
      const a = { x: at.x + Math.min(120, at.width / 2), y: at.y + Math.min(20, at.height / 2) };
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(a.x + 30, a.y + 20, { steps: 4 });
      await tagBeside(page, { x: a.x + 30, y: a.y + 20 });
      await expect(dragTag(page)).toHaveAttribute('data-count', '1');
      await expect(page.getByTestId('drag-tag-edge')).toHaveCount(0);
      await expect(page.getByTestId('drag-tag-sample')).toHaveText('Aa');
      // The row stays where it was, faded to 35 %.
      await expect(row).toHaveCSS('opacity', '0.35');
      expect((await row.boundingBox())!.y).toBe(at.y);
      // Near the window's right edge the tag stands on the pointer's left.
      const vw = page.viewportSize()!.width;
      await page.mouse.move(vw - 20, a.y + 20, { steps: 6 });
      await tagBeside(page, { x: vw - 20, y: a.y + 20 });
      await expect(dragTag(page)).toHaveAttribute('data-side', 'start');
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await expect(dragTag(page)).toHaveCount(0);
      await expect(row).toHaveCSS('opacity', '1');
    });

  test('near the bottom edge the tag stands above the pointer', async ({ page }) => {
    const wall = await openWall(page);
    const from = await centre(cards(wall).nth(0));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 30, from.y + 20, { steps: 4 });
    const vh = page.viewportSize()!.height;
    await page.mouse.move(from.x + 30, vh - 10, { steps: 8 });
    await tagBeside(page, { x: from.x + 30, y: vh - 10 });
    const b = (await dragTag(page).boundingBox())!;
    expect(b.y + b.height).toBeLessThanOrEqual(vh - 10);
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });
});

test.describe('a drag costs the wall nothing (E63.2)', () => {
  test('the tag moves by transform, the wall is not touched and frames hold while the pointer moves', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route('**/fmfont/*', (route) =>
      route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
    );
    await page.goto('/?mockLibrary=wall&mockFaces=940#/');
    await page
      .getByRole('group', { name: 'View mode' })
      .getByRole('button', { name: 'Grid' })
      .click();
    const wall = page.getByRole('listbox', { name: 'Font grid' });
    await expect(cards(wall).first()).toBeVisible();
    // The wall at rest first (as in wall.spec.ts): nothing animates and every card in the
    // window has its thumbnail, so what changes from here on is the drag's doing.
    await expect
      .poll(
        () =>
          wall.evaluate(
            (el) =>
              el.getAnimations({ subtree: true }).length +
              el.querySelectorAll('[data-testid="thumbnail"]:not([data-state="ready"])').length,
          ),
        { timeout: 10_000 },
      )
      .toBe(0);
    const a = await centre(cards(wall).nth(0));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 30, a.y + 20, { steps: 4 });
    await expect(dragTag(page)).toBeVisible();
    await expect(page.getByTestId('drag-tag-grow')).toHaveCSS('opacity', '1');
    // From here on, only the pointer moves: watch the wall's DOM and the tag's style, and
    // stamp every animation frame.
    await page.evaluate(() => {
      const w = window as unknown as {
        fmWallChanges: number;
        fmTagStyles: string[];
        fmStamps: number[];
        fmStop: boolean;
      };
      w.fmWallChanges = 0;
      w.fmTagStyles = [];
      w.fmStamps = [];
      w.fmStop = false;
      const grid = document.querySelector('[role="listbox"][aria-label="Font grid"]')!;
      new MutationObserver((m) => (w.fmWallChanges += m.length)).observe(grid, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      const tag = document.querySelector('[data-testid="drag-tag"]')!;
      new MutationObserver(() => w.fmTagStyles.push(tag.getAttribute('style') ?? '')).observe(tag, {
        attributes: true,
        attributeFilter: ['style', 'class'],
      });
      const tick = (now: number) => {
        w.fmStamps.push(now);
        if (!w.fmStop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    // A sweep over the wall, away from the sidebar and its targets, for at least a second.
    const sweepStart = Date.now();
    for (let i = 0; Date.now() - sweepStart < 1500 || i < 120; i++) {
      const t = (i % 120) / 119;
      await page.mouse.move(a.x + 60 + 600 * t, a.y + 40 + 300 * Math.sin(t * Math.PI), {
        steps: 2,
      });
    }
    const seen = await page.evaluate(() => {
      const w = window as unknown as {
        fmWallChanges: number;
        fmTagStyles: string[];
        fmStamps: number[];
        fmStop: boolean;
      };
      w.fmStop = true;
      const gaps = w.fmStamps
        .slice(1)
        .map((t, i) => t - w.fmStamps[i]!)
        .sort((x, y) => x - y);
      return {
        wallChanges: w.fmWallChanges,
        styles: w.fmTagStyles,
        frames: gaps.length,
        span: w.fmStamps[w.fmStamps.length - 1]! - w.fmStamps[0]!,
        fps: 1000 / gaps[Math.floor(gaps.length / 2)]!,
      };
    });
    console.log(
      `drag over the wall: ${seen.fps.toFixed(1)} fps median over ${seen.frames} frames in ${seen.span.toFixed(0)} ms`,
    );
    // Nothing in the wall changed while the pointer moved: no row was rendered or laid out anew.
    expect(seen.wallChanges).toBe(0);
    // The tag moved, and only by its transform.
    expect(seen.styles.length).toBeGreaterThan(10);
    for (const style of seen.styles) expect(style).toMatch(/^transform: translate3d\([^)]*\);?$/);
    // The frame budget (the wall's 60 fps): the median frame during the sweep. The macOS CI VM
    // renders at half rate (see wall.spec.ts); this spec runs on Linux in CI.
    const budget = process.env.CI && process.platform === 'darwin' ? 28 : 55;
    expect(seen.frames).toBeGreaterThanOrEqual(30);
    expect(seen.fps).toBeGreaterThanOrEqual(budget);
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });
});

test.describe('the keyboard reaches every drop', () => {
  test('the selection bar adds to a collection and tags with the keys alone', async ({ page }) => {
    const wall = await openWall(page);
    await selectFirst(wall, 1);
    const editorial = collection(page, 'Editorial');
    const menu = bar(page).getByRole('combobox', { name: 'Add to collection' });
    await menu.focus();
    await page.keyboard.press('Enter');
    const option = page.getByRole('option', { name: 'Editorial' });
    await expect(option).toBeVisible();
    // The smart collections are not offered: they take no fonts.
    await expect(page.getByRole('option', { name: 'Variable' })).toHaveCount(0);
    await option.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('toast')).toContainText('Added to Editorial');
    await expect(countOf(editorial)).not.toHaveText('31');

    await bar(page).getByTestId('bar-tag').focus();
    await page.keyboard.press('Enter');
    const panel = page.getByRole('dialog', { name: /^Tags of / });
    await expect(panel).toBeVisible();
    await panel.getByRole('combobox', { name: 'Filter tags or name a new one' }).fill('pitch');
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('toast')).toContainText('Added 1 tag on 1 font');
    await expect(tag(page, 'pitch').getByLabel('2 fonts', { exact: true })).toBeAttached();
  });
});
