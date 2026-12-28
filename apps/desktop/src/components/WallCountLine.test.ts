import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia, type Pinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClient } from '../api/client';
import { createMockClient } from '../api/mock';
import { useLibraryStore } from '../stores/library';
import { useSearchStore } from '../stores/search';
import type { SearchRequest } from '../api/types';
import { SEARCH_DEBOUNCE_MS } from '../stores/search';
import { ALL_FONTS_VIEW, usePreviewStore } from '../stores/preview';
import { useViewsStore } from '../stores/views';
import { useFontListStore } from '../stores/fontList';
import WallCountLine from './WallCountLine.vue';
import { setFaceLoader } from '../preview/faceLoader';
import { testFaceLoader } from '../preview/faceLoader.testing';

let wrapper: VueWrapper | undefined;
/**
 * The pinia of the test's mount. Every store is asked for by it: a typed search of an earlier
 * test fires its debounce later, an action makes its own pinia the active one, and a store
 * asked for without a pinia would then be that earlier test's.
 */
let pinia: Pinia;

/** The line over a library whose search finds `total` families and knows Serbian (Latin). */
async function mountLine(total = 212) {
  // The view setups are saved: start every test from the defaults.
  localStorage.clear();
  pinia = createPinia();
  setActivePinia(pinia);
  const client = createMockClient();
  const search = client.search.bind(client);
  client.search = async (req) => ({ ...(await search(req)), total });
  client.listLanguages = async () => [
    { code: 'sr-Latn', name: 'Serbian (Latin)', script: 'Latn', pangram: null, sampleGlyphs: null },
  ];
  setClient(client);
  await useLibraryStore(pinia).load();
  const store = useSearchStore(pinia);
  await store.loadLanguages();
  wrapper = mount(WallCountLine, {
    props: { view: ALL_FONTS_VIEW },
    global: { plugins: [pinia] },
    attachTo: document.body,
  });
  await flushPromises();
  return { w: wrapper, store };
}

// The webview loads every face, unless a test says otherwise.
beforeEach(() => setFaceLoader(testFaceLoader()));
afterEach(() => setFaceLoader(undefined));
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  setClient(undefined);
});

describe('the count line above the wall', () => {
  it('reads the count, the filters and the sort', async () => {
    const { w, store } = await mountLine();
    store.setFilters({
      classification: ['sans'],
      supports: { kind: 'languages', codes: ['sr-Latn'] },
    });
    await flushPromises();
    expect(w.get('[role="status"]').text()).toBe('212 families · Sans serif · Serbian (Latin)');
    expect(w.get('[data-testid="sort-button"]').text().replace(/\s+/g, ' ')).toBe(
      'Sort Name, A to Z',
    );
  });

  it('with several selected, reads "N selected" and how to select (E44.1)', async () => {
    const { w } = await mountLine();
    const list = useFontListStore(pinia);
    list.click(list.rows[0]!.key);
    await flushPromises();
    // One selected: the family count stays, and the row's name and state.
    expect(w.find('[data-testid="selected-count"]').exists()).toBe(false);
    list.click(list.rows[2]!.key, 'extend');
    await flushPromises();
    expect(w.get('[data-testid="selected-count"]').text()).toBe('3 selected');
    expect(w.get('.count').text()).toBe(
      '3 selected · Shift-click or drag a box to select · Esc clears',
    );
  });

  it('has no separators and no filter names with no filter', async () => {
    const { w } = await mountLine();
    expect(w.get('[role="status"]').text()).not.toContain('·');
    expect(w.get('[role="status"]').text()).toMatch(/famil(y|ies)$/);
  });

  it('follows the view sort, and names a text search best match until one is chosen', async () => {
    const { w, store } = await mountLine();
    const value = () => w.get('[data-testid="sort-value"]').text();
    store.setText('sample');
    store.query = 'sample';
    await flushPromises();
    expect(value()).toBe('Best match');
    useViewsStore(pinia).setSort(ALL_FONTS_VIEW, 'added', true);
    await flushPromises();
    expect(value()).toBe('Date added, Newest first');
    useViewsStore(pinia).setSort(ALL_FONTS_VIEW, 'rating', false);
    await flushPromises();
    expect(value()).toBe('Rating, Lowest first');
  });

  it('puts the keys in groups under Shuffle, Best match first while a search is typed', async () => {
    const { w, store } = await mountLine();
    await openMenu(w);
    expect(entries()).toEqual([
      'Shuffle',
      'Name',
      'Styles',
      'Weight',
      'Format',
      'Version',
      'Manufacturer',
      'License',
      'Date added',
      'Rating',
      'Tags',
      'Activation',
      'Location',
    ]);
    const headings = [...menu()!.querySelectorAll('.heading')].map((h) => h.textContent!.trim());
    expect(headings).toEqual(['The font', 'Who made it', 'In your library']);
    // A heading is not a stop: it is no menu entry, and its group is named by it.
    const groups = [...menu()!.querySelectorAll('[role="group"][data-group]')];
    expect(groups.map((g) => g.getAttribute('data-group'))).toEqual(['font', 'maker', 'library']);
    expect(groups.every((g) => g.querySelector('.heading:not([role="menuitemradio"])'))).toBe(true);
    // No key is lost against the old menu: one row per API key, Style and Weight being one.
    expect(entries()).not.toContain('Style');
    expect(entries()).not.toContain('Notes');
    await closeMenu(w);

    store.setText('sample');
    store.query = 'sample';
    await flushPromises();
    await openMenu(w);
    expect(entries()[0]).toBe('Best match');
    expect(entries()[1]).toBe('Shuffle');
  });

  it('marks the Weight key current for a table sorted by the Style column', async () => {
    const { w } = await mountLine();
    useViewsStore(pinia).sortBy(ALL_FONTS_VIEW, 'weightLine');
    await openMenu(w);
    const checked = [...menu()!.querySelectorAll('[role="menuitemradio"][aria-checked="true"]')];
    expect(checked.map((c) => c.textContent!.trim())).toEqual(['Weight', 'Lightest first']);
  });

  it('names the two directions after the key and sorts by the one chosen', async () => {
    const { w } = await mountLine();
    const views = useViewsStore(pinia);
    await openMenu(w);
    expect(directions()).toEqual(['A to Z', 'Z to A']);
    await closeMenu(w);
    views.setSort(ALL_FONTS_VIEW, 'added', false);
    await openMenu(w);
    expect(directions()).toEqual(['Oldest first', 'Newest first']);
    const newest = [...menu()!.querySelectorAll<HTMLElement>('.seg')][1]!;
    newest.click();
    await flushPromises();
    expect(views.orderFor(ALL_FONTS_VIEW)).toEqual({ by: 'dateAdded', descending: true });
    // The menu closed; the focus is back on the Sort button.
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(w.get('[data-testid="sort-button"]').element);
    views.setSort(ALL_FONTS_VIEW, 'rating', true);
    await openMenu(w);
    expect(directions()).toEqual(['Lowest first', 'Best first']);
  });

  it('moves with the arrow keys, Home, End and a letter; Esc gives the focus back', async () => {
    const { w } = await mountLine();
    await openMenu(w);
    // The chosen key has the focus first.
    expect(focused()).toBe('Name');
    await key('ArrowDown');
    expect(focused()).toBe('Styles');
    await key('ArrowUp');
    await key('ArrowUp');
    expect(focused()).toBe('Shuffle');
    await key('End');
    expect(focused()).toBe('Z to A');
    await key('Home');
    expect(focused()).toBe('Shuffle');
    await key('l');
    expect(focused()).toBe('License');
    await key('l');
    expect(focused()).toBe('Location');
    await key('Escape');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(w.get('[data-testid="sort-button"]').element);
  });

  it('Tab closes the menu and goes on from the button, not from the end of the page', async () => {
    const { w } = await mountLine();
    await openMenu(w);
    expect(focused()).toBe('Name');
    // The layer is teleported to the end of <body>: the focus must be back on the button
    // before the browser moves it, so Tab continues from there.
    await key('Tab');
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(w.get('[data-testid="sort-button"]').element);
  });

  it('Enter on a key chooses it, ends Shuffle, and gives the focus back', async () => {
    const { w } = await mountLine();
    const views = useViewsStore(pinia);
    views.shuffle(ALL_FONTS_VIEW);
    await openMenu(w);
    expect(focused()).toBe('Shuffle');
    await key('ArrowDown');
    (document.activeElement as HTMLElement).click(); // a button's Enter is its click
    await flushPromises();
    expect(views.shuffledFor(ALL_FONTS_VIEW)).toBe(false);
    expect(views.orderFor(ALL_FONTS_VIEW)).toEqual({ by: 'name', descending: false });
    expect(document.activeElement).toBe(w.get('[data-testid="sort-button"]').element);
  });
});

describe('Shuffle (E62.4)', () => {
  it('asks with a new seed, reads "Shuffle", and "Shuffle again" asks with another', async () => {
    const { w } = await mountLine();
    const views = useViewsStore(pinia);
    const library = useLibraryStore(pinia);
    expect(w.find('[data-testid="shuffle-again"]').exists()).toBe(false);
    await openMenu(w);
    (menu()!.querySelector('[data-testid="sort-shuffle"]') as HTMLElement).click();
    await flushPromises();
    await library.setOrder(views.orderFor(ALL_FONTS_VIEW));
    const first = library.order;
    expect(first).toEqual({ by: 'shuffle', seed: views.seedFor(ALL_FONTS_VIEW) });
    expect(w.get('[data-testid="sort-value"]').text()).toBe('Shuffle');
    const again = w.get('[data-testid="shuffle-again"]');
    expect(again.text()).toBe('Shuffle again');
    // "Shuffle again" stands before the Sort button.
    expect(again.element.nextElementSibling).toBe(w.get('[data-testid="sort-button"]').element);
    await again.trigger('click');
    await flushPromises();
    await library.setOrder(views.orderFor(ALL_FONTS_VIEW));
    expect(library.order?.by).toBe('shuffle');
    expect(library.order?.seed).not.toBe(first?.seed);
  });

  it('fades the direction while shuffled and says why', async () => {
    const { w } = await mountLine();
    useViewsStore(pinia).shuffle(ALL_FONTS_VIEW);
    await openMenu(w);
    const pair = menu()!.querySelector('[data-testid="sort-direction"]')!;
    expect(pair.classList.contains('off')).toBe(true);
    const segs = [...pair.querySelectorAll('.seg')];
    expect(segs.every((s) => s.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(segs.every((s) => s.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(menu()!.querySelector('[data-testid="sort-no-direction"]')!.textContent!.trim()).toBe(
      'A shuffled list has no direction.',
    );
    // Off entries are not stops, and a click on one changes nothing.
    await key('End');
    expect(focused()).toBe('Location');
    (segs[1] as HTMLElement).click();
    await flushPromises();
    expect(useViewsStore(pinia).shuffledFor(ALL_FONTS_VIEW)).toBe(true);
  });

  it('a sorted list has its direction on, and no line about Shuffle', async () => {
    const { w } = await mountLine();
    await openMenu(w);
    const pair = menu()!.querySelector('[data-testid="sort-direction"]')!;
    expect(pair.classList.contains('off')).toBe(false);
    expect(menu()!.querySelector('[data-testid="sort-no-direction"]')).toBeNull();
  });
});

/** The open Sort menu (a layer in the body), or null. */
const menu = () => document.querySelector<HTMLElement>('[data-testid="sort-menu"]');
/** The key entries of the menu, by their name, without the direction pair. */
const entries = () =>
  [...menu()!.querySelectorAll('.item[role="menuitemradio"] .name')].map((e) =>
    e.textContent!.trim(),
  );
const directions = () =>
  [...menu()!.querySelectorAll('.seg[role="menuitemradio"]')].map((e) => e.textContent!.trim());
const focused = () => (document.activeElement as HTMLElement | null)?.dataset.label;
async function openMenu(w: VueWrapper): Promise<void> {
  await w.get('[data-testid="sort-button"]').trigger('click');
  await flushPromises();
  await flushPromises();
}
async function closeMenu(w: VueWrapper): Promise<void> {
  await key('Escape');
  expect(menu()).toBeNull();
  void w;
}
async function key(k: string): Promise<void> {
  const target = (document.activeElement ?? menu()) as HTMLElement;
  target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
  await flushPromises();
}

describe('the count line with your own text (E43.1)', () => {
  const SERBIAN = 'Ljubazni fenjerdžija čađavog lica hoće da mi pokaže štos.';
  const ENGLISH = 'The quick brown fox jumps over the lazy dog, twice and then once more.';

  /** A search that finds 212 families, and 148 of them with a text-coverage rule on top. */
  async function mountOwn(rows = false) {
    // The preview settings are saved: start every test from the defaults.
    localStorage.clear();
    pinia = createPinia();
    setActivePinia(pinia);
    const client = createMockClient();
    const search = client.search.bind(client);
    const asked: SearchRequest[] = [];
    client.search = async (req) => {
      asked.push(structuredClone(req));
      return { ...(await search(req)), total: req.rule ? 148 : 212 };
    };
    setClient(client);
    await useLibraryStore(pinia).load();
    wrapper = mount(WallCountLine, {
      props: { view: ALL_FONTS_VIEW, rows },
      global: { plugins: [pinia] },
      attachTo: document.body,
    });
    await flushPromises();
    return { w: wrapper, store: useSearchStore(pinia), preview: usePreviewStore(pinia), asked };
  }

  const type = async (preview: ReturnType<typeof usePreviewStore>, text: string) => {
    preview.update(ALL_FONTS_VIEW, { sample: 'custom', customText: text });
    await flushPromises();
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    await flushPromises();
  };

  afterEach(() => vi.useRealTimers());

  it('reads "N of M families render your text completely" for text past Basic Latin', async () => {
    vi.useFakeTimers();
    const { w, store, preview, asked } = await mountOwn();
    store.setFilters({ supports: { kind: 'languages', codes: ['sr-Latn'] } });
    await flushPromises();
    await type(preview, SERBIAN);
    expect(w.get('[role="status"]').text()).toBe('148 of 212 families render your text completely');
    expect(w.get('[data-testid="renders-text"]').text()).toBe('148 of 212 families');
    // The count is the same search with the text as a rule on top: the language filter stays.
    const cover = asked.filter((r) => r.rule).pop()!;
    expect(cover.filters).toEqual({ supports: { kind: 'languages', codes: ['sr-Latn'] } });
    expect(cover.rule).toEqual({
      op: 'and',
      rules: [{ kind: 'filters', filters: { supports: { kind: 'text', text: SERBIAN } } }],
    });
  });

  it('keeps the plain count for Basic Latin text, and asks for no cover count', async () => {
    vi.useFakeTimers();
    const { w, preview, asked } = await mountOwn();
    await type(preview, ENGLISH);
    expect(w.find('[data-testid="renders-text"]').exists()).toBe(false);
    expect(w.get('[role="status"]').text()).toMatch(/^\d+ families$/);
    expect(asked.filter((r) => r.rule).map((r) => JSON.stringify(r))).toEqual([]);
  });

  it('drops the cover count when the text goes back to Basic Latin', async () => {
    vi.useFakeTimers();
    const { w, preview } = await mountOwn();
    await type(preview, SERBIAN);
    expect(w.find('[data-testid="renders-text"]').exists()).toBe(true);
    await type(preview, ENGLISH);
    expect(w.find('[data-testid="renders-text"]').exists()).toBe(false);
  });

  it('counts only your own text, not a stock sample', async () => {
    vi.useFakeTimers();
    const { w, preview } = await mountOwn();
    preview.update(ALL_FONTS_VIEW, { sample: 'pangram', customText: SERBIAN });
    await flushPromises();
    vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
    await flushPromises();
    expect(w.find('[data-testid="renders-text"]').exists()).toBe(false);
  });

  it('names the body size and line height of the reading rows, and only there', async () => {
    const { w, preview } = await mountOwn(true);
    expect(w.get('[data-testid="body-size"]').text()).toBe('Body size 17 px · line height 1.45');
    preview.update(ALL_FONTS_VIEW, { bodySizePx: 20, bodyLineHeight: 1.6 });
    await flushPromises();
    expect(w.get('[data-testid="body-size"]').text()).toBe('Body size 20 px · line height 1.6');
    await w.setProps({ rows: false });
    expect(w.find('[data-testid="body-size"]').exists()).toBe(false);
  });

  it('offers "Hide the N with missing glyphs" and hides them with a text rule (E43.3)', async () => {
    vi.useFakeTimers();
    const { w, store, preview, asked } = await mountOwn();
    store.setFilters({ supports: { kind: 'languages', codes: ['sr-Latn'] } });
    await flushPromises();
    await type(preview, SERBIAN);
    const toggle = w.get('[data-testid="hide-missing"]');
    expect(toggle.text()).toBe('Hide the 64 with missing glyphs');
    const sw = toggle.get('[role="switch"]');
    expect(sw.attributes('aria-checked')).toBe('false');

    asked.length = 0;
    await sw.trigger('click');
    await flushPromises();
    expect(sw.attributes('aria-checked')).toBe('true');
    // Remembered with the view, and the list search itself now carries the text rule.
    expect(preview.settingsFor(ALL_FONTS_VIEW).hideMissing).toBe(true);
    expect(store.hiding).toBe(true);
    const list = asked.find((r) => (r.page?.limit ?? 0) > 1)!;
    expect(list.filters).toEqual({ supports: { kind: 'languages', codes: ['sr-Latn'] } });
    expect(list.rule).toEqual({
      op: 'and',
      rules: [{ kind: 'filters', filters: { supports: { kind: 'text', text: SERBIAN } } }],
    });
    // The count still reads against every family, and the switch still names the hidden ones.
    expect(w.get('[role="status"]').text()).toBe('148 of 212 families render your text completely');
    expect(w.get('[data-testid="hide-missing"]').text()).toBe('Hide the 64 with missing glyphs');

    asked.length = 0;
    await sw.trigger('click');
    await flushPromises();
    expect(store.hiding).toBe(false);
    expect(asked.find((r) => (r.page?.limit ?? 0) > 1)?.rule).toBeUndefined();
  });

  it('shows no switch while no family misses a glyph, nor without text past Basic Latin', async () => {
    vi.useFakeTimers();
    localStorage.clear();
    pinia = createPinia();
    setActivePinia(pinia);
    const client = createMockClient();
    const search = client.search.bind(client);
    client.search = async (req) => ({ ...(await search(req)), total: 212 });
    setClient(client);
    await useLibraryStore(pinia).load();
    wrapper = mount(WallCountLine, {
      props: { view: ALL_FONTS_VIEW },
      global: { plugins: [pinia] },
    });
    const preview = usePreviewStore(pinia);
    await type(preview, ENGLISH);
    expect(wrapper.find('[data-testid="hide-missing"]').exists()).toBe(false);
    await type(preview, SERBIAN);
    expect(wrapper.get('[data-testid="renders-text"]').text()).toBe('212 of 212 families');
    expect(wrapper.find('[data-testid="hide-missing"]').exists()).toBe(false);
  });

  it('a remembered switch hides from the start, and only while there is text to check', async () => {
    vi.useFakeTimers();
    const { store, preview, asked } = await mountOwn();
    preview.update(ALL_FONTS_VIEW, { hideMissing: true });
    await flushPromises();
    // Basic Latin: nothing to hide, no rule on the list.
    expect(store.hiding).toBe(false);
    await type(preview, SERBIAN);
    expect(store.hiding).toBe(true);
    expect(asked.filter((r) => (r.page?.limit ?? 0) > 1).pop()?.rule).toBeTruthy();
    asked.length = 0;
    await type(preview, ENGLISH);
    expect(store.hiding).toBe(false);
    expect(asked.find((r) => (r.page?.limit ?? 0) > 1)?.rule).toBeUndefined();
  });
});

describe('the likeness sort chip (E49.9)', () => {
  it("reads 'Sorted by R like Inter' with the glyph in the reference face, and removes it", async () => {
    const { w, store } = await mountLine();
    store.setLikeGlyph({ face: 3, codePoint: 82, glyph: 'R', family: 'Inter' });
    await flushPromises();
    expect(w.get('.sort').text().replace(/\s+/g, ' ')).toBe('Sorted by R like Inter Sort Likeness');
    const glyph = w.get('[data-testid="like-glyph"]');
    expect(glyph.text()).toBe('R');
    expect(glyph.attributes('style')).toContain('fm-face-3');
    const chip = w.get('[data-testid="like-chip"]');
    expect(chip.attributes('aria-label')).toBe('Remove sort R like Inter');
    await chip.trigger('click');
    await flushPromises();
    expect(store.likeGlyph).toBeNull();
    expect(w.find('[data-testid="like-chip"]').exists()).toBe(false);
    expect(w.get('.sort').text().replace(/\s+/g, ' ')).toBe('Sort Name, A to Z');
    // The chip is gone: the focus is on the Sort button, not on the body.
    expect(document.activeElement).toBe(w.get('[data-testid="sort-button"]').element);
  });

  it('a sort chosen in the menu ends the likeness sort', async () => {
    const { w, store } = await mountLine();
    store.setLikeGlyph({ face: 3, codePoint: 82, glyph: 'R', family: 'Inter' });
    await flushPromises();
    await openMenu(w);
    // No row is the current one: any of them changes the sort.
    expect(menu()!.querySelector('[aria-checked="true"]')).toBeNull();
    (menu()!.querySelector('.item[data-key="name"]') as HTMLElement).click();
    await flushPromises();
    expect(store.likeGlyph).toBeNull();
    // The chip keeps its place until then, and Shuffle ends a likeness sort too.
    store.setLikeGlyph({ face: 3, codePoint: 82, glyph: 'R', family: 'Inter' });
    await flushPromises();
    await openMenu(w);
    (menu()!.querySelector('[data-testid="sort-shuffle"]') as HTMLElement).click();
    await flushPromises();
    expect(store.likeGlyph).toBeNull();
    expect(useViewsStore(pinia).shuffledFor(ALL_FONTS_VIEW)).toBe(true);
  });
});
