import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, ref } from 'vue';
import { setClient } from '../api/client';
import { createMockClient } from '../api/mock';
import { COLLECTION_MIME } from '../list/drag';
import { useFontDragStore } from '../stores/fontDrag';
import { useDragScroll } from './useDragScroll';

let w: VueWrapper | null = null;
let area: HTMLElement;
/** The frames asked for; `step(ms)` runs the waiting one `ms` later. */
let frames: FrameRequestCallback[] = [];
let now = 0;
function step(ms: number): void {
  now += ms;
  frames.splice(0).forEach((f) => f(now));
}
const over = (y: number, x = 50) =>
  document.dispatchEvent(new MouseEvent('dragover', { clientX: x, clientY: y }));

/** An area 200 × 400 px at the window's corner, with `content` px in it. */
function open(content = 1000): void {
  const Area = defineComponent(() => {
    const el = ref<HTMLElement | null>(null);
    useDragScroll(el);
    return () => h('nav', { ref: el });
  });
  w = mount(Area, { attachTo: document.body });
  area = w.element as HTMLElement;
  area.getBoundingClientRect = () => new DOMRect(0, 0, 200, 400);
  Object.defineProperty(area, 'scrollHeight', { value: content });
  Object.defineProperty(area, 'clientHeight', { value: 400 });
}
function startFonts(): void {
  const e = { clientX: 500, clientY: 200, dataTransfer: { setDragImage: vi.fn() } };
  useFontDragStore().start(e as unknown as DragEvent, ['face:1'], { name: 'Lora', face: 1 });
}

beforeEach(() => {
  setActivePinia(createPinia());
  setClient(createMockClient());
  frames = [];
  now = 1000;
  vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
});
afterEach(() => {
  useFontDragStore().end();
  w?.unmount();
  w = null;
  setClient(undefined);
  vi.unstubAllGlobals();
});

describe('useDragScroll (E63.4)', () => {
  it('scrolls one step per frame during a font drag near an edge, as fast as the edge is near', () => {
    open();
    startFonts();
    over(400);
    expect(frames).toHaveLength(1);
    step(16);
    expect(area.scrollTop).toBe(0);
    step(20);
    expect(area.scrollTop).toBeCloseTo(12);
    step(20);
    expect(area.scrollTop).toBeCloseTo(24);
    // Half way into the zone: half the speed. More moves in a frame are still one step.
    over(384);
    over(384);
    expect(frames).toHaveLength(1);
    step(20);
    expect(area.scrollTop).toBeCloseTo(30);
    // The other edge scrolls back.
    over(0);
    step(20);
    expect(area.scrollTop).toBeCloseTo(18);
  });

  it('is never faster than its own speed, also when the webview scrolls the area too', () => {
    open();
    startFonts();
    over(400);
    step(16);
    step(20);
    area.scrollTop += 100;
    step(20);
    expect(area.scrollTop).toBeCloseTo(24);
  });

  it("stops at the list's end, out of the zone, out of the area and when the drag ends", () => {
    open(410);
    startFonts();
    over(400);
    step(16);
    step(50);
    expect(area.scrollTop).toBe(10);
    expect(frames).toHaveLength(0);
    for (const leave of [
      () => over(200),
      () => over(2, 300),
      () => useFontDragStore().end(),
      () => document.dispatchEvent(new Event('dragend')),
    ]) {
      useFontDragStore().end();
      startFonts();
      area.scrollTop = 10;
      over(2);
      step(16);
      expect(frames).toHaveLength(1);
      leave();
      step(16);
      expect(area.scrollTop).toBe(10);
      expect(frames).toHaveLength(0);
    }
  });

  it('scrolls for a dragged collection, and for no other drag', () => {
    open();
    const dragstart = (types: string[]) =>
      document.dispatchEvent(Object.assign(new Event('dragstart'), { dataTransfer: { types } }));
    dragstart(['Files']);
    over(400);
    expect(frames).toHaveLength(0);
    dragstart([COLLECTION_MIME]);
    over(400);
    step(16);
    step(20);
    expect(area.scrollTop).toBeCloseTo(12);
    document.dispatchEvent(new Event('dragend'));
    over(400);
    expect(frames).toHaveLength(0);
  });
});
