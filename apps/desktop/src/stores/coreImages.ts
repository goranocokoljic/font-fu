// Lines of text the core drew (`render_preview`) for faces the webview did not load
// (E65.5, E65.7). An image is asked for once for a face, text, size and colour, shared by
// every place that shows it, and kept after the last one lets it go, as the grid's
// thumbnails are kept. At most `MAX_RENDERS` renders run at once; one nobody waits for any
// more (its row scrolled away) is not started.
import { defineStore } from 'pinia';
import { onScopeDispose, ref, shallowReactive, watch } from 'vue';
import { useClient } from '../api/client';
import type { AxisValue, FaceId, FeatureSetting, PreviewRequest } from '../api/types';
import { useLibraryStore } from './library';
import { deviceScale, MAX_RENDERS, MAX_THUMBNAILS } from './thumbnails';

/** What the core is asked to draw. */
export interface CoreText {
  face: FaceId;
  text: string;
  /** The specimen's font size, in CSS px. */
  sizePx: number;
  /** Coordinates away from the axes' defaults. */
  variations?: readonly AxisValue[];
  /** Features switched away from their default. */
  features?: readonly FeatureSetting[];
}

/** An image the core drew: an object URL and its size in CSS px. */
export interface CoreImage {
  url: string;
  width: number;
  height: number;
}

/** The core's answer: the image, or its error when it cannot draw the text either. */
export interface CoreAnswer {
  image: CoreImage | null;
  error: unknown;
}

/** The PNG bytes kept for images no place shows; the core's PNGs are not compressed. */
export const MAX_IDLE_BYTES = 32 * 1024 * 1024;

/**
 * Renders that start at once: every sample of a view at rest (four families of six sizes in the
 * waterfall, some more). After them one starts each `RENDER_EVERY_MS`, so rows that fly by cost
 * the scroll nothing: by the time it is their turn they are gone, and they are not drawn.
 */
export const RENDER_BURST = 36;
export const RENDER_EVERY_MS = 25;

/** The sizes `render_preview` takes, in px. */
const MIN_PX = 8;
const MAX_PX = 300;

interface Entry {
  req: PreviewRequest;
  /** Device px per CSS px of the image. */
  ratio: number;
  refs: number;
  bytes: number;
  /** Waits in the queue or runs. */
  busy: boolean;
  /** The library changed while it ran: its file may be another one by now. */
  stale: boolean;
}

export const useCoreImagesStore = defineStore('coreImages', () => {
  const answers = shallowReactive(new Map<string, CoreAnswer>());
  /** Faces the core could not draw either, with its error. */
  const undrawable = shallowReactive(new Map<FaceId, unknown>());
  const entries = new Map<string, Entry>();
  /** Entries no place shows, oldest first. */
  const idle = new Set<string>();
  let idleBytes = 0;
  let queue: string[] = [];
  let running = 0;
  /** Renders that may start now, as of `countedAt`. */
  let starts = RENDER_BURST;
  let countedAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  onScopeDispose(() => clearTimeout(timer));

  // The webview's zoom is part of its pixel ratio, and a window can move to another screen.
  const scale = ref(deviceScale());
  const onResize = () => (scale.value = deviceScale());
  window.addEventListener('resize', onResize);
  onScopeDispose(() => window.removeEventListener('resize', onResize));

  /** Asks for `text` in `foreground` and holds it; every call needs one `release` of its key. */
  function hold(text: CoreText, foreground: string | undefined): string {
    // Read now too: the webview's zoom can change without a resize.
    scale.value = deviceScale();
    const px = Math.min(MAX_PX, Math.max(MIN_PX, Math.round(text.sizePx * scale.value)));
    const req: PreviewRequest = { face: text.face, text: text.text, sizePx: px };
    if (text.variations?.length) req.variations = [...text.variations];
    if (text.features?.length) req.features = [...text.features];
    if (foreground) req.foreground = foreground;
    const ratio = px / text.sizePx;
    const key = JSON.stringify([req, ratio]);
    let entry = entries.get(key);
    if (!entry) {
      entry = { req, ratio, refs: 0, bytes: 0, busy: false, stale: false };
      entries.set(key, entry);
      ask(key, entry);
    }
    if (idle.delete(key)) idleBytes -= entry.bytes;
    entry.refs += 1;
    pump();
    return key;
  }

  function release(key: string): void {
    const entry = entries.get(key);
    if (!entry || entry.refs === 0) return;
    entry.refs -= 1;
    if (entry.refs > 0) return;
    idle.add(key);
    idleBytes += entry.bytes;
    trim();
  }

  const answer = (key: string): CoreAnswer | undefined => answers.get(key);

  function ask(key: string, entry: Entry): void {
    if (entry.busy) {
      entry.stale = !queue.includes(key);
      return;
    }
    entry.busy = true;
    queue.push(key);
  }

  function drop(key: string): void {
    const entry = entries.get(key);
    if (!entry) return;
    if (idle.delete(key)) idleBytes -= entry.bytes;
    entries.delete(key);
    if (entry.busy) queue = queue.filter((k) => k !== key);
    const image = answers.get(key)?.image;
    if (image) URL.revokeObjectURL(image.url);
    answers.delete(key);
  }

  function trim(): void {
    for (const key of idle) {
      if (entries.size <= MAX_THUMBNAILS && idleBytes <= MAX_IDLE_BYTES) return;
      drop(key);
    }
  }

  function settle(key: string, entry: Entry, next: CoreAnswer, bytes: number): void {
    entry.busy = false;
    const old = answers.get(key)?.image;
    if (old) URL.revokeObjectURL(old.url);
    if (idle.has(key)) idleBytes += bytes - entry.bytes;
    entry.bytes = bytes;
    if (next.error === null) undrawable.delete(entry.req.face);
    else undrawable.set(entry.req.face, next.error);
    answers.set(key, next);
    if (entry.stale) {
      entry.stale = false;
      ask(key, entry);
    }
    trim();
  }

  /** Takes one start; false when none is left, and `pump` runs again when one is. */
  function mayStart(): boolean {
    const now = performance.now();
    const gained = Math.floor((now - countedAt) / RENDER_EVERY_MS);
    if (gained > 0) {
      starts = Math.min(RENDER_BURST, starts + gained);
      countedAt = starts === RENDER_BURST ? now : countedAt + gained * RENDER_EVERY_MS;
    }
    if (starts === 0) {
      timer ??= setTimeout(() => {
        timer = undefined;
        pump();
      }, RENDER_EVERY_MS);
      return false;
    }
    starts -= 1;
    return true;
  }

  function pump(): void {
    while (running < MAX_RENDERS && queue.length) {
      const key = queue.shift()!;
      const entry = entries.get(key);
      if (!entry) continue;
      if (entry.refs === 0) {
        drop(key);
        continue;
      }
      if (!mayStart()) {
        queue.unshift(key);
        return;
      }
      running += 1;
      void useClient()
        .renderPreview(entry.req)
        .then(
          (drawn) => {
            // Dropped while it ran: nobody would revoke the URL.
            if (entries.get(key) !== entry) return;
            const blob = new Blob([drawn.png as Uint8Array<ArrayBuffer>], { type: 'image/png' });
            const image = {
              url: URL.createObjectURL(blob),
              width: drawn.width / entry.ratio,
              height: drawn.height / entry.ratio,
            };
            settle(key, entry, { image, error: null }, drawn.png.byteLength);
          },
          (error: unknown) => {
            if (entries.get(key) !== entry) return;
            settle(key, entry, { image: null, error: error ?? new Error('render_preview') }, 0);
          },
        )
        .finally(() => {
          running -= 1;
          pump();
        });
    }
  }

  /**
   * The library changed, so a face's file may have: what no place shows is dropped, what one
   * shows is asked for again and stays until the new image is there.
   */
  function refresh(): void {
    for (const key of [...idle]) drop(key);
    const shown = new Set<FaceId>();
    for (const [key, entry] of entries) {
      shown.add(entry.req.face);
      ask(key, entry);
    }
    for (const face of [...undrawable.keys()]) if (!shown.has(face)) undrawable.delete(face);
    pump();
  }
  watch(() => useLibraryStore().families, refresh);

  return { scale, undrawable, hold, release, answer };
});
