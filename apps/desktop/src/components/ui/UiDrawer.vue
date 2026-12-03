<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { t } from '../../i18n';
import { FmFade, FmSlide } from '../../motion';
import UiIconButton from './UiIconButton.vue';

/**
 * A panel that slides in from the inline-start edge, its full width, over a 6 % scrim
 * (E46.3, the motion table's "Filters drawer"). The scrim only tints: what the drawer
 * controls (a filter) changes the list behind it, live, and a press there still reaches
 * it. Esc or a press outside closes it, and focus goes back to what opened it. Under
 * reduced motion both only fade. An optional `foot` slot stays at the bottom edge under a
 * hairline while the body scrolls between the head and it (E61.3).
 */
const props = defineProps<{
  open: boolean;
  /** The dialog's accessible name; the head shows it unless `heading` is given. */
  label: string;
  /** The head's visible title, when it is shorter than the accessible name. */
  heading?: string;
  /** A quiet note after the title ("3 chosen"); none when empty. */
  note?: string;
  /** The panel's width in CSS px; 320 by default. */
  width?: number;
  /** Presses on this element do not count as "outside" (the button that toggles it). */
  anchor?: HTMLElement | null;
}>();
const emit = defineEmits<{ close: [] }>();

const panel = ref<HTMLElement | null>(null);
let returnTo: HTMLElement | null = null;

function onPointerDown(e: PointerEvent): void {
  const target = e.target as Node | null;
  if (!target || panel.value?.contains(target) || props.anchor?.contains(target)) return;
  // A popover (a select's menu) is teleported out of the panel but belongs to it.
  if ((target as HTMLElement).closest?.('[data-ui-popover]')) return;
  emit('close');
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      returnTo = document.activeElement as HTMLElement | null;
      document.addEventListener('pointerdown', onPointerDown, true);
      await nextTick();
      panel.value?.focus();
    } else {
      document.removeEventListener('pointerdown', onPointerDown, true);
      returnTo?.focus?.();
      returnTo = null;
    }
  },
  { immediate: true },
);
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown, true));
</script>

<template>
  <Teleport to="body">
    <FmFade reduced="fade">
      <div v-if="open" class="scrim" data-testid="drawer-scrim" aria-hidden="true" />
    </FmFade>
    <FmSlide from="start" distance="100%" reduced="fade">
      <aside
        v-if="open"
        ref="panel"
        class="drawer"
        role="dialog"
        :aria-label="label"
        tabindex="-1"
        :style="width ? { width: `${width}px` } : undefined"
        @keydown.esc.stop.prevent="emit('close')"
      >
        <header class="head">
          <div class="title">
            <h2>{{ heading || label }}</h2>
            <span v-if="note" class="note">{{ note }}</span>
          </div>
          <slot name="actions" />
          <UiIconButton
            class="close"
            icon="close"
            :label="t('common.close')"
            @click="emit('close')"
          />
        </header>
        <div class="body"><slot /></div>
        <footer v-if="$slots.foot" class="foot"><slot name="foot" /></footer>
      </aside>
    </FmSlide>
  </Teleport>
</template>

<style scoped>
/* Under the drawer, over everything else; the pointer goes through it. */
.scrim {
  position: fixed;
  inset: 0;
  z-index: var(--fm-z-popover);
  background-color: var(--fm-scrim-drawer);
  pointer-events: none;
}
.drawer {
  position: fixed;
  inset-block: 0;
  inset-inline-start: 0;
  z-index: var(--fm-z-popover);
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 320px;
  max-width: 90vw;
  border-inline-end: 1px solid var(--fm-border-strong);
  background-color: var(--fm-surface-2);
  box-shadow: var(--fm-shadow-2);
  outline: none;
}
.head {
  display: flex;
  align-items: center;
  gap: var(--fm-space-2);
  padding: var(--fm-space-3) var(--fm-space-4);
  border-bottom: 1px solid var(--fm-border);
}
.title {
  display: flex;
  flex: 1;
  align-items: baseline;
  gap: var(--fm-space-2);
  min-width: 0;
}
.head h2 {
  margin: 0;
  font-size: var(--fm-text-lg);
  font-weight: 600;
}
.note {
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
  font-variant-numeric: tabular-nums;
}
.body {
  flex: 1;
  min-height: 0;
  padding: var(--fm-space-3) var(--fm-space-4) var(--fm-space-5);
  overflow-y: auto;
}
/* Never scrolls: the body above it does, so the foot never covers its last group. */
.foot {
  flex: none;
  padding: var(--fm-space-3) var(--fm-space-4) var(--fm-space-4);
  border-top: 1px solid var(--fm-border);
}
</style>
