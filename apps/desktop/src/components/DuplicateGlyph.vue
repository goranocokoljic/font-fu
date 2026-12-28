<script setup lang="ts">
// One glyph that only one copy has, in Compare copies (E56.13): drawn in that copy's face,
// or by the core when the webview did not load the file (E65.5); by its name when nobody
// can draw it. Never in the interface's typeface.
import type { FaceId } from '../api/types';
import { useCoreImage } from '../preview/useCoreImage';
import type { HeldFaceState } from '../preview/useHeldFace';

const props = defineProps<{
  face: FaceId | null;
  /** The held face's CSS family and state. */
  family: string | null;
  state: HeldFaceState | null;
  /** The character; null for a glyph known by its name only. */
  char: string | null;
  label: string;
}>();

const SIZE_PX = 24;
const { image, error } = useCoreImage(() =>
  props.state === 'failed' && props.face !== null && props.char
    ? { face: props.face, text: props.char, sizePx: SIZE_PX }
    : null,
);
</script>

<template>
  <span v-if="!char || state === null || error" class="glyph-name">{{ label }}</span>
  <span
    v-else-if="family"
    class="glyph fm-true-size"
    :style="{ fontFamily: family, fontSize: `${SIZE_PX}px` }"
    role="img"
    :aria-label="label"
    >{{ char }}</span
  >
  <span v-else-if="image" class="glyph fm-true-size">
    <img :src="image.url" :width="image.width" :height="image.height" :alt="label" />
  </span>
</template>

<style scoped>
.glyph img {
  display: block;
}
.glyph-name {
  font-size: var(--fm-text-xs);
  color: var(--fm-muted);
}
</style>
