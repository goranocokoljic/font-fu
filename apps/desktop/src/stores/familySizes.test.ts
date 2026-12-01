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
    expect(normalizeFamilySizes({ hero: 'big' })).toEqual({ hero: 132 });
    expect(normalizeFamilySizes(null)).toEqual({ hero: 132 });
    localStorage.setItem(FAMILY_SIZES_STORAGE_KEY, '{not json');
    setActivePinia(createPinia());
    expect(useFamilySizesStore().hero).toBe(132);
  });
});
