<script setup lang="ts">
// The Size control of the family page (E60.4, board 17): "Size", a slider and a number field
// in px after it, as Preview options pairs them. The slider changes the size as it moves; the
// field saves on `commit` (Enter, leaving it, its − and + buttons). With `resettable`, a small
// reset button beside the field shows only while the size is off its default. The value is
// kept inside the bounds and on a step (sizeControl.ts), so the slider and the field agree.
import { computed } from 'vue';
import { formatNumber, t } from '../i18n';
import { clampSize, type SizeBounds } from '../preview/sizeControl';
import UiIconButton from './ui/UiIconButton.vue';
import UiNumberField from './ui/UiNumberField.vue';

const props = withDefaults(
  defineProps<{
    modelValue: number;
    bounds: SizeBounds;
    /** What the size is of, for the accessible names ("the specimen"). */
    target: string;
    resettable?: boolean;
  }>(),
  { resettable: false },
);
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();

function set(value: number | ''): void {
  if (value === '') return;
  const next = clampSize(value, props.bounds);
  if (next !== props.modelValue) emit('update:modelValue', next);
}

function slide(e: Event): void {
  set(Number((e.target as HTMLInputElement).value));
}

const offDefault = computed(() => props.modelValue !== props.bounds.default);
</script>

<template>
  <div class="size-control" role="group" :aria-label="t('sizeControl.group', { target })">
    <span class="label" aria-hidden="true">{{ t('sizeControl.label') }}</span>
    <input
      type="range"
      data-testid="size-slider"
      :aria-label="t('sizeControl.slider', { target })"
      :aria-valuetext="t('sizeControl.value', { size: formatNumber(modelValue) })"
      :min="bounds.min"
      :max="bounds.max"
      :step="bounds.step"
      :value="modelValue"
      @input="slide"
    />
    <UiNumberField
      class="number"
      data-testid="size-field"
      :aria-label="t('sizeControl.field', { target })"
      :min="bounds.min"
      :max="bounds.max"
      :step="bounds.step"
      :model-value="modelValue"
      @commit="set"
    />
    <span class="unit" aria-hidden="true">{{ t('sizeControl.unit') }}</span>
    <!-- The reset button's place is kept, so the slider does not move when it comes. -->
    <span v-if="resettable" class="reset-slot">
      <UiIconButton
        v-if="offDefault"
        data-testid="size-reset"
        icon="reset"
        size="sm"
        :label="t('sizeControl.reset', { size: formatNumber(bounds.default) })"
        @click="emit('update:modelValue', bounds.default)"
      />
    </span>
  </div>
</template>

<style scoped>
.size-control {
  display: flex;
  align-items: center;
  gap: var(--fm-space-2);
  min-width: 0;
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
  font-variant-numeric: tabular-nums;
}
.label {
  flex: none;
}
input[type='range'] {
  flex: 1 1 160px;
  min-width: 80px;
  max-width: 208px;
  accent-color: var(--fm-accent);
}
.number {
  flex: none;
  width: 104px;
  color: var(--fm-fg);
}
.unit {
  flex: none;
}
.reset-slot {
  display: inline-flex;
  flex: none;
  width: 24px;
}
</style>
