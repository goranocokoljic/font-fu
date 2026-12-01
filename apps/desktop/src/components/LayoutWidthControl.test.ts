import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { MOCK_LAYOUT_BOUNDS } from '../api/mock';
import LayoutWidthControl from './LayoutWidthControl.vue';

const range = MOCK_LAYOUT_BOUNDS.widthPx!;
const show = (fixed: boolean, width: number | null = 632) =>
  mount(LayoutWidthControl, { props: { fixed, width, range }, attachTo: document.body });
const segment = (w: ReturnType<typeof show>, name: string) => w.get(`button[aria-label="${name}"]`);
const field = (w: ReturnType<typeof show>) => w.get('input[aria-label="Layout width in pixels"]');

describe('LayoutWidthControl (E60.8)', () => {
  it('is Fit and Fixed in one group named Width, then the field in px', () => {
    const w = show(false);
    expect(w.get('[role="group"]').attributes('aria-label')).toBe('Width');
    expect(segment(w, 'Fit').attributes('aria-pressed')).toBe('true');
    expect(segment(w, 'Fixed').attributes('aria-pressed')).toBe('false');
    expect((field(w).element as HTMLInputElement).value).toBe('632');
    expect(w.text()).toContain('px');
    w.unmount();
  });

  it('Fit shows the width faded; Fixed does not', async () => {
    const w = show(false);
    expect(w.get('[data-testid="layout-width-field"]').classes()).toContain('faded');
    await w.setProps({ fixed: true });
    expect(w.get('[data-testid="layout-width-field"]').classes()).not.toContain('faded');
    w.unmount();
  });

  it('asks for the other mode only, never the one it is in', async () => {
    const w = show(false);
    await segment(w, 'Fit').trigger('click');
    expect(w.emitted('mode')).toBeUndefined();
    await segment(w, 'Fixed').trigger('click');
    expect(w.emitted('mode')).toEqual([[true]]);
    await w.setProps({ fixed: true });
    await segment(w, 'Fit').trigger('click');
    expect(w.emitted('mode')).toEqual([[true], [false]]);
    w.unmount();
  });

  it('a number typed in Fit asks for Fixed at that number', async () => {
    const w = show(false);
    await field(w).setValue('700');
    expect(w.emitted('width')).toEqual([[700]]);
    w.unmount();
  });

  it('in Fixed, the same number or an empty field asks nothing; a step asks the next width', async () => {
    const w = show(true, 560);
    await field(w).setValue('560');
    await field(w).setValue('');
    expect(w.emitted('width')).toBeUndefined();
    await field(w).trigger('keydown', { key: 'ArrowUp' });
    expect(w.emitted('width')).toEqual([[560 + range.step!]]);
    w.unmount();
  });
});
