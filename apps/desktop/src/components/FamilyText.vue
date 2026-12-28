<script setup lang="ts">
// The Text section of the family page (E42.4): the same passage at three sizes, at the user's line
// length and leading, on paper or ink, with the middle column's size on the opposite ground below.
// The columns share one width, the measure at the first column's size, as on the board: at the
// default all three show side by side, and a longer measure scrolls the row sideways instead of
// leaving the slider dead. Each column's size is the user's (E60.6, board 17): a small field in
// its label, 8 to 72 px; sizes too wide for three columns stack them instead.
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import type { FaceDetail } from '../api/types';
import { formatNumber, t } from '../i18n';
import {
  INK_COLUMN,
  LEADING,
  MEASURE,
  READING_ROLES,
  readingPassage,
  readingVariation,
  stacksColumns,
} from '../preview/readingTest';
import { TEXT_SIZES } from '../preview/sizeControl';
import { useAxesStore } from '../stores/axes';
import { useFamilyPageStore, type TextGround } from '../stores/familyPage';
import { useFamilySizesStore } from '../stores/familySizes';
import UiButton from './ui/UiButton.vue';
import UiNumberField from './ui/UiNumberField.vue';
import UiSegmentedControl from './ui/UiSegmentedControl.vue';
import { useFaceLoader } from '../preview/faceLoader';
import { useFeaturesStore } from '../stores/features';
import UnloadedSample from './UnloadedSample.vue';

const props = defineProps<{
  /** The detail of the hero's face, once it has loaded. */
  detail: FaceDetail | null;
  /** The preview text, as the hero shows it. */
  text: string;
  /** The hero's font: family, features and palette. Undefined until the face has loaded. */
  faceStyle: Record<string, string | undefined> | undefined;
}>();

const page = useFamilyPageStore();
const axesSet = useAxesStore();
const sizes = useFamilySizesStore();
const uid = useId();

const passage = computed(() => readingPassage(props.text));
const moved = computed(() => (page.face && axesSet.values(page.face.id)) ?? []);

/** The font and line settings of the passage at `px`. Never a fallback font: see `.loading`. */
function textStyle(px: number) {
  return {
    ...props.faceStyle,
    fontSize: `${px}px`,
    lineHeight: String(page.textLeading),
    fontVariationSettings: readingVariation(props.detail?.axes ?? [], moved.value, px),
  };
}

const loader = useFaceLoader();
const features = useFeaturesStore();
/** The face when the webview did not load it: the core draws the passage's line (E65.7). */
const unloaded = computed(() => {
  const id = page.face?.id;
  return id !== undefined && loader.stateOf(id) === 'failed' ? id : null;
});

/** The three columns in their fixed order, each with its role, its bounds and the user's size. */
const columns = computed(() =>
  READING_ROLES.map((role, i) => {
    const bounds = TEXT_SIZES[i]!;
    return { index: i, role, bounds, px: sizes.text[i] ?? bounds.default };
  }),
);
const inkPx = computed(() => columns.value[INK_COLUMN]!.px);

/** Sets `ch` for the columns inside: the face at the first column's size. */
const rowStyle = computed(() => ({ ...props.faceStyle, fontSize: `${columns.value[0]!.px}px` }));
const columnWidth = computed(() => `${page.textMeasure}ch`);
/**
 * A column's label is chrome and grows with the interface size; its passage takes the
 * size back (E58.7). The measure is set inside the surface that takes it back, in the
 * face at the first column's size, so the column is the measure in true pixels.
 */
const measureStyle = computed(() => ({ ...rowStyle.value, width: columnWidth.value }));

const measureLabel = computed(() => t('family.textMeasureValue', { value: page.textMeasure }));
const leadingLabel = computed(() => page.textLeading.toFixed(2));
const grounds = computed<{ value: TextGround; label: string }[]>(() => [
  { value: 'paper', label: t('family.textPaper') },
  { value: 'ink', label: t('family.textInk') },
]);

const slid = (e: Event) => Number((e.target as HTMLInputElement).value);

function setSize(column: number, value: number | ''): void {
  if (value !== '') sizes.setText(column, value);
}

/**
 * Whether the columns stack (`stacksColumns`), measured from the row and the first column in
 * screen pixels, again whenever either changes size.
 */
const row = ref<HTMLElement | null>(null);
const stacked = ref(false);
function measureRow(): void {
  const el = row.value;
  const column = el?.querySelector<HTMLElement>('.measure');
  if (!el || !column) return;
  const rowPx = el.getBoundingClientRect().width;
  const scale = el.offsetWidth > 0 ? rowPx / el.offsetWidth : 1;
  const gap = Number.parseFloat(getComputedStyle(el).columnGap) || 0;
  stacked.value = stacksColumns(
    column.getBoundingClientRect().width,
    page.textMeasure,
    rowPx,
    gap * scale,
  );
}
let observer: ResizeObserver | undefined;
onMounted(() => {
  const el = row.value;
  if (el && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measureRow);
    observer.observe(el);
    const column = el.querySelector('.measure');
    if (column) observer.observe(column);
  }
  measureRow();
});
onBeforeUnmount(() => observer?.disconnect());
watch(() => [page.textMeasure, ...sizes.text], measureRow, { flush: 'post' });
</script>

<template>
  <div
    class="family-text"
    data-testid="family-text"
    :class="page.textGround === 'ink' ? 'surface-dark' : 'surface-light'"
  >
    <div class="controls">
      <p class="hint">{{ t('family.textHint') }}</p>
      <label :for="`${uid}-measure`">{{ t('family.textMeasure') }}</label>
      <input
        :id="`${uid}-measure`"
        type="range"
        :min="MEASURE.min"
        :max="MEASURE.max"
        :step="MEASURE.step"
        :value="page.textMeasure"
        :aria-valuetext="measureLabel"
        @input="page.textMeasure = slid($event)"
      />
      <output :for="`${uid}-measure`">{{ measureLabel }}</output>
      <label :for="`${uid}-leading`">{{ t('family.textLeading') }}</label>
      <input
        :id="`${uid}-leading`"
        type="range"
        :min="LEADING.min"
        :max="LEADING.max"
        :step="LEADING.step"
        :value="page.textLeading"
        :aria-valuetext="leadingLabel"
        @input="page.textLeading = slid($event)"
      />
      <output :for="`${uid}-leading`">{{ leadingLabel }}</output>
      <UiButton
        v-if="sizes.textOffDefault"
        class="reset"
        data-testid="family-text-reset"
        @click="sizes.resetText()"
      >
        {{ t('family.textResetSizes') }}
      </UiButton>
      <UiSegmentedControl
        v-model="page.textGround"
        class="ground"
        :options="grounds"
        :label="t('family.textGround')"
      />
    </div>
    <!-- Focusable so the keyboard can scroll it; FamilyView leaves the arrow keys to it. -->
    <div
      ref="row"
      class="row"
      :class="{ stacked }"
      role="group"
      tabindex="0"
      data-keeps-arrows
      data-testid="family-text-row"
      :aria-label="t('family.textColumns')"
      :style="rowStyle"
    >
      <div
        v-for="column in columns"
        :key="column.role"
        class="column"
        data-testid="family-text-column"
      >
        <div class="label">
          <span class="size">
            <UiNumberField
              class="number"
              data-testid="family-text-size"
              :aria-label="
                t('family.textSizeField', { role: t(`family.textRoles.${column.role}`) })
              "
              :min="column.bounds.min"
              :max="column.bounds.max"
              :step="column.bounds.step"
              :model-value="column.px"
              @commit="setSize(column.index, $event)"
            />
            <span aria-hidden="true">{{ t('sizeControl.unit') }}</span>
          </span>
          <span class="role">{{ t(`family.textRoles.${column.role}`) }}</span>
        </div>
        <div class="measure fm-true-size" :style="measureStyle">
          <UnloadedSample
            v-if="unloaded !== null"
            :face="unloaded"
            :text="passage"
            :size-px="column.px"
            :line-height="page.textLeading"
            :variation="textStyle(column.px).fontVariationSettings"
            :features="features.settings(unloaded)"
          />
          <p
            v-else
            class="passage fm-true-size"
            dir="auto"
            data-testid="family-text-passage"
            :data-px="column.px"
            :data-column="column.index"
            :class="{ loading: !faceStyle }"
            :style="textStyle(column.px)"
          >
            {{ passage }}
          </p>
        </div>
      </div>
    </div>
    <div class="ink" data-testid="family-text-ink">
      <p class="ink-label">{{ t('family.textInverted', { size: formatNumber(inkPx) }) }}</p>
      <UnloadedSample
        v-if="unloaded !== null"
        :face="unloaded"
        :text="passage"
        :size-px="inkPx"
        :line-height="page.textLeading"
        :variation="textStyle(inkPx).fontVariationSettings"
        :features="features.settings(unloaded)"
        color="--fm-bg"
      />
      <p
        v-else
        class="passage fm-true-size"
        dir="auto"
        data-testid="family-text-ink-passage"
        :class="{ loading: !faceStyle }"
        :style="[textStyle(inkPx), { width: columnWidth }]"
      >
        {{ passage }}
      </p>
    </div>
  </div>
</template>

<style scoped>
/* The sheet sticks out by its padding, so on a ground like the page's its text lines up with the
   switch above. */
.family-text {
  display: grid;
  /* No wider than its place: the core's image of a passage is one long line (E65.7). */
  grid-template-columns: minmax(0, 1fr);
  gap: var(--fm-space-4);
  margin-inline: calc(var(--fm-space-3) * -1);
  padding: var(--fm-space-3);
  border-radius: var(--fm-radius-md);
  background-color: var(--fm-bg);
  color: var(--fm-fg);
  min-width: 0;
}
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--fm-space-2) var(--fm-space-3);
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
.hint {
  margin: 0;
}
.controls input {
  width: 120px;
}
.controls output {
  min-width: 4ch;
  color: var(--fm-fg);
  font-variant-numeric: tabular-nums;
}
/* "Reset sizes" stands before Paper and Ink, at the end of the line with them. */
.reset,
.ground {
  margin-inline-start: auto;
}
.reset + .ground {
  margin-inline-start: 0;
}
.row {
  display: flex;
  gap: var(--fm-space-5);
  overflow-x: auto;
  min-width: 0;
  padding-block-end: var(--fm-space-2);
}
.column {
  flex: none;
}
/* Sizes too wide for three columns: one under the other, each no wider than the row, so the
   text wraps instead of running out of sight. */
.row.stacked {
  flex-direction: column;
}
.row.stacked .column,
.row.stacked .measure {
  max-width: 100%;
}
/* The chrome's font: the row carries the face only to size the columns. */
.label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--fm-space-1) var(--fm-space-3);
  margin: 0 0 var(--fm-space-2);
  color: var(--fm-muted);
  font-family: var(--fm-font-ui);
  font-size: var(--fm-text-sm);
  font-feature-settings: normal;
  font-variation-settings: normal;
  font-variant-numeric: tabular-nums;
}
.size {
  display: inline-flex;
  align-items: center;
  gap: var(--fm-space-1);
}
.number {
  width: 88px;
  color: var(--fm-fg);
}
.role {
  text-align: end;
}
/* A long word at a large size breaks instead of running into the next column. */
.passage {
  margin: 0;
  overflow-wrap: break-word;
}
.ink {
  padding: var(--fm-space-4);
  border-radius: var(--fm-radius-md);
  background-color: var(--fm-fg);
  color: var(--fm-bg);
}
.ink-label {
  margin: 0 0 var(--fm-space-2);
  font-size: var(--fm-text-sm);
}
.ink .passage {
  max-width: 100%;
}
/* Never a fallback font: nothing shows until the face has loaded. */
.loading {
  visibility: hidden;
}
</style>
