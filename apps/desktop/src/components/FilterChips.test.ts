import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setClient, type FmClient } from '../api/client';
import { createMockClient } from '../api/mock';
import type { Filters } from '../api/types';
import { useCollectionsStore } from '../stores/collections';
import { useCommandsStore } from '../stores/commands';
import { useLibraryStore } from '../stores/library';
import { ALL_FONTS_VIEW, usePreviewStore } from '../stores/preview';
import { useSearchStore } from '../stores/search';
import FilterChips from './FilterChips.vue';

let wrapper: VueWrapper | undefined;
let client: FmClient;

async function mountChips(filters: Filters = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  client = createMockClient();
  setClient(client);
  await useLibraryStore().load();
  useSearchStore().setFilters(filters);
  // The save action sits in the drawer: rendered in place here, and opened.
  wrapper = mount(FilterChips, {
    global: { plugins: [pinia], stubs: { teleport: true } },
    attachTo: document.body,
  });
  await flushPromises();
  await wrapper.get('button.opener').trigger('click');
  await flushPromises();
  return wrapper;
}

const saveButton = (w: VueWrapper) =>
  w.findAll('button').find((b) => b.text() === 'Save as smart collection');
const nameField = (w: VueWrapper) => w.find('form.save input.name');
/** The drawer foot's Clear all (E61.3), not the top line's. */
const footClear = (w: VueWrapper) => w.get('[data-testid="drawer-clear-all"]');

async function saveAs(w: VueWrapper, name: string) {
  await saveButton(w)!.trigger('click');
  await flushPromises();
  await nameField(w).setValue(name);
  await w.get('form.save').trigger('submit');
  await flushPromises();
}

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  setClient(undefined);
});

describe('saving the filter chips as a smart collection', () => {
  it('is disabled while no filter is chosen, an open collection alone included', async () => {
    const w = await mountChips();
    expect(saveButton(w)!.attributes('disabled')).toBeDefined();
    const made = await client.createCollection({ name: 'Clients' });
    useSearchStore().setFilters({ collection: made.id });
    await flushPromises();
    expect(saveButton(w)!.attributes('disabled')).toBeDefined();
    useSearchStore().setFilters({ collection: made.id, slant: 'italic' });
    await flushPromises();
    expect(saveButton(w)!.attributes('disabled')).toBeUndefined();
  });

  it('saves exactly the chosen filters as the rules and lists the collection with its count', async () => {
    const chosen: Filters = {
      formats: ['ttf'],
      variable: true,
      supports: { kind: 'languages', codes: ['pl'] },
      weight: { min: 300, max: 700 },
      width: { min: 3, max: 7 },
    };
    const w = await mountChips(chosen);
    const create = vi.spyOn(client, 'createCollection');
    await saveAs(w, 'Polish variable');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ name: 'Polish variable', rules: chosen });
    const row = useCollectionsStore().rows.find((r) => r.collection.name === 'Polish variable');
    expect(row?.collection.rules).toEqual(chosen);
    // The count is the API's: the faces the rules find.
    const faces = await client.search({
      query: '',
      filters: chosen,
      page: { offset: 0, limit: 500 },
    });
    const expected = faces.families.reduce((n, f) => n + f.faces.length, 0);
    expect(expected).toBeGreaterThan(0);
    expect(row?.collection.faceCount).toBe(expected);
    expect(w.get('[role="status"]').text()).toBe('Saved “Polish variable” as a smart collection.');
    expect(nameField(w).exists()).toBe(false);
  });

  it('shows the API message next to the name field for an empty or taken name, and saves nothing', async () => {
    const w = await mountChips({ slant: 'italic' });
    await client.createCollection({ name: 'Italics' });
    const before = (await client.listCollections()).length;
    await saveAs(w, '  ');
    const field = nameField(w);
    const alert = w.get('form.save [role="alert"]');
    expect(alert.text()).toBe('Give the collection a name. Error code collection.unnamed');
    expect(field.attributes('aria-invalid')).toBe('true');
    expect(field.attributes('aria-describedby')).toBe(alert.attributes('id'));
    await field.setValue('Italics');
    await w.get('form.save').trigger('submit');
    await flushPromises();
    expect(w.get('form.save [role="alert"]').text()).toContain('already exists');
    expect((await client.listCollections()).length).toBe(before);
  });

  it('focuses the name field; Escape cancels and gives focus back to the button', async () => {
    const w = await mountChips({ slant: 'italic' });
    const create = vi.spyOn(client, 'createCollection');
    await saveButton(w)!.trigger('click');
    await flushPromises();
    expect(document.activeElement).toBe(nameField(w).element);
    await nameField(w).setValue('Never');
    await nameField(w).trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(nameField(w).exists()).toBe(false);
    expect(document.activeElement).toBe(saveButton(w)!.element);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('the filter bar', () => {
  it('shows the count on the button, and the chips beside it, not the save action', async () => {
    const w = await mountChips({ slant: 'italic', formats: ['ttf'] });
    expect(w.get('button.opener .ui-badge').text()).toBe('2');
    const row = w.get('.row');
    expect(row.findAll('.chip.active').map((c) => c.attributes('aria-label'))).toEqual([
      'Remove filter Italic',
      'Remove filter TTF',
    ]);
    expect(w.get('.row').text()).not.toContain('Save as smart collection');
    expect(w.get('.foot').text()).toContain('Save as smart collection');
  });

  it('has no badge with no filter', async () => {
    const w = await mountChips();
    expect(w.find('button.opener .ui-badge').exists()).toBe(false);
  });

  it('hides the +N chip while every chip fits', async () => {
    const w = await mountChips({ slant: 'italic' });
    expect(w.get('.more-chips').classes()).toContain('spilled');
    expect(w.findAll('.chip.active.spilled')).toHaveLength(0);
  });
});

describe('the renders-your-text chip (E43.3)', () => {
  const SERBIAN = 'čađavog štos';

  it('shows the count line switch as a removable chip counted in the Filters badge', async () => {
    localStorage.clear();
    const w = await mountChips({ classification: ['sans'] });
    const search = useSearchStore();
    expect(w.get('button.opener .count').text()).toBe('1');
    search.setCoverText(SERBIAN);
    search.setHideMissing(true);
    await flushPromises();
    const chip = w.get('[data-testid="renders-text-chip"]');
    expect(chip.attributes('aria-label')).toBe('Remove filter Renders your text');
    expect(w.get('button.opener .count').text()).toBe('2');

    // The switch is remembered with the All fonts view: removing the chip turns it off there.
    const preview = usePreviewStore();
    preview.update(ALL_FONTS_VIEW, { hideMissing: true });
    await chip.trigger('click');
    await flushPromises();
    expect(preview.settingsFor(ALL_FONTS_VIEW).hideMissing).toBe(false);
  });

  it('has no chip while the switch has no text to check', async () => {
    const w = await mountChips();
    useSearchStore().setHideMissing(true);
    await flushPromises();
    expect(w.find('[data-testid="renders-text-chip"]').exists()).toBe(false);
    expect(w.find('button.opener .count').exists()).toBe(false);
  });
});

describe('glyph-trait chips (E49.6)', () => {
  it('shows a chosen shape as "R · leg · straight", counted in the badge, removable', async () => {
    const w = await mountChips({ classification: ['sans'] });
    const search = useSearchStore();
    search.chooseTraitValue('R.leg', 'straight');
    await flushPromises();
    const chip = w.get('[data-testid="trait-chip"]');
    expect(`${chip.get('.glyph').text()} ${chip.get('span').text()}`).toBe('R · leg · straight');
    expect(chip.get('.glyph').element.tagName).toBe('B');
    expect(chip.attributes('aria-label')).toBe('Remove filter R leg straight');
    // The search-box form, so the chip says how to type it.
    expect(chip.attributes('title')).toBe('R:straight');
    expect(w.get('button.opener .count').text()).toBe('2');
    await chip.trigger('click');
    await flushPromises();
    expect(search.traits).toEqual([]);
    expect(w.find('[data-testid="trait-chip"]').exists()).toBe(false);
    expect(w.get('button.opener .count').text()).toBe('1');
  });

  it('adds no Letters group to the filter drawer; Clear takes the shapes off too', async () => {
    const w = await mountChips();
    const search = useSearchStore();
    search.chooseTraitValue('O.roundness', 'round');
    await flushPromises();
    const groups = w.findAll('.facet h3').map((h) => h.text());
    expect(groups.length).toBeGreaterThan(0);
    expect(groups.some((g) => /letter|shape/i.test(g))).toBe(false);
    await footClear(w).trigger('click');
    await flushPromises();
    expect(search.traits).toEqual([]);
  });
});

describe('the foundry chip (E50.12)', () => {
  it('names the foundry, removes the filter, and Clear takes it off too', async () => {
    const w = await mountChips();
    const search = useSearchStore();
    search.setFoundry('rsms');
    await flushPromises();
    const chip = w.get('[data-testid="foundry-chip"]');
    expect(chip.text()).toBe('Foundry · rsms');
    expect(chip.attributes('aria-label')).toBe('Remove filter Foundry · rsms');
    expect(w.get('button.opener').text()).toContain('1');
    await chip.trigger('click');
    await flushPromises();
    expect(search.foundry).toBeNull();
    expect(w.find('[data-testid="foundry-chip"]').exists()).toBe(false);

    search.setFoundry('rsms');
    await flushPromises();
    await footClear(w).trigger('click');
    await flushPromises();
    expect(search.foundry).toBeNull();
  });
});

describe('Clear all in the top line (E61.2)', () => {
  const clearAllButton = (w: VueWrapper) => w.find('[data-testid="clear-all"]');

  it('is not there with no filter on, and keeps no room', async () => {
    const w = await mountChips();
    expect(clearAllButton(w).exists()).toBe(false);
    // An open collection alone is not a chip.
    const made = await client.createCollection({ name: 'Clients' });
    useSearchStore().setFilters({ collection: made.id });
    await flushPromises();
    expect(clearAllButton(w).exists()).toBe(false);
  });

  it('stands after the last chip and after +N, text not a chip, named with the count', async () => {
    const w = await mountChips({ slant: 'italic', formats: ['ttf'] });
    useSearchStore().setFoundry('rsms');
    await flushPromises();
    const button = clearAllButton(w);
    expect(button.text()).toBe('Clear all');
    expect(button.attributes('aria-label')).toBe('Clear all 3 filters');
    expect(button.classes()).not.toContain('chip');
    const kids = [...w.get('.row').element.children];
    expect(kids.at(-1)).toBe(button.element);
    expect(kids.at(-2)?.classList.contains('more-chips')).toBe(true);
  });

  it('names one filter in the singular', async () => {
    const w = await mountChips({ slant: 'italic' });
    expect(clearAllButton(w).attributes('aria-label')).toBe('Clear all, 1 filter');
  });

  it('turns every filter off, the count line switch too, as the drawer Clear does', async () => {
    localStorage.clear();
    const w = await mountChips({ slant: 'italic', supports: { kind: 'languages', codes: ['pl'] } });
    const search = useSearchStore();
    search.chooseTraitValue('O.roundness', 'round');
    search.setFoundry('rsms');
    // The count line's switch is remembered with the All fonts view (WallCountLine syncs it
    // into the search; that sync is not mounted here).
    const preview = usePreviewStore();
    preview.update(ALL_FONTS_VIEW, { hideMissing: true });
    await flushPromises();
    expect(w.get('button.opener .count').text()).toBe('4');

    // Closed drawer: the focus goes to the Filters button, as when a chip is removed.
    await w.get('button.opener').trigger('click');
    await flushPromises();
    await clearAllButton(w).trigger('click');
    await flushPromises();
    expect(search.filters).toEqual({});
    expect(search.traits).toEqual([]);
    expect(search.foundry).toBeNull();
    expect(preview.settingsFor(ALL_FONTS_VIEW).hideMissing).toBe(false);
    expect(clearAllButton(w).exists()).toBe(false);
    expect(w.find('button.opener .count').exists()).toBe(false);
    expect(document.activeElement).toBe(w.get('button.opener').element);
  });
});

describe('the palette command Clear all filters (E61.2)', () => {
  it('is listed, enabled only while a filter is on, and clears every filter', async () => {
    const w = await mountChips();
    const commands = useCommandsStore();
    const item = () => commands.items.find((i) => i.action.id === 'filters.clearAll');
    expect(item()?.action.title).toBe('Clear all filters');
    expect(item()?.enabled).toBe(false);
    expect(commands.run('filters.clearAll')).toBe(false);

    const search = useSearchStore();
    search.setFilters({ slant: 'italic' });
    search.setFoundry('rsms');
    await flushPromises();
    expect(item()?.enabled).toBe(true);
    expect(commands.run('filters.clearAll')).toBe(true);
    await flushPromises();
    expect(search.filters).toEqual({});
    expect(search.foundry).toBeNull();
    expect(item()?.enabled).toBe(false);
    w.unmount();
    wrapper = undefined;
    expect(item()).toBeUndefined();
  });
});

describe('the filters drawer (E61.3, board 20)', () => {
  it('is 344 px wide; its head reads Filters, then "N chosen" while a filter is on', async () => {
    const w = await mountChips({ slant: 'italic', formats: ['ttf'] });
    const drawer = w.get('aside.drawer');
    expect(drawer.attributes('aria-label')).toBe('Filter options');
    expect((drawer.element as HTMLElement).style.width).toBe('344px');
    expect(w.get('.head h2').text()).toBe('Filters');
    expect(w.get('.head .note').text()).toBe('2 chosen');
    useSearchStore().setFilters({});
    await flushPromises();
    expect(w.find('.head .note').exists()).toBe(false);
  });

  it('says "N chosen" at the end of a group\'s label line, only for a group with a filter on', async () => {
    const w = await mountChips({ slant: 'italic', supports: { kind: 'languages', codes: ['pl'] } });
    const line = (name: string) =>
      w.findAll('.facet').find((f) => f.attributes('aria-label') === name)!;
    expect(line('Slant').get('.label-line .chosen').text()).toBe('1 chosen');
    expect(line('Languages').get('.label-line .chosen').text()).toBe('1 chosen');
    useSearchStore().setFilters({ supports: { kind: 'languages', codes: ['pl'] } });
    await flushPromises();
    expect(line('Slant').get('.label-line .chosen').text()).toBe('');
    expect(line('Languages').get('.label-line .chosen').text()).toBe('1 chosen');
  });

  it('keeps the actions in the foot, none at the top of the body', async () => {
    const w = await mountChips({ slant: 'italic' });
    expect(w.find('.body .actions').exists()).toBe(false);
    expect(w.get('.body').text()).not.toContain('Save as smart collection');
    expect(w.get('.body').text()).not.toContain('Clear');
    const buttons = w.get('.foot .buttons').findAll('button');
    expect(buttons.map((b) => b.text())).toEqual(['Clear all', 'Save as smart collection']);
    expect(buttons[0]!.classes()).toContain('variant-secondary');
    expect(buttons[1]!.classes()).toContain('variant-primary');
  });

  it('shows the result from the list\'s own count, "of M" at its end, and follows every change', async () => {
    const w = await mountChips();
    const search = useSearchStore();
    const all = useLibraryStore().families.length;
    const result = w.get('[data-testid="drawer-result"]');
    expect(result.attributes('role')).toBe('status');
    expect(result.get('b').text()).toBe(`${all} families`);
    expect(result.get('.of').text()).toBe(`of ${all}`);
    search.setFilters({ slant: 'italic' });
    await flushPromises();
    expect(search.resultCount).toBe(search.total);
    expect(search.resultCount).toBeLessThan(all);
    await flushPromises();
    const live = w.get('[data-testid="drawer-result"]');
    expect(live.text()).toContain(
      `${search.resultCount} ${search.resultCount === 1 ? 'family matches' : 'families match'}`,
    );
    expect(live.get('.of').text()).toBe(`of ${all}`);
  });

  it('Clear all in the foot is aria-disabled with no filter and clears every filter', async () => {
    const w = await mountChips();
    const search = useSearchStore();
    expect(footClear(w).attributes('aria-disabled')).toBe('true');
    const spy = vi.spyOn(search, 'setFilters');
    await footClear(w).trigger('click');
    expect(spy).not.toHaveBeenCalled();
    search.setFilters({ slant: 'italic' });
    search.setFoundry('rsms');
    await flushPromises();
    expect(footClear(w).attributes('aria-disabled')).toBeUndefined();
    await footClear(w).trigger('click');
    await flushPromises();
    expect(search.filters).toEqual({});
    expect(search.foundry).toBeNull();
    // aria-disabled, not disabled: the focus can stay on it (the e2e spec checks the focus).
    expect(footClear(w).attributes('aria-disabled')).toBe('true');
    expect(footClear(w).attributes('disabled')).toBeUndefined();
  });

  it('turns the buttons into the labelled name field with Cancel and Save, and Enter saves', async () => {
    const w = await mountChips({ slant: 'italic' });
    await saveButton(w)!.trigger('click');
    await flushPromises();
    expect(w.find('.foot > .buttons').exists()).toBe(false);
    const form = w.get('.foot form.save');
    const label = form.get('label');
    expect(label.text()).toBe('Name of the smart collection');
    expect(label.attributes('for')).toBe(nameField(w).attributes('id'));
    expect(form.findAll('.buttons button').map((b) => b.text())).toEqual(['Cancel', 'Save']);
    expect(form.get('.buttons button.variant-primary').attributes('type')).toBe('submit');
    await nameField(w).setValue('Italics');
    await nameField(w).trigger('keydown', { key: 'Enter' });
    await w.get('form.save').trigger('submit');
    await flushPromises();
    expect(w.get('[data-testid="drawer-result"]').text()).toBe(
      'Saved “Italics” as a smart collection.',
    );
    // The next change of the filters brings the count back.
    useSearchStore().setFilters({ slant: 'upright' });
    await flushPromises();
    expect(w.get('[data-testid="drawer-result"]').text()).toContain('of ');
  });

  it('Cancel closes the name field without saving', async () => {
    const w = await mountChips({ slant: 'italic' });
    const create = vi.spyOn(client, 'createCollection');
    await saveButton(w)!.trigger('click');
    await flushPromises();
    await w
      .findAll('form.save button')
      .find((b) => b.text() === 'Cancel')!
      .trigger('click');
    await flushPromises();
    expect(nameField(w).exists()).toBe(false);
    expect(document.activeElement).toBe(saveButton(w)!.element);
    expect(create).not.toHaveBeenCalled();
  });
});

describe('Features folds (E61.4, board 20)', () => {
  const group = (w: VueWrapper) =>
    w.findAll('.facet').find((f) => f.attributes('aria-label') === 'Features')!;
  const rows = (w: VueWrapper) => group(w).findAll('button.fold-row');
  const chipNames = (w: VueWrapper) =>
    group(w)
      .findAll('button.chip')
      .filter((c) => isShown(c.element))
      .map((c) => c.attributes('title'));
  /** Shown unless an element on the way up is display: none (jsdom has no layout). */
  const isShown = (el: Element): boolean => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      if ((e as HTMLElement).style?.display === 'none') return false;
    }
    return true;
  };

  it('is one row, folded the first time: chevron, label, the number of features at its end', async () => {
    localStorage.clear();
    const w = await mountChips();
    const [row, ...rest] = rows(w);
    expect(rest).toHaveLength(0);
    expect(row!.attributes('aria-expanded')).toBe('false');
    expect(row!.find('.chevron').exists()).toBe(true);
    expect(row!.get('.fold-label').text()).toBe('Features');
    expect(row!.get('.fold-note').text()).toMatch(/^\d+$/);
    expect(group(w).findAll('button.chip')).toHaveLength(0);
    const body = document.getElementById(row!.attributes('aria-controls')!)!;
    expect(body).not.toBeNull();
    expect(isShown(body)).toBe(false);
  });

  it('opens on a press to the named chips and a folded "Stylistic sets and variants" row', async () => {
    localStorage.clear();
    const w = await mountChips();
    await rows(w)[0]!.trigger('click');
    const [outer, inner] = rows(w);
    expect(outer!.attributes('aria-expanded')).toBe('true');
    expect(chipNames(w)).toContain('liga');
    expect(chipNames(w)).not.toContain('ss01');
    expect(inner!.get('.fold-label').text()).toBe('Stylistic sets and variants');
    expect(inner!.attributes('aria-expanded')).toBe('false');
    expect(document.getElementById(inner!.attributes('aria-controls')!)).not.toBeNull();
    await inner!.trigger('click');
    expect(rows(w)[1]!.attributes('aria-expanded')).toBe('true');
    expect(chipNames(w)).toContain('ss01');
    // The outer note counts every feature, the inner one its own.
    expect(Number(rows(w)[0]!.get('.fold-note').text())).toBe(chipNames(w).length);
    expect(Number(rows(w)[1]!.get('.fold-note').text())).toBe(
      group(w).findAll('[data-testid="more-features-body"] button.chip').length,
    );
  });

  it('keeps both folds as a view preference across a restart', async () => {
    localStorage.clear();
    let w = await mountChips();
    await rows(w)[0]!.trigger('click');
    await rows(w)[1]!.trigger('click');
    w.unmount();
    w = await mountChips();
    expect(rows(w).map((r) => r.attributes('aria-expanded'))).toEqual(['true', 'true']);
    await rows(w)[0]!.trigger('click');
    w.unmount();
    w = await mountChips();
    expect(rows(w)[0]!.attributes('aria-expanded')).toBe('false');
  });

  it('never hides a chosen feature: a folded row says "N chosen" and shows the chosen chips', async () => {
    localStorage.clear();
    const w = await mountChips({ features: ['liga', 'ss01'] });
    const [outer] = rows(w);
    expect(outer!.attributes('aria-expanded')).toBe('false');
    expect(outer!.get('.fold-note').text()).toBe('2 chosen');
    expect(chipNames(w).sort()).toEqual(['liga', 'ss01']);
    expect(isShown(document.getElementById(outer!.attributes('aria-controls')!)!)).toBe(true);
    // Open: the named chips, then the inner row, folded, with its own chosen chip under it.
    await outer!.trigger('click');
    const inner = rows(w)[1]!;
    expect(inner.attributes('aria-expanded')).toBe('false');
    expect(inner.get('.fold-note').text()).toBe('1 chosen');
    expect(chipNames(w)).toContain('ss01');
  });

  it('gives focus to the folded row when its chosen chip is unchosen and leaves', async () => {
    localStorage.clear();
    const w = await mountChips({ features: ['liga'] });
    const chip = () =>
      group(w)
        .findAll('button.chip')
        .find((c) => c.attributes('title') === 'liga');
    (chip()!.element as HTMLElement).focus();
    await chip()!.trigger('click');
    await flushPromises();
    expect(chip()).toBeUndefined();
    expect(document.activeElement).toBe(rows(w)[0]!.element);
  });

  it('gives focus to the folded inner row when its chosen chip is unchosen and leaves', async () => {
    localStorage.clear();
    const w = await mountChips({ features: ['ss01'] });
    await rows(w)[0]!.trigger('click');
    const chip = () =>
      group(w)
        .findAll('button.chip')
        .find((c) => c.attributes('title') === 'ss01');
    expect(rows(w)[1]!.attributes('aria-expanded')).toBe('false');
    (chip()!.element as HTMLElement).focus();
    await chip()!.trigger('click');
    await flushPromises();
    expect(chipNames(w)).not.toContain('ss01');
    expect(document.activeElement).toBe(rows(w)[1]!.element);
  });

  it('draws both rows with one component and has no expander left', async () => {
    localStorage.clear();
    const w = await mountChips();
    await rows(w)[0]!.trigger('click');
    expect(w.findAllComponents({ name: 'FilterFoldRow' })).toHaveLength(2);
    expect(w.find('.expander').exists()).toBe(false);
  });
});
