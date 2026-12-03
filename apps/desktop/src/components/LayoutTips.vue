<script setup lang="ts">
// The Layout pane's tips (E60.10, board 19, state "Tips open"): a button at the end of the
// pane's bar opens a floating panel under itself, "Working on the page", one line per gesture.
// It shows on hover and on focus like a tooltip, and stays open after a click until Escape, a
// press outside, or the button again. The panel is a layer in <body> (`UiPopover`), so nothing
// in the pane moves when it opens or closes. The page keeps a screen-reader description of its
// own (FontLayout's hint), which is in the document while this panel is closed.
// A text button, not a `UiIconButton`: that one brings its own tooltip (E54.9), and here the
// panel is the tooltip.
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { t } from '../i18n';
import { modLabel } from '../keyboard/keymap';
import UiButton from './ui/UiButton.vue';
import UiIcon from './ui/UiIcon.vue';
import UiPopover from './ui/UiPopover.vue';
import { claim, hoverDelay, nextTooltipId, release } from './ui/tooltip';

const props = defineProps<{
  /** The blocks' text can be edited: the double click line is listed only then. */
  editable?: boolean;
}>();

const button = ref<InstanceType<typeof UiButton> | null>(null);
const anchor = computed(() => (button.value?.$el as HTMLElement | undefined) ?? null);
/** Shown while the pointer rests on the button or the button has the focus. */
const peek = ref(false);
/** Opened by a click: stays until Escape, a press outside or the button again. */
const pinned = ref(false);
const open = computed(() => peek.value || pinned.value);
const panelId = nextTooltipId();
const titleId = `${panelId}-title`;
let timer: ReturnType<typeof setTimeout> | undefined;

/** The lines of the panel: what to do, and what it does. */
const lines = computed(() => {
  const all: Array<[string, string]> = [
    [t('textLayout.tips.dragSideways'), t('textLayout.tips.dragSidewaysDoes')],
    [t('textLayout.tips.dragUpDown'), t('textLayout.tips.dragUpDownDoes')],
    [t('textLayout.tips.pinch', { mod: modLabel() }), t('textLayout.tips.pinchDoes')],
    [t('textLayout.tips.arrows'), t('textLayout.tips.arrowsDoes')],
  ];
  if (props.editable) {
    all.push([t('textLayout.tips.doubleClick'), t('textLayout.tips.doubleClickDoes')]);
  }
  all.push([t('textLayout.tips.chip'), t('textLayout.tips.chipDoes')]);
  all.push([t('textLayout.tips.edges'), t('textLayout.tips.edgesDoes')]);
  return all;
});

function hidePeek(): void {
  clearTimeout(timer);
  peek.value = false;
}
function showPeek(): void {
  clearTimeout(timer);
  claim(hidePeek);
  peek.value = true;
}
function closeAll(): void {
  hidePeek();
  pinned.value = false;
}

function onPointerEnter(e: PointerEvent): void {
  if (e.pointerType === 'touch') return;
  clearTimeout(timer);
  const wait = hoverDelay();
  if (wait === 0) showPeek();
  else timer = setTimeout(showPeek, wait);
}
function onClick(): void {
  if (pinned.value) closeAll();
  else {
    clearTimeout(timer);
    pinned.value = true;
  }
}
function onWindowKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return;
  // An open panel takes this Escape; the pane's other layers keep theirs for the next one.
  if (pinned.value) e.stopPropagation();
  closeAll();
}

watch(open, (now) => {
  if (now) window.addEventListener('keydown', onWindowKey, true);
  else {
    window.removeEventListener('keydown', onWindowKey, true);
    release(hidePeek);
  }
});
onBeforeUnmount(() => {
  clearTimeout(timer);
  window.removeEventListener('keydown', onWindowKey, true);
  release(hidePeek);
});
</script>

<template>
  <UiButton
    ref="button"
    class="fm-no-print"
    data-testid="layout-tips"
    :aria-expanded="open"
    :aria-controls="open ? panelId : undefined"
    @pointerenter="onPointerEnter"
    @pointerleave="hidePeek"
    @focus="showPeek"
    @blur="hidePeek"
    @click="onClick"
  >
    <UiIcon name="info" />{{ t('textLayout.tips.label') }}
    <!-- Teleported to <body>; inside the button only so the button stays the one root. -->
    <UiPopover :open="open" :anchor="anchor" :max-height="560" @close="closeAll">
      <div
        :id="panelId"
        class="panel"
        role="region"
        data-testid="layout-tips-panel"
        :aria-labelledby="titleId"
      >
        <p :id="titleId" class="title">{{ t('textLayout.tips.title') }}</p>
        <dl class="lines">
          <div v-for="[does, what] in lines" :key="does" class="line">
            <dt>{{ does }}</dt>
            <dd>{{ what }}</dd>
          </div>
        </dl>
      </div>
    </UiPopover>
  </UiButton>
</template>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  gap: var(--fm-space-2);
  width: 320px;
  max-width: 100%;
  padding: var(--fm-space-2);
}
.title {
  margin: 0;
  color: var(--fm-fg);
  font-weight: 600;
  font-size: var(--fm-text-sm);
}
.lines {
  display: flex;
  flex-direction: column;
  gap: var(--fm-space-2);
  margin: 0;
  font-size: var(--fm-text-sm);
}
.line {
  display: flex;
  flex-direction: column;
}
dt {
  color: var(--fm-fg);
}
dd {
  margin: 0;
  color: var(--fm-muted);
}
</style>
