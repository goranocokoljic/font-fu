import { flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClient, type FmClient } from '../api/client';
import { createMockClient } from '../api/mock';
import { useFamilyPageStore } from './familyPage';
import { useFontListStore } from './fontList';
import { useLibraryStore } from './library';
import { useRatingsStore } from './ratings';
import { useToastStore } from './toast';

let client: FmClient;

async function setup() {
  client = createMockClient({ extraFaces: 3, stylesPerFamily: 3 });
  setClient(client);
  const library = useLibraryStore();
  await library.load();
  return { library, list: useFontListStore(), ratings: useRatingsStore() };
}

beforeEach(() => setActivePinia(createPinia()));
afterEach(() => setClient(undefined));

describe('rating families (E60.2)', () => {
  it('rates every face of the selected families and the list shows it, 0 clears', async () => {
    const { library, list, ratings } = await setup();
    const [a, b] = library.families.map((f) => f.id);
    list.click(`family:${a}`);
    list.click(`family:${b}`, 'toggle');
    expect(list.selectedFamilies).toEqual([a, b]);

    expect(await ratings.rateFamilies(list.selectedFamilies, 4)).toBe(true);
    await flushPromises();
    const rating = (id: number) => library.families.find((f) => f.id === id)?.rating ?? null;
    expect([rating(a!), rating(b!)]).toEqual([4, 4]);
    const faces = (await client.getFamily(a!)).faces;
    expect(faces.every((f) => f.rating === 4)).toBe(true);

    await ratings.rateFamilies([a!], 0);
    await flushPromises();
    expect([rating(a!), rating(b!)]).toEqual([null, 4]);
  });

  it('shows the rating as soon as the API took it, and keeps the faces of other families', async () => {
    const { library, ratings } = await setup();
    const [a, b] = library.families.map((f) => f.id);
    const kept = await library.facesOf(b!);
    // The library's read of the change waits: the star does not.
    let release = (): void => undefined;
    const held = new Promise<void>((done) => (release = done));
    const list = client.listFamilies.bind(client);
    client.listFamilies = async (req) => {
      await held;
      return list(req);
    };
    expect(await ratings.rateFamilies([a!], 5)).toBe(true);
    expect(library.families.find((f) => f.id === a)?.rating).toBe(5);
    release();
    await flushPromises();
    expect(library.families.find((f) => f.id === a)?.rating).toBe(5);
    // A rating changes no other family: its faces are the ones it had, not fetched again.
    expect(library.faces.get(b!)).toBe(kept);
  });

  it('counts a style row as its family, once', async () => {
    const { library, list } = await setup();
    const family = library.families.find((f) => f.styleCount > 1)!;
    list.expand(family.id);
    await flushPromises();
    const styles = list.rows.filter((r) => r.kind === 'face' && r.family.id === family.id);
    expect(styles.length).toBeGreaterThan(1);
    list.click(styles[0]!.key);
    list.click(styles[1]!.key, 'toggle');
    list.click(`family:${family.id}`, 'toggle');
    expect(list.selectedFamilies).toEqual([family.id]);
  });

  it('rates nothing for no family and says a refused rating in a toast', async () => {
    const { ratings } = await setup();
    expect(await ratings.rateFamilies([], 3)).toBe(false);
    expect(await ratings.rateFamilies([9999], 3)).toBe(false);
    expect(useToastStore().toasts.length).toBe(1);
    expect(ratings.busy).toBe(false);
  });

  it('rates the family on its page, and the page shows the new rating', async () => {
    const { library } = await setup();
    const page = useFamilyPageStore();
    const id = library.families[1]!.id;
    await page.show(id);
    await page.rate(2);
    await flushPromises();
    expect(page.summary?.rating).toBe(2);
    await page.rate(0);
    await flushPromises();
    expect(page.summary?.rating ?? null).toBeNull();
  });
});
