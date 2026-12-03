<script setup lang="ts">
// A quiet text button: no border at rest, an accent tint while it is pressed or expanded.
// The hover/press tint and the disabled fade come from the global `button` baseline in
// theme.css (do not add a second tint here). Attributes (aria-*, @click, title, type) fall
// through to the <button>. A dialog's or a drawer's foot uses the two filled variants
// (E61.3, board 20): `secondary` (outlined on the surface) and `primary` (the text colour
// filled, for the one action that ends the flow).
withDefaults(defineProps<{ variant?: 'quiet' | 'secondary' | 'primary' }>(), {
  variant: 'quiet',
});
</script>

<template>
  <button type="button" class="ui-button" :class="`variant-${variant}`"><slot /></button>
</template>

<style scoped>
.ui-button {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: var(--fm-space-1);
  height: 24px;
  padding: 0 var(--fm-space-2);
  border: 0;
  border-radius: var(--fm-radius-sm);
  background-color: transparent;
  color: var(--fm-muted);
  font: inherit;
  font-size: var(--fm-text-sm);
  white-space: nowrap;
}
.ui-button[aria-disabled='true'] {
  opacity: 0.55;
}
/* An aria-disabled button keeps the focus, so it gets no hover tint either. */
.ui-button[aria-disabled='true']:hover {
  background-image: none;
}
.ui-button:not(:disabled):hover {
  color: var(--fm-fg);
}
.ui-button[aria-pressed='true'],
.ui-button[aria-expanded='true'] {
  background-color: color-mix(in srgb, var(--fm-accent) 16%, transparent);
  color: var(--fm-fg);
}
.variant-secondary,
.variant-primary {
  height: 32px;
  padding: 0 var(--fm-space-4);
  border: 1px solid var(--fm-control-border);
  border-radius: var(--fm-radius-md);
  font-size: var(--fm-text-md);
}
.variant-secondary {
  background-color: var(--fm-surface);
  color: var(--fm-fg);
}
.variant-primary {
  border-color: var(--fm-fg);
  background-color: var(--fm-fg);
  color: var(--fm-bg);
  font-weight: 600;
}
.variant-primary:not(:disabled):hover {
  color: var(--fm-bg);
}
</style>
