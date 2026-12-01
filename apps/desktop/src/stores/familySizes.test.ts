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
      text: [12, 17, 24],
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
    expect(normalizeFamilySizes({ hero: 'big', styles: 'small', text: 'tall' })).toEqual({
      hero: 132,
      styles: 38,
      text: [12, 17, 24],
    });
    expect(normalizeFamilySizes(null)).toEqual({ hero: 132, styles: 38, text: [12, 17, 24] });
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

  it('starts the Text columns at 12, 17 and 24 px (E60.6)', () => {
    const store = useFamilySizesStore();
    expect(store.text).toEqual([12, 17, 24]);
    expect(store.textOffDefault).toBe(false);
  });

  it('changes one Text column alone, clamped to 8 to 72 px on whole pixels', () => {
    const store = useFamilySizesStore();
    store.setText(1, 20);
    expect(store.text).toEqual([12, 20, 24]);
    store.setText(0, 3);
    expect(store.text).toEqual([8, 20, 24]);
    store.setText(2, 99);
    expect(store.text).toEqual([8, 20, 72]);
    store.setText(1, 30.6);
    expect(store.text).toEqual([8, 31, 72]);
    store.setText(5, 40);
    expect(store.text).toEqual([8, 31, 72]);
    expect(store.hero).toBe(132);
    expect(store.styles).toBe(38);
  });

  it('keeps the columns in their order whatever the numbers are', () => {
    const store = useFamilySizesStore();
    store.setText(0, 60);
    store.setText(2, 9);
    expect(store.text).toEqual([60, 17, 9]);
  });

  it('remembers the Text columns across a restart and repairs a bad saved set', () => {
    useFamilySizesStore().setText(1, 22);
    setActivePinia(createPinia());
    expect(useFamilySizesStore().text).toEqual([12, 22, 24]);
    expect(normalizeFamilySizes({ text: [100, 'x'] }).text).toEqual([72, 17, 24]);
    localStorage.setItem(FAMILY_SIZES_STORAGE_KEY, JSON.stringify({ hero: 180, styles: 40 }));
    setActivePinia(createPinia());
    expect(useFamilySizesStore().text).toEqual([12, 17, 24]);
  });

  it('resets the three Text columns, and only says it is off the default while it is', () => {
    const store = useFamilySizesStore();
    store.setText(2, 30);
    expect(store.textOffDefault).toBe(true);
    store.setHero(200);
    store.resetText();
    expect(store.text).toEqual([12, 17, 24]);
    expect(store.textOffDefault).toBe(false);
    expect(store.hero).toBe(200);
    setActivePinia(createPinia());
    expect(useFamilySizesStore().text).toEqual([12, 17, 24]);
  });
});
