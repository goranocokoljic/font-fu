<script setup lang="ts">
// A folding group head in the filters drawer (E61.4, board 20): one row, the whole row a
// button — chevron, label, and at its end a note ("12" features, or "2 chosen"). Features
// and its inner "Stylistic sets and variants" use it alike. The parent owns the body
// (`controls` is its id) and the folded state (`useFolded`).
import UiFoldButton from './ui/UiFoldButton.vue';

defineProps<{ folded: boolean; controls: string; label: string; note: string }>();
defineEmits<{ toggle: [] }>();
</script>

<template>
  <UiFoldButton class="fold-row" :folded="folded" :controls="controls" @toggle="$emit('toggle')">
    <span class="fold-label">{{ label }}</span>
    <span class="fold-note" data-testid="fold-note">{{ note }}</span>
  </UiFoldButton>
</template>

<style scoped>
.fold-row {
  width: 100%;
  min-height: 28px;
  gap: var(--fm-space-2);
  border-radius: var(--fm-radius-sm);
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-align: start;
  text-transform: uppercase;
}
.fold-row:hover {
  color: var(--fm-fg);
}
.fold-label {
  flex: 1 1 auto;
  min-width: 0;
}
.fold-note {
  flex: none;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  letter-spacing: normal;
  text-transform: none;
}
</style>
