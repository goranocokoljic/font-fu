import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { setClient } from '../api/client';
import { createMockClient } from '../api/mock';
import { setLocale } from '../i18n';
import { useFontDragStore } from '../stores/fontDrag';
import { useLayoutStore } from '../stores/layout';
import DragTag from './DragTag.vue';
import SOURCE from './DragTag.vue?raw';

let w: VueWrapper | null = null;

function dragStart(x = 100, y = 100): DragEvent {
  return {
    clientX: x,
    clientY: y,
    dataTransfer: { setDragImage: vi.fn() },
  } as unknown as DragEvent;
}

const tag = () => document.querySelector<HTMLElement>('[data-testid="drag-tag"]');
const part = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

beforeEach(() => {
  setActivePinia(createPinia());
  setClient(createMockClient());
  w = mount(DragTag, { attachTo: document.body });
});
afterEach(() => {
  useFontDragStore().end();
  w?.unmount();
  w = null;
  setClient(undefined);
  document.body.replaceChildren();
});

describe('DragTag (E63.2)', () => {
  it('shows Aa in the dragged face and the name, hidden from assistive technology', async () => {
    useFontDragStore().start(dragStart(), ['face:7'], { name: 'Fraunces Italic', face: 7 });
    await nextTick();
    await nextTick();
    const el = tag()!;
    expect(el).not.toBeNull();
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(part('drag-tag-sample')!.textContent).toBe('Aa');
    expect(part('drag-tag-sample')!.getAttribute('style')).toContain('fm-face-7');
    // The interface size scales the tag, not the sample's font (E58.7).
    expect(part('drag-tag-sample')!.classList.contains('fm-true-size')).toBe(true);
    expect(part('drag-tag-name')!.textContent).toBe('Fraunces Italic');
    // One row: no stack, no count, no "+ N more".
    expect(document.querySelectorAll('[data-testid="drag-tag-edge"]')).toHaveLength(0);
    expect(part('drag-tag-count')).toBeNull();
    expect(part('drag-tag-more')).toBeNull();
    // Nothing of the card or row is copied into the tag.
    expect(el.querySelector('[role], [id], [tabindex], img, canvas')).toBeNull();
  });

  it('two rows: one edge, the count and "+ 1 more"; three or more: two edges', async () => {
    const drag = useFontDragStore();
    drag.start(dragStart(), ['face:1', 'face:2'], { name: 'Fraunces', face: 1 });
    await nextTick();
    await nextTick();
    expect(document.querySelectorAll('[data-testid="drag-tag-edge"]')).toHaveLength(1);
    expect(part('drag-tag-count')!.textContent).toBe('2');
    expect(part('drag-tag-more')!.textContent).toBe('+ 1 more');
    drag.start(dragStart(), ['face:1', 'face:2', 'face:3', 'face:4'], {
      name: 'Fraunces',
      face: 1,
    });
    await nextTick();
    await nextTick();
    expect(document.querySelectorAll('[data-testid="drag-tag-edge"]')).toHaveLength(2);
    expect(part('drag-tag-count')!.textContent).toBe('4');
    expect(part('drag-tag-more')!.textContent).toBe('+ 3 more');
  });

  it('moves by transform only, beside the pointer', async () => {
    const drag = useFontDragStore();
    drag.start(dragStart(100, 100), ['face:1'], { name: 'Lora', face: 1 });
    await nextTick();
    await nextTick();
    document.dispatchEvent(new MouseEvent('dragover', { clientX: 400, clientY: 150 }));
    await nextTick();
    const style = tag()!.getAttribute('style') ?? '';
    // jsdom lays nothing out: the tag is 0 × 0, so it stands at the tip + (16, 12).
    expect(style).toContain('translate3d(416px, 162px, 0)');
    expect(style).not.toMatch(/\b(left|top|width|height):/);
  });

  it("over the sidebar it waits outside the edge of the shell's remembered width", async () => {
    const drag = useFontDragStore();
    useLayoutStore().setSidebarWidth(300);
    drag.start(dragStart(100, 100), ['face:1'], { name: 'Lora', face: 1 });
    await nextTick();
    await nextTick();
    await nextTick();
    expect(tag()!.getAttribute('style')).toContain('translate3d(310px, 100px, 0)');
    useLayoutStore().setSidebarWidth(260);
    await nextTick();
    expect(tag()!.getAttribute('style')).toContain('translate3d(270px, 100px, 0)');
    // A hidden sidebar holds nothing back.
    useLayoutStore().sidebarOpen = false;
    await nextTick();
    expect(tag()!.getAttribute('style')).toContain('translate3d(116px, 112px, 0)');
  });

  describe('what it says over a target (E63.3)', () => {
    const says = () => part('drag-tag-action')?.textContent?.trim() ?? null;
    const quiet = () => part('drag-tag-action')!.classList.contains('quiet');
    const COUNTS = {
      faces: [1],
      collections: [
        { collection: 1, before: 31, after: 34 },
        { collection: 2, before: 9, after: 9 },
      ],
      tags: [
        { tag: 1, before: 1, after: 2 },
        { tag: 2, before: 4, after: 4 },
      ],
    };
    const over = async (target: Parameters<ReturnType<typeof useFontDragStore>['enter']>[0]) => {
      useFontDragStore().enter(target, 'Editorial');
      await nextTick();
    };

    it('the wordings, quiet where the drop adds nothing', async () => {
      const drag = useFontDragStore();
      drag.start(dragStart(), ['face:1'], { name: 'Lora', face: 1 });
      await nextTick();
      expect(says()).toBeNull();
      // Not answered yet: "Add to", even where nothing will be added.
      await over({ kind: 'collection', id: 2 });
      expect([says(), quiet()]).toEqual(['Add to Editorial', false]);
      drag.counts = COUNTS;
      await nextTick();
      expect([says(), quiet()]).toEqual(['Already in Editorial', true]);
      await over({ kind: 'collection', id: 1 });
      expect([says(), quiet()]).toEqual(['Add to Editorial', false]);
      await over({ kind: 'tag', id: 1 });
      expect([says(), quiet()]).toEqual(['Tag as Editorial', false]);
      await over({ kind: 'tag', id: 2 });
      expect([says(), quiet()]).toEqual(['Already tagged Editorial', true]);
      await over({ kind: 'smart', id: 1 });
      expect([says(), quiet()]).toEqual(['Fills itself', true]);
      await over({ kind: 'studio' });
      expect([says(), quiet()]).toEqual(['Add to the Studio', false]);
      drag.leave({ kind: 'studio' });
      await nextTick();
      expect(says()).toBeNull();
    });

    it('only the name is cut: the words before and after it stay whole', async () => {
      await setLocale('de');
      try {
        useFontDragStore().start(dragStart(), ['face:1'], { name: 'Lora', face: 1 });
        await over({ kind: 'collection', id: 1 });
        const el = part('drag-tag-action')!;
        expect([...el.querySelectorAll('.word')].map((w) => w.textContent)).toEqual([
          'Zu ',
          ' hinzufügen',
        ]);
        expect(el.querySelector('bdi.target')!.textContent).toBe('Editorial');
      } finally {
        await setLocale('en');
      }
    });
  });

  describe('the flight (E63.4)', () => {
    const flight = () => part('drag-tag-flight');
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    async function startAt(el: HTMLElement): Promise<void> {
      const e = { ...dragStart(), currentTarget: el } as DragEvent;
      useFontDragStore().start(e, ['face:1'], { name: 'Lora', face: 1 });
      for (let i = 0; i < 4; i++) await nextTick();
    }
    async function fly(): Promise<void> {
      for (let i = 0; i < 3; i++) await nextTick();
      for (let i = 0; i < 4; i++) await frame();
      await nextTick();
    }
    const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    function row(): HTMLElement {
      const el = document.createElement('li');
      el.dataset.key = 'face:1';
      el.getBoundingClientRect = () => new DOMRect(300, 500, 400, 40);
      document.body.append(el);
      return el;
    }

    it('Esc: back to the middle of the row, fading but not shrinking, then gone', async () => {
      await startAt(row());
      esc();
      await nextTick();
      // It starts where the tag stood, not at the window's corner.
      const start = flight()!.getAttribute('style');
      expect(start).not.toContain('translate3d(0px, 0px, 0)');
      await fly();
      expect(flight()!.getAttribute('style')).toContain('translate3d(500px, 520px, 0)');
      expect(flight()!.querySelector('.gone')).not.toBeNull();
      expect(flight()!.querySelector('.shrunk')).toBeNull();
      await vi.waitFor(() => expect(flight()).toBeNull());
    });

    it('fades where it is when the row is not rendered any more', async () => {
      const el = row();
      await startAt(el);
      el.remove();
      esc();
      await nextTick();
      const start = flight()!.getAttribute('style');
      await fly();
      expect(flight()!.getAttribute('style')).toBe(start);
      expect(flight()!.querySelector('.gone')).not.toBeNull();
      await vi.waitFor(() => expect(flight()).toBeNull());
    });

    it('a drop shrinks into the middle of the target', async () => {
      await startAt(row());
      const to = document.createElement('li');
      to.getBoundingClientRect = () => new DOMRect(0, 100, 200, 30);
      useFontDragStore().land(to, { clientX: 20, clientY: 110 } as DragEvent);
      await fly();
      expect(flight()!.getAttribute('style')).toContain('translate3d(100px, 115px, 0)');
      expect(flight()!.querySelector('.gone.shrunk')).not.toBeNull();
    });

    it('leaves no flight behind when the page goes while it flies', async () => {
      await startAt(row());
      esc();
      await nextTick();
      w!.unmount();
      w = null;
      expect(useFontDragStore().flight).toBeNull();
    });
  });

  it('shows no tag outside the window or without a source', async () => {
    const drag = useFontDragStore();
    drag.start(dragStart(), ['face:1'], null);
    await nextTick();
    expect(tag()).toBeNull();
    drag.start(dragStart(), ['face:1'], { name: 'Lora', face: 1 });
    await nextTick();
    expect(tag()).not.toBeNull();
    const out = new MouseEvent('dragleave', { clientX: -1, clientY: 10 });
    document.dispatchEvent(out);
    await nextTick();
    expect(tag()).toBeNull();
  });

  it('writes no colour and no tilt: tokens only', () => {
    const style = SOURCE.slice(SOURCE.indexOf('<style'));
    expect(style).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i);
    expect(style).not.toMatch(/rotate/);
    expect(style).toContain('scale(0.85)');
    expect(style).toContain('max-width: 260px');
    expect(style).toContain('height: 32px');
    expect(style).toContain('font-size: 19px');
  });
});
