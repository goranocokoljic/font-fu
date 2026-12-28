<script setup lang="ts">
// The line above the wall: how many families there are, which filters gave them, the one
// selected row with its state (several: 'N selected' and how to select, E44.1), and at its end
// the Sort button with its menu (E62.4, board 21): the key and direction, or Shuffle with
// "Shuffle again". The API does the sorting. With your own text past Basic Latin on the wall it says how many of the
// families render it completely (E43.1; the API checks the coverage), and the reading rows
// add their body size and line height. A switch beside the count hides the families with
// missing glyphs (E43.3): a filter remembered with the view, shown as a chip by the Filters.
// A likeness sort (E49.9) keeps its chip before the button, 'Sorted by R like Inter': the
// reference glyph in its own face, removable; removing it, or choosing a sort in the menu, ends it.
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { t } from '../i18n';
import { SORT_GROUPS, type ColumnId } from '../list/columns';
import { rowStateLabel, styleName } from '../list/rows';
import { faceFamily, useFaceLoader } from '../preview/faceLoader';
import { useActiveFilters } from '../search/activeFilters';
import { beyondBasicLatin } from '../preview/sampleText';
import { useFontListStore } from '../stores/fontList';
import { usePreviewStore } from '../stores/preview';
import { useSearchStore } from '../stores/search';
import { useViewsStore } from '../stores/views';
import SortMenu from './SortMenu.vue';
import UiSwitch from './ui/UiSwitch.vue';
import ErrorText from './ErrorText.vue';
import UnloadedSample from './UnloadedSample.vue';

const props = defineProps<{
  view: string;
  /** The wall shows its reading rows (E43.1): the line names their body size. */
  rows?: boolean;
}>();

const search = useSearchStore();
const fontList = useFontListStore();
const views = useViewsStore();
const { labels } = useActiveFilters();
const uid = useId();

const selecting = computed(() => fontList.selectedCount > 1);
const selectedRow = computed(() =>
  fontList.selectedRows.length === 1 ? fontList.selectedRows[0]! : null,
);
const selectedName = computed(() => {
  const row = selectedRow.value;
  if (!row) return '';
  return row.kind === 'family' ? row.family.name : `${row.family.name} ${styleName(row)}`;
});
const familyCount = computed(() => search.resultCount);
/** Nothing to count before the first answer, or in an empty library (its empty state says so). */
const shown = computed(() => search.hits !== null || fontList.families.length > 0);

const preview = usePreviewStore();
const settings = computed(() => preview.settingsFor(props.view));
/** Your own text, when it has characters some faces may lack; else empty. */
const coverText = computed(() => {
  const s = settings.value;
  const text = s.sample === 'custom' ? s.customText.trim() : '';
  return beyondBasicLatin(text) ? text : '';
});
watch(coverText, (text) => search.setCoverText(text), { immediate: true });
watch(
  () => settings.value.hideMissing,
  (on) => search.setHideMissing(on),
  { immediate: true },
);
onBeforeUnmount(() => {
  search.setCoverText('');
  search.setHideMissing(false);
});
/** How many of the families render your text completely; null when not counted. */
const covering = computed(() =>
  coverText.value && search.coverText === coverText.value ? search.coverTotal : null,
);
/** The families before the switch hides any (with it on, the list holds only the covering). */
const coverBase = computed(() => search.coverBase ?? familyCount.value);
/** How many the switch hides, or would hide. */
const missing = computed(() =>
  covering.value === null ? 0 : Math.max(0, coverBase.value - covering.value),
);
const hideOn = computed(() => settings.value.hideMissing);
/** The switch shows while it can hide something, and while it is on (to turn it off). */
const showSwitch = computed(
  () => !selecting.value && covering.value !== null && (missing.value > 0 || hideOn.value),
);
function setHide(on: boolean): void {
  preview.update(props.view, { hideMissing: on });
}
const bodyText = computed(() =>
  t('home.bodySize', {
    size: settings.value.bodySizePx,
    lineHeight: settings.value.bodyLineHeight,
  }),
);

const like = computed(() => search.likeGlyph);
const likeText = computed(() =>
  like.value ? t('home.sort.like', { glyph: like.value.glyph, family: like.value.family }) : '',
);
// The chip draws the reference glyph in the reference face, held while the chip shows it.
const loader = useFaceLoader();
let heldFace: number | null = null;
watch(
  () => like.value?.face ?? null,
  (face) => {
    if (face === heldFace) return;
    if (heldFace !== null) loader.release(heldFace);
    heldFace = face;
    if (face !== null) void loader.acquire(face).catch(() => {});
  },
  { immediate: true },
);
onBeforeUnmount(() => {
  if (heldFace !== null) loader.release(heldFace);
});
const likeUnloaded = computed(() => like.value && loader.stateOf(like.value.face) === 'failed');
const likeGlyphStyle = computed(() =>
  like.value ? { fontFamily: `"${faceFamily(like.value.face)}", system-ui, sans-serif` } : {},
);
/** Removes the likeness sort; the chip goes, so the focus goes to the Sort button. */
async function removeLike(): Promise<void> {
  search.setLikeGlyph(null);
  await nextTick();
  sortMenu.value?.focus();
}

const sortMenu = ref<InstanceType<typeof SortMenu> | null>(null);
const sort = computed(() => views.tableFor(props.view).sort);
const shuffled = computed(() => views.shuffledFor(props.view));
const typing = computed(() => search.query.trim() !== '');
/** The API's default: best match for a text search, else A to Z. */
const current = computed<ColumnId | 'shuffle' | null>(() =>
  shuffled.value ? 'shuffle' : (sort.value?.column ?? (typing.value ? null : 'name')),
);

/** A sort chosen in the menu replaces a likeness sort and Shuffle. */
function choose(id: ColumnId | null): void {
  search.setLikeGlyph(null);
  views.setSort(props.view, id, id !== null && !!sort.value?.descending);
}
/** Shuffle, and "Shuffle again": a new seed each time; a likeness sort ends. */
function shuffle(): void {
  search.setLikeGlyph(null);
  views.shuffle(props.view);
}
function setDescending(on: boolean): void {
  const c = current.value;
  if (c === null || c === 'shuffle') return;
  views.setSort(props.view, c, on);
}
</script>

<template>
  <div v-show="shown || search.error" class="line" data-testid="count-line">
    <p v-if="search.error" role="alert" class="error"><ErrorText :error="search.error" /></p>
    <p
      class="count"
      :class="{ tight: showSwitch }"
      role="status"
      :title="labels.join(' · ') || undefined"
    >
      <template v-if="selecting">
        <strong data-testid="selected-count">{{
          t('home.selected', { count: fontList.selectedCount })
        }}</strong>
        · {{ t('home.selectHint') }}
      </template>
      <template v-else-if="shown && covering !== null">
        <strong data-testid="renders-text">{{
          t('home.rendersText.count', { covered: covering, count: coverBase })
        }}</strong>
        {{ t('home.rendersText.tail', { count: coverBase }) }}
      </template>
      <template v-else-if="shown">
        <strong>{{ t('home.families', { count: familyCount }) }}</strong>
        <template v-for="label in labels" :key="label"> · {{ label }}</template>
      </template>
    </p>
    <label v-if="showSwitch" class="hide" data-testid="hide-missing">
      <UiSwitch
        :id="`${uid}-hide`"
        :checked="hideOn"
        :aria-labelledby="`${uid}-hide-label`"
        @click="setHide(!hideOn)"
      />
      <span :id="`${uid}-hide-label`">{{ t('home.rendersText.hide', { count: missing }) }}</span>
    </label>
    <p v-if="selectedRow" class="selected-row" data-testid="selected-row">
      <bdi class="selected-name">{{ selectedName }}</bdi>
      <span aria-hidden="true">·</span>
      <span data-testid="selected-row-state">{{ rowStateLabel(selectedRow) }}</span>
    </p>
    <p v-if="rows" class="body" data-testid="body-size">{{ bodyText }}</p>
    <div class="sort">
      <template v-if="like">
        <span>{{ t('home.sort.byLike') + ' ' }}</span>
        <button
          type="button"
          class="like-chip"
          data-testid="like-chip"
          :title="t('home.sort.likeHint')"
          :aria-label="t('home.sort.removeLike', { name: likeText })"
          @click="removeLike"
        >
          <UnloadedSample
            v-if="likeUnloaded"
            data-testid="like-glyph"
            :face="like.face"
            :text="like.glyph"
            :size-px="15"
            interface-sized
            inline
            ><template #nothing>{{ like.glyph }}</template></UnloadedSample
          >
          <b v-else class="like-glyph" data-testid="like-glyph" :style="likeGlyphStyle">{{
            like.glyph
          }}</b>
          <span>{{ ' ' + t('home.sort.likeTail', { family: like.family }) }}</span>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5" />
          </svg>
        </button>
        {{ ' ' }}
      </template>
      <SortMenu
        ref="sortMenu"
        :groups="SORT_GROUPS"
        :current="current"
        :descending="!!sort?.descending"
        :best-match="typing"
        :like="!!like"
        @choose="choose"
        @shuffle="shuffle"
        @direction="setDescending"
      />
    </div>
  </div>
</template>

<style scoped>
.line {
  display: flex;
  flex: none;
  align-items: baseline;
  gap: var(--fm-space-4);
  padding: var(--fm-space-1) var(--fm-space-4);
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
.count {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.count.tight {
  flex: 0 1 auto;
}
/* The switch sits right after the count; the rest of the line stays at the end. */
.hide {
  display: flex;
  flex: 1;
  align-items: center;
  align-self: center;
  gap: var(--fm-space-2);
  min-width: 0;
  white-space: nowrap;
  cursor: pointer;
}
.hide span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.count strong {
  color: var(--fm-fg);
  font-weight: 500;
}
.error {
  margin: 0;
  color: var(--fm-danger);
}
.selected-row {
  display: flex;
  flex: 0 1 auto;
  gap: var(--fm-space-1);
  min-width: 0;
  max-width: 50%;
  margin: 0;
  white-space: nowrap;
}
.selected-name {
  overflow: hidden;
  color: var(--fm-fg);
  font-weight: 500;
  text-overflow: ellipsis;
}
.body {
  flex: none;
  margin: 0;
  white-space: nowrap;
}
.sort {
  display: flex;
  flex: none;
  align-items: baseline;
  gap: var(--fm-space-2);
  margin-inline-start: auto;
  white-space: nowrap;
}
/* The likeness sort's chip (E49.9): the reference glyph in its own face, an accent edge, as
   the glyph-trait chips have. */
.like-chip {
  display: inline-flex;
  align-items: center;
  gap: var(--fm-space-1);
  margin-inline-start: var(--fm-space-1);
  padding: 0 var(--fm-space-2);
  border: 1px solid var(--fm-accent);
  border-radius: var(--fm-radius-lg);
  background: none;
  color: var(--fm-fg);
  font: inherit;
  cursor: pointer;
}
.like-chip:hover {
  background-color: var(--fm-surface-2);
}
.like-chip:focus-visible {
  outline: 2px solid var(--fm-accent);
  outline-offset: 1px;
}
.like-glyph {
  font-size: 1.15em;
  font-weight: 400;
  line-height: 1;
}
</style>
