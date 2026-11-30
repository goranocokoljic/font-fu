import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { optionLabels, selectOption } from './select';

// E19.2, E59.12: the Language setting relabels the UI without a reload, and "System"
// follows the OS (here the browser's) language, for every catalog in src/locales: a
// catalog added later is covered by being there.

type Entry = string | { [key: string]: Entry };
const catalog = (tag: string): Entry =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`../src/locales/${tag}.json`, import.meta.url)), 'utf8'),
  ) as Entry;

function flatten(entry: Entry, prefix = '', out = new Map<string, string>()) {
  if (typeof entry === 'string') out.set(prefix, entry);
  else for (const [k, v] of Object.entries(entry)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The English catalog's strings that `tag` says differently, as whole-text
 * matchers (a `{placeholder}` matches anything). Shared words ("Name") and the
 * app's name are not English-only, so they are left out.
 */
function englishOnly(tag: string): RegExp[] {
  const en = flatten(catalog('en'));
  const other = flatten(catalog(tag));
  const translated = new Set(other.values());
  const words = (text: string) =>
    text
      .replace(/\{\w+\}/g, '')
      .toLowerCase()
      .match(/\p{L}+/gu) ?? [];
  // Every word of the English is in the translation of the same message: French
  // "{count} style" counts with the English word, so it is no sign of English.
  const sameWords = (key: string, text: string) => {
    const own = new Set(words(other.get(key) ?? ''));
    return words(text).every((w) => own.has(w));
  };
  return (
    [...en]
      // A word the language uses too ("Format", "App") is no sign of English.
      .filter(
        ([key, text]) =>
          other.get(key) !== text &&
          !translated.has(text) &&
          !sameWords(key, text) &&
          /\p{L}{3}/u.test(text.replace(/\{\w+\}/g, '')),
      )
      .filter(([key]) => !key.startsWith('meta.'))
      .map(
        ([, text]) =>
          new RegExp(
            `^${text
              .split(/\{\w+\}/)
              .map(escape)
              .join('.+')}$`,
            's',
          ),
      )
  );
}

/** The message `key` (dotted) of the catalog `tag`. */
function msg(tag: string, key: string): string {
  const text = flatten(catalog(tag)).get(key);
  if (text === undefined) throw new Error(`${tag}: no message ${key}`);
  return text;
}

/** Library data of the mock, not UI text: the source folder `/Users/demo/Fonts`. */
// The font's own axis name is data too: the axis row shows it as the font has it, and the Info
// section's Design group with its range (E42.8).
// Theme names are data too: `listThemes()` reads them from data/themes (E47.1), the picker
// shows them as they are (data/themes/README.md), so "Paper" is not an untranslated string.
const MOCK_DATA = new Set(['Fonts', 'Weight', 'Weight 100–900', 'Paper']);

/** Every text the user reads or hears now: text nodes and text attributes. */
function shownTexts(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || el.closest('script, style, [hidden]')) continue;
      const text = n.textContent?.trim();
      if (text) out.push(text);
    }
    for (const el of document.body.querySelectorAll('[aria-label], [title], [placeholder], [alt]'))
      for (const a of ['aria-label', 'title', 'placeholder', 'alt']) {
        const v = el.getAttribute(a)?.trim();
        if (v) out.push(v);
      }
    return out;
  });
}

async function expectNoEnglish(page: Page, tag: string, where: string) {
  const texts = await shownTexts(page);
  expect(texts.length, where).toBeGreaterThan(5);
  const matchers = englishOnly(tag);
  const english = texts.filter((t) => !MOCK_DATA.has(t) && matchers.some((re) => re.test(t)));
  expect(english, `${where} shows English catalog strings`).toEqual([]);
}

/**
 * The OS tag of a catalog tag as an OS writes it: `de` → `de`, `pt-br` → `pt-BR`,
 * `sr-latn` → `sr-Latn` (a script in title case, a region in upper case).
 */
function osTag(tag: string): string {
  const [language, ...rest] = tag.split('-');
  return [
    language,
    ...rest.map((p) => (p.length === 4 ? p[0]!.toUpperCase() + p.slice(1) : p.toUpperCase())),
  ].join('-');
}

const LOCALES_DIR = fileURLToPath(new URL('../src/locales/', import.meta.url));

/** Every catalog but English, read from the folder: its tag, its own name, an OS tag. */
const LANGUAGES = readdirSync(LOCALES_DIR)
  .filter((f) => f.endsWith('.json') && f !== 'en.json')
  .map((f) => f.slice(0, -'.json'.length))
  .sort()
  .map((tag) => ({ tag, name: msg(tag, 'meta.name'), os: osTag(tag) }));

/** The window.open calls of the page from now on (the mock's `openUrl` opens a tab). */
async function recordOpenedUrls(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const w = window as Window & { __opened?: string[] };
    w.__opened = [];
    window.open = (url?: string | URL) => {
      w.__opened!.push(String(url));
      return null;
    };
  });
  return () => page.evaluate(() => (window as Window & { __opened?: string[] }).__opened ?? []);
}

const TRANSLATIONS =
  /^https:\/\/github\.com\/[^/]+\/font-manager\/tree\/main\/apps\/desktop\/src\/locales$/;

// E59.12: English first, then every catalog by its own name from A to Z; no help line in English.
test('the Language select lists English first, then the others by their own names', async ({
  page,
}) => {
  await page.goto('/#/settings?section=appearance');
  const language = page.getByRole('combobox', { name: 'Language of the app' });
  const names = LANGUAGES.map((l) => l.name).sort((a, b) =>
    a.localeCompare(b, 'und', { sensitivity: 'base' }),
  );
  expect(names.length).toBeGreaterThanOrEqual(1);
  expect(await optionLabels(language)).toEqual(['System (English)', 'English', ...names]);
  await expect(page.getByTestId('translation-help')).toHaveCount(0);
});

for (const { tag, name, os } of LANGUAGES) {
  test(`choosing ${name} relabels the main window, Settings and the palette at once`, async ({
    page,
  }) => {
    await page.goto('/#/settings?section=appearance');
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await selectOption(page.getByRole('combobox', { name: 'Language of the app' }), tag);

    // No reload: the same page relabels.
    await expect(
      page.getByRole('heading', { name: msg(tag, 'settings.title'), level: 1 }),
    ).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', tag);
    await expectNoEnglish(page, tag, 'Settings');

    // E59.12: one line under the select, in the language chosen; its link opens the
    // catalogs' folder of the repository, on the click only.
    const help = page.getByTestId('translation-help');
    await expect(help).toContainText(msg(tag, 'language.mistake'));
    const opened = await recordOpenedUrls(page);
    expect(await opened()).toEqual([]);
    await help.getByRole('link', { name: msg(tag, 'language.improve') }).click();
    await expect.poll(opened).toHaveLength(1);
    expect((await opened())[0]).toMatch(TRANSLATIONS);

    await page.keyboard.press('Escape');
    await expect(page.getByRole('heading', { name: msg(tag, 'home.allFonts') })).toBeVisible();
    await expectNoEnglish(page, tag, 'the main window');

    // The family page's Info section, with what the inspector showed.
    await page.goto('/#/family/1?face=1');
    await page
      .getByRole('group', { name: msg(tag, 'family.sectionSwitch') })
      .getByRole('button')
      .last()
      .click();
    await expect(page.locator('[data-section="info"]')).toBeVisible();
    await expectNoEnglish(page, tag, 'the family page');
    await page.goto('/#/');

    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(
      page.getByRole('option', { name: new RegExp(escape(msg(tag, 'app.openSettings'))) }),
    ).toBeVisible();
    await expectNoEnglish(page, tag, 'the command palette');
    await page.keyboard.press('Escape');

    // And back.
    await page.goto('/#/settings?section=appearance');
    await selectOption(page.getByRole('combobox', { name: msg(tag, 'language.label') }), 'en');
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await expect(page.getByTestId('translation-help')).toHaveCount(0);
  });

  test.describe(`with a ${name} OS (${os})`, () => {
    test.use({ locale: os });

    test(`"System" shows ${name}, and choosing English overrides it`, async ({ page }) => {
      await page.goto('/');
      await expect(page.getByRole('heading', { name: msg(tag, 'home.allFonts') })).toBeVisible();
      await expectNoEnglish(page, tag, 'the main window');

      await page.goto('/#/settings?section=appearance');
      const language = page.getByRole('combobox', { name: msg(tag, 'language.label') });
      await expect(language).toHaveAttribute('data-value', 'system');
      expect(await optionLabels(language)).toContain(
        msg(tag, 'language.system').replace('{name}', name),
      );
      await selectOption(language, 'en');
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    });

    // E59.12: the first-run setup has no language step; it starts in the system's language.
    test(`the first-run setup starts in ${name}`, async ({ page }) => {
      await page.goto('/?mockSetup=first#/');
      const setup = page.getByRole('main', { name: msg(tag, 'setup.label') });
      await expect(setup).toBeVisible();
      await expect(
        setup.getByRole('heading', { name: msg(tag, 'setup.folders.heading') }),
      ).toBeVisible();
      const steps = await setup
        .locator('[data-step]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-step')));
      expect(steps.length).toBeGreaterThan(0);
      expect(
        steps.filter((s) => !['fontFolders', 'catalogs', 'updates'].includes(s ?? '')),
      ).toEqual([]);
      await expectNoEnglish(page, tag, 'the first-run setup');
    });
  });
}

// E59.9: Portuguese with no region reads Brazilian Portuguese (`matchLocale`).
test.describe('with a Portuguese OS with no region (pt)', () => {
  test.use({ locale: 'pt' });

  test('"System" shows Português (Brasil)', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: msg('pt-br', 'home.allFonts') })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pt-br');
    await expectNoEnglish(page, 'pt-br', 'the main window');
  });
});

// E59.15: Portuguese of any region but Brazil reads European Portuguese (`matchLocale`).
for (const os of ['pt-AO', 'pt-MZ']) {
  test.describe(`with a Portuguese OS outside Brazil (${os})`, () => {
    test.use({ locale: os });

    test('"System" shows Português (Portugal)', async ({ page }) => {
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: msg('pt-pt', 'home.allFonts') }),
      ).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'pt-pt');
      await expectNoEnglish(page, 'pt-pt', 'the main window');
    });
  });
}

// E59.10: Serbian in either script, or with no script, reads Serbian (Latin) (`matchLocale`).
for (const os of ['sr-Cyrl-RS', 'sr']) {
  test.describe(`with a Serbian OS (${os})`, () => {
    test.use({ locale: os });

    test('"System" shows Srpski (latinica)', async ({ page }) => {
      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: msg('sr-latn', 'home.allFonts') }),
      ).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'sr-latn');
      await expectNoEnglish(page, 'sr-latn', 'the main window');
    });
  });
}
