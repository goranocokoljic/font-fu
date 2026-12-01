import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import UiPopover from './UiPopover.vue';

/** A rectangle as `getBoundingClientRect` answers it. */
function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function boxed(r: DOMRect): HTMLElement {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => r;
  document.body.append(el);
  return el;
}

// jsdom lays nothing out: the layer is 300 px wide and wants 500 px of height.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(500);
  window.innerWidth = 1600;
  window.innerHeight = 1000;
});
afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

async function place(within: HTMLElement | null, maxHeight?: number) {
  const anchor = boxed(rect(900, 100, 60, 20));
  const w = mount(UiPopover, {
    props: { open: true, anchor, within, ...(maxHeight ? { maxHeight } : {}) },
    slots: { default: () => h('p', 'settings') },
    attachTo: document.body,
  });
  await flushPromises();
  const layer = document.body.querySelector<HTMLElement>('.ui-popover')!;
  return { w, style: layer.style };
}

describe('UiPopover within (E60.9)', () => {
  it('stays inside the element it is given, not only the window', async () => {
    // The pane: 0–1000 px wide, 0–600 px tall, in a 1600 × 1000 window.
    const { w, style } = await place(boxed(rect(0, 0, 1000, 600)), 560);
    // Its end at the pane's end less the margin (1000 − 300 − 8), not at the chip (900).
    expect(style.left).toBe('692px');
    // Its height ends above the pane's bottom (600 − 120 − 4 − 8), not the window's.
    expect(style.maxHeight).toBe('468px');
    expect(style.top).toBe('124px');
    w.unmount();
  });

  it('without it, keeps to the window as before', async () => {
    const { w, style } = await place(null);
    expect(style.left).toBe('900px');
    // The default cap of 320 px.
    expect(style.maxHeight).toBe('320px');
    w.unmount();
  });

  it('opens over its anchor when the element has more room above', async () => {
    const anchor = boxed(rect(100, 500, 60, 20));
    const within = boxed(rect(0, 0, 1000, 560));
    const w = mount(UiPopover, {
      props: { open: true, anchor, within, maxHeight: 560 },
      slots: { default: () => h('p', 'settings') },
      attachTo: document.body,
    });
    await flushPromises();
    const style = document.body.querySelector<HTMLElement>('.ui-popover')!.style;
    // Above: from the anchor's top up to the element's top less the margins (500 − 4 − 8).
    expect(style.bottom).toBe('504px');
    expect(style.maxHeight).toBe('488px');
    w.unmount();
  });
});
