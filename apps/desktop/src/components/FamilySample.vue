<script setup lang="ts">
// One line of text in a face at the given coordinates, for the family page's Styles rows and
// rail. Never a fallback font: nothing shows until the face has loaded, a character the face
// lacks is drawn as tofu (E43.4), and a face the webview did not load is drawn by the core, at
// the size of the text it stands for, with its note as the tooltip (E65.7).
import { toRef } from 'vue';
import type { FaceId } from '../api/types';
import { useHeldFaceState } from '../preview/useHeldFace';
import { useSpecimen } from '../preview/useSpecimen';
import SpecimenText from './SpecimenText';
import UnloadedSample from './UnloadedSample.vue';

const props = defineProps<{
  face: FaceId;
  text: string;
  /** The font size, in CSS px, and the line height. */
  sizePx: number;
  lineHeight: number;
  /** The `font-variation-settings` value. */
  variation: string;
  /** The `font-feature-settings` value: the features switched on the page (E42.6). */
  features?: string;
}>();

const { family, state } = useHeldFaceState(toRef(props, 'face'));
const shown = useSpecimen(
  () => props.face,
  () => props.text,
);
</script>

<template>
  <UnloadedSample
    v-if="state === 'failed'"
    class="family-sample"
    :face="face"
    :text="text"
    :size-px="sizePx"
    :line-height="lineHeight"
    :variation="variation"
    :features="features"
  />
  <span
    v-else
    class="family-sample fm-true-size"
    :class="{ loading: !family }"
    :style="{
      fontFamily: family ? `'${family}'` : undefined,
      fontSize: `${sizePx}px`,
      lineHeight,
      fontVariationSettings: variation,
      fontFeatureSettings: features,
    }"
    ><SpecimenText :text="text" :missing="shown.tofu"
  /></span>
</template>

<style scoped>
.family-sample:not(.unloaded) {
  display: block;
  overflow: hidden;
  min-width: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.loading {
  visibility: hidden;
}
</style>
