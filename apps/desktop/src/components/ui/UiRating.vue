<script setup lang="ts">
// The one rating control of the app (E60.2, board 18): five stars drawn from `value`, filled
// in the text colour and empty in the quiet one, never the accent. A click on a star emits
// `rate` with its number; a click on the rating the font already has emits 0 (clear). It is one
// group for a screen reader ("Rated 4 of 5", "Not rated"); each star is a button named "4 stars",
// pressed when it is the rating. The stars are parts of one control, like the segments of
// UiSegmentedControl, so they are buttons of their own, not UiIconButtons (iconButtons.test.ts).
//
// `size="sm"` is the lists' size (List, Waterfall, the list beside the Layout pane, a Grid
// card): a 13 px star in a 24 × 24 target (WCAG 2.5.8), and the control takes no height in
// its line, so a row is as high and its preview where it is with or without stars. A list row
// passes `tabindex="-1"` through `focusable`: the list is one Tab stop and keys 1 to 5 rate.
//
// A press on the control never reaches the row under it: it does not select the row, open the
// family or start a drag. (A drag from inside a draggable row is the row's; the control is
// draggable itself and cancels its own drag, so none starts.)
import { computed } from 'vue';
import { t } from '../../i18n';
import UiIcon from './UiIcon.vue';

const props = withDefaults(
  defineProps<{
    /** 1 to 5; absent, null or 0 when not rated. */
    value?: number | null;
    size?: 'sm' | 'md';
    /** False in a list row: the stars stay out of the Tab order. */
    focusable?: boolean;
  }>(),
  { value: null, size: 'md', focusable: true },
);

const emit = defineEmits<{
  /** The rating chosen: 1 to 5, or 0 to clear it. */
  rate: [stars: number];
}>();

const STARS = [1, 2, 3, 4, 5] as const;
const rating = computed(() => props.value ?? 0);
const groupLabel = computed(() =>
  rating.value ? t('rating.rated', { rating: rating.value }) : t('info.user.notRated'),
);
const starLabel = (n: number) => t('info.user.stars', { count: n });

function choose(n: number): void {
  emit('rate', rating.value === n ? 0 : n);
}
</script>

<template>
  <span
    class="ui-rating"
    :class="size"
    role="group"
    :aria-label="groupLabel"
    :data-rated="String(rating > 0)"
    draggable="true"
    @click.stop
    @dblclick.stop
    @pointerdown.stop
    @mousedown.stop
    @dragstart.stop.prevent
  >
    <button
      v-for="n in STARS"
      :key="n"
      type="button"
      class="star"
      :class="{ on: rating >= n }"
      :aria-label="starLabel(n)"
      :aria-pressed="rating === n"
      :tabindex="focusable ? undefined : -1"
      @click="choose(n)"
    >
      <UiIcon :name="rating >= n ? 'starFilled' : 'star'" />
    </button>
  </span>
</template>

<style scoped>
.ui-rating {
  display: inline-flex;
  flex: none;
  align-items: center;
}
/* In a list line: a margin box of no height, so the line keeps the height its text gives it
   and the 24 px stars overhang it evenly. */
.ui-rating.sm {
  margin-block: -12px;
}
.star {
  display: inline-grid;
  flex: none;
  place-items: center;
  box-sizing: border-box;
  inline-size: 28px;
  block-size: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--fm-radius-sm);
  background-color: transparent;
  color: var(--fm-muted);
  cursor: pointer;
}
.sm .star {
  inline-size: 24px;
  block-size: 24px;
}
.sm .star :deep(.ui-icon) {
  width: 13px;
  height: 13px;
}
.star.on,
.star:hover {
  color: var(--fm-fg);
}
</style>
