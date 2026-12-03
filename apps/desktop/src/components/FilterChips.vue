<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  watch,
  type ComponentPublicInstance,
} from 'vue';
import type { ApiError } from '../api/types';
import { formatNumber, t } from '../i18n';
import { useActiveFilters } from '../search/activeFilters';
import {
  chipsThatFit,
  hasChosenFilters,
  isCommonFeature,
  languageName,
  toggleChip,
  toggleLanguage,
  type Chip,
} from '../search/chips';
import { LANGUAGES_SHOWN } from '../search/languages';
import { traitChipTail, traitLineLabel, type TraitChip } from '../search/traits';
import { useActions } from '../stores/commands';
import { useCollectionsStore } from '../stores/collections';
import { useLibraryStore } from '../stores/library';
import { ALL_FONTS_VIEW, usePreviewStore } from '../stores/preview';
import { useSearchStore } from '../stores/search';
import UiBadge from './ui/UiBadge.vue';
import UiButton from './ui/UiButton.vue';
import UiDrawer from './ui/UiDrawer.vue';
import ErrorText from './ErrorText.vue';
import FilterFoldRow from './FilterFoldRow.vue';
import { useFolded } from './useFolded';

const search = useSearchStore();
const collections = useCollectionsStore();
const preview = usePreviewStore();
const library = useLibraryStore();
const uid = useId();
const {
  groups,
  languages,
  traits,
  foundry,
  only,
  rendersText,
  chips: active,
  labels,
  filtering,
  stopHiding,
  clearAll,
} = useActiveFilters();
// A trait chip names its glyph and value from the catalog (E49.6).
watch(
  () => search.traits.length,
  (n) => {
    if (n) void search.loadTraitCatalog();
  },
  { immediate: true },
);

// The first languages of the API's answer sit in the drawer (the user's lead, ADR 0028),
// with every chosen one; the rest hide behind an expander.
const allLanguages = ref(false);
const shownLanguages = computed(() => {
  const all = search.languages;
  if (allLanguages.value) return all;
  return all.filter((l, i) => i < LANGUAGES_SHOWN || languages.value.includes(l.code));
});

// The palette clears every filter through the same function as the drawer and the top line.
useActions([
  {
    id: 'filters.clearAll',
    get title() {
      return t('chips.clearAllCommand');
    },
    get group() {
      return t('palette.groups.search');
    },
    enabled: () => filtering.value,
    run: clearAll,
  },
]);

// The facets live in a drawer; the bar shows only what is chosen, as chips to remove.
const drawerOpen = ref(false);
const bar = ref<HTMLElement | null>(null);
const opener = ref<HTMLButtonElement | null>(null);
// Features and its inner "Stylistic sets and variants" fold (E61.4); both start folded and
// the state is a view preference kept across restarts.
const { folded: featuresFolded, toggle: toggleFeatures } = useFolded('filters.features', true);
const { folded: moreFolded, toggle: toggleMore } = useFolded('filters.moreFeatures', true);
/** Features sit at the end of the drawer, folded: they are many and rarely used. */
const facetGroups = computed(() => groups.value.filter((g) => g.facet !== 'features'));
/** Language sits right after Class, not at the bottom of a long drawer. */
const LANGUAGE_SLOT = { facet: 'language' as const };
const drawerFacets = computed(() => {
  const list: ((typeof facetGroups.value)[number] | typeof LANGUAGE_SLOT)[] = [
    ...facetGroups.value,
  ];
  const i = list.findIndex((g) => g.facet === 'classification');
  list.splice(i < 0 ? list.length : i + 1, 0, LANGUAGE_SLOT);
  return list;
});
const featureGroup = computed(() => groups.value.find((g) => g.facet === 'features') ?? null);
/** Named features stand first; stylistic sets, variants and the rest under their own fold. */
const commonFeatures = computed(
  () => featureGroup.value?.chips.filter((c) => isCommonFeature(String(c.value))) ?? [],
);
const otherFeatures = computed(
  () => featureGroup.value?.chips.filter((c) => !isCommonFeature(String(c.value))) ?? [],
);
/** A chosen feature is never hidden: a folded row still shows its chosen chips. */
const shownFeatures = computed(() =>
  featuresFolded.value
    ? (featureGroup.value?.chips.filter((c) => c.selected) ?? [])
    : commonFeatures.value,
);
const shownOther = computed(() =>
  moreFolded.value ? otherFeatures.value.filter((c) => c.selected) : otherFeatures.value,
);
/** A fold row's note: "N chosen" with a chosen chip under it, else how many it holds. */
const foldNote = (chips: readonly Chip[]) =>
  chosenNote(chosenIn(chips)) || formatNumber(chips.length);
const activeCount = computed(() => labels.value.length);
/** "3 chosen" after a title or a group's label; empty with none chosen. */
const chosenNote = (n: number) => (n ? t('chips.chosen', { count: n }) : '');
const chosenIn = (chips: readonly Chip[]) => chips.filter((c) => c.selected).length;
/** A smart collection needs a chosen filter; the open collection alone is none. */
const savable = computed(() => hasChosenFilters(search.filters));

/** A chip's accessible name: its label and the families it gives. */
const chipLabel = (name: string, n: number) =>
  t('chips.chipLabel', { name, families: t('chips.families', { count: n }) });

function toggle(chip: Chip): void {
  search.setFilters(toggleChip(search.filters, chip.facet, chip.value));
}

// The two Features fold rows; a folded row shows only the chosen chips (E61.4).
const featuresRow = ref<ComponentPublicInstance | null>(null);
const moreRow = ref<ComponentPublicInstance | null>(null);
/** Unchoosing a chip a folded row shows only because it is chosen takes it away: focus goes to the row. */
async function toggleFeature(chip: Chip, fold: 'features' | 'more'): Promise<void> {
  const folded = fold === 'features' ? featuresFolded.value : moreFolded.value;
  const leaves = folded && chip.selected;
  toggle(chip);
  if (!leaves) return;
  await nextTick();
  const row = fold === 'features' ? featuresRow.value : moreRow.value;
  (row?.$el as HTMLElement | undefined)?.focus();
}

/** Choosing a language also puts its pangram in the All fonts previews. */
function onLanguage(code: string): void {
  const adding = !languages.value.includes(code);
  search.setFilters(toggleLanguage(search.filters, code));
  if (adding && search.languages.find((l) => l.code === code)?.pangram) {
    preview.update(ALL_FONTS_VIEW, { language: code });
  }
}

/** Takes a filter off from its chip; the chip goes away, so the focus goes to the button. */
async function remove(off: () => void): Promise<void> {
  off();
  await nextTick();
  if (!drawerOpen.value) opener.value?.focus();
}

/** A trait chip's accessible name: "R leg straight". */
const traitName = (c: TraitChip) => traitLineLabel(c);

// The chips stay on one row: those that do not fit stay in the page, unseen, to be
// measured again, and "+N" stands for them and opens the drawer.
const row = ref<HTMLElement | null>(null);
const more = ref<HTMLButtonElement | null>(null);
const clearer = ref<HTMLButtonElement | null>(null);
const fit = ref(Infinity);
const spilled = computed(() => Math.max(0, activeCount.value - fit.value));

function measure(): void {
  const el = row.value;
  if (!el) return;
  const widths = [...el.querySelectorAll<HTMLElement>('.chip.active')].map((c) => c.offsetWidth);
  const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
  fit.value = chipsThatFit(
    widths,
    el.clientWidth,
    more.value?.offsetWidth ?? 0,
    gap,
    clearer.value?.offsetWidth ?? 0,
  );
}
watch(labels, measure, { flush: 'post' });
let observer: ResizeObserver | undefined;
onMounted(() => {
  measure();
  if (typeof ResizeObserver === 'undefined' || !row.value) return;
  observer = new ResizeObserver(measure);
  observer.observe(row.value);
});
onBeforeUnmount(() => observer?.disconnect());

/** "+N" may be gone when the drawer closes: focus goes back to the button, not to it. */
function openFromMore(): void {
  opener.value?.focus();
  drawerOpen.value = true;
}

// Saving the chosen filters as a smart collection (E14.4): the rules are the
// filters as they are, so the collection lists the families the chips gave.
const naming = ref(false);
const name = ref('');
/** The name of the smart collection just saved, for the status line. */
const saved = ref('');
const saveError = ref<ApiError | null>(null);
const nameInput = ref<HTMLInputElement | null>(null);
const saveButton = ref<ComponentPublicInstance | null>(null);
// The result line says what was saved until a filter changes.
watch(labels, () => (saved.value = ''));

/** The foot's Clear all: aria-disabled, not disabled, so the focus stays on it. */
function clearFromFoot(): void {
  if (filtering.value) clearAll();
}

async function startSave(): Promise<void> {
  naming.value = true;
  saved.value = '';
  saveError.value = null;
  await nextTick();
  nameInput.value?.focus();
}

/** Closes the name field and gives focus back to the button. */
async function endSave(): Promise<void> {
  naming.value = false;
  saveError.value = null;
  name.value = '';
  await nextTick();
  (saveButton.value?.$el as HTMLElement | undefined)?.focus();
}

async function save(): Promise<void> {
  try {
    const c = await search.saveAsSmartCollection(name.value);
    saved.value = c.name;
    await endSave();
    // The sidebar lists it, with its count.
    await collections.refresh();
  } catch (e) {
    saveError.value = e as ApiError;
  }
}
</script>

<template>
  <section ref="bar" class="chips" :aria-label="t('chips.filters')">
    <button
      ref="opener"
      type="button"
      class="opener"
      aria-haspopup="dialog"
      :aria-expanded="drawerOpen"
      @click="drawerOpen = !drawerOpen"
    >
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
        <path
          d="M2 4h12M4.5 8h7M7 12h2"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        />
      </svg>
      {{ t('chips.filters') }}
      <UiBadge v-if="activeCount" tone="accent" class="count">{{
        formatNumber(activeCount)
      }}</UiBadge>
    </button>
    <div ref="row" class="row">
      <button
        v-for="(chip, i) in active"
        :key="`${chip.facet}:${String(chip.value)}`"
        type="button"
        class="chip active"
        :class="{ spilled: i >= fit }"
        :aria-label="t('chips.remove', { name: chip.label })"
        @click="remove(() => toggle(chip))"
      >
        {{ chip.label }}
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </button>
      <button
        v-for="(code, i) in languages"
        :key="`lang:${code}`"
        type="button"
        class="chip active"
        :class="{ spilled: active.length + i >= fit }"
        :aria-label="t('chips.remove', { name: languageName(search.languages, code) })"
        @click="remove(() => onLanguage(code))"
      >
        {{ languageName(search.languages, code) }}
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </button>
      <button
        v-for="(c, i) in traits"
        :key="`trait:${c.traitId}`"
        type="button"
        class="chip active trait"
        data-testid="trait-chip"
        :class="{ spilled: active.length + languages.length + i >= fit }"
        :title="c.text"
        :aria-label="t('chips.remove', { name: traitName(c) })"
        @click="remove(() => search.chooseTraitValue(c.traitId, null))"
      >
        <b class="glyph">{{ c.glyph }}</b>
        <span>{{ traitChipTail(c) }}</span>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </button>
      <button
        v-if="foundry"
        type="button"
        class="chip active"
        data-testid="foundry-chip"
        :class="{ spilled: active.length + languages.length + traits.length >= fit }"
        :aria-label="t('chips.remove', { name: foundry })"
        @click="remove(() => search.setFoundry(null))"
      >
        {{ foundry }}
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </button>
      <button
        v-if="only"
        type="button"
        class="chip active"
        data-testid="only-chip"
        :class="{
          spilled: active.length + languages.length + traits.length + (foundry ? 1 : 0) >= fit,
        }"
        :aria-label="t('chips.remove', { name: only })"
        @click="remove(() => search.clearOnly())"
      >
        {{ only }}
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </button>
      <button
        v-if="rendersText"
        type="button"
        class="chip active"
        data-testid="renders-text-chip"
        :class="{
          spilled:
            active.length + languages.length + traits.length + (foundry ? 1 : 0) + (only ? 1 : 0) >=
            fit,
        }"
        :aria-label="t('chips.remove', { name: t('chips.rendersText') })"
        @click="remove(stopHiding)"
      >
        {{ t('chips.rendersText') }}
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
      </button>
      <button
        ref="more"
        type="button"
        class="chip more-chips"
        :class="{ spilled: spilled === 0 }"
        :aria-label="t('chips.more', { count: spilled })"
        @click="openFromMore"
      >
        +{{ formatNumber(spilled) }}
      </button>
      <!-- Clear all (E61.2, board 20): text, not a chip, after the last chip and "+N". -->
      <button
        v-if="activeCount"
        ref="clearer"
        type="button"
        class="clear-all"
        data-testid="clear-all"
        :aria-label="t('chips.clearAllLabel', { count: activeCount })"
        @click="remove(clearAll)"
      >
        {{ t('chips.clearAll') }}
      </button>
    </div>

    <UiDrawer
      :open="drawerOpen"
      :label="t('chips.options')"
      :heading="t('chips.filters')"
      :note="chosenNote(activeCount)"
      :width="344"
      :anchor="bar"
      @close="drawerOpen = false"
    >
      <template v-for="g in drawerFacets" :key="g.facet">
        <div
          v-if="g.facet === 'language'"
          class="facet"
          role="group"
          :aria-label="t('chips.languages')"
        >
          <div class="label-line" aria-hidden="true">
            <h3 class="label">{{ t('chips.language') }}</h3>
            <span class="chosen">{{ chosenNote(languages.length) }}</span>
          </div>
          <div class="chipset">
            <button
              v-for="l in shownLanguages"
              :key="l.code"
              type="button"
              class="chip"
              :aria-pressed="languages.includes(l.code)"
              @click="onLanguage(l.code)"
            >
              {{ l.name }}
            </button>
            <button
              v-if="search.languages.length > LANGUAGES_SHOWN"
              type="button"
              class="more"
              :aria-expanded="allLanguages"
              @click="allLanguages = !allLanguages"
            >
              {{
                allLanguages
                  ? t('chips.fewerLanguages')
                  : t('chips.moreLanguages', { count: search.languages.length - LANGUAGES_SHOWN })
              }}
            </button>
          </div>
        </div>
        <div v-else class="facet" role="group" :aria-label="g.label">
          <div class="label-line" aria-hidden="true">
            <h3 class="label">{{ g.label }}</h3>
            <span class="chosen">{{ chosenNote(chosenIn(g.chips)) }}</span>
          </div>
          <div class="chipset">
            <button
              v-for="chip in g.chips"
              :key="String(chip.value)"
              type="button"
              class="chip"
              :aria-pressed="chip.selected"
              :aria-label="chipLabel(chip.label, chip.count)"
              @click="toggle(chip)"
            >
              {{ chip.label }} <span class="n">{{ chip.count }}</span>
            </button>
          </div>
        </div>
      </template>
      <div v-if="featureGroup" class="facet features" role="group" :aria-label="featureGroup.label">
        <FilterFoldRow
          ref="featuresRow"
          :folded="featuresFolded"
          :controls="`${uid}-features`"
          :label="featureGroup.label"
          :note="foldNote(featureGroup.chips)"
          @toggle="toggleFeatures"
        />
        <div
          v-show="!featuresFolded || shownFeatures.length"
          :id="`${uid}-features`"
          class="fold-body"
          data-testid="features-body"
        >
          <div v-if="shownFeatures.length" class="chipset">
            <button
              v-for="chip in shownFeatures"
              :key="String(chip.value)"
              type="button"
              class="chip"
              :title="String(chip.value)"
              :aria-pressed="chip.selected"
              :aria-label="chipLabel(chip.label, chip.count)"
              @click="toggleFeature(chip, 'features')"
            >
              {{ chip.label }} <span class="n">{{ chip.count }}</span>
            </button>
          </div>
          <template v-if="!featuresFolded && otherFeatures.length">
            <FilterFoldRow
              ref="moreRow"
              class="inner"
              :folded="moreFolded"
              :controls="`${uid}-more-features`"
              :label="t('chips.moreFeatures')"
              :note="foldNote(otherFeatures)"
              @toggle="toggleMore"
            />
            <div
              v-show="shownOther.length"
              :id="`${uid}-more-features`"
              class="chipset"
              data-testid="more-features-body"
            >
              <button
                v-for="chip in shownOther"
                :key="String(chip.value)"
                type="button"
                class="chip"
                :title="String(chip.value)"
                :aria-pressed="chip.selected"
                :aria-label="chipLabel(chip.label, chip.count)"
                @click="toggleFeature(chip, 'more')"
              >
                {{ chip.label }} <span class="n">{{ chip.count }}</span>
              </button>
            </div>
          </template>
        </div>
      </div>
      <template #foot>
        <!-- The result, from the list's own count; after a save, what was saved. -->
        <p class="result" role="status" data-testid="drawer-result">
          <template v-if="saved">{{ t('chips.saved', { name: saved }) }}</template>
          <template v-else>
            <span
              ><b>{{ t('chips.families', { count: search.resultCount }) }}</b>
              {{ t('chips.matchVerb', { count: search.resultCount }) }}</span
            >
            <span class="of">{{
              t('chips.ofTotal', { total: formatNumber(library.families.length) })
            }}</span>
          </template>
        </p>
        <form
          v-if="naming"
          class="save"
          :aria-label="t('chips.saveAsSmart')"
          @submit.prevent="save"
          @keydown.esc.prevent.stop="endSave"
        >
          <label class="name-label" :for="`${uid}-name`">{{ t('chips.smartName') }}</label>
          <input
            :id="`${uid}-name`"
            ref="nameInput"
            v-model="name"
            class="name"
            :placeholder="t('chips.namePlaceholder')"
            :aria-invalid="saveError ? 'true' : undefined"
            :aria-describedby="saveError ? `${uid}-error` : undefined"
            @input="saveError = null"
          />
          <p v-if="saveError" :id="`${uid}-error`" role="alert" class="error">
            <ErrorText :error="saveError" />
          </p>
          <div class="buttons">
            <UiButton variant="secondary" @click="endSave">{{ t('common.cancel') }}</UiButton>
            <UiButton variant="primary" type="submit" class="grow">{{ t('common.save') }}</UiButton>
          </div>
        </form>
        <div v-else class="buttons">
          <UiButton
            variant="secondary"
            data-testid="drawer-clear-all"
            :aria-disabled="filtering ? undefined : 'true'"
            @click="clearFromFoot"
            >{{ t('chips.clearAll') }}</UiButton
          >
          <UiButton
            ref="saveButton"
            variant="primary"
            class="grow"
            :disabled="!savable"
            :title="savable ? undefined : t('chips.saveHint')"
            @click="startSave"
          >
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path
                d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"
                fill="none"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linejoin="round"
              />
            </svg>
            {{ t('chips.saveAsSmart') }}
          </UiButton>
        </div>
      </template>
    </UiDrawer>
  </section>
</template>

<style scoped>
.chips {
  display: flex;
  align-items: center;
  gap: var(--fm-space-2);
}
.opener {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--fm-space-2);
  font-size: var(--fm-text-sm);
}
.opener[aria-expanded='true'] {
  background-color: var(--fm-hover);
}
/* A pill, and the digits line up. */
.count {
  border-radius: var(--fm-radius-lg);
  padding-inline: var(--fm-space-2);
  font-variant-numeric: tabular-nums;
}
.row {
  position: relative;
  display: flex;
  flex: 1 1 0;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--fm-space-1);
  min-width: 0;
}
/* Out of the row and of the keyboard's way, but still measured. */
.spilled {
  position: absolute;
  visibility: hidden;
}
.label-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--fm-space-2);
  margin: 0 0 var(--fm-space-2);
}
.chosen {
  font-size: var(--fm-text-xs);
  font-variant-numeric: tabular-nums;
}
.label {
  margin: 0;
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
/* Each group under a hairline, the first one excepted. */
.facet {
  padding-block: var(--fm-space-4);
}
.facet:first-child {
  padding-top: 0;
}
.facet + .facet {
  border-top: 1px solid var(--fm-border);
}
.chipset {
  display: flex;
  flex-wrap: wrap;
  gap: var(--fm-space-1);
}
/* "N more…" of Language: a quiet text button after the chips. */
.more {
  height: 28px;
  padding: 0 var(--fm-space-2);
  border-color: transparent;
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
.chip {
  padding: 2px 8px;
  border: 1px solid var(--fm-border-strong);
  border-radius: var(--fm-radius-md);
  background-color: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--fm-text-sm);
}
/* The drawer's chips are pills of one height (board 20). */
.chipset .chip {
  display: inline-flex;
  align-items: center;
  gap: var(--fm-space-1);
  height: 28px;
  padding: 0 10px;
  border-radius: 999px;
}
.chip[aria-pressed='true'] {
  border-color: var(--fm-accent);
  background-color: var(--fm-accent);
  color: var(--fm-on-accent);
}
.chip.active,
.more-chips {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--fm-space-1);
  border-radius: var(--fm-radius-lg);
  white-space: nowrap;
}
.more-chips {
  color: var(--fm-muted);
}
/* A glyph-trait chip (E49.6, board 8-letters-filtered.png): the glyph in semibold, an accent edge. */
.chip.trait {
  border-color: var(--fm-accent);
}
.chip.trait .glyph {
  font-weight: 600;
}
/* Underlined text in the text colour: an action, not one more filter. */
.clear-all {
  flex: none;
  padding: 2px 4px;
  border-color: transparent;
  background-color: transparent;
  color: var(--fm-fg);
  font-size: var(--fm-text-sm);
  text-decoration: underline;
  text-underline-offset: 2px;
  white-space: nowrap;
}
/* Features folds (E61.4): the chips under the row, the inner row under the chips. */
.fold-body {
  display: flex;
  flex-direction: column;
  gap: var(--fm-space-2);
  margin-top: var(--fm-space-2);
}
.n {
  color: var(--fm-muted);
  font-variant-numeric: tabular-nums;
}
.chip[aria-pressed='true'] .n {
  color: inherit;
}
.result {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--fm-space-2);
  margin: 0 0 var(--fm-space-3);
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
  font-variant-numeric: tabular-nums;
}
.result b {
  color: var(--fm-fg);
  font-weight: 600;
}
.of {
  flex: none;
}
.buttons {
  display: flex;
  gap: var(--fm-space-2);
}
/* Save takes the rest of the width. */
.grow {
  flex: 1 1 auto;
  min-width: 0;
}
.save {
  display: flex;
  flex-direction: column;
  gap: var(--fm-space-2);
  margin: 0;
}
.name-label {
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
.name {
  width: 100%;
  height: 32px;
}
.error {
  margin: 0;
  color: var(--fm-danger);
  font-size: var(--fm-text-sm);
}
</style>
