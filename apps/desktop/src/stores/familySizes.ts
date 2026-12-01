import { defineStore } from 'pinia';
import { ref } from 'vue';
import { HERO_SIZE, STYLES_SIZE, clampSize } from '../preview/sizeControl';

/** The localStorage key of the family page's sizes (a view preference). */
export const FAMILY_SIZES_STORAGE_KEY = 'fm.familySizes.v1';

/** The sizes the family page draws its specimens at, in true px. */
export interface FamilySizes {
  /** The hero's (E60.4). */
  hero: number;
  /** The Styles section's rows, named and ramp alike (E60.5). */
  styles: number;
}

/** A saved set, repaired: a bad or missing size takes its default. */
export function normalizeFamilySizes(raw: unknown): FamilySizes {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<string, unknown>>;
  return { hero: clampSize(r.hero, HERO_SIZE), styles: clampSize(r.styles, STYLES_SIZE) };
}

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function readSaved(): FamilySizes {
  try {
    return normalizeFamilySizes(JSON.parse(storage()?.getItem(FAMILY_SIZES_STORAGE_KEY) ?? 'null'));
  } catch {
    return normalizeFamilySizes(null);
  }
}

/**
 * The sizes of the family page (board 17): the same for every family and remembered across
 * restarts like the other preview settings. A view preference, not a setting in config.json.
 */
export const useFamilySizesStore = defineStore('familySizes', () => {
  const saved = readSaved();
  const hero = ref(saved.hero);
  const styles = ref(saved.styles);

  function save(): void {
    try {
      storage()?.setItem(
        FAMILY_SIZES_STORAGE_KEY,
        JSON.stringify({ hero: hero.value, styles: styles.value }),
      );
    } catch {
      // Storage unavailable: the size still holds for this session.
    }
  }

  /** Sets the hero's size, kept inside its range and on a step. */
  function setHero(value: number): void {
    const next = clampSize(value, HERO_SIZE);
    if (next === hero.value) return;
    hero.value = next;
    save();
  }

  /** Sets the size of the Styles rows, kept inside its range and on a step. */
  function setStyles(value: number): void {
    const next = clampSize(value, STYLES_SIZE);
    if (next === styles.value) return;
    styles.value = next;
    save();
  }

  return { hero, styles, setHero, setStyles };
});
