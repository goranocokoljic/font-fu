// The three states of a held face (E65.5): loading, loaded, failed.
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { defineComponent, ref } from 'vue';
import type { FaceId } from '../api/types';
import { FaceLoader, faceFamily, setFaceLoader } from './faceLoader';
import { useHeldFaceState, type HeldFace } from './useHeldFace';

/** A loader whose loads end when the test says so. */
function loader() {
  const ends = new Map<string, { ok: () => void; fail: () => void }[]>();
  const made = new FaceLoader({
    fonts: { add: () => undefined, delete: () => true },
    create: (family) => ({
      load: () =>
        new Promise<void>((resolve, reject) => {
          const ok = () => resolve();
          const fail = () => reject(new Error('NetworkError'));
          ends.set(family, [...(ends.get(family) ?? []), { ok, fail }]);
        }),
    }),
    url: (face) => `/f/${face}`,
    maxIdle: 0,
  });
  setFaceLoader(made);
  return { made, end: (face: FaceId, nth = 0) => ends.get(faceFamily(face))![nth]! };
}

function hold(first: FaceId | null) {
  const face = ref<FaceId | null>(first);
  let held!: HeldFace;
  const wrapper = mount(
    defineComponent({
      setup() {
        held = useHeldFaceState(face);
        return () => null;
      },
    }),
  );
  return { face, held, wrapper };
}

afterEach(() => setFaceLoader(undefined));

describe('useHeldFaceState', () => {
  it('goes from loading to loaded, with the family only then', async () => {
    const { end } = loader();
    const { held } = hold(4);
    expect([held.state.value, held.family.value]).toEqual(['loading', null]);
    end(4).ok();
    await flushPromises();
    expect([held.state.value, held.family.value]).toEqual(['loaded', 'fm-face-4']);
  });

  it('says a load failed, and gives no family', async () => {
    const { end } = loader();
    const { held } = hold(4);
    end(4).fail();
    await flushPromises();
    expect([held.state.value, held.family.value]).toEqual(['failed', null]);
  });

  it('starts again for another face and has no state without one', async () => {
    const { made, end } = loader();
    const { face, held, wrapper } = hold(4);
    end(4).fail();
    await flushPromises();
    face.value = 5;
    await flushPromises();
    expect(held.state.value).toBe('loading');
    face.value = null;
    await flushPromises();
    expect(held.state.value).toBeNull();
    // The answer for the face let go counts for nothing.
    end(5).ok();
    await flushPromises();
    expect([held.state.value, held.family.value]).toEqual([null, null]);
    wrapper.unmount();
    expect(made.inUse).toBe(0);
  });

  it('does not take the answer of an earlier hold of the same face', async () => {
    const { end } = loader();
    const { face, held } = hold(4);
    face.value = null;
    await flushPromises();
    face.value = 4;
    await flushPromises();
    end(4, 0).fail();
    await flushPromises();
    expect(held.state.value).toBe('loading');
    end(4, 1).ok();
    await flushPromises();
    expect(held.state.value).toBe('loaded');
  });
});
