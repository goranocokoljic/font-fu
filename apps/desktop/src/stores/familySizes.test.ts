import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { FAMILY_SIZES_STORAGE_KEY, normalizeFamilySizes, useFamilySizesStore } from './familySizes';

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe('the sizes of the family page', () => {
  it('starts the hero at 132 px', () => {
    expect(useFamilySizesStore().hero).toBe(132);
  });

  it('remembers the hero across a restart', () => {
    useFamilySizesStore().setHero(200);
    setActivePinia(createPinia());
    expect(useFamilySizesStore().hero).toBe(200);
    expect(JSON.parse(localStorage.getItem(FAMILY_SIZES_STORAGE_KEY) ?? '{}')).toEqual({
      hero: 200,
      styles: 38,
    });
  });

  it('keeps the hero in range and on a step', () => {
    const store = useFamilySizesStore();
    store.setHero(1000);
    expect(store.hero).toBe(240);
    store.setHero(1);
    expect(store.hero).toBe(48);
    store.setHero(97);
    expect(store.hero).toBe(96);
  });

  it('repairs a bad saved value', () => {
    expect(normalizeFamilySizes({ hero: 'big', styles: 'small' })).toEqual({
      hero: 132,
      styles: 38,
    });
    expect(normalizeFamilySizes(null)).toEqual({ hero: 132, styles: 38 });
    localStorage.setItem(FAMILY_SIZES_STORAGE_KEY, '{not json');
    setActivePinia(createPinia());
    expect(useFamilySizesStore().hero).toBe(132);
  });

  it('starts the Styles rows at 38 px, apart from the hero (E60.5)', () => {
    const store = useFamilySizesStore();
    expect(store.styles).toBe(38);
    store.setStyles(90);
    expect(store.styles).toBe(90);
    expect(store.hero).toBe(132);
    store.setHero(200);
    expect(store.styles).toBe(90);
  });

  it('remembers the Styles rows across a restart, in range and on a step', () => {
    const store = useFamilySizesStore();
    store.setStyles(500);
    expect(store.styles).toBe(120);
    store.setStyles(3);
    expect(store.styles).toBe(16);
    store.setStyles(57);
    setActivePinia(createPinia());
    expect(useFamilySizesStore().styles).toBe(58);
    expect(useFamilySizesStore().hero).toBe(132);
  });

  it('keeps a saved hero when the Styles size is missing (a set saved before E60.5)', () => {
    localStorage.setItem(FAMILY_SIZES_STORAGE_KEY, JSON.stringify({ hero: 180 }));
    setActivePinia(createPinia());
    expect(useFamilySizesStore().hero).toBe(180);
    expect(useFamilySizesStore().styles).toBe(38);
  });
});
