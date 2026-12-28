<script setup lang="ts">
// One card of the family page's Pairings section (E42.7): a mini layout, the headline face at
// 30 px over the body face at 14 px, then the candidate's name and why it pairs. Never a
// fallback font: each part shows once its face has loaded, or as the core's image with its note. The whole card is one button.
import { computed, toRef } from 'vue';
import type { PairingCard } from '../stores/familyPairings';
import { useFaceNote } from '../preview/useFaceNote';
import { useHeldFaceState } from '../preview/useHeldFace';
import FaceNote from './FaceNote.vue';
import UnloadedSample from './UnloadedSample.vue';

const props = defineProps<{
  card: PairingCard;
  /** The headline's words. */
  headlineText: string;
  /** The body's words. */
  bodyText: string;
}>();
const emit = defineEmits<{ open: [card: PairingCard] }>();

const { family: headlineFamily, state: headlineState } = useHeldFaceState(
  toRef(() => props.card.headline),
);
const { family: bodyFamily, state: bodyState } = useHeldFaceState(toRef(() => props.card.body));
const name = computed(() => props.card.suggestion.face.familyName);
const noteOf = useFaceNote();
/** The face the note is about: the first of the two that did not load. */
const noted = computed(() => (noteOf(props.card.headline) ? props.card.headline : props.card.body));
const reasons = computed(() => props.card.suggestion.reasons.join(' · '));
</script>

<template>
  <button
    type="button"
    class="pairing-card"
    data-testid="pairing-card"
    :data-headline="card.headline"
    :data-body="card.body"
    @click="emit('open', card)"
  >
    <UnloadedSample
      v-if="headlineState === 'failed'"
      :face="card.headline"
      :text="headlineText"
      :size-px="30"
      :line-height="1.15"
    />
    <span
      v-else
      class="headline fm-true-size"
      :class="{ loading: !headlineFamily }"
      :style="{ fontFamily: headlineFamily ? `'${headlineFamily}'` : undefined }"
      >{{ headlineText }}</span
    >
    <UnloadedSample
      v-if="bodyState === 'failed'"
      :face="card.body"
      :text="bodyText"
      :size-px="14"
      :line-height="1.45"
    />
    <span
      v-else
      class="body fm-true-size"
      :class="{ loading: !bodyFamily }"
      :style="{ fontFamily: bodyFamily ? `'${bodyFamily}'` : undefined }"
      >{{ bodyText }}</span
    >
    <FaceNote as="span" :face="noted" />
    <span class="caption">
      <bdi class="name">{{ name }}</bdi>
      <span v-if="reasons" class="reasons">{{ reasons }}</span>
    </span>
  </button>
</template>

<style scoped>
.pairing-card {
  display: flex;
  flex-direction: column;
  gap: var(--fm-space-2);
  min-width: 0;
  padding: var(--fm-space-3) var(--fm-space-4);
  border: 1px solid var(--fm-border);
  border-radius: var(--fm-radius-lg);
  background-color: var(--fm-card-bg, var(--fm-bg));
  color: var(--fm-fg);
  font: inherit;
  text-align: start;
  cursor: pointer;
  /* MOTION.md "Hover anything": the card lifts like a wall card, on the fast time. */
  transition:
    box-shadow var(--fm-motion-fast) var(--fm-ease),
    background-color var(--fm-motion-fast) var(--fm-ease);
}
.pairing-card:hover {
  background-color: var(--fm-surface);
  box-shadow: var(--fm-shadow-1);
}
.pairing-card:focus-visible {
  outline: 2px solid var(--fm-accent);
  outline-offset: 2px;
}
.headline {
  overflow: hidden;
  font-size: 30px;
  line-height: 1.15;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.body {
  display: -webkit-box;
  overflow: hidden;
  font-size: 14px;
  line-height: 1.45;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
}
.loading {
  visibility: hidden;
}
.caption {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-block-start: var(--fm-space-2);
  border-block-start: 1px solid var(--fm-border);
  font-size: var(--fm-text-sm);
}
.name {
  font-weight: 500;
}
.reasons {
  color: var(--fm-muted);
}
</style>
