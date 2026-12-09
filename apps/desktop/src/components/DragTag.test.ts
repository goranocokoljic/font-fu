import { mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { setClient } from '../api/client';
import { createMockClient } from '../api/mock';
import { useFontDragStore } from '../stores/fontDrag';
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
    document.dispatchEvent(new MouseEvent('dragover', { clientX: 200, clientY: 150 }));
    await nextTick();
    const style = tag()!.getAttribute('style') ?? '';
    // jsdom lays nothing out: the tag is 0 × 0, so it stands at the tip + (16, 12).
    expect(style).toContain('translate3d(216px, 162px, 0)');
    expect(style).not.toMatch(/\b(left|top|width|height):/);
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
