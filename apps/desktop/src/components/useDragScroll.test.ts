import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h, nextTick, ref } from 'vue';
import { setClient } from '../api/client';
import { createMockClient } from '../api/mock';
import { COLLECTION_MIME, FONTS_MIME } from '../list/drag';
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

  describe('tells the rows that pass under a still pointer', () => {
    let events: string[] = [];
    const rows: HTMLElement[] = [];
    let under: HTMLElement;

    function listen(el: HTMLElement, name: string): void {
      el.addEventListener('dragover', (e) => {
        if (!(e as DragEvent).dataTransfer?.types.includes(FONTS_MIME)) return;
        events.push(`over ${name}`);
      });
      el.addEventListener('dragleave', () => events.push(`leave ${name}`));
    }

    beforeEach(() => {
      vi.stubGlobal(
        'DataTransfer',
        class {
          types: string[] = [];
          setData(type: string): void {
            this.types.push(type);
          }
        },
      );
      vi.stubGlobal(
        'DragEvent',
        class extends MouseEvent {
          dataTransfer: DataTransfer | null;
          constructor(type: string, init: DragEventInit = {}) {
            super(type, init);
            this.dataTransfer = init.dataTransfer ?? null;
          }
        },
      );
      open();
      rows.length = 0;
      for (const name of ['A', 'B']) {
        const row = document.createElement('p');
        area.append(row);
        listen(row, name);
        rows.push(row);
      }
      document.elementFromPoint = () => under;
      startFonts();
      // The webview itself is over A; the list scrolls and B comes under the pointer.
      under = rows[0]!;
      under.dispatchEvent(new MouseEvent('dragover', { clientX: 50, clientY: 400, bubbles: true }));
      step(16);
      under = rows[1]!;
      events = [];
      step(16);
      expect(events).toEqual(['leave A', 'over B']);
      events = [];
    });
    afterEach(() => {
      delete (document as Partial<Document>).elementFromPoint;
    });

    it('the row told last hears that the drag left it for another place', () => {
      document.body.dispatchEvent(
        new MouseEvent('dragover', { clientX: 500, clientY: 200, bubbles: true }),
      );
      expect(events).toEqual(['leave B']);
      // Once.
      document.dispatchEvent(new Event('dragend'));
      expect(events).toEqual(['leave B']);
    });

    it('also when only `drag` on the source tells of the move', () => {
      under = document.body;
      document.dispatchEvent(new MouseEvent('drag', { clientX: 500, clientY: 200 }));
      expect(events).toEqual(['leave B']);
    });

    it('and nothing when the webview enters it itself', () => {
      rows[1]!.dispatchEvent(
        new MouseEvent('dragover', { clientX: 50, clientY: 399, bubbles: true }),
      );
      document.dispatchEvent(new Event('dragend'));
      expect(events).toEqual([]);
    });

    it.each([
      ['dragend', () => document.dispatchEvent(new Event('dragend'))],
      ['Esc', () => useFontDragStore().end()],
      [
        'leaving the window',
        () => document.dispatchEvent(new MouseEvent('dragleave', { clientX: -1, clientY: 9 })),
      ],
    ])('and when the drag ends: %s', async (_, end) => {
      end();
      await nextTick();
      expect(events).toEqual(['leave B']);
    });

    it('but not when the drop is on it', () => {
      rows[1]!.dispatchEvent(new Event('drop', { bubbles: true }));
      expect(events).toEqual([]);
    });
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
