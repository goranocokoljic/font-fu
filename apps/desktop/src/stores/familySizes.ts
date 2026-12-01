import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { HERO_SIZE, STYLES_SIZE, TEXT_SIZES, clampSize } from '../preview/sizeControl';

/** The localStorage key of the family page's sizes (a view preference). */
export const FAMILY_SIZES_STORAGE_KEY = 'fm.familySizes.v1';

/** The sizes the family page draws its specimens at, in true px. */
export interface FamilySizes {
  /** The hero's (E60.4). */
  hero: number;
  /** The Styles section's rows, named and ramp alike (E60.5). */
  styles: number;
  /** The Text section's three columns, captions, body and lead, in that order (E60.6). */
  text: number[];
}

/** A saved set of the Text columns, repaired: each bad or missing size takes its default. */
function normalizeTextSizes(raw: unknown): number[] {
  const list = Array.isArray(raw) ? raw : [];
  return TEXT_SIZES.map((bounds, i) => clampSize(list[i], bounds));
}

/** A saved set, repaired: a bad or missing size takes its default. */
export function normalizeFamilySizes(raw: unknown): FamilySizes {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<string, unknown>>;
  return {
    hero: clampSize(r.hero, HERO_SIZE),
    styles: clampSize(r.styles, STYLES_SIZE),
    text: normalizeTextSizes(r.text),
  };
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
  const text = ref<number[]>(saved.text);

  function save(): void {
    try {
      storage()?.setItem(
        FAMILY_SIZES_STORAGE_KEY,
        JSON.stringify({ hero: hero.value, styles: styles.value, text: text.value }),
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

  /**
   * Sets the size of one Text column (0 captions, 1 body, 2 lead), kept inside 8 to 72 px on
   * whole pixels. The other columns keep theirs; the order of the columns never changes.
   */
  function setText(column: number, value: number): void {
    const bounds = TEXT_SIZES[column];
    if (!bounds) return;
    const next = clampSize(value, bounds);
    if (next === text.value[column]) return;
    text.value = text.value.map((v, i) => (i === column ? next : v));
    save();
  }

  /** Whether any Text column is off its default: then "Reset sizes" shows. */
  const textOffDefault = computed(() => text.value.some((v, i) => v !== TEXT_SIZES[i]?.default));

  /** Puts the three Text columns back to 12, 17 and 24 px. */
  function resetText(): void {
    if (!textOffDefault.value) return;
    text.value = TEXT_SIZES.map((b) => b.default);
    save();
  }

  return { hero, styles, text, textOffDefault, setHero, setStyles, setText, resetText };
});
