<script setup lang="ts">
// How a list is sorted (E62.4, board 21): a button at the end of the count line, "Sort" and
// what the list is sorted by now with the name of its direction ("Name, A to Z"), and its
// menu. The menu is a `menu` of `menuitemradio`: Shuffle alone at the top, then the keys in
// groups, each with a small-caps heading (not a stop) and a hairline above; the direction is a
// pair of named entries in the foot, whose names follow the key. While shuffled the button
// reads "Shuffle" and "Shuffle again" stands before it. The caller owns the order: this
// component only says what was chosen. Arrow keys, Home, End and a typed letter move; Enter
// chooses; Esc closes and gives the focus back to the button.
import { computed, nextTick, ref, useId } from 'vue';
import { t, type MessageKey } from '../i18n';
import { columnById, directionKey, type ColumnId } from '../list/columns';
import UiIcon from './ui/UiIcon.vue';
import UiPopover from './ui/UiPopover.vue';

export interface SortGroup {
  /** The `home.sort.groups.<heading>` string. */
  heading: 'font' | 'maker' | 'library';
  ids: readonly ColumnId[];
}

const props = withDefaults(
  defineProps<{
    groups: readonly SortGroup[];
    /** The chosen key; `'shuffle'`; `null` is best match (while a search is typed). */
    current: ColumnId | 'shuffle' | null;
    descending?: boolean;
    /** 'Best match' is the first entry (a search is typed). */
    bestMatch?: boolean;
    /** A likeness sort (E49.9) orders the list: no key is chosen, the button says so. */
    like?: boolean;
    /** The direction pair in the foot; a catalog has none (its core lists by name only). */
    directions?: boolean;
  }>(),
  { descending: false, bestMatch: false, like: false, directions: true },
);
const emit = defineEmits<{
  /** A key, or `null` for best match. */
  choose: [id: ColumnId | null];
  /** Shuffle, or "Shuffle again": the caller asks with a new seed. */
  shuffle: [];
  direction: [descending: boolean];
}>();

const uid = useId();
const open = ref(false);
const button = ref<HTMLButtonElement | null>(null);
const menu = ref<HTMLElement | null>(null);

const shuffled = computed(() => props.current === 'shuffle');
/** The key the direction names follow: the chosen one, else Name's. */
const directionOf = computed<ColumnId>(() =>
  props.current === null || props.current === 'shuffle' ? 'name' : props.current,
);
const directionName = (descending: boolean) =>
  t(directionKey(directionOf.value, descending) as MessageKey);
/** The direction pair does nothing: shuffled, best match or a likeness sort. */
const directionOff = computed(() => shuffled.value || props.current === null || props.like);
/** A menu row stands for its API key: the table's Style column is the Weight row here. */
function isChosen(id: ColumnId): boolean {
  const c = props.current;
  return (
    !props.like && c !== null && c !== 'shuffle' && columnById(c).sortKey === columnById(id).sortKey
  );
}

/** What the button says after "Sort". */
const value = computed(() => {
  const c = props.current;
  if (props.like) return t('home.sort.likeness');
  if (c === 'shuffle') return t('home.sort.shuffle');
  if (c === null) return t('home.sort.bestMatch');
  return t('home.sort.value', {
    key: columnById(c).label,
    direction: directionName(props.descending),
  });
});

/** The entries the keys move between: every entry that is not off. */
function items(): HTMLElement[] {
  return [
    ...(menu.value?.querySelectorAll<HTMLElement>(
      '[role="menuitemradio"]:not([aria-disabled="true"])',
    ) ?? []),
  ];
}

function show(): void {
  open.value = true;
}
/** The menu is placed: the focus goes to the chosen entry, else the first. */
function placed(): void {
  const all = items();
  (all.find((el) => el.getAttribute('aria-checked') === 'true') ?? all[0])?.focus();
}
function close(refocus: boolean): void {
  open.value = false;
  if (refocus) void nextTick(() => button.value?.focus());
}
function toggle(): void {
  if (open.value) close(true);
  else show();
}

/** A choice closes the menu; nothing else takes the focus, so the button gets it back. */
function pick(run: () => void): void {
  close(true);
  run();
}
function chooseShuffle(): void {
  pick(() => emit('shuffle'));
}
function chooseKey(id: ColumnId | null): void {
  pick(() => emit('choose', id));
}
function chooseDirection(descending: boolean): void {
  if (directionOff.value) return;
  pick(() => emit('direction', descending));
}

function onButtonKey(e: KeyboardEvent): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  show();
}

function onMenuKey(e: KeyboardEvent): void {
  const all = items();
  const at = all.indexOf(document.activeElement as HTMLElement);
  const go = (i: number) => {
    e.preventDefault();
    all[(i + all.length) % all.length]?.focus();
  };
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    close(true);
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') go(at + 1);
  else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') go(at - 1);
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(all.length - 1);
  else if (e.key === 'Tab') {
    // The layer ends <body>, so Tab from it would leave the page: it goes on from the button.
    button.value?.focus();
    close(false);
  } else if (e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
    // A typed letter: the next entry whose label starts with it, after the focused one.
    const letter = e.key.toLocaleLowerCase();
    for (let step = 1; step <= all.length; step++) {
      const el = all[(at + step) % all.length]!;
      const label = el.dataset.label ?? '';
      if (label.toLocaleLowerCase().startsWith(letter)) {
        go(all.indexOf(el));
        return;
      }
    }
  }
}

defineExpose({ focus: () => button.value?.focus() });
</script>

<template>
  <div class="sort-menu">
    <button
      v-if="shuffled && !like"
      type="button"
      class="again"
      data-testid="shuffle-again"
      @click="emit('shuffle')"
    >
      <UiIcon name="rescan" />
      {{ t('home.sort.shuffleAgain') }}
    </button>
    <button
      ref="button"
      type="button"
      class="trigger"
      data-testid="sort-button"
      aria-haspopup="menu"
      :aria-expanded="open"
      :aria-controls="open ? `${uid}-menu` : undefined"
      @click="toggle"
      @keydown="onButtonKey"
    >
      <UiIcon :name="shuffled && !like ? 'shuffle' : 'sort'" />
      <!-- The spaces keep the accessible name "Sort Name, A to Z"; the gap spaces them. -->
      <span class="label">{{ t('home.sort.label') }}</span
      >{{ ' ' }}<span class="value" data-testid="sort-value">{{ value }}</span>
      <UiIcon name="chevronDown" class="chevron" />
    </button>
    <UiPopover
      :open="open"
      :anchor="button"
      :max-height="640"
      @close="close(false)"
      @placed="placed"
    >
      <div
        :id="`${uid}-menu`"
        ref="menu"
        class="menu"
        role="menu"
        data-testid="sort-menu"
        :aria-label="t('home.sort.menu')"
        @keydown="onMenuKey"
      >
        <button
          v-if="bestMatch"
          type="button"
          role="menuitemradio"
          class="item"
          :data-label="t('home.sort.bestMatch')"
          :aria-checked="!like && current === null ? 'true' : 'false'"
          @click="chooseKey(null)"
        >
          <UiIcon name="check" class="mark" />
          <span class="name">{{ t('home.sort.bestMatch') }}</span>
        </button>
        <button
          type="button"
          role="menuitemradio"
          class="item"
          data-testid="sort-shuffle"
          :data-label="t('home.sort.shuffle')"
          :aria-checked="!like && shuffled ? 'true' : 'false'"
          @click="chooseShuffle"
        >
          <UiIcon name="check" class="mark" />
          <span class="name">{{ t('home.sort.shuffle') }}</span>
          <span class="hint">{{ t('home.sort.shuffleHint') }}</span>
        </button>
        <div
          v-for="group in groups"
          :key="group.heading"
          class="group"
          role="group"
          :data-group="group.heading"
          :aria-labelledby="`${uid}-${group.heading}`"
        >
          <div :id="`${uid}-${group.heading}`" class="heading" role="presentation">
            {{ t(`home.sort.groups.${group.heading}` as MessageKey) }}
          </div>
          <button
            v-for="id in group.ids"
            :key="id"
            type="button"
            role="menuitemradio"
            class="item"
            :data-key="id"
            :data-label="columnById(id).label"
            :aria-checked="isChosen(id) ? 'true' : 'false'"
            @click="chooseKey(id)"
          >
            <UiIcon name="check" class="mark" />
            <span class="name">{{ columnById(id).label }}</span>
          </button>
        </div>
        <div v-if="directions" class="foot">
          <div
            class="pair"
            role="group"
            data-testid="sort-direction"
            :class="{ off: directionOff }"
            :aria-label="t('home.sort.directionLabel')"
          >
            <button
              v-for="desc in [false, true]"
              :key="String(desc)"
              type="button"
              role="menuitemradio"
              class="seg"
              :data-label="directionName(desc)"
              :aria-checked="!directionOff && descending === desc ? 'true' : 'false'"
              :aria-disabled="directionOff ? 'true' : undefined"
              :aria-describedby="shuffled ? `${uid}-why` : undefined"
              @click="chooseDirection(desc)"
            >
              {{ directionName(desc) }}
            </button>
          </div>
          <p v-if="shuffled" :id="`${uid}-why`" class="why" data-testid="sort-no-direction">
            {{ t('home.sort.noDirection') }}
          </p>
        </div>
      </div>
    </UiPopover>
  </div>
</template>

<style scoped>
.sort-menu {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: var(--fm-space-2);
  min-width: 0;
}
.trigger,
.again {
  display: inline-flex;
  align-items: center;
  gap: var(--fm-space-2);
  height: 28px;
  padding: 0 var(--fm-space-2);
  border: 1px solid var(--fm-control-border);
  border-radius: var(--fm-radius-md);
  background: none;
  color: var(--fm-fg);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}
.trigger:hover,
.again:hover {
  background-color: var(--fm-surface-2);
}
.trigger:focus-visible,
.again:focus-visible {
  outline: 2px solid var(--fm-accent);
  outline-offset: 1px;
}
/* In a tight bar (a catalog's, E62.4) the button may shrink: the value shortens, the icon stays. */
.trigger {
  min-width: 0;
  overflow: hidden;
}
.trigger > :deep(svg) {
  flex: none;
}
.trigger .label {
  flex: none;
  color: var(--fm-muted);
}
.trigger .value {
  min-width: 0;
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
}
.chevron {
  color: var(--fm-muted);
}
.menu {
  display: flex;
  flex-direction: column;
  width: 264px;
  max-width: 100%;
  outline: none;
  font-size: var(--fm-text-sm);
}
.item {
  display: grid;
  grid-template-columns: 16px 1fr auto;
  align-items: center;
  gap: var(--fm-space-2);
  min-height: 28px;
  padding: 0 var(--fm-space-2);
  border: 0;
  border-radius: var(--fm-radius-sm);
  background: none;
  color: var(--fm-fg);
  font: inherit;
  text-align: start;
  cursor: pointer;
}
.item:hover,
.item:focus-visible {
  outline: none;
  background-color: var(--fm-surface);
}
.item:focus-visible {
  box-shadow: inset 0 0 0 2px var(--fm-accent);
}
/* The check mark is a drawing in the accent, never accent text (contrast.test). */
.mark {
  visibility: hidden;
  stroke: var(--fm-accent);
}
.item[aria-checked='true'] .mark {
  visibility: visible;
}
.item[aria-checked='true'] .name {
  font-weight: 600;
}
.hint {
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
}
/* Each group: a hairline above, then its small-caps heading lined up with the labels. */
.group {
  display: flex;
  flex-direction: column;
  margin-top: var(--fm-space-1);
  padding-top: var(--fm-space-2);
  border-top: 1px solid var(--fm-border);
}
.heading {
  padding: var(--fm-space-1) var(--fm-space-2) var(--fm-space-1)
    calc(var(--fm-space-2) + 16px + var(--fm-space-2));
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.foot {
  margin-top: var(--fm-space-1);
  padding: var(--fm-space-2) var(--fm-space-2) var(--fm-space-1);
  border-top: 1px solid var(--fm-border);
}
.pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px;
  padding: 2px;
  border-radius: var(--fm-radius-md);
  background-color: var(--fm-surface);
}
.seg {
  min-height: 26px;
  padding: 0 var(--fm-space-2);
  border: 0;
  border-radius: var(--fm-radius-sm);
  background: none;
  color: var(--fm-muted);
  font: inherit;
  cursor: pointer;
}
/* The chosen direction fills with the accent, as the segmented control's pressed segment does:
   a fill only a shade off its track would not reach 3:1 (review E62.4 A11Y-2). */
.seg[aria-checked='true'] {
  background-color: var(--fm-accent);
  color: var(--fm-on-accent);
}
/* The ring stands outside the segment, never inside an accent fill. */
.seg:focus-visible {
  outline: 2px solid var(--fm-accent);
  outline-offset: 2px;
}
/* Shuffled (or best match): the pair is faded and off, as Preview options does (board 12). */
.pair.off {
  opacity: 0.5;
}
.pair.off .seg {
  cursor: default;
}
.why {
  margin: var(--fm-space-2) 0 0;
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
}
</style>
