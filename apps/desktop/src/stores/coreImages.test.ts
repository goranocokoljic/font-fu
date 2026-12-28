// The core's images of faces the webview did not load (E65.7): asked for once, shared, kept
// after the last place lets them go, bounded, and drawn again when the library changes.
import { flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClient } from '../api/client';
import { createMockClient } from '../api/mock';
import type { PreviewBytes } from '../api/preview';
import type { PreviewRequest } from '../api/types';
import { MAX_IDLE_BYTES, RENDER_BURST, RENDER_EVERY_MS, useCoreImagesStore } from './coreImages';
import { useLibraryStore } from './library';
import { MAX_RENDERS, MAX_THUMBNAILS } from './thumbnails';

let asked: { req: PreviewRequest; done: (png?: Uint8Array) => void; fail: (e: unknown) => void }[];
const text = (face: number, sizePx = 20) => ({ face, text: 'Ag', sizePx });

beforeEach(() => {
  setActivePinia(createPinia());
  asked = [];
  setClient({
    ...createMockClient(),
    renderPreview: (req) =>
      new Promise<PreviewBytes>((resolve, reject) =>
        asked.push({
          req,
          done: (png = new Uint8Array(4)) => resolve({ width: 40, height: 20, png }),
          fail: reject,
        }),
      ),
  });
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  setClient(undefined);
  vi.unstubAllGlobals();
});

describe('coreImages', () => {
  it('asks once for a face, text, size and colour, and keeps the image after the last release', async () => {
    const images = useCoreImagesStore();
    const a = images.hold(text(1), '#1a1a1a');
    const b = images.hold(text(1), '#1a1a1a');
    expect(b).toBe(a);
    expect(asked).toHaveLength(1);
    asked[0]!.done();
    await flushPromises();
    expect(images.answer(a)?.image).toEqual({ url: 'blob:1', width: 40, height: 20 });
    images.release(a);
    images.release(b);
    // Scrolled back: no second request.
    images.hold(text(1), '#1a1a1a');
    expect(asked).toHaveLength(1);
    expect(images.answer(a)?.image?.url).toBe('blob:1');
    // The other theme and another size are other images.
    images.hold(text(1), '#ececec');
    images.hold(text(1, 28), '#1a1a1a');
    expect(asked.map((q) => [q.req.foreground, q.req.sizePx])).toEqual([
      ['#1a1a1a', 20],
      ['#ececec', 20],
      ['#1a1a1a', 28],
    ]);
  });

  it('runs a few renders at once and never starts one whose row scrolled away', async () => {
    const images = useCoreImagesStore();
    const keys = Array.from({ length: 20 }, (_, i) => images.hold(text(i + 1), undefined));
    expect(asked).toHaveLength(MAX_RENDERS);
    for (const key of keys.slice(MAX_RENDERS, 19)) images.release(key);
    asked[0]!.done();
    await flushPromises();
    expect(asked.map((q) => q.req.face)).toEqual([1, 2, 3, 4, 5, 6, 20]);
  });

  it('asks again for a row that came back before its turn, and only once', async () => {
    const images = useCoreImagesStore();
    for (let i = 1; i <= MAX_RENDERS; i++) images.hold(text(i), undefined);
    images.release(images.hold(text(50), undefined));
    images.hold(text(50), undefined);
    for (const q of [...asked]) q.done();
    await flushPromises();
    expect(asked.filter((q) => q.req.face === 50)).toHaveLength(1);
  });

  it('drops the oldest images no place shows past the limit, never one that is shown', async () => {
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += RENDER_EVERY_MS));
    const images = useCoreImagesStore();
    const shown = images.hold(text(9999), undefined);
    asked[0]!.done();
    await flushPromises();
    const keys: string[] = [];
    for (let i = 1; i <= MAX_THUMBNAILS; i++) {
      const key = images.hold(text(i), undefined);
      asked.at(-1)!.done();
      await flushPromises();
      images.release(key);
      keys.push(key);
    }
    expect(images.answer(keys[0]!)).toBeUndefined();
    expect(images.answer(keys[1]!)).toBeDefined();
    expect(images.answer(shown)).toBeDefined();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:2');
    clock.mockRestore();
  });

  it('draws a screen of samples at once, then one at a time: rows that fly by are not drawn', async () => {
    vi.useFakeTimers();
    try {
      const images = useCoreImagesStore();
      // Every render answers at once, so only the pace holds them back.
      const answerAll = async () => {
        for (let i = 0; i < asked.length; i++) {
          asked[i]!.done();
          await vi.advanceTimersByTimeAsync(0);
        }
      };
      const keys = Array.from({ length: RENDER_BURST + 60 }, (_, i) =>
        images.hold(text(i + 1), undefined),
      );
      await answerAll();
      expect(asked).toHaveLength(RENDER_BURST);
      // All but the last two scrolled away before their turn.
      for (const key of keys.slice(RENDER_BURST, -2)) images.release(key);
      await vi.advanceTimersByTimeAsync(RENDER_EVERY_MS);
      await answerAll();
      expect(asked).toHaveLength(RENDER_BURST + 1);
      await vi.advanceTimersByTimeAsync(RENDER_EVERY_MS);
      await answerAll();
      expect(asked.slice(RENDER_BURST).map((q) => q.req.face)).toEqual([
        RENDER_BURST + 59,
        RENDER_BURST + 60,
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('bounds the bytes of the images no place shows', async () => {
    const images = useCoreImagesStore();
    const big = { byteLength: MAX_IDLE_BYTES * 0.4, length: 0 } as Uint8Array;
    const keys: string[] = [];
    for (const face of [1, 2, 3]) {
      keys.push(images.hold(text(face), undefined));
      asked.at(-1)!.done(big);
      await flushPromises();
    }
    // All three are shown: nothing is dropped.
    expect(keys.every((k) => images.answer(k))).toBe(true);
    for (const key of keys) images.release(key);
    expect(keys.map((k) => images.answer(k) !== undefined)).toEqual([false, true, true]);
  });

  it('keeps the core’s error, does not ask again, and says which face cannot be drawn', async () => {
    const images = useCoreImagesStore();
    const error = { code: 'face.malformed', message: 'x', detail: null };
    const key = images.hold(text(3), undefined);
    asked[0]!.fail(error);
    await flushPromises();
    expect(images.answer(key)).toEqual({ image: null, error });
    expect(images.undrawable.get(3)).toEqual(error);
    images.release(key);
    images.hold(text(3), undefined);
    expect(asked).toHaveLength(1);
  });

  it('a library change drops what is not shown and draws what is shown again', async () => {
    const images = useCoreImagesStore();
    const shown = images.hold(text(1), undefined);
    const gone = images.hold(text(2), undefined);
    for (const q of asked) q.done();
    await flushPromises();
    images.release(gone);
    useLibraryStore().families = [];
    await flushPromises();
    expect(images.answer(gone)).toBeUndefined();
    // The old image stays until the new one is there.
    expect(images.answer(shown)?.image?.url).toBe('blob:1');
    expect(asked).toHaveLength(3);
    asked[2]!.done();
    await flushPromises();
    expect(images.answer(shown)?.image?.url).toBe('blob:3');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  });

  it('draws again when the library changed while the core was drawing', async () => {
    const images = useCoreImagesStore();
    images.hold(text(1), undefined);
    useLibraryStore().families = [];
    await flushPromises();
    asked[0]!.done();
    await flushPromises();
    expect(asked).toHaveLength(2);
  });
});
