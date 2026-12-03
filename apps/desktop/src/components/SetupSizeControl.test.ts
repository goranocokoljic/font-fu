// The interface size in the setup's head (E58.10): after a size is chosen the page reflows, and
// focus that the reflow lost comes back to the segment the user was last on; focus the user
// moved themselves is never taken back to the chosen size.
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClient } from '../api/client';
import { createMockClient } from '../api/mock';
import { setLocale } from '../i18n';
import { useSettingsStore } from '../stores/settings';
import SetupSizeControl from './SetupSizeControl.vue';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }));

beforeEach(() => {
  setLocale('en');
  setClient(createMockClient());
});

afterEach(() => {
  setClient(undefined);
  document.body.innerHTML = '';
});

async function mountIt() {
  const pinia = createPinia();
  setActivePinia(pinia);
  await useSettingsStore().load();
  const wrapper = mount(SetupSizeControl, {
    global: { plugins: [pinia] },
    attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
}

const seg = (value: string) =>
  document.querySelector<HTMLButtonElement>(`button[data-value="${value}"]`)!;

/** Chooses `value` by the keyboard path: focus, then a click (Enter). */
async function choose(value: string): Promise<void> {
  seg(value).focus();
  seg(value).click();
  await flushPromises();
}

/** The reflow after a size change: the window reports its new size. */
const reflow = () => window.dispatchEvent(new Event('resize'));

describe('SetupSizeControl', () => {
  it('gives lost focus back to the chosen segment', async () => {
    await mountIt();
    await choose('large');
    expect(useSettingsStore().settings?.interfaceSize).toBe('large');
    (document.activeElement as HTMLElement).blur();
    expect(document.activeElement).toBe(document.body);
    reflow();
    expect(document.activeElement).toBe(seg('large'));
  });

  it('gives lost focus back to the segment the user moved to, not to the chosen one', async () => {
    await mountIt();
    await choose('large');
    // Shift+Tab to Default, then the late reflow loses the focus.
    seg('default').focus();
    (document.activeElement as HTMLElement).blur();
    reflow();
    expect(document.activeElement).toBe(seg('default'));
  });

  it('never takes focus the user moved back to the chosen size', async () => {
    await mountIt();
    await choose('large');
    seg('default').focus();
    reflow();
    expect(document.activeElement).toBe(seg('default'));
  });
});
