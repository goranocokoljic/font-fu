<script setup lang="ts">
// The specimen of one copy in the Duplicates module (E65.5): the sample in the copy's own
// face, never in another typeface, because the user decides on this drawing. While the
// file loads its place holds a quiet box and no text. A file the webview does not load is
// drawn by the core, as an image, with a note that says so; a file the core cannot draw
// either says that, with the core's reason.
import { computed, toRef } from 'vue';
import type { FaceId } from '../api/types';
import { errorMessage, t } from '../i18n';
import { useCoreImage } from '../preview/useCoreImage';
import { useHeldFaceState } from '../preview/useHeldFace';
import { useSpecimen } from '../preview/useSpecimen';
import SpecimenText from './SpecimenText';

const props = withDefaults(
  defineProps<{
    /** The copy's face; null when its file did not parse far enough to have one. */
    face: FaceId | null;
    text: string;
    /** The font size, in CSS px. */
    sizePx: number;
    lineHeight?: number;
    /** The most lines the sample takes; one line ends in an ellipsis. */
    lines?: number;
    /** The language of the sample, so `locl` forms show. */
    lang?: string;
    /** The test id of the specimen itself. */
    testid?: string;
  }>(),
  { lineHeight: 1.25, lines: 1, lang: undefined, testid: 'duplicate-specimen' },
);

const { family, state } = useHeldFaceState(toRef(props, 'face'));
const specimen = useSpecimen(
  () => props.face,
  () => props.text,
);
const { image, error } = useCoreImage(() =>
  state.value === 'failed' && props.face !== null
    ? { face: props.face, text: props.text, sizePx: props.sizePx }
    : null,
);
/** What the specimen's place holds. */
const shows = computed(() => {
  if (state.value === 'loaded') return 'face';
  if (props.face === null || error.value) return 'nothing';
  return image.value ? 'image' : 'loading';
});
const reason = computed(() => (error.value ? errorMessage(error.value) : ''));
const metrics = computed(() => ({
  fontSize: `${props.sizePx}px`,
  lineHeight: props.lineHeight,
  minHeight: `${props.sizePx * props.lineHeight}px`,
}));
</script>

<template>
  <div class="place" :data-shows="shows" data-testid="specimen-place">
    <p
      v-if="shows === 'face'"
      class="specimen fm-true-size"
      :class="lines > 1 ? 'wraps' : 'one-line'"
      :style="{ ...metrics, fontFamily: family ?? undefined, '--lines': lines }"
      data-loaded="true"
      :lang="lang"
      dir="auto"
      :data-testid="testid"
    >
      <SpecimenText :text="specimen.text" :missing="specimen.tofu" />
    </p>
    <template v-else-if="shows === 'image' && image">
      <!-- The hidden text gives `dir="auto"` its direction: a long line is cut at its end. -->
      <p
        class="specimen fm-true-size"
        :style="metrics"
        data-loaded="false"
        dir="auto"
        :data-testid="testid"
      >
        <span hidden>{{ text }}</span>
        <img
          :src="image.url"
          :width="image.width"
          :height="image.height"
          :alt="text"
          :lang="lang"
          data-testid="specimen-image"
        />
      </p>
      <p class="note" data-testid="specimen-note">{{ t('duplicatesModule.specimen.drawn') }}</p>
    </template>
    <p v-else-if="shows === 'nothing'" class="nothing" data-testid="specimen-nothing">
      {{ t('duplicatesModule.specimen.cannotDraw') }}
      <span v-if="reason" class="reason">{{ reason }}</span>
    </p>
    <div
      v-else
      class="loading fm-true-size"
      :style="metrics"
      aria-hidden="true"
      data-testid="specimen-loading"
    ></div>
  </div>
</template>

<style scoped>
.place {
  flex: 1;
  min-width: 0;
}
.specimen {
  margin: 0;
  overflow: hidden;
}
.one-line {
  white-space: nowrap;
  text-overflow: ellipsis;
}
.wraps {
  display: -webkit-box;
  overflow-wrap: anywhere;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--lines);
  line-clamp: var(--lines);
}
.specimen img {
  display: inline-block;
  max-width: none;
  vertical-align: top;
}
.loading {
  border-radius: var(--fm-radius-md);
  background-color: var(--fm-surface);
}
.note,
.nothing {
  margin: 0;
  font-size: var(--fm-text-sm);
}
.note,
.reason {
  color: var(--fm-muted);
}
.reason {
  display: block;
}
</style>
