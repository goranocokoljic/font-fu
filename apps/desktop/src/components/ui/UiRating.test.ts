import { mount } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { h, nextTick } from 'vue';
import UiRating from './UiRating.vue';

const mountIt = (props: Record<string, unknown> = {}) =>
  mount(UiRating, { props, attachTo: document.body });

describe('UiRating (E60.2)', () => {
  it('draws five stars from the value, filled up to it', () => {
    const w = mountIt({ value: 4 });
    const stars = w.findAll('button');
    expect(stars).toHaveLength(5);
    expect(stars.map((s) => s.classes('on'))).toEqual([true, true, true, true, false]);
    expect(w.findAll('.star.on')).toHaveLength(4);
    w.unmount();
  });

  it('is one group named by the rating, each star a named button, pressed at the rating', () => {
    const w = mountIt({ value: 4 });
    const group = w.get('[role="group"]');
    expect(group.attributes('aria-label')).toBe('Rated 4 of 5');
    expect(w.findAll('button').map((b) => b.attributes('aria-label'))).toEqual([
      '1 star',
      '2 stars',
      '3 stars',
      '4 stars',
      '5 stars',
    ]);
    expect(w.findAll('button').map((b) => b.attributes('aria-pressed'))).toEqual([
      'false',
      'false',
      'false',
      'true',
      'false',
    ]);
    w.unmount();
    const none = mountIt({ value: null });
    expect(none.get('[role="group"]').attributes('aria-label')).toBe('Not rated');
    expect(none.get('[role="group"]').attributes('data-rated')).toBe('false');
    expect(none.findAll('.star.on')).toHaveLength(0);
    none.unmount();
  });

  it('emits the star clicked, and 0 for the rating it already has', async () => {
    const w = mountIt({ value: 3 });
    await w.get('button[aria-label="5 stars"]').trigger('click');
    await w.get('button[aria-label="1 star"]').trigger('click');
    await w.get('button[aria-label="3 stars"]').trigger('click');
    expect(w.emitted('rate')).toEqual([[5], [1], [0]]);
    w.unmount();
  });

  it('is reachable by keyboard, or out of the Tab order in a list row', () => {
    const tabbable = mountIt({ value: 2 });
    expect(tabbable.findAll('button').every((b) => b.attributes('tabindex') === undefined)).toBe(
      true,
    );
    tabbable.unmount();
    const row = mountIt({ value: 2, focusable: false });
    expect(row.findAll('button').every((b) => b.attributes('tabindex') === '-1')).toBe(true);
    row.unmount();
  });

  it('keeps a click, a press and a drag from reaching the row under it', async () => {
    const onClick = vi.fn();
    const onDown = vi.fn();
    const onDrag = vi.fn();
    const row = mount(
      {
        render: () =>
          h('div', { draggable: 'true', onClick, onPointerdown: onDown, onDragstart: onDrag }, [
            h(UiRating, { value: 0 }),
          ]),
      },
      { attachTo: document.body },
    );
    const star = row.get('button[aria-label="2 stars"]');
    await star.trigger('pointerdown');
    await star.trigger('click');
    const drag = new Event('dragstart', { bubbles: true, cancelable: true });
    row.get('[role="group"]').element.dispatchEvent(drag);
    expect(onClick).not.toHaveBeenCalled();
    expect(onDown).not.toHaveBeenCalled();
    expect(onDrag).not.toHaveBeenCalled();
    expect(drag.defaultPrevented).toBe(true);
    expect(row.findComponent(UiRating).emitted('rate')).toEqual([[2]]);
    row.unmount();
  });
  it('says on the star that is the rating that a click clears it', async () => {
    vi.useFakeTimers();
    const w = mountIt({ value: 3 });
    const stars = w.findAll('button');
    // Another star rates: it has nothing to say.
    await stars[4]!.trigger('pointerenter');
    vi.runAllTimers();
    await nextTick();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    await stars[2]!.trigger('pointerenter');
    vi.runAllTimers();
    await nextTick();
    const tip = document.querySelector('[role="tooltip"]');
    expect(tip?.textContent).toContain('Clear the rating');
    expect(stars[2]!.attributes('aria-describedby')).toBe(tip?.id);
    await stars[2]!.trigger('pointerleave');
    await nextTick();
    expect(stars[2]!.attributes('aria-describedby')).toBeUndefined();
    vi.useRealTimers();
    w.unmount();
  });
});
