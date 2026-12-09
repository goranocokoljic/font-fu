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

  it('reads only the rated family again, not the list, the sources or the problems', async () => {
    const { library, ratings } = await setup();
    const [a, b] = library.families.map((f) => f.id);
    const untouched = library.families.find((f) => f.id === b);
    const calls: string[] = [];
    for (const name of ['listFamilies', 'getFamily', 'listSources', 'listProblems'] as const) {
      const real = client[name].bind(client) as (...args: unknown[]) => Promise<unknown>;
      (client as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
        calls.push(name);
        return real(...args);
      };
    }

    expect(await ratings.rateFamilies([a!], 4)).toBe(true);
    await flushPromises();
    expect(calls).toEqual(['getFamily']);
    expect(library.families.find((f) => f.id === a)?.rating).toBe(4);
    expect(library.families.find((f) => f.id === b)).toBe(untouched);
    // The list has the rating now: nothing is held over it any more.
    expect(library.withHeldRatings(library.families)).toBe(library.families);
  });

  it('shows the rating at the click, through a slow write and a slow read of the list', async () => {
    const { library, list: shown, ratings } = await setup();
    const [a, b] = library.families.map((f) => f.id);
    const kept = await library.facesOf(b!);
    const rating = () => shown.families.find((f) => f.id === a)?.rating ?? null;
    const listedOnce = library.families;
    // The API answers one call at a time: the write waits, and so does the list's read.
    const gate = () => {
      let open = (): void => undefined;
      const wait = new Promise<void>((done) => (open = done));
      return { open, wait };
    };
    const [write, read] = [gate(), gate()];
    const update = client.updateUserMeta.bind(client);
    client.updateUserMeta = async (req) => {
      await write.wait;
      return update(req);
    };
    const list = client.listFamilies.bind(client);
    client.listFamilies = async (req) => {
      await read.wait;
      return list(req);
    };
    const rated = ratings.rateFamilies([a!], 5);
    expect(rating()).toBe(5);
    // The library's own list is untouched: nothing that watches it reads the library again.
    expect(library.families).toBe(listedOnce);
    write.open();
    expect(await rated).toBe(true);
    expect(rating()).toBe(5);
    read.open();
    await flushPromises();
    expect(rating()).toBe(5);
    // A rating changes no other family: its faces are the ones it had, not fetched again.
    expect(library.faces.get(b!)).toBe(kept);

    // A second click clears it, at once too.
    void ratings.rateFamilies([a!], 0);
    expect(rating()).toBeNull();
    await flushPromises();
    expect(rating()).toBeNull();
  });

  it('shows the rating the list has again when the write is refused', async () => {
    const { library, list: shown, ratings } = await setup();
    const a = library.families[0]!.id;
    client.updateUserMeta = () => Promise.reject({ code: 'io', message: 'no' });
    const rated = ratings.rateFamilies([a], 4);
    expect(shown.families[0]!.rating).toBe(4);
    expect(await rated).toBe(false);
    expect(shown.families[0]!.rating ?? null).toBeNull();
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

  it('keeps the rating over a list read that started before the write, until the next read', async () => {
    const { library } = await setup();
    const [a] = library.families.map((f) => f.id);
    const listed = () => library.families.find((f) => f.id === a)?.rating ?? null;
    const shown = () =>
      library.withHeldRatings(library.families).find((f) => f.id === a)?.rating ?? null;
    let open = (): void => undefined;
    const wait = new Promise<void>((done) => (open = done));
    const list = client.listFamilies.bind(client);
    client.listFamilies = async (req) => {
      // What the library had when the read started; the answer comes late.
      const read = await list(req);
      await wait;
      return read;
    };
    const older = library.refresh();
    const hold = library.holdRating([a!], 5);
    expect(shown()).toBe(5);
    hold.written();
    open();
    await older;
    await flushPromises();
    // The older read lands with the rating from before the click, and cannot undo the click.
    expect(listed()).toBeNull();
    expect(shown()).toBe(5);
    // A read that started after the write takes over: nothing is held over it.
    await library.refresh();
    await flushPromises();
    expect(library.withHeldRatings(library.families)).toBe(library.families);
  });
});
