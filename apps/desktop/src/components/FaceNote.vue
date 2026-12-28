<script setup lang="ts">
// The note under a specimen whose face the webview did not load (E65.7): the family page and
// Compare have room for a line; a row has it as its tooltip. Nothing for any other face.
import type { FaceId } from '../api/types';
import { useFaceNote } from '../preview/useFaceNote';

withDefaults(
  defineProps<{
    face: FaceId | null | undefined;
    /** The element: a paragraph, or a span inside a button. */
    as?: 'p' | 'span';
  }>(),
  { as: 'p' },
);
const noteOf = useFaceNote();
</script>

<template>
  <component :is="as" v-if="noteOf(face)" class="face-note" data-testid="face-note">{{
    noteOf(face)
  }}</component>
</template>

<style scoped>
.face-note {
  display: block;
  margin: 0;
  color: var(--fm-muted);
  font-family: var(--fm-font-ui);
  font-size: var(--fm-text-sm);
}
</style>
