import { defineStore } from 'pinia';
import { ref } from 'vue';
import { useClient } from '../api/client';
import type { FamilyId } from '../api/types';
import { useLibraryStore } from './library';
import { useToastStore } from './toast';

/**
 * Rating families (E60.2): the stars of a list row, a Grid card and the family page, and the
 * keys 1 to 5 and 0. A rating is the family's (ADR 0031): rating a family rates every face it
 * has now. The library hears the change as one `libraryChanged` and lists the new rating; a
 * refused rating is a toast.
 */
export const useRatingsStore = defineStore('ratings', () => {
  /** True while a rating is being written. */
  const busy = ref(false);

  /** Rates `families` 1 to 5 stars, or clears their rating with 0; true when the API took it. */
  async function rateFamilies(families: readonly FamilyId[], stars: number): Promise<boolean> {
    if (!families.length) return false;
    busy.value = true;
    // The stars show the click at once; the write and the library's read follow.
    const hold = useLibraryStore().holdRating(families, stars);
    try {
      await useClient().updateUserMeta({ faces: [], families: [...families], rating: stars });
      hold.written();
      return true;
    } catch (e) {
      hold.refused();
      useToastStore().showError(e);
      return false;
    } finally {
      busy.value = false;
    }
  }

  return { busy, rateFamilies };
});
