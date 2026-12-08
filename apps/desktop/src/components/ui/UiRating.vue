<script lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { t } from '../../i18n';
import { claim, hoverDelay, nextTooltipId, release } from './tooltip';
import UiTooltip from './UiTooltip.vue';

const STARS = [1, 2, 3, 4, 5] as const;
// The names, worked out once per language for every rating control: a list shows dozens.
const starLabels = computed(() => STARS.map((n) => t('info.user.stars', { count: n })));
const groupLabels = computed(() => [
  t('info.user.notRated'),
  ...STARS.map((n) => t('rating.rated', { rating: n })),
]);
</script>

<script setup lang="ts">
// The one rating control of the app (E60.2, board 18): five stars drawn from `value`, filled
// in the accent and empty in the quiet colour (the owner, 3 Dec 2026: the board's text colour
// was not followed), close together in every view. A click on a star emits
// `rate` with its number; a click on the rating the font already has emits 0 (clear). It is one
// group for a screen reader ("Rated 4 of 5", "Not rated"); each star is a button named "4 stars",
// pressed when it is the rating. The stars are parts of one control, like the segments of
// UiSegmentedControl, so they are buttons of their own, not UiIconButtons (iconButtons.test.ts).
//
// `size="sm"` is the lists' size (List, Waterfall, the list beside the Layout pane, a Grid
// card): a 13 px star in an 18 × 24 target (narrower than WCAG 2.5.8 asks: the owner chose the
// stars close together; keys 1 to 5 rate too), and the control takes no height in
// its line, so a row is as high and its preview where it is with or without stars. A list row
// passes `tabindex="-1"` through `focusable`: the list is one Tab stop and keys 1 to 5 rate.
//
// A press on the control never reaches the row under it: it does not select the row, open the
// family or start a drag. (A drag from inside a draggable row is the row's; the control is
// draggable itself and cancels its own drag, so none starts.)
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

const rating = computed(() => props.value ?? 0);

function choose(n: number): void {
  hideTip();
  emit('rate', rating.value === n ? 0 : n);
}

// The way back to "not rated" is a click on the rating itself, which nothing on screen says:
// the star that is the rating tells it in a tooltip (the owner, 8 Dec 2026). One tooltip for
// the control, drawn only while it shows, so a list of ratings stays as light as it was.
const tipId = nextTooltipId();
const tipAnchor = ref<HTMLElement | null>(null);
let tipTimer: ReturnType<typeof setTimeout> | undefined;

function showTip(star: HTMLElement): void {
  claim(hideTip);
  tipAnchor.value = star;
}

function hideTip(): void {
  clearTimeout(tipTimer);
  if (!tipAnchor.value) return;
  tipAnchor.value = null;
  release(hideTip);
}

function onStarEnter(n: number, e: PointerEvent): void {
  if (n !== rating.value || e.pointerType === 'touch') return;
  const star = e.currentTarget as HTMLElement;
  clearTimeout(tipTimer);
  const wait = hoverDelay();
  if (wait === 0) showTip(star);
  else tipTimer = setTimeout(() => showTip(star), wait);
}

onBeforeUnmount(hideTip);
</script>

<template>
  <span
    class="ui-rating"
    :class="size"
    role="group"
    :aria-label="groupLabels[rating] ?? groupLabels[0]"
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
      :aria-label="starLabels[n - 1]"
      :aria-pressed="rating === n"
      :tabindex="focusable ? undefined : -1"
      :aria-describedby="tipAnchor && rating === n ? tipId : undefined"
      @click="choose(n)"
      @pointerenter="onStarEnter(n, $event)"
      @pointerleave="hideTip"
    >
      <!-- The star of icons.ts drawn in place, not a UiIcon: a list row holds five of these,
           and scrolling recycles rows, so each star is one element, not a component. -->
      <svg
        class="glyph"
        viewBox="0 0 16 16"
        width="16"
        height="16"
        :fill="rating >= n ? 'currentColor' : 'none'"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M8 2.2l1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 10.8l-3.4 1.9.7-3.8-2.8-2.7 3.8-.5z" />
      </svg>
    </button>
    <UiTooltip
      v-if="tipAnchor"
      :id="tipId"
      :open="true"
      :anchor="tipAnchor"
      :text="t('rating.clear')"
    />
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
  inline-size: 22px;
  /* Narrower than the 24 px every button starts from (theme.css): the stars sit close. */
  min-inline-size: 0;
  block-size: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--fm-radius-sm);
  background-color: transparent;
  color: var(--fm-muted);
  cursor: pointer;
}
.sm .star {
  inline-size: 18px;
  block-size: 24px;
}
.sm .glyph {
  width: 13px;
  height: 13px;
}
.star:hover {
  color: var(--fm-fg);
}
/* A filled star is a mark, not text: the accent paints the glyph (3:1 is its bar), and the
   button keeps a text colour (contrast.test.ts: the accent is never a text colour). */
.star.on .glyph {
  fill: var(--fm-accent);
  stroke: var(--fm-accent);
}
</style>
