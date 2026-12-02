// The filters chosen now, for the two places that show them: the chips beside the
// Filters button and the count line above the wall.
import { computed } from 'vue';
import type { SourceId } from '../api/types';
import { t } from '../i18n';
import { ALL_FONTS_VIEW, usePreviewStore } from '../stores/preview';
import { useSearchStore } from '../stores/search';
import { useSourcesStore } from '../stores/sources';
import { useTagsStore } from '../stores/tags';
import { chipGroups, chosenLanguages, hasFilters, languageName } from './chips';
import { traitChips, traitLineLabel } from './traits';

export function useActiveFilters() {
  const search = useSearchStore();
  const sources = useSourcesStore();
  const tags = useTagsStore();
  const preview = usePreviewStore();

  /** A source chip shows the folder's name. */
  function sourceName(id: SourceId): string {
    const path = sources.sources.find((s) => s.id === id)?.path;
    return path?.split(/[\\/]/).filter(Boolean).pop() ?? t('chips.source', { id: String(id) });
  }

  const groups = computed(() => chipGroups(search.filters, search.counts, sourceName, tags.nameOf));
  const languages = computed(() => chosenLanguages(search.filters));
  const chips = computed(() => groups.value.flatMap((g) => g.chips.filter((c) => c.selected)));
  /** The glyph traits chosen on the Letters preset's letters or typed in the box (E49.6). */
  const traits = computed(() => traitChips(search.traits, search.traitCatalog));
  /** The foundry chosen in the sidebar (E50.12), as its chip names it: "Foundry · Google". */
  const foundry = computed(() =>
    search.foundry === null ? null : t('chips.foundry', { name: search.foundry }),
  );
  /** The fonts the watcher added, after "Show" on its notice (E51.2): "New in Fonts · 3". */
  const only = computed(() => search.only?.label ?? null);
  /** The count line's switch hides the families missing glyphs of your text (E43.3). */
  const rendersText = computed(() => search.hiding);
  /** Every chosen filter's name, in the order the chips show them. */
  const labels = computed(() => [
    ...chips.value.map((c) => c.label),
    ...languages.value.map((code) => languageName(search.languages, code)),
    ...traits.value.map(traitLineLabel),
    ...(foundry.value ? [foundry.value] : []),
    ...(only.value ? [only.value] : []),
    ...(rendersText.value ? [t('chips.rendersText')] : []),
  ]);

  /** True while any filter is on: a chip of any kind, a weight or width range, the open collection. */
  const filtering = computed(
    () =>
      hasFilters(search.filters) ||
      traits.value.length > 0 ||
      foundry.value !== null ||
      only.value !== null ||
      rendersText.value,
  );

  /** The count line's switch (E43.3) is remembered with the All fonts view: off goes there. */
  function stopHiding(): void {
    preview.update(ALL_FONTS_VIEW, { hideMissing: false });
  }

  /**
   * Clear all: every filter, the count line's switch too. The one function behind the
   * drawer's Clear, the top line's Clear all and the palette's command (E61.2).
   */
  function clearAll(): void {
    search.traits = [];
    search.foundry = null;
    search.only = null;
    search.setFilters({});
    stopHiding();
  }

  return {
    groups,
    languages,
    traits,
    foundry,
    only,
    rendersText,
    chips,
    labels,
    filtering,
    stopHiding,
    clearAll,
  };
}
