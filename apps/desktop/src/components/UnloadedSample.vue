<script setup lang="ts">
// What stands in a sample's place while the webview has not loaded its face (E65.7): an empty
// box as high as the sample while the file loads, the core's image of the sample when the load
// failed, and a line that says so when the core cannot draw it either. Never the sample in
// another typeface. Used beside the live text:
//   <UnloadedSample v-if="loader.stateOf(face) !== 'loaded'" … /> <p v-else …>{{ text }}</p>
//
// It is exactly one line of the sample high, so a row keeps its height: a taller image is cut
// at its top and bottom alike, as a line box cuts tall glyphs. The core draws one line, so a
// sample that wraps is cut at its end.
import { computed, ref } from 'vue';
import type { FaceId } from '../api/types';
import { t } from '../i18n';
import { useFaceLoader } from '../preview/faceLoader';
import { useCoreImage } from '../preview/useCoreImage';
import { useFaceNote } from '../preview/useFaceNote';
import { toTruePx, useInterfaceFactor } from '../preview/trueSize';
import { coordinatesOf, switchesOf } from '../preview/variations';

const props = withDefaults(
  defineProps<{
    face: FaceId;
    text: string;
    /** The font size, in CSS px. */
    sizePx: number;
    lineHeight?: number;
    /** The `font-variation-settings` and `font-feature-settings` of the text it stands for. */
    variation?: string;
    features?: string;
    align?: 'start' | 'center' | 'end' | 'justify';
    /** The colour variable of the text it stands for. */
    color?: string;
    /** Inside a line of text (a chip, a tag): as wide as its image. */
    inline?: boolean;
    /** The width the sample must fit, in its own px: a wider image shrinks, as a card's text does. */
    fitPx?: number;
    /** `sizePx` is the interface's, for a name in a control: it grows with the interface size. */
    interfaceSized?: boolean;
  }>(),
  {
    lineHeight: 1.2,
    variation: undefined,
    features: undefined,
    align: 'start',
    color: '--fm-fg',
    inline: false,
    fitPx: undefined,
    interfaceSized: false,
  },
);

const loader = useFaceLoader();
const noteOf = useFaceNote();
const host = ref<HTMLElement | null>(null);
const factor = useInterfaceFactor();
/** The size in the px of the box, which takes the interface size back. */
const truePx = computed(() =>
  props.interfaceSized ? toTruePx(props.sizePx, factor.value) : props.sizePx,
);
const { image, error } = useCoreImage(
  () =>
    loader.stateOf(props.face) === 'failed'
      ? {
          face: props.face,
          text: props.text,
          sizePx: truePx.value,
          variations: coordinatesOf(props.variation),
          features: switchesOf(props.features),
        }
      : null,
  { host, color: () => props.color },
);
const shows = computed(() => (error.value ? 'nothing' : image.value ? 'image' : 'loading'));
const boxPx = computed(() => truePx.value * props.lineHeight);
const imageStyle = computed(() => {
  if (!image.value) return undefined;
  const { width, height } = image.value;
  const fit = props.fitPx ? Math.min(1, props.fitPx / width) : 1;
  return { width: `${width * fit}px`, height: `${Math.min(height * fit, boxPx.value)}px` };
});
/**
 * The message is the interface's: it takes the size back that the true-size box took. It is
 * muted, except where the text has a colour of its own: the ground there may be another one.
 */
const messageStyle = computed(() => ({
  color: props.color === '--fm-fg' ? undefined : `var(${props.color})`,
  fontSize: `calc(var(--fm-text-sm) * ${toTruePx(1, factor.value)})`,
}));
const note = computed(() => (shows.value === 'loading' ? undefined : noteOf(props.face)));
</script>

<template>
  <span
    ref="host"
    class="unloaded fm-true-size"
    :class="[shows, align, { inline }]"
    :style="{ height: `${boxPx}px` }"
    dir="auto"
    :title="note"
    data-testid="unloaded-sample"
    :data-shows="shows"
  >
    <template v-if="shows === 'image' && image">
      <!-- The hidden text gives `dir="auto"` its direction: a long line is cut at its end. -->
      <span hidden>{{ text }}</span>
      <img
        :src="image.url"
        :style="imageStyle"
        :alt="text"
        :title="note"
        draggable="false"
        data-testid="core-image"
      />
    </template>
    <!-- A place that needs another word than this line (a font's name in a picker) gives it. -->
    <span v-else-if="shows === 'nothing'" class="line" :style="messageStyle"
      ><slot name="nothing">{{ t('duplicatesModule.specimen.cannotDraw') }}</slot></span
    >
  </span>
</template>

<style scoped>
.unloaded {
  display: flex;
  align-items: center;
  overflow: hidden;
  min-width: 0;
  white-space: nowrap;
}
.unloaded.inline {
  display: inline-flex;
  vertical-align: middle;
}
/* `safe`: a line wider than its place is cut at its end, never at its start. */
.unloaded.center {
  justify-content: safe center;
}
.unloaded.end {
  justify-content: safe flex-end;
}
.loading {
  border-radius: var(--fm-radius-md);
  background-color: var(--fm-surface);
}
.unloaded img {
  flex: none;
  max-width: none;
  object-fit: cover;
}
.line {
  overflow: hidden;
  color: var(--fm-muted);
  font-family: var(--fm-font-ui);
  letter-spacing: normal;
  line-height: 1;
  text-overflow: ellipsis;
}
</style>
