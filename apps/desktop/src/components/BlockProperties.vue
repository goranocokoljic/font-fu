<script setup lang="ts">
// The settings of one layout block (E12.3), as a popover's content (E60.9, board 19's state
// "Block settings open", after the pattern of Preview options, board 12): a title with the
// block's number and Reset, then three groups under small-caps headings divided by hairlines:
// Size and spacing (Size, Line height, Tracking), Paragraph (Space after, First-line indent)
// and Layout (Columns, Align, Long lines). A number is a slider with a number field and its
// unit at the row's end; Columns, Align and Long lines are segmented controls.
//
// The limits and steps come from the core (`layoutBounds`); every change goes to the parent's
// `apply`, which clamps it through the core, and the controls then show the value the block
// really has. A number field commits on change (a step, Enter or leaving it), so typing "14"
// is not clamped at "1" on the way. Reset applies the block as the layout was last saved.
//
// Escape closes it; the parent returns the focus to the block's size chip. So does Tab past the
// last control or Shift+Tab before the first: the popover's layer ends <body>, so the focus would
// otherwise leave the page while the popover stays open.
import { computed, ref, useId } from 'vue';
import type { BlockAlign, BlockOverflow, LayoutBounds, TextBlock } from '../api/types';
import { t, type MessageKey } from '../i18n';
import type { BlockProps } from '../stores/textLayouts';
import UiButton from './ui/UiButton.vue';
import UiNumberField from './ui/UiNumberField.vue';
import UiSegmentedControl, { type SegmentOption } from './ui/UiSegmentedControl.vue';

const props = defineProps<{
  block: TextBlock;
  bounds: LayoutBounds;
  /** The accessible name of the block ("Block 1"), also the title. */
  label: string;
  /** The block as the layout was last saved; null leaves Reset off. */
  saved?: TextBlock | null;
  /** Applies a change; answers the block as it is after the core clamped it. */
  apply: (change: BlockProps) => Promise<TextBlock | null>;
}>();

const emit = defineEmits<{ close: [] }>();

type NumberKey = 'sizePt' | 'lineHeight' | 'tracking' | 'paragraphSpacingPt' | 'firstLineIndentEm';

interface NumberRow {
  key: NumberKey;
  label: MessageKey;
  unit: MessageKey;
  decimals?: number;
}

// Labels are catalog keys, read where they are shown, so they follow the language.
const groups: { id: string; heading: MessageKey; rows: NumberRow[] }[] = [
  {
    id: 'size',
    heading: 'blocks.groups.sizeSpacing',
    rows: [
      { key: 'sizePt', label: 'blocks.fields.size', unit: 'blocks.units.pt' },
      {
        key: 'lineHeight',
        label: 'blocks.fields.lineHeight',
        unit: 'blocks.units.lineHeight',
        decimals: 2,
      },
      { key: 'tracking', label: 'blocks.fields.tracking', unit: 'blocks.units.tracking' },
    ],
  },
  {
    id: 'paragraph',
    heading: 'blocks.groups.paragraph',
    rows: [
      {
        key: 'paragraphSpacingPt',
        label: 'blocks.fields.paragraphSpacing',
        unit: 'blocks.units.pt',
      },
      { key: 'firstLineIndentEm', label: 'blocks.fields.firstLineIndent', unit: 'blocks.units.em' },
    ],
  },
];

const ALIGN_ICONS = {
  start: 'alignStart',
  center: 'alignCenter',
  end: 'alignEnd',
  justify: 'alignJustify',
} as const;
const alignOptions = computed<SegmentOption<BlockAlign>[]>(() =>
  (['start', 'center', 'end', 'justify'] as const).map((value) => ({
    value,
    label: t(`blocks.aligns.${value}`),
    icon: ALIGN_ICONS[value],
  })),
);
const overflowOptions = computed<SegmentOption<BlockOverflow>[]>(() =>
  (['wrap', 'clip'] as const).map((value) => ({ value, label: t(`blocks.overflows.${value}`) })),
);
/** One segment per column count the core allows. */
const columnOptions = computed<SegmentOption<string>[]>(() => {
  const out: SegmentOption<string>[] = [];
  for (let c = props.bounds.columns.min; c <= props.bounds.columns.max; c++) {
    out.push({ value: String(c), label: String(c) });
  }
  return out;
});

const root = ref<HTMLElement | null>(null);
const id = useId();

/** Puts the focus on the first field (the parent calls it once the popover is in place). */
function focusFirst(): void {
  root.value?.querySelector<HTMLElement>('input:not([type="range"])')?.focus();
}
defineExpose({ focusFirst });

/** The controls Tab reaches, in order. */
function tabStops(): HTMLElement[] {
  return [...(root.value?.querySelectorAll<HTMLElement>('input, button, [tabindex]') ?? [])].filter(
    (el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled,
  );
}

/** Tab out of the first or the last control closes the settings (the chip takes the focus). */
function onTab(e: KeyboardEvent): void {
  const stops = tabStops();
  const edge = e.shiftKey ? stops[0] : stops[stops.length - 1];
  if (!edge || document.activeElement !== edge) return;
  e.preventDefault();
  emit('close');
}

const value = (key: NumberKey) => props.block[key] ?? '';

/** A slider step applies at once; the core's answer moves the slider and the field. */
function slide(key: NumberKey, e: Event): void {
  void props.apply({ [key]: (e.target as HTMLInputElement).valueAsNumber });
}

/** A committed field: empty is "not a number", which the core gives the default. */
function commit(key: NumberKey, v: number | ''): void {
  void props.apply({ [key]: v === '' ? Number.NaN : v });
}

/** Reset: the block's settings as the layout was last saved, through the core as well. */
function reset(): void {
  const s = props.saved;
  if (!s) return;
  void props.apply({
    sizePt: s.sizePt,
    lineHeight: s.lineHeight,
    tracking: s.tracking,
    paragraphSpacingPt: s.paragraphSpacingPt,
    firstLineIndentEm: s.firstLineIndentEm,
    columns: s.columns,
    align: s.align,
    overflow: s.overflow,
  });
}
</script>

<template>
  <div
    ref="root"
    class="props"
    role="dialog"
    :aria-label="t('blocks.properties', { label })"
    data-testid="block-properties"
    @keydown.esc.prevent.stop="emit('close')"
    @keydown.tab="onTab"
  >
    <div class="head">
      <span class="title">{{ label }}</span>
      <UiButton data-testid="block-reset" :disabled="!saved" @click="reset">
        {{ t('common.reset') }}
      </UiButton>
    </div>
    <section v-for="g in groups" :key="g.id" class="group" :aria-labelledby="`${id}-g-${g.id}`">
      <h3 :id="`${id}-g-${g.id}`" class="heading">{{ t(g.heading) }}</h3>
      <div v-for="n in g.rows" :key="n.key" class="row" :data-field="n.key">
        <label :for="`${id}-${n.key}`" class="label">{{ t(n.label) }}</label>
        <input
          type="range"
          :aria-label="t('blocks.slider', { field: t(n.label) })"
          :min="bounds[n.key].min ?? undefined"
          :max="bounds[n.key].max ?? undefined"
          :step="bounds[n.key].step ?? 'any'"
          :value="block[n.key] ?? undefined"
          @input="slide(n.key, $event)"
        />
        <UiNumberField
          :id="`${id}-${n.key}`"
          class="number"
          :min="bounds[n.key].min ?? undefined"
          :max="bounds[n.key].max ?? undefined"
          :step="bounds[n.key].step ?? 1"
          :decimals="n.decimals"
          :model-value="value(n.key)"
          @commit="commit(n.key, $event)"
        />
        <span class="unit" aria-hidden="true">{{ t(n.unit) }}</span>
      </div>
    </section>
    <section class="group" :aria-labelledby="`${id}-g-layout`">
      <h3 :id="`${id}-g-layout`" class="heading">{{ t('blocks.groups.layout') }}</h3>
      <div class="row" data-field="columns">
        <span class="label" aria-hidden="true">{{ t('blocks.fields.columns') }}</span>
        <UiSegmentedControl
          class="end"
          :model-value="String(block.columns)"
          :options="columnOptions"
          :label="t('blocks.fields.columns')"
          @update:model-value="apply({ columns: Number($event) })"
        />
      </div>
      <div class="row" data-field="align">
        <span class="label" aria-hidden="true">{{ t('blocks.fields.alignment') }}</span>
        <UiSegmentedControl
          class="end align"
          :model-value="block.align"
          :options="alignOptions"
          :label="t('blocks.fields.alignment')"
          @update:model-value="apply({ align: $event })"
        />
      </div>
      <div class="row" data-field="overflow">
        <span class="label" aria-hidden="true">{{ t('blocks.fields.overflow') }}</span>
        <UiSegmentedControl
          class="end"
          :model-value="block.overflow"
          :options="overflowOptions"
          :label="t('blocks.fields.overflow')"
          @update:model-value="apply({ overflow: $event })"
        />
      </div>
    </section>
  </div>
</template>

<style scoped>
/* Board 19 at the popover's widest (360 px with its 4 px frame); the fields are Preview
   options' 104 px, so "1.55" fits beside the steppers. */
.props {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: min(350px, calc(100vw - 24px));
  min-height: 0;
  padding: 8px 12px 6px;
  overflow-y: auto;
  color: var(--fm-fg);
  font-family: var(--fm-font-ui);
  font-size: var(--fm-text-md);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 28px;
  margin-inline-end: -8px;
}
.title {
  font-weight: 600;
}
.group {
  display: flex;
  flex-direction: column;
  padding: 8px 0 4px;
}
.group + .group {
  border-top: 1px solid var(--fm-border);
}
.heading {
  margin: 0 0 2px;
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
}
.label {
  flex: none;
  min-width: 92px;
  white-space: nowrap;
}
.row input[type='range'] {
  flex: 1;
  min-width: 0;
  accent-color: var(--fm-accent);
}
.number {
  flex: none;
  width: 104px;
}
.unit {
  flex: none;
  width: 20px;
  color: var(--fm-muted);
}
/* The segmented controls end where the units do. */
.end {
  margin-inline-start: auto;
}
/* The align icons point to the start: mirrored with the reading direction. */
[dir='rtl'] .align :deep(svg) {
  transform: scaleX(-1);
}
.props :focus-visible {
  outline: 2px solid var(--fm-accent);
  outline-offset: 1px;
}
</style>
