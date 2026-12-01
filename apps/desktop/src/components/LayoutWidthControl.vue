<script setup lang="ts">
// The Layout pane's Width (E60.8, board 19): Fit or Fixed, then the width in px. Fit, the field
// shows the width the page has in the pane, faded; a number typed in it (or a step) asks for
// Fixed at that number. Fixed, it shows the layout's width, and the page's edges follow it live.
// The range and the step are the core's (`layoutBounds`' `widthPx`); the core clamps what is
// sent. The parent does the asking: no width is computed here.
import { computed } from 'vue';
import type { BlockRange } from '../api/types';
import { t } from '../i18n';
import UiNumberField from './ui/UiNumberField.vue';
import UiSegmentedControl from './ui/UiSegmentedControl.vue';

type WidthMode = 'fit' | 'fixed';

const props = defineProps<{
  /** The width is fixed (the layout's lock). */
  fixed: boolean;
  /** The width the page has now in CSS px; null before it is known. */
  width: number | null;
  /** The core's width range. */
  range: BlockRange | null;
}>();
const emit = defineEmits<{
  /** Fit or Fixed was chosen. */
  mode: [fixed: boolean];
  /** A width was typed (or stepped): Fixed at this number. */
  width: [px: number];
}>();

const options = computed(() => [
  { value: 'fit' as const, label: t('home.split.widthFit') },
  { value: 'fixed' as const, label: t('home.split.widthFixed') },
]);

function choose(mode: WidthMode): void {
  if ((mode === 'fixed') !== props.fixed) emit('mode', mode === 'fixed');
}

function commit(value: number | ''): void {
  if (value === '' || !Number.isFinite(value)) return;
  if (props.fixed && value === props.width) return;
  emit('width', value);
}
</script>

<template>
  <span class="width-control" data-testid="layout-width" :data-mode="fixed ? 'fixed' : 'fit'">
    <span class="label" aria-hidden="true">{{ t('home.split.width') }}</span>
    <UiSegmentedControl
      :model-value="fixed ? 'fixed' : 'fit'"
      :options="options"
      :label="t('home.split.width')"
      @update:model-value="choose"
    />
    <UiNumberField
      class="field"
      :class="{ faded: !fixed }"
      data-testid="layout-width-field"
      :model-value="width ?? ''"
      :min="range?.min ?? undefined"
      :max="range?.max ?? undefined"
      :step="range?.step ?? 1"
      :aria-label="t('home.split.widthField')"
      @commit="commit"
    />
    <span class="unit" aria-hidden="true">{{ t('home.split.px') }}</span>
  </span>
</template>

<style scoped>
.width-control {
  display: inline-flex;
  align-items: center;
  gap: var(--fm-space-2);
  white-space: nowrap;
}
.label,
.unit {
  color: var(--fm-muted);
}
.field {
  width: 96px;
  font-variant-numeric: tabular-nums;
}
/* Fit: the number is the pane's, shown faded; it still takes typing (that asks for Fixed). */
.field.faded :deep(.in) {
  color: var(--fm-muted);
}
.field.faded:focus-within :deep(.in) {
  color: var(--fm-fg);
}
</style>
