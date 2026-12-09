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

/** The words of the tag's action part, and whether it is the quiet form. */
const action = (page: Page) => page.getByTestId('drag-tag-action');

/** Remembers, for every `dragover` in the page, whether a drop is possible there. */
async function watchDrops(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.addEventListener('dragover', (e) => {
      (window as unknown as { fmCanDrop: boolean }).fmCanDrop =
        e.defaultPrevented && e.dataTransfer?.dropEffect !== 'none';
    });
  });
}
const canDrop = (page: Page) =>
  page.evaluate(() => (window as unknown as { fmCanDrop: boolean }).fmCanDrop);

test.describe('what the tag says over a target (E63.3)', () => {
  test('a collection: "Add to", then "Already in" where nothing is added', async ({ page }) => {
    const wall = await openWall(page);
    await watchDrops(page);
    const editorial = collection(page, 'Editorial');
    await dragOver(page, cards(wall).nth(0), editorial);
    await expect(action(page)).toHaveText('Add to Editorial');
    await expect(action(page)).not.toHaveClass(/quiet/);
    expect(await canDrop(page)).toBe(true);
    // Whole once it has slid out, joined to the tag, and 200 px wide at most.
    await expect(action(page)).toHaveCSS('transform', 'none');
    const part = (await action(page).boundingBox())!;
    const whole = (await dragTag(page).boundingBox())!;
    expect(part.width).toBeLessThanOrEqual(200);
    expect(part.x).toBeGreaterThan(whole.x + 40);
    const colours = await action(page).evaluate((el) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--fm-on-accent)';
      probe.style.backgroundColor = 'var(--fm-accent)';
      document.body.append(probe);
      const of = (e: Element) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor];
      const pair = { part: of(el), tokens: of(probe) };
      probe.remove();
      return pair;
    });
    expect(colours.part).toEqual(colours.tokens);
    await page.mouse.up();
    await expect(countOf(editorial)).not.toHaveText(/→|^31$/);
    const now = (await countOf(editorial).textContent())!;

    // The same card again: it is in there already. A release changes nothing.
    await dragOver(page, cards(wall).nth(0), editorial);
    await expect(action(page)).toHaveText('Already in Editorial');
    await expect(action(page)).toHaveClass(/quiet/);
    await expect(editorial).not.toHaveClass(/drop-inside/);
    await expect(countOf(editorial)).toHaveText(now);
    expect(await canDrop(page)).toBe(false);
    await page.mouse.up();
    await expect(dragTag(page)).toHaveCount(0);
    await expect(page.getByTestId('drag-tag-flight')).toHaveCount(0);
    await expect(countOf(editorial)).toHaveText(now);
  });

  test('a tag: "Tag as", then "Already tagged" where nothing is added', async ({ page }) => {
    const wall = await openWall(page);
    await watchDrops(page);
    const pitch = tag(page, 'pitch');
    await dragOver(page, cards(wall).nth(0), pitch);
    await expect(action(page)).toHaveText('Tag as pitch');
    await expect(pitch).toHaveClass(/drop/);
    await page.mouse.up();
    await expect(page.getByTestId('toast')).toContainText('pitch');
    await dragOver(page, cards(wall).nth(0), pitch);
    await expect(action(page)).toHaveText('Already tagged pitch');
    await expect(action(page)).toHaveClass(/quiet/);
    await expect(pitch).not.toHaveClass(/drop/);
    await expect(pitch.getByTestId('tag-drop-count')).toHaveCount(0);
    expect(await canDrop(page)).toBe(false);
    await page.mouse.up();
    await expect(dragTag(page)).toHaveCount(0);
  });

  test('a smart collection: "Fills itself", and its row says why', async ({ page }) => {
    const wall = await openWall(page);
    await watchDrops(page);
    const variable = collection(page, 'Variable');
    const was = (await countOf(variable).textContent())!;
    await dragOver(page, cards(wall).nth(0), variable);
    await expect(action(page)).toHaveText('Fills itself');
    await expect(action(page)).toHaveClass(/quiet/);
    await expect(variable).toHaveAccessibleDescription(
      'A smart collection fills itself from its rules, so fonts cannot be dropped on it.',
    );
    await expect(variable.getByRole('tooltip')).toHaveCount(0);
    await expect(variable).not.toHaveClass(/drop-inside/);
    await expect(countOf(variable)).toHaveText(was);
    expect(await canDrop(page)).toBe(false);
    await page.mouse.up();
    await expect(dragTag(page)).toHaveCount(0);
    await expect(countOf(variable)).toHaveText(was);
    await expect(page.getByTestId('toast')).toHaveCount(0);
  });

  test('the Studio: "Add to the Studio", with the tag above the selection bar', async ({
    page,
  }) => {
    const wall = await openWall(page);
    await selectFirst(wall, 1);
    const studio = bar(page).getByTestId('bar-studio');
    await dragOver(page, cards(wall).nth(0), studio);
    await expect(action(page)).toHaveText('Add to the Studio');
    const top = (await bar(page).boundingBox())!.y;
    const at = (await bar(page).boundingBox())!;
    for (const dy of [2, at.height / 2, at.height - 2]) {
      await page.mouse.move(at.x + 30, at.y + dy, { steps: 2 });
      await expect
        .poll(async () => {
          const b = (await dragTag(page).boundingBox())!;
          return b.y + b.height;
        })
        .toBeLessThanOrEqual(top);
    }
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  test('the action part slides in 120 ms, and is a cut under reduced motion', async ({ page }) => {
    const wall = await openWall(page);
    const probe = () =>
      page.evaluate(() => {
        const w = window as unknown as { fmSlides: string[] };
        w.fmSlides = [];
        document.addEventListener('transitionrun', (e) => {
          const el = e.target as Element;
          if (el.matches('[data-testid="drag-tag-action"]'))
            w.fmSlides.push(`${e.propertyName} ${getComputedStyle(el).transitionDuration}`);
        });
      });
    const slides = () =>
      page.evaluate(() => (window as unknown as { fmSlides: string[] }).fmSlides);
    await probe();
    await dragOver(page, cards(wall).nth(0), collection(page, 'Editorial'));
    await expect.poll(slides).toEqual(expect.arrayContaining(['transform 0.12s, 0.12s']));
    await page.keyboard.press('Escape');
    await page.mouse.up();

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => ((window as unknown as { fmSlides: string[] }).fmSlides = []));
    await dragOver(page, cards(wall).nth(0), collection(page, 'Editorial'));
    await expect(action(page)).toBeVisible();
    await expect(action(page)).toHaveCSS('transform', 'none');
    expect(await slides()).toEqual([]);
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  test('a long name is cut, and the part is 200 px wide at most', async ({ page }) => {
    const wall = await openWall(page);
    await page.getByRole('button', { name: 'New collection', exact: true }).click();
    const name = page.getByRole('textbox', { name: 'New collection name' });
    await name.fill('Everything for the spring catalogue of the museum');
    await name.press('Enter');
    const long = collection(page, 'Everything for the spring catalogue of the museum');
    await dragOver(page, cards(wall).nth(0), long);
    await expect(action(page)).toContainText('Add to Everything');
    await expect.poll(async () => (await action(page).boundingBox())!.width).toBeCloseTo(200, 0);
    const cut = await action(page)
      .locator('.target')
      .evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(cut).toBe(true);
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  test('smart collections and catalogs dim while the drag is on, nothing else does', async ({
    page,
  }) => {
    const wall = await openWall(page);
    const smart = ['Variable', 'Web-licensed'].map((n) => collection(page, n));
    const catalogs = page.getByRole('region', { name: /Catalogs/ }).locator('.side-row');
    const n = await catalogs.count();
    expect(n).toBeGreaterThan(2);
    const opacities = async (value: string) => {
      for (const row of smart) await expect(row).toHaveCSS('opacity', value);
      for (let i = 0; i < n; i++) await expect(catalogs.nth(i)).toHaveCSS('opacity', value);
    };
    await opacities('1');
    const a = await centre(cards(wall).nth(0));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 20, a.y + 20, { steps: 4 });
    await expect(dragTag(page)).toBeVisible();
    await opacities('0.45');
    await expect(collection(page, 'Editorial')).toHaveCSS('opacity', '1');
    await expect(tag(page, 'display')).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await opacities('1');
  });
});

test.describe('the tag stays out of the sidebar (E63.3)', () => {
  /** Moves a drag over every row of the sidebar and checks the tag against all of them. */
  async function overEveryRow(page: Page, rtl: boolean): Promise<void> {
    const sidebar = page.getByRole('navigation', { name: 'Library' });
    const rows = sidebar.locator('.side-row:visible, li[data-tag]:visible');
    const n = await rows.count();
    expect(n).toBeGreaterThan(10);
    const nav = (await sidebar.boundingBox())!;
    for (let i = 0; i < n; i++) {
      await rows.nth(i).evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const p = await centre(rows.nth(i));
      await page.mouse.move(p.x, p.y, { steps: 2 });
      await page.mouse.move(p.x + 1, p.y, { steps: 2 });
      await expect
        .poll(
          async () => {
            const b = (await dragTag(page).boundingBox())!;
            const gap = rtl ? nav.x - (b.x + b.width) : b.x - (nav.x + nav.width);
            return {
              gap: Math.round(gap),
              level: Math.abs(b.y + b.height / 2 - p.y) <= 1,
            };
          },
          { message: `row ${i}` },
        )
        .toEqual({ gap: 10, level: true });
      // No row is covered: the tag with its badge and shadowless parts against every row.
      const covered = await page.evaluate(() => {
        const boxes = [
          ...document.querySelectorAll('[data-testid="drag-tag"], [data-testid="drag-tag"] *'),
        ].map((el) => el.getBoundingClientRect());
        return [...document.querySelectorAll('#fm-sidebar .side-row, #fm-sidebar li')].filter(
          (row) => {
            const r = row.getBoundingClientRect();
            return boxes.some(
              (b) =>
                b.width > 0 &&
                b.left < r.right &&
                b.right > r.left &&
                b.top < r.bottom &&
                b.bottom > r.top,
            );
          },
        ).length;
      });
      expect(covered, `row ${i}`).toBe(0);
    }
  }

  test('over every row it waits 10 px outside the edge, also after a resize', async ({ page }) => {
    test.setTimeout(60_000);
    const wall = await openWall(page);
    await selectFirst(wall, 3);
    await dragOver(page, cards(wall).nth(0), collection(page, 'Editorial'));
    await overEveryRow(page, false);
    await page.keyboard.press('Escape');
    await page.mouse.up();

    // The edge is the shell's: a wider sidebar moves the tag with it.
    const divider = page.getByRole('separator', { name: 'Resize sidebar' });
    await divider.focus();
    for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
    const editorial = collection(page, 'Editorial');
    await dragOver(page, cards(wall).nth(0), editorial);
    const nav = (await page.getByRole('navigation', { name: 'Library' }).boundingBox())!;
    await expect
      .poll(async () => Math.round((await dragTag(page).boundingBox())!.x - nav.x - nav.width))
      .toBe(10);
    await page.keyboard.press('Escape');
    await page.mouse.up();
  });

  test.describe('right to left', () => {
    test.use({ locale: 'ar-XB' });
    test('the sidebar is on the right: the tag waits on its left', async ({ page }) => {
      test.setTimeout(60_000);
      const wall = await openWall(page);
      await selectFirst(wall, 3);
      await dragOver(page, cards(wall).nth(0), collection(page, 'Editorial'));
      await expect(action(page)).toHaveText('Add to Editorial');
      await overEveryRow(page, true);
      await page.keyboard.press('Escape');
      await page.mouse.up();
    });
  });
});

test.describe('the sidebar scrolls by itself during a drag (E63.4)', () => {
  const sidebar = (page: Page) => page.getByRole('navigation', { name: 'Library' });
  const scrolled = (page: Page) => sidebar(page).evaluate((el) => Math.round(el.scrollTop));
  const end = (page: Page) => sidebar(page).evaluate((el) => el.scrollHeight - el.clientHeight);

  /** The wall in a window so low that the sidebar does not fit. */
  async function openLow(page: Page): Promise<Locator> {
    const wall = await openWall(page);
    await page.setViewportSize({ width: 1440, height: 480 });
    await expect.poll(() => end(page)).toBeGreaterThan(200);
    return wall;
  }

  test('a drop on a collection that was out of view when the drag started', async ({ page }) => {
    const wall = await openLow(page);
    const editorial = collection(page, 'Editorial');
    await expect(countOf(editorial)).toHaveText('31');
    await sidebar(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(editorial).not.toBeInViewport();
    const started = await scrolled(page);

    const a = await centre(cards(wall).nth(0));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 20, a.y + 20, { steps: 4 });
    await expect(dragTag(page)).toBeVisible();
    // Which rows take the ring while the pointer stands still and they pass under it.
    await page.evaluate(() => {
      const w = window as unknown as { fmRings: string[] };
      w.fmRings = [];
      new MutationObserver((all) => {
        for (const { target } of all)
          if ((target as Element).matches('li.drop-inside'))
            w.fmRings.push(target.textContent ?? '');
      }).observe(document.querySelector('#fm-sidebar')!, {
        subtree: true,
        attributes: true,
        attributeFilter: ['class'],
      });
    });
    const nav = (await sidebar(page).boundingBox())!;
    await page.mouse.move(nav.x + nav.width / 2, nav.y + 12, { steps: 6 });
    await expect.poll(() => scrolled(page)).toBe(0);
    expect(started).toBeGreaterThan(100);
    const rings = await page.evaluate(() => (window as unknown as { fmRings: string[] }).fmRings);
    expect(rings.some((r) => r.includes('Editorial'))).toBe(true);
    // The row that passed has let the ring go.
    await expect(editorial).not.toHaveClass(/drop-inside/);

    await expect(editorial).toBeInViewport();
    const t = await centre(editorial);
    await page.mouse.move(t.x, t.y, { steps: 6 });
    await page.mouse.move(t.x + 1, t.y, { steps: 2 });
    await expect(action(page)).toHaveText('Add to Editorial');
    await page.mouse.up();
    await expect(countOf(editorial)).not.toHaveText(/→|^31$/);
  });

  for (const how of ['the pointer leaves the sidebar', 'Esc ends the drag'] as const)
    test(`a row that took the ring under a still pointer lets it go when ${how}`, async ({
      page,
    }) => {
      const wall = await openLow(page);
      const editorial = collection(page, 'Editorial');
      await sidebar(page).evaluate((el) => (el.scrollTop = el.scrollHeight));
      const a = await centre(cards(wall).nth(0));
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(a.x + 20, a.y + 20, { steps: 4 });
      const nav = (await sidebar(page).boundingBox())!;
      await page.mouse.move(nav.x + nav.width / 2, nav.y + 12, { steps: 6 });
      // The list ends here: what passes the pointer stops when Editorial is under it, so no
      // row follows it there.
      await page.evaluate(() => {
        const nav = document.querySelector('#fm-sidebar')!;
        const row = [...nav.querySelectorAll('li[data-collection]')].find(
          (el) => el.getAttribute('aria-label') === 'Editorial',
        )!;
        const stop = () => {
          if (!row.matches('.drop-inside')) return requestAnimationFrame(stop);
          (window as unknown as { fmRinged: boolean }).fmRinged = true;
          nav.setAttribute('style', `${nav.getAttribute('style')}; overflow: hidden`);
          const at = nav.scrollTop;
          Object.defineProperty(nav, 'scrollTop', { get: () => at, set: () => undefined });
        };
        requestAnimationFrame(stop);
      });
      await page.waitForFunction(() => (window as unknown as { fmRinged?: boolean }).fmRinged);
      if (how === 'Esc ends the drag') await page.keyboard.press('Escape');
      else await page.mouse.move(nav.x + nav.width + 400, 240, { steps: 4 });
      await expect(collections(page).locator('.drop-inside')).toHaveCount(0);
      await expect(countOf(editorial)).toHaveText('31');
      await expect(action(page)).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.mouse.up();
    });

  test('it stops when the pointer leaves the zone and when the drag ends', async ({ page }) => {
    const wall = await openLow(page);
    const a = await centre(cards(wall).nth(0));
    const nav = (await sidebar(page).boundingBox())!;
    const x = nav.x + nav.width / 2;
    const bottom = nav.y + nav.height;
    for (const stop of [
      () => page.mouse.move(x, nav.y + nav.height / 2, { steps: 2 }),
      () => page.keyboard.press('Escape'),
    ]) {
      await sidebar(page).evaluate((el) => (el.scrollTop = 0));
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(a.x + 20, a.y + 20, { steps: 4 });
      await expect(dragTag(page)).toBeVisible();
      // Slow, deep in neither zone's edge: there is list left when it stops.
      await page.mouse.move(x, bottom - 28, { steps: 4 });
      await expect.poll(() => scrolled(page)).toBeGreaterThan(5);
      await stop();
      await page.waitForTimeout(100);
      const at = await scrolled(page);
      expect(at).toBeLessThan(await end(page));
      await page.waitForTimeout(300);
      expect(await scrolled(page)).toBe(at);
      await page.keyboard.press('Escape');
      await page.mouse.up();
    }
  });

  test('reordering a collection scrolls the same way', async ({ page }) => {
    await openLow(page);
    const row = collection(page, 'Client brand');
    await row.scrollIntoViewIfNeeded();
    const started = await scrolled(page);
    const a = await centre(row);
    const nav = (await sidebar(page).boundingBox())!;
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x, a.y + 10, { steps: 4 });
    await page.mouse.move(a.x, nav.y + nav.height - 8, { steps: 6 });
    await expect.poll(() => scrolled(page)).toBeGreaterThan(started + 60);
    await expect.poll(() => scrolled(page)).toBe(await end(page));
    // And back up, onto the row it goes after.
    await page.mouse.move(a.x, nav.y + 8, { steps: 6 });
    await expect.poll(() => scrolled(page)).toBe(0);
    const after = (await collection(page, 'Editorial').boundingBox())!;
    await page.mouse.move(a.x, after.y + after.height - 4, { steps: 6 });
    await page.mouse.move(a.x, after.y + after.height - 3, { steps: 2 });
    await page.mouse.up();
    await expect
      .poll(() => collections(page).getByRole('listitem').first().getAttribute('aria-label'))
      .toBe('Editorial');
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
