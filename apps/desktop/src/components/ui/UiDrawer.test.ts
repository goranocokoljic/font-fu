import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { h } from 'vue';
import UiDrawer from './UiDrawer.vue';

let wrapper: ReturnType<typeof mount> | undefined;
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
});

function open(props: Record<string, unknown>, slots: Record<string, () => unknown>) {
  wrapper = mount(UiDrawer, {
    props: { open: true, label: 'Options', ...props },
    slots,
    global: { stubs: { teleport: true } },
    attachTo: document.body,
  });
  return wrapper;
}

describe('UiDrawer', () => {
  it('has no foot, no note and its own width when the caller gives none (other drawers unchanged)', () => {
    const w = open({}, { default: () => h('p', 'body') });
    expect(w.find('footer.foot').exists()).toBe(false);
    expect(w.find('.head .note').exists()).toBe(false);
    expect(w.get('.head h2').text()).toBe('Options');
    expect((w.get('aside').element as HTMLElement).style.width).toBe('');
  });

  it('puts the foot slot after the scrolling body, at the bottom edge', () => {
    const w = open(
      { heading: 'Filters', note: '3 chosen', width: 344 },
      { default: () => h('p', 'body'), foot: () => h('button', 'Go') },
    );
    const aside = w.get('aside');
    expect(aside.attributes('aria-label')).toBe('Options');
    expect(w.get('.head h2').text()).toBe('Filters');
    expect(w.get('.head .note').text()).toBe('3 chosen');
    expect((aside.element as HTMLElement).style.width).toBe('344px');
    const parts = aside.element.children;
    expect([...parts].map((p) => p.className.split(' ')[0])).toEqual(['head', 'body', 'foot']);
    expect(w.get('footer.foot').text()).toBe('Go');
  });
});
