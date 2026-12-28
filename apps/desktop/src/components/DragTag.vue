<script setup lang="ts">
// The drag tag (E63.2, board 22 "The tag" and "Where it sits", motion table "Drag to a
// collection"): what follows the pointer during a font drag is a small tag, never a copy of
// the card or row. 'Aa' in the dragged font at 19 px, drawn by the webview in the face
// itself as the row draws it, then the family's (or style's) name at 12 px. More than one
// dragged row stacks one or two edges behind it, puts the count on its corner and
// "+ N more" after the name. It stands beside the pointer (`list/dragTag.ts`), moves by
// `transform` only and grows out of the pointer's tip over `--fm-motion-fast` (85 % to
// 100 %, fading in), level. A drop flies it into the target, shrinking and fading; Esc or a
// release that takes no drop takes it back to the row it came from, where it fades (E63.4).
// Under reduced motion it is simply there, and the drop and the return are cuts.
// It never enters the sidebar, and over a place to drop it grows an action part that says what
// the drop will do, or in a quiet form why nothing happens (E63.3, "What it says").
// Outside the window the webview shows no tag. The tag is decoration (`aria-hidden`): the
// drop targets speak.
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
import { formatNumber, t, type MessageKey } from '../i18n';
import { tagPlace, type TagPlace } from '../list/dragTag';
import { FmSlide, useReducedMotion } from '../motion';
import { faceFamily, useFaceLoader } from '../preview/faceLoader';
import type { FaceId } from '../api/types';
import { useFontDragStore } from '../stores/fontDrag';
import { useLayoutStore } from '../stores/layout';
import UiIcon from './ui/UiIcon.vue';
import UnloadedSample from './UnloadedSample.vue';

/** The sample: two letters of the font, the same in every language (board 22), not a string. */
const SAMPLE = 'Aa';

const drag = useFontDragStore();
const layout = useLayoutStore();
const reduced = useReducedMotion();
const loader = useFaceLoader();

const box = ref<HTMLElement | null>(null);
const flightEl = ref<HTMLElement | null>(null);
/** False for the first frame, so the pick up grows from 85 %. */
const grown = ref(false);
/** The flight has started (its end state is applied). */
const flying = ref(false);
/** The tag's size, read when it appears and when its font arrives; never per pointer move. */
const size = shallowRef<{ width: number; height: number } | null>(null);
/** True in a right-to-left interface: the tag's sides are mirrored. */
const rtl = ref(false);
/** The selection bar while the tag is shown: the tag stays above it. */
let bar: Element | null = null;
/** Where the tag stood last: the flight starts there. */
let last: TagPlace | null = null;

const shown = computed(() => drag.active && drag.source !== null && drag.pointer !== null);
const more = computed(() => drag.count - 1);
/** The edges behind the tag: one for two rows, two for more. */
const edges = computed(() => Math.min(Math.max(drag.count - 1, 0), 2));

function sampleFont(face: FaceId | null): Record<string, string> {
  // Until the face is loaded nothing is drawn; the name is the same either way. A family
  // without a face yet has the UI font's 'Aa', as a sign.
  if (face === null) return {};
  const visibility = loader.stateOf(face) === 'loaded' ? 'visible' : 'hidden';
  return {
    visibility,
    fontFamily: `"${faceFamily(face)}", var(--fm-preview-fallback, system-ui), sans-serif`,
  };
}
/** The face when the webview did not load it: the core draws the 'Aa' (E65.7). */
const unloaded = (face: FaceId | null) =>
  face !== null && loader.stateOf(face) === 'failed' ? face : null;

/** The face the tag holds loaded while it is shown (the row may scroll out of the pool). */
let held: FaceId | null = null;
function hold(face: FaceId | null): void {
  if (held === face) return;
  if (held !== null) loader.release(held);
  held = face;
  if (face !== null) void loader.acquire(face).catch(() => undefined);
}

let observer: ResizeObserver | null = null;
function measure(): void {
  const el = box.value;
  if (el) size.value = { width: el.offsetWidth, height: el.offsetHeight };
}

watch(
  () => [shown.value, drag.source] as const,
  async ([on, source]) => {
    grown.value = false;
    observer?.disconnect();
    observer = null;
    if (!on || !source) {
      size.value = null;
      return;
    }
    hold(source.face);
    bar = document.querySelector('[data-drag-tag-above]');
    rtl.value = getComputedStyle(document.documentElement).direction === 'rtl';
    await nextTick();
    measure();
    if (box.value && typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(measure);
      observer.observe(box.value);
    }
    // The 85 % start must be the computed style before the end state is set, or both land
    // in one style pass and nothing grows (as the ghost's lift did, E46.4).
    const grow = box.value?.firstElementChild;
    if (grow) void getComputedStyle(grow).transform;
    requestAnimationFrame(() => requestAnimationFrame(() => (grown.value = true)));
  },
);

/** Where the tag stands now; null until its size is known (it is hidden until then). */
const place = computed<TagPlace | null>(() => {
  const p = drag.pointer;
  const s = size.value;
  if (!p || !s) return null;
  return tagPlace(p.x, p.y, s.width, s.height, window.innerWidth, window.innerHeight, rtl.value, {
    sidebar: layout.sidebarShown ? layout.sidebarWidth : 0,
    bar: bar?.getBoundingClientRect() ?? null,
  });
});

/** Stands for the name in a message, so the name can be cut and the words around it not. */
const NAME = '\u0000';

/** The action part: what a drop where the pointer is will do; null where there is no target. */
const action = computed(() => {
  const to = drag.target;
  if (!drag.active || !to) return null;
  const quiet = !drag.accepts(to);
  const key: MessageKey =
    to.kind === 'studio'
      ? 'drag.addToStudio'
      : to.kind === 'smart'
        ? 'drag.fillsItself'
        : to.kind === 'tag'
          ? quiet
            ? 'drag.alreadyTagged'
            : 'drag.tagAs'
          : quiet
            ? 'drag.alreadyIn'
            : 'drag.addTo';
  const [before = '', after] = t(key, { name: NAME }).split(NAME);
  return { quiet, before, after, name: after === undefined ? null : drag.targetName };
});

const boxStyle = computed(() => {
  const at = place.value;
  if (!at) return { visibility: 'hidden' as const };
  last = at;
  return { transform: `translate3d(${at.x}px, ${at.y}px, 0)` };
});

/** The tag grows out of the pointer's tip: the tip, relative to the tag, is its origin. */
const growStyle = computed(() => {
  const at = place.value;
  const p = drag.pointer;
  if (!at || !p) return {};
  return { transformOrigin: `${p.x - at.x}px ${p.y - at.y}px` };
});

/** The flight's start and end, both as a transform of the tag box. */
const flightStyle = computed(() => {
  const f = drag.flight;
  if (!f) return {};
  const s = flightSize.value;
  const start = flightFrom.value ?? f.from;
  // The tag's centre ends on the centre of the target (or of its own row); it stays where it
  // is when it has no place to go.
  const end =
    f.to && s
      ? {
          x: f.to.left + f.to.width / 2 - s.width / 2,
          y: f.to.top + f.to.height / 2 - s.height / 2,
        }
      : start;
  const at = flying.value ? end : start;
  return { transform: `translate3d(${at.x}px, ${at.y}px, 0)` };
});
const flightSize = shallowRef<{ width: number; height: number } | null>(null);
const flightFrom = shallowRef<{ x: number; y: number } | null>(null);
/** What the flying tag shows: the dragged tag as it was at the drop. */
const flightMore = ref(0);
const flightEdges = ref(0);

let landTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => drag.flight,
  async (f) => {
    flying.value = false;
    clearTimeout(landTimer);
    if (!f) {
      hold(drag.active ? (drag.source?.face ?? null) : null);
      return;
    }
    if (reduced.value) {
      drag.landed();
      return;
    }
    hold(f.source.face);
    flightFrom.value = last ? { x: last.x, y: last.y } : null;
    await nextTick();
    // Its own size: the dragged tag may have had its action part.
    const el = flightEl.value;
    flightSize.value = el && { width: el.offsetWidth, height: el.offsetHeight };
    // The start state is the computed style before the end state is set (as for the grow).
    if (flightEl.value) void getComputedStyle(flightEl.value).transform;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (drag.flight !== f) return;
        flying.value = true;
        // The move token is 200 ms; land even when no `transitionend` comes. Counted from
        // the start of the flight: two slow frames must not land it before it flies.
        landTimer = setTimeout(() => drag.landed(), 400);
      }),
    );
  },
);

// The count and edges of the drag the flight belongs to: the drag has ended when it flies.
watch(
  () => drag.count,
  (n) => {
    if (n === 0) return;
    flightMore.value = n - 1;
    flightEdges.value = Math.min(n - 1, 2);
  },
);

watch(shown, (on) => {
  if (!on && !drag.flight) hold(null);
});

function onFlightEnd(e: TransitionEvent): void {
  // The box's move or, for a tag that only fades, the fade inside it.
  const own = e.target === e.currentTarget && e.propertyName === 'transform';
  if (flying.value && (own || (!drag.flight?.to && e.propertyName === 'opacity'))) drag.landed();
}
onBeforeUnmount(() => {
  clearTimeout(landTimer);
  // A flight this tag no longer shows is over.
  if (drag.flight) drag.landed();
  observer?.disconnect();
  hold(null);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="shown && drag.source"
      ref="box"
      class="drag-tag"
      data-testid="drag-tag"
      :data-count="drag.count"
      :data-side="place?.left ? 'start' : 'end'"
      aria-hidden="true"
      :style="boxStyle"
    >
      <div
        class="grow"
        :class="{ grown, still: reduced, stacked: edges > 0, 'stacked-2': edges > 1 }"
        data-testid="drag-tag-grow"
        :style="growStyle"
      >
        <span v-if="edges > 1" class="edge edge-2" data-testid="drag-tag-edge" />
        <span v-if="edges > 0" class="edge edge-1" data-testid="drag-tag-edge" />
        <span class="body">
          <span class="face" :class="{ joined: action }">
            <UnloadedSample
              v-if="unloaded(drag.source.face) !== null"
              :face="unloaded(drag.source.face)!"
              :text="SAMPLE"
              :size-px="19"
              :line-height="1"
              inline
            />
            <span
              v-else
              class="sample fm-true-size"
              data-testid="drag-tag-sample"
              :style="sampleFont(drag.source.face)"
              >{{ SAMPLE }}</span
            >
            <bdi class="name" data-testid="drag-tag-name">{{ drag.source.name }}</bdi>
            <span v-if="more > 0" class="more" data-testid="drag-tag-more">{{
              t('drag.more', { count: more })
            }}</span>
          </span>
          <span class="action-clip">
            <FmSlide from="start" distance="100%" speed="fast">
              <span
                v-if="action"
                class="action"
                :class="{ quiet: action.quiet }"
                data-testid="drag-tag-action"
              >
                <UiIcon :name="action.quiet ? 'ban' : 'plus'" />
                <span class="words">
                  <span class="word">{{ action.before }}</span>
                  <bdi v-if="action.name !== null" class="target">{{ action.name }}</bdi>
                  <span v-if="action.after" class="word">{{ action.after }}</span>
                </span>
              </span>
            </FmSlide>
          </span>
        </span>
        <span v-if="drag.count > 1" class="badge" data-testid="drag-tag-count">{{
          formatNumber(drag.count)
        }}</span>
      </div>
    </div>
    <div
      v-if="drag.flight"
      ref="flightEl"
      class="drag-tag flight"
      data-testid="drag-tag-flight"
      :data-flight="drag.flight.kind"
      aria-hidden="true"
      :style="flightStyle"
      @transitionend="onFlightEnd"
    >
      <div
        class="grow grown"
        :class="{
          gone: flying,
          shrunk: flying && drag.flight.kind === 'drop',
          stacked: flightEdges > 0,
          'stacked-2': flightEdges > 1,
        }"
      >
        <span v-if="flightEdges > 1" class="edge edge-2" />
        <span v-if="flightEdges > 0" class="edge edge-1" />
        <span class="face">
          <UnloadedSample
            v-if="unloaded(drag.flight.source.face) !== null"
            :face="unloaded(drag.flight.source.face)!"
            :text="SAMPLE"
            :size-px="19"
            :line-height="1"
            inline
          />
          <span v-else class="sample fm-true-size" :style="sampleFont(drag.flight.source.face)">{{
            SAMPLE
          }}</span>
          <bdi class="name">{{ drag.flight.source.name }}</bdi>
          <span v-if="flightMore > 0" class="more">{{
            t('drag.more', { count: flightMore })
          }}</span>
        </span>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
/* Placed with translate() from the pointer's clientX, a physical window coordinate: its
   origin is the window's left edge in every direction (see styles/logical.test.ts). */
.drag-tag {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 1000;
  pointer-events: none;
  will-change: transform;
}
.flight {
  transition: transform var(--fm-motion-move) var(--fm-ease);
}
.grow {
  position: relative;
  opacity: 0;
  transform: scale(0.85);
  transition:
    transform var(--fm-motion-fast) var(--fm-ease),
    opacity var(--fm-motion-fast) var(--fm-ease);
}
.grow.grown {
  opacity: 1;
  transform: none;
}
/* Reduced motion: the tag is simply there. */
.grow.still {
  opacity: 1;
  transform: none;
  transition: none;
}
.flight .grow {
  transition:
    transform var(--fm-motion-move) var(--fm-ease),
    opacity var(--fm-motion-move) var(--fm-ease);
}
.grow.gone {
  opacity: 0;
}
.grow.shrunk {
  transform: scale(0.1);
}
/* The stack's edges stand 3 px down and to the inline end per edge, inside the tag's box,
   so the tag with its stack is still at most 260 px wide (its action part comes on top). */
.grow.stacked {
  padding-block-end: 3px;
  padding-inline-end: 3px;
}
.grow.stacked-2 {
  padding-block-end: 6px;
  padding-inline-end: 6px;
}
.face,
.edge {
  border: 1px solid var(--fm-border);
  border-radius: var(--fm-radius-md);
  background-color: var(--fm-bg);
  box-shadow: var(--fm-shadow-1);
}
.edge {
  position: absolute;
  inset-block: 0 0;
  inset-inline: 0 0;
}
.edge-1 {
  inset-block-start: 3px;
  inset-inline-start: 3px;
}
.grow.stacked-2 .edge-1 {
  inset-block-end: 3px;
  inset-inline-end: 3px;
}
.edge-2 {
  inset-block-start: 6px;
  inset-inline-start: 6px;
}
/* The front of the tag (with its action part) carries the raised shadow; the edges behind it
   the quiet one. */
.body {
  position: relative;
  display: flex;
  width: max-content;
  border-radius: var(--fm-radius-md);
  box-shadow: var(--fm-shadow-2);
}
.face {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--fm-space-2);
  box-sizing: border-box;
  max-width: 260px;
  height: 32px;
  padding-inline: var(--fm-space-3);
  overflow: hidden;
  box-shadow: none;
  color: var(--fm-fg);
  white-space: nowrap;
}
.flight .face {
  box-shadow: var(--fm-shadow-2);
}
.grow.stacked .face {
  max-width: 257px;
}
.grow.stacked-2 .face {
  max-width: 254px;
}
.face.joined {
  border-inline-end: 0;
  border-start-end-radius: 0;
  border-end-end-radius: 0;
}
/* The action part comes out from behind the tag's end: the clip hides it until it has. */
.action-clip {
  flex: none;
  overflow: hidden;
  border-start-end-radius: var(--fm-radius-md);
  border-end-end-radius: var(--fm-radius-md);
}
.action {
  display: flex;
  align-items: center;
  gap: var(--fm-space-2);
  box-sizing: border-box;
  max-width: 200px;
  height: 32px;
  padding-inline: var(--fm-space-3);
  border: 1px solid var(--fm-accent);
  border-inline-start: 0;
  border-start-end-radius: var(--fm-radius-md);
  border-end-end-radius: var(--fm-radius-md);
  background-color: var(--fm-accent);
  color: var(--fm-on-accent);
  font-size: var(--fm-text-sm);
  font-weight: 600;
  white-space: nowrap;
}
/* The hover tint is see-through: it lies on the tag's own ground. */
.action.quiet {
  border-color: var(--fm-border);
  background-color: var(--fm-bg);
  background-image: linear-gradient(var(--fm-hover), var(--fm-hover));
  color: var(--fm-muted);
  font-weight: 500;
}
.words {
  display: flex;
  min-width: 0;
}
.word {
  flex: none;
  white-space: pre;
}
.target {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sample {
  flex: none;
  font-size: 19px;
  line-height: 1;
}
.name {
  min-width: 0;
  overflow: hidden;
  font-size: var(--fm-text-sm);
  font-weight: 500;
  text-overflow: ellipsis;
}
.more {
  flex: none;
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
.badge {
  position: absolute;
  top: calc(var(--fm-space-2) * -1);
  inset-inline-end: calc(var(--fm-space-2) * -1);
  min-width: 20px;
  padding: 1px var(--fm-space-1);
  box-sizing: border-box;
  border-radius: 999px;
  background-color: var(--fm-accent);
  color: var(--fm-on-accent);
  font-size: var(--fm-text-xs);
  font-weight: 600;
  text-align: center;
}
</style>
