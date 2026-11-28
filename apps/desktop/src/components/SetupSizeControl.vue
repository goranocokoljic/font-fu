<script setup lang="ts">
// The interface size in the head of the first-run setup (E58.10; DESIGN.md "First-run setup",
// ADR 0026): three segments, each the letter A at its size. It is the setting Settings ›
// Appearance shows (E58.8), saved through the settings store; the page applies it on the
// `interfaceSizeChanged` event (App.vue, E58.7). It is not a step: the setup store does not
// know of it. The letter is a string, so a language may draw its own.
import { computed, nextTick, ref } from 'vue';
import type { InterfaceSize } from '../api/types';
import { t } from '../i18n';
import { useSettingsStore } from '../stores/settings';
import UiSegmentedControl, { type SegmentOption } from './ui/UiSegmentedControl.vue';

const store = useSettingsStore();
const root = ref<HTMLElement | null>(null);

/** The sizes as fm-api sends them, with their factors for the drawn A. */
const choices = computed(() => store.settings?.interfaceSizes ?? []);
const options = computed<SegmentOption<InterfaceSize>[]>(() =>
  choices.value.map((c) => ({
    value: c.size,
    label: t(`settings.appearance.sizes.${c.size}`),
  })),
);
const factorOf = (size: string) => choices.value.find((c) => c.size === size)?.factor ?? 1;
const current = computed<InterfaceSize>(() => store.settings?.interfaceSize ?? 'default');

/**
 * Saves the size. The page reflows at the new size (the webview's zoom changes the viewport),
 * so the chosen segment gets the focus back if it lost it: after the next frames and once more
 * when the window reports its new size.
 */
async function choose(size: InterfaceSize): Promise<void> {
  if (size === current.value) return;
  const saved = await store.update({ interfaceSize: size });
  if (!saved) return;
  await nextTick();
  const settle = () => {
    const seg = root.value?.querySelector<HTMLElement>(`button[data-value="${CSS.escape(size)}"]`);
    if (seg && document.activeElement !== seg) seg.focus({ preventScroll: true });
  };
  requestAnimationFrame(() => requestAnimationFrame(settle));
  window.addEventListener('resize', settle, { once: true });
  window.setTimeout(() => window.removeEventListener('resize', settle), 1000);
}
</script>

<template>
  <div v-if="options.length" ref="root" class="size" data-testid="setup-size">
    <UiSegmentedControl
      :model-value="current"
      :options="options"
      :label="t('settings.appearance.interfaceSize')"
      @update:model-value="choose"
    >
      <template #segment="{ option }">
        <span
          class="letter"
          aria-hidden="true"
          :style="{ fontSize: `calc(var(--fm-text-md) * ${factorOf(option.value)})` }"
          >{{ t('setup.sizeLetter') }}</span
        >
      </template>
    </UiSegmentedControl>
  </div>
</template>

<style scoped>
.size :deep(.seg) {
  min-width: 32px;
  height: 28px;
}
.letter {
  font-weight: 600;
  line-height: 1;
}
</style>
