// What a copy's specimen shows in each state of its face (E65.5). The faces come from a
// loader the test ends by hand; the images from a client that records what it was asked.
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClient } from '../api/client';
import { createMockClient, type MockOptions } from '../api/mock';
import type { FaceId, PreviewRequest } from '../api/types';
import { FaceLoader, setFaceLoader } from '../preview/faceLoader';
import { useSettingsStore } from '../stores/settings';
import { useThemesStore } from '../stores/themes';
import DuplicateGlyph from './DuplicateGlyph.vue';
import DuplicateSpecimen from './DuplicateSpecimen.vue';

const NOTE = "Drawn by Font Fu: this system's text engine did not load the file.";
const root = document.documentElement;
let wrapper: VueWrapper | undefined;
let end: { ok: () => void; fail: () => void };
let asked: PreviewRequest[];

function client(options: MockOptions = {}) {
  const c = createMockClient(options);
  const draw = c.renderPreview;
  c.renderPreview = (req) => {
    asked.push(req);
    return draw(req);
  };
  setClient(c);
  return c;
}

beforeEach(() => {
  setActivePinia(createPinia());
  asked = [];
  client();
  setFaceLoader(
    new FaceLoader({
      fonts: { add: () => undefined, delete: () => true },
      create: () => ({
        load: () =>
          new Promise<void>((resolve, reject) => {
            end = { ok: () => resolve(), fail: () => reject(new Error('NetworkError')) };
          }),
      }),
      url: (face) => `/f/${face}`,
    }),
  );
  root.style.setProperty('--fm-fg', '#1a1a1a');
  URL.createObjectURL = vi.fn(() => `blob:${asked.length}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  setFaceLoader(undefined);
  setClient(undefined);
  root.removeAttribute('style');
  vi.unstubAllGlobals();
});

function show(face: FaceId | null = 1) {
  wrapper = mount(DuplicateSpecimen, { props: { face, text: 'Hamburg', sizePx: 32 } });
  return wrapper;
}
const has = (w: VueWrapper, id: string) => w.find(`[data-testid="${id}"]`).exists();

describe('DuplicateSpecimen', () => {
  it('holds an empty box of the specimen’s height while the face loads', async () => {
    const w = show();
    await flushPromises();
    expect(w.text()).toBe('');
    expect(w.get<HTMLElement>('[data-testid="specimen-loading"]').element.style.minHeight).toBe(
      '40px',
    );
    expect(asked).toEqual([]);
  });

  it('draws the sample in the face once it has loaded, and asks the core for nothing', async () => {
    const w = show();
    end.ok();
    await flushPromises();
    const specimen = w.get<HTMLElement>('[data-testid="duplicate-specimen"]');
    expect(specimen.text()).toBe('Hamburg');
    expect(specimen.element.style.fontFamily).toBe('fm-face-1');
    expect(has(w, 'specimen-note')).toBe(false);
    expect(asked).toEqual([]);
  });

  it('shows the core’s image and says so when the load failed', async () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const w = show();
    end.fail();
    await flushPromises();
    // The specimen's size times the pixel ratio, in the text colour, on no ground.
    expect(asked).toEqual([{ face: 1, text: 'Hamburg', sizePx: 64, foreground: '#1a1a1a' }]);
    expect(w.get('img').attributes('alt')).toBe('Hamburg');
    expect(w.get('[data-testid="specimen-note"]').text()).toBe(NOTE);
    // The mock's image is 1 px at twice the size.
    expect(w.get('img').attributes('width')).toBe('0.5');
  });

  it('asks again when the theme or the interface size changes', async () => {
    const settings = useSettingsStore();
    await Promise.all([settings.load(), useThemesStore().load()]);
    show();
    end.fail();
    await flushPromises();
    expect(asked).toHaveLength(1);
    root.style.setProperty('--fm-fg', '#ececec');
    await settings.update({ theme: 'dark' });
    await flushPromises();
    expect(asked).toHaveLength(2);
    expect(asked[1]!.foreground).toBe('#ececec');
    // The image of the light theme is kept, for the way back (E65.7).
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    // The interface size is the webview's zoom, which is part of its pixel ratio.
    vi.stubGlobal('devicePixelRatio', 1.25);
    root.style.setProperty('--fm-interface-factor', '1.25');
    await flushPromises();
    await flushPromises();
    expect(asked).toHaveLength(3);
    expect(asked[2]!.sizePx).toBe(40);
  });

  it('says the file cannot be drawn, with the core’s reason, when the core fails too', async () => {
    client({ undrawable: [1] });
    const w = show();
    end.fail();
    await flushPromises();
    expect(asked).toHaveLength(1);
    const text = w.get('[data-testid="specimen-nothing"]').text();
    expect(text).toMatch(/^This file cannot be drawn\./);
    expect(w.get('.reason').text()).toMatch(/malformed|damaged|broken/i);
    expect(has(w, 'specimen-note')).toBe(false);
    expect(w.find('img').exists()).toBe(false);
  });

  it('says the same, without a reason, for a copy with no face', async () => {
    const w = show(null);
    await flushPromises();
    expect(w.text()).toBe('This file cannot be drawn.');
    expect(asked).toEqual([]);
  });

  it('drops the image of the text before, also when that image arrives late', async () => {
    const c = client();
    const draw = c.renderPreview;
    const waiting: (() => void)[] = [];
    c.renderPreview = async (req) => {
      await new Promise<void>((resolve) => waiting.push(resolve));
      return draw(req);
    };
    const w = show();
    end.fail();
    await flushPromises();
    await w.setProps({ text: 'Љубазни' });
    await flushPromises();
    waiting[0]!();
    await flushPromises();
    expect(w.find('img').exists()).toBe(false);
    waiting[1]!();
    await flushPromises();
    expect(w.get('img').attributes('alt')).toBe('Љубазни');
  });
});

describe('DuplicateGlyph', () => {
  const glyph = (props: Partial<InstanceType<typeof DuplicateGlyph>['$props']>) => {
    wrapper = mount(DuplicateGlyph, {
      props: { face: 1, family: null, state: 'loading', char: 'ж', label: 'ж (U+0436)', ...props },
    });
    return wrapper;
  };

  it('is empty while the face loads and in the face once loaded', async () => {
    const w = glyph({});
    expect(w.text()).toBe('');
    await w.setProps({ state: 'loaded', family: 'fm-face-1' });
    expect(w.get<HTMLElement>('[role="img"]').element.style.fontFamily).toBe('fm-face-1');
    expect(w.text()).toBe('ж');
  });

  it('is the core’s image when the load failed, and its name when the core fails too', async () => {
    const w = glyph({ state: 'failed' });
    await flushPromises();
    expect(w.get('img').attributes('alt')).toBe('ж (U+0436)');
    w.unmount();
    setActivePinia(createPinia());
    client({ undrawable: [1] });
    const named = glyph({ state: 'failed' });
    await flushPromises();
    expect(named.get('.glyph-name').text()).toBe('ж (U+0436)');
  });
});
