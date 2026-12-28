// What stands in a sample's place while the webview has not loaded its face (E65.7).
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClient } from '../api/client';
import { createMockClient, type MockOptions } from '../api/mock';
import type { PreviewRequest } from '../api/types';
import { setFaceLoader, useFaceLoader } from '../preview/faceLoader';
import { testFaceLoader } from '../preview/faceLoader.testing';
import { useLibraryStore } from '../stores/library';
import FaceNote from './FaceNote.vue';
import UnloadedSample from './UnloadedSample.vue';

const NOTE = "Drawn by Font Fu: this system's text engine did not load the file.";
let wrapper: VueWrapper | undefined;
let asked: PreviewRequest[];
/** The size of the image the core draws, in device px. */
let drawn: { width: number; height: number };

function client(options: MockOptions = {}) {
  const c = createMockClient(options);
  setClient({
    ...c,
    renderPreview: async (req) => {
      asked.push(req);
      return { ...(await c.renderPreview(req)), ...drawn };
    },
  });
}
beforeEach(() => {
  setActivePinia(createPinia());
  asked = [];
  drawn = { width: 100, height: 20 };
  client();
  setFaceLoader(testFaceLoader([1]));
  document.documentElement.style.setProperty('--fm-fg', '#1a1a1a');
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  setFaceLoader(undefined);
  setClient(undefined);
  document.documentElement.removeAttribute('style');
});

/** Mounts the sample of a face the webview refuses (1) or loads (2), held as a row holds it. */
async function show(props: Partial<InstanceType<typeof UnloadedSample>['$props']> = {}) {
  void useFaceLoader()
    .acquire(props.face ?? 1)
    .catch(() => undefined);
  wrapper = mount(UnloadedSample, {
    props: { face: 1, text: 'Ham', sizePx: 20, ...props },
    attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
}
const img = (w: VueWrapper) => w.get<HTMLImageElement>('img');

describe('UnloadedSample', () => {
  it('is the core’s image, with the sample as its text and the note as its tooltip', async () => {
    const w = await show();
    expect(img(w).attributes('alt')).toBe('Ham');
    expect(img(w).attributes('title')).toBe(NOTE);
    expect(w.attributes('title')).toBe(NOTE);
  });

  it('is an empty box as high as the sample until there is an image, and asks nothing for a face that loads', async () => {
    const w = await show({ face: 2, lineHeight: 1.5 });
    expect(w.text()).toBe('');
    expect(w.attributes('data-shows')).toBe('loading');
    expect(w.attributes('title')).toBeUndefined();
    expect(w.get<HTMLElement>('.unloaded').element.style.height).toBe('30px');
    expect(asked).toEqual([]);
  });

  it('is never taller than the sample: a taller image is cut, a lower one keeps its height', async () => {
    drawn = { width: 100, height: 60 };
    const w = await show({ lineHeight: 1.5 });
    expect([img(w).element.style.width, img(w).element.style.height]).toEqual(['100px', '30px']);
    expect(w.get<HTMLElement>('.unloaded').element.style.height).toBe('30px');
    w.unmount();
    drawn = { width: 100, height: 20 };
    const low = await show({ text: 'low', lineHeight: 1.5 });
    expect(img(low).element.style.height).toBe('20px');
  });

  it('shrinks a wide image to the width it must fit, and leaves one that fits', async () => {
    const w = await show({ fitPx: 50 });
    expect([img(w).element.style.width, img(w).element.style.height]).toEqual(['50px', '10px']);
    await w.setProps({ fitPx: 500 });
    expect(img(w).element.style.width).toBe('100px');
  });

  it('passes the coordinates, the features and the colour of the text it stands for', async () => {
    document.documentElement.style.setProperty('--fm-muted', '#5c5c63');
    await show({
      variation: '"wght" 650, "slnt" -10',
      features: '"smcp" 1, "liga" 0',
      color: '--fm-muted',
    });
    expect(asked).toEqual([
      {
        face: 1,
        text: 'Ham',
        sizePx: 20,
        variations: [
          { tag: 'wght', value: 650 },
          { tag: 'slnt', value: -10 },
        ],
        features: [
          { tag: 'smcp', on: true },
          { tag: 'liga', on: false },
        ],
        foreground: '#5c5c63',
      },
    ]);
  });

  it('two places that show the same sample share one image', async () => {
    const w = await show();
    const second = mount(UnloadedSample, {
      props: { face: 1, text: 'Ham', sizePx: 20 },
      attachTo: document.body,
    });
    await flushPromises();
    expect(second.find('img').exists()).toBe(true);
    expect(asked).toHaveLength(1);
    second.unmount();
    expect(w.find('img').exists()).toBe(true);
  });

  it('while a slider changes the size, shows the old image at the new size', async () => {
    const w = await show();
    let answer = () => {};
    const c = createMockClient();
    setClient({
      ...c,
      renderPreview: async (req) => {
        await new Promise<void>((resolve) => (answer = resolve));
        return { ...(await c.renderPreview(req)), width: 210, height: 44 };
      },
    });
    await w.setProps({ sizePx: 40 });
    expect(img(w).element.style.width).toBe('200px');
    answer();
    await flushPromises();
    expect(img(w).element.style.width).toBe('210px');
  });

  it('says that the file cannot be drawn, or the name its place gives', async () => {
    client({ undrawable: [1] });
    const w = await show();
    expect(w.text()).toBe('This file cannot be drawn.');
    expect(w.attributes('title')).toMatch(/^This file cannot be drawn\. .+/);
    w.unmount();
    wrapper = mount(UnloadedSample, {
      props: { face: 1, text: 'Inter', sizePx: 20 },
      slots: { nothing: 'Inter' },
    });
    await flushPromises();
    expect(wrapper.text()).toBe('Inter');
  });

  it('sets the message at the interface size, inside the box that takes that size back', async () => {
    document.documentElement.style.setProperty('--fm-interface-factor', '1.25');
    await flushPromises();
    client({ undrawable: [1] });
    const w = await show();
    expect(w.classes()).toContain('fm-true-size');
    expect(w.get<HTMLElement>('.line').attributes('style')).toMatch(/var\(--fm-text-sm\).*1\.25/);
  });

  it('sets the message in the colour of the text it stands for, muted by default', async () => {
    client({ undrawable: [1] });
    const w = await show({ color: '--fm-bg' });
    expect(w.get('.line').attributes('style')).toContain('color: var(--fm-bg)');
    await w.setProps({ color: undefined });
    expect(w.get('.line').attributes('style')).not.toMatch(/(^|[ ;])color:/);
  });

  it('lets its image go when it unmounts and when its text changes', async () => {
    let n = 0;
    URL.createObjectURL = vi.fn(() => `blob:${++n}`);
    const w = await show();
    await w.setProps({ text: 'Eggs' });
    await flushPromises();
    expect(img(w).attributes('src')).toBe('blob:2');
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    // A library change drops the images no place holds and draws the held ones again.
    const library = useLibraryStore();
    library.families = [];
    await flushPromises();
    expect(vi.mocked(URL.revokeObjectURL).mock.calls.flat()).toEqual(['blob:1', 'blob:2']);
    expect(asked.map((q) => q.text)).toEqual(['Ham', 'Eggs', 'Eggs']);
    w.unmount();
    wrapper = undefined;
    library.families = [];
    await flushPromises();
    expect(vi.mocked(URL.revokeObjectURL).mock.calls.flat()).toEqual([
      'blob:1',
      'blob:2',
      'blob:3',
    ]);
    expect(asked).toHaveLength(3);
  });
});

describe('FaceNote', () => {
  it('says who drew the sample for a face that did not load, and nothing for one that did', async () => {
    const loader = useFaceLoader();
    void loader.acquire(1).catch(() => undefined);
    void loader.acquire(2);
    wrapper = mount(FaceNote, { props: { face: 1 } });
    await flushPromises();
    expect(wrapper.text()).toBe(NOTE);
    await wrapper.setProps({ face: 2 });
    expect(wrapper.text()).toBe('');
  });
});
