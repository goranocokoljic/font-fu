import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, type Component } from 'vue';
import { setClient, type FmClient } from '../api/client';
import {
  createMockClient,
  mockDuplicateSets,
  mockFolderPairArchive,
  mockFolderPairCopies,
} from '../api/mock';
import { setLocale } from '../i18n';
import { RANGE_REST_MS } from '../list/rangeRest';
import { createAppRouter } from '../router';
import { useDuplicatesStore } from '../stores/duplicates';
import DuplicatesFolders from './DuplicatesFolders.vue';
import DuplicatesQueue from './DuplicatesQueue.vue';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }));

// The lists of the Duplicates module ask for the page they rest on (E65.9): 500 sets and a
// few hundred folder pairs, 100 a page.
let client: FmClient;
let wrapper: VueWrapper | undefined;

beforeEach(() => {
  setLocale('en');
  setActivePinia(createPinia());
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  setClient(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mountIt(component: Component, props: Record<string, unknown>) {
  const router = createAppRouter();
  await router.push('/duplicates');
  wrapper = mount(component, { props, global: { plugins: [router] }, attachTo: document.body });
  await flushPromises();
  await vi.advanceTimersByTimeAsync(RANGE_REST_MS);
  return wrapper;
}

async function scroll(el: Element, top: number): Promise<void> {
  el.scrollTop = top;
  el.dispatchEvent(new Event('scroll'));
  await nextTick();
}

describe('the queue of sets', () => {
  const ROW = 64;
  async function queue() {
    client = createMockClient({ extraFaces: 500, copies: mockDuplicateSets(500) });
    setClient(client);
    const store = useDuplicatesStore();
    await store.reload(0);
    const list = vi.spyOn(client, 'listDuplicateSets');
    const w = await mountIt(DuplicatesQueue, { languages: [], trash: 'Trash' });
    expect(store.total).toBe(500);
    expect(list).not.toHaveBeenCalled();
    const offsets = () => list.mock.calls.map(([req]) => req.page?.offset);
    const row = (i: number) => w.find(`[data-index="${i}"]`);
    return { store, w, offsets, row, rows: w.get('.rows').element };
  }

  it('asks for the page it rests on, not for the pages it passes', async () => {
    const { store, offsets, row, rows } = await queue();
    // Through pages 1 to 3, with less than the rest between two moves.
    for (const at of [120, 220, 320, 440]) {
      await scroll(rows, at * ROW);
      await vi.advanceTimersByTimeAsync(RANGE_REST_MS - 1);
    }
    expect(offsets()).toEqual([]);
    expect(row(440).text()).toBe('Loading…');
    const place = row(440).attributes('style');

    await vi.advanceTimersByTimeAsync(1);
    await flushPromises();
    expect(offsets()).toEqual([400]);
    expect(row(440).text()).toContain(store.at(440)!.postscriptName!);
    // The row stays where it was.
    expect(row(440).attributes('style')).toBe(place);
  });

  it('a scroll within the same rows does not put the request off', async () => {
    const { offsets, rows } = await queue();
    await scroll(rows, 250 * ROW);
    await vi.advanceTimersByTimeAsync(RANGE_REST_MS - 20);
    await scroll(rows, 250 * ROW + 5);
    await vi.advanceTimersByTimeAsync(20);
    expect(offsets()).toEqual([200]);
  });

  it('a click on a row and the keys ask for their page at once', async () => {
    const { store, w, offsets, row, rows } = await queue();
    await scroll(rows, 250 * ROW);
    await row(250).trigger('click');
    expect(offsets()).toEqual([200]);
    await flushPromises();
    expect(store.cursor).toBe(250);

    await store.select(199);
    expect(offsets()).toEqual([200, 100]);
    await store.select(299);
    await w.trigger('keydown', { key: 'ArrowDown' });
    expect(offsets()).toEqual([200, 100, 300]);
    await flushPromises();
    expect(store.cursor).toBe(300);
  });

  it('a new order asks for the rows in view again, though the range stays the same', async () => {
    const { store, offsets, row, rows } = await queue();
    await scroll(rows, 250 * ROW);
    await vi.advanceTimersByTimeAsync(RANGE_REST_MS);
    expect(offsets()).toEqual([200]);
    await store.setSort('copies');
    expect(rows.scrollTop).toBe(250 * ROW);
    expect(row(250).text()).toBe('Loading…');
    await vi.advanceTimersByTimeAsync(RANGE_REST_MS);
    await flushPromises();
    expect(offsets()).toEqual([200, 0, 200]);
    expect(row(250).text()).toContain(store.at(250)!.postscriptName!);
  });

  it('opened again without the page of its first rows, asks for it', async () => {
    const { store, w, offsets } = await queue();
    w.unmount();
    // A decision at set 250 drops the pages and reads that set's page only.
    await store.reload(250);
    expect(offsets()).toEqual([200]);
    // The list has the height the range starts with, so the range does not change.
    const again = await mountIt(DuplicatesQueue, { languages: [], trash: 'Trash' });
    await flushPromises();
    expect(offsets()).toEqual([200, 0]);
    expect(again.get('[data-index="0"]').text()).toContain(store.at(0)!.postscriptName!);
  });

  it('asks for nothing after it is gone', async () => {
    const { w, offsets, rows } = await queue();
    await scroll(rows, 250 * ROW);
    w.unmount();
    wrapper = undefined;
    await vi.advanceTimersByTimeAsync(RANGE_REST_MS * 2);
    expect(offsets()).toEqual([]);
  });
});

describe('the folder pairs', () => {
  const CARD = 288;
  async function folders() {
    client = createMockClient({
      extraFaces: 18,
      copies: [...mockFolderPairCopies, ...mockFolderPairArchive],
    });
    setClient(client);
    const list = vi.spyOn(client, 'listFolderPairs');
    const store = useDuplicatesStore();
    const w = await mountIt(DuplicatesFolders, { trash: 'Trash' });
    expect(store.pairTotal).toBeGreaterThan(200);
    const offsets = () => list.mock.calls.map(([req]) => req.page?.offset);
    expect(offsets()).toEqual([0]);
    return { store, w, offsets };
  }

  it('ask for the page the list rests on, not for the page it passes', async () => {
    const { store, w, offsets } = await folders();
    const last = store.pairTotal! - 1;
    await scroll(w.element, 150 * CARD);
    await vi.advanceTimersByTimeAsync(RANGE_REST_MS - 1);
    await scroll(w.element, last * CARD);
    await vi.advanceTimersByTimeAsync(RANGE_REST_MS - 1);
    expect(offsets()).toEqual([0]);
    expect(w.find(`[data-index="${last}"]`).exists()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await flushPromises();
    expect(offsets()).toEqual([0, 200]);
    expect(w.find(`[data-index="${last}"]`).exists()).toBe(true);
  });

  it('a key asks for its page at once', async () => {
    const { w, offsets } = await folders();
    await w.get('[data-index="0"]').trigger('keydown', { key: 'End' });
    expect(offsets()).toEqual([0, 200]);
  });
});
