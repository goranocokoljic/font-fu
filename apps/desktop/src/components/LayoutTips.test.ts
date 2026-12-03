// E60.10: the Layout pane's tips. A button opens a floating panel, "Working on the page", one line
// per gesture; it shows on hover (after the tooltip delay) and on focus, a click keeps it open
// until Escape, a press outside or the button again; double click is listed only for editable
// text; the modifier is named for the system.
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LayoutTips from './LayoutTips.vue';
import { HOVER_DELAY_MS, resetTooltips } from './ui/tooltip';

const panel = () => document.querySelector('[data-testid="layout-tips-panel"]');
const gestures = () =>
  [...document.querySelectorAll('[data-testid="layout-tips-panel"] dt')].map((d) =>
    d.textContent?.trim(),
  );

function show(editable = true) {
  return mount(LayoutTips, { props: { editable }, attachTo: document.body });
}

beforeEach(() => resetTooltips());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('LayoutTips (E60.10)', () => {
  it('opens on a click with the title and one line per gesture, in order', async () => {
    const w = show();
    const button = w.get('button');
    expect(button.attributes('aria-expanded')).toBe('false');
    expect(panel()).toBeNull();
    await button.trigger('click');
    await flushPromises();
    expect(button.attributes('aria-expanded')).toBe('true');
    expect(button.attributes('aria-controls')).toBe(panel()!.id);
    expect(panel()!.textContent).toContain('Working on the page');
    expect(gestures()).toEqual([
      'Drag sideways',
      'Drag up or down',
      expect.stringMatching(/^(Ctrl|⌘) \+ wheel or pinch$/),
      'Arrow keys',
      'Double click',
      'The size chip',
      'The page’s edges',
    ]);
    w.unmount();
  });

  it('lists double click only where the text can be edited', async () => {
    const w = show(false);
    await w.get('button').trigger('click');
    await flushPromises();
    expect(gestures()).not.toContain('Double click');
    expect(gestures()).toHaveLength(6);
    w.unmount();
  });

  it('names the modifier for the system', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh)');
    const mac = show();
    await mac.get('button').trigger('click');
    await flushPromises();
    expect(gestures()).toContain('⌘ + wheel or pinch');
    mac.unmount();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Windows NT 10.0)');
    const win = show();
    await win.get('button').trigger('click');
    await flushPromises();
    expect(gestures()).toContain('Ctrl + wheel or pinch');
    win.unmount();
  });

  it('stays open after a click until the button again, Escape or a press outside', async () => {
    const w = show();
    const button = w.get('button');
    await button.trigger('click');
    await flushPromises();
    await button.trigger('click');
    await flushPromises();
    expect(panel()).toBeNull();

    await button.trigger('click');
    await flushPromises();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(panel()).toBeNull();

    await button.trigger('click');
    await flushPromises();
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await flushPromises();
    expect(panel()).toBeNull();
    w.unmount();
  });

  it('shows on focus and on hover like a tooltip, and hides when they end', async () => {
    const w = show();
    const button = w.get('button');
    await button.trigger('focus');
    await flushPromises();
    expect(panel()).not.toBeNull();
    await button.trigger('blur');
    await flushPromises();
    expect(panel()).toBeNull();

    // The blur just closed a tooltip: the next hover would come up at once (WARM_MS).
    resetTooltips();
    vi.useFakeTimers();
    await button.trigger('pointerenter', { pointerType: 'mouse' });
    expect(panel()).toBeNull();
    vi.advanceTimersByTime(HOVER_DELAY_MS);
    await flushPromises();
    expect(panel()).not.toBeNull();
    await button.trigger('pointerleave');
    await flushPromises();
    expect(panel()).toBeNull();
    w.unmount();
  });

  it('a click keeps a hovered panel open when the pointer leaves', async () => {
    const w = show();
    const button = w.get('button');
    await button.trigger('focus');
    await button.trigger('click');
    await button.trigger('blur');
    await button.trigger('pointerleave');
    await flushPromises();
    expect(panel()).not.toBeNull();
    w.unmount();
  });
});
