// Holds one face registered with the webview while a component shows it, and
// gives its CSS family name once it has loaded (null while loading, on failure
// or with no face). Releases the face on change and on unmount.
// `useHeldFaceState` also says which of the three it is (E65.5), so a component
// never mistakes a file the webview refused for one that is still loading.
import { type Ref, onBeforeUnmount, ref, watch } from 'vue';
import type { FaceId } from '../api/types';
import { useFaceLoader } from './faceLoader';

/** Where the load of a held face stands. */
export type HeldFaceState = 'loading' | 'loaded' | 'failed';

export interface HeldFace {
  /** The CSS family name, once loaded; null before that and on failure. */
  family: Ref<string | null>;
  /** The loader's answer for the face; null with no face. */
  state: Ref<HeldFaceState | null>;
}

export function useHeldFaceState(face: Ref<FaceId | null>): HeldFace {
  const loader = useFaceLoader();
  const family = ref<string | null>(null);
  const state = ref<HeldFaceState | null>(null);
  // One number per hold: the answer for a face let go must not count when the same
  // face is held again.
  let hold = 0;
  let held: FaceId | null = null;
  function take(id: FaceId | null): void {
    if (held !== null) loader.release(held);
    held = id;
    const mine = ++hold;
    family.value = null;
    state.value = id === null ? null : 'loading';
    if (id === null) return;
    loader.acquire(id).then(
      (name) => {
        if (hold !== mine) return;
        family.value = name;
        state.value = 'loaded';
      },
      () => {
        if (hold === mine) state.value = 'failed';
      },
    );
  }
  watch(face, take, { immediate: true });
  onBeforeUnmount(() => take(null));
  return { family, state };
}

export function useHeldFace(face: Ref<FaceId | null>): Ref<string | null> {
  return useHeldFaceState(face).family;
}
