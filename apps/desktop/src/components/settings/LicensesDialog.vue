<script setup lang="ts">
// Settings › About › Licenses (E62.7, board 15 state "About: licences"): Font Fu's own
// licence (the MIT and Apache-2.0 buttons show the texts), the count of the libraries shipped
// in the app, a field that filters them by name, and one row per library (name, version,
// licence). A row opens its licence text below the list, with "Project page" and "Copy the
// license". The list renders only the rows in view (list/virtual.ts). fm-api lists and filters
// (`listLicenses`) and reads a text (`licenseText`); this only shows them. Built like the
// app's other dialogs: focus and plain keys stay inside, Esc and the foot's Close close it.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useClient } from '../../api/client';
import type { LibraryLicense, LicenseList } from '../../api/types';
import { t } from '../../i18n';
import { windowRange } from '../../list/virtual';
import ErrorText from '../ErrorText.vue';
import UiButton from '../ui/UiButton.vue';
import { useCopy } from '../useCopy';

const open = defineModel<boolean>('open', { required: true });

/** The height of one library row, in px; the list shows ROWS of them. */
const ROW = 36;
const ROWS = 7;
const OVERSCAN = 4;

const panel = ref<HTMLElement | null>(null);
const scroller = ref<HTMLElement | null>(null);
const list = ref<LicenseList | null>(null);
const error = ref<unknown>(null);
const query = ref('');
const scrollTop = ref(0);
/** The text of Font Fu's own licence on show (`MIT`, `Apache-2.0`), or none. */
const ownShown = ref<string | null>(null);
/** The library opened below the list, with its text once read. */
const opened = ref<{ lib: LibraryLicense; text: string | null; error: unknown } | null>(null);
const { status: copyStatus, copy } = useCopy();
let returnFocus: HTMLElement | null = null;
/** The answer of the latest request only: a slower earlier one is dropped. */
let request = 0;

const libraries = computed(() => list.value?.libraries ?? []);
const range = computed(() =>
  windowRange(scrollTop.value, ROW * ROWS, ROW, OVERSCAN, libraries.value.length),
);
const rows = computed(() =>
  libraries.value
    .slice(range.value.start, range.value.end)
    .map((lib, i) => ({ lib, index: range.value.start + i })),
);
const ownText = computed(() => list.value?.own.find((l) => l.id === ownShown.value)?.text ?? null);

async function load(): Promise<void> {
  const mine = ++request;
  try {
    const answer = await useClient().listLicenses({ query: query.value.trim() || null });
    if (mine !== request) return;
    list.value = answer;
    error.value = null;
  } catch (e) {
    if (mine === request) error.value = e;
  }
}

watch(query, () => {
  scrollTop.value = 0;
  if (scroller.value) scroller.value.scrollTop = 0;
  void load();
});

function onScroll(): void {
  scrollTop.value = scroller.value?.scrollTop ?? 0;
}

function same(a: LibraryLicense, b: LibraryLicense | undefined): boolean {
  return !!b && a.name === b.name && a.version === b.version;
}

/** Opens a library's text below the list; the open one closes again. */
async function toggle(lib: LibraryLicense): Promise<void> {
  if (same(lib, opened.value?.lib)) {
    opened.value = null;
    return;
  }
  const entry = { lib, text: null as string | null, error: null as unknown };
  opened.value = entry;
  try {
    const text = await useClient().licenseText({ name: lib.name, version: lib.version });
    if (opened.value?.lib === lib) opened.value = { ...entry, text };
  } catch (e) {
    if (opened.value?.lib === lib) opened.value = { ...entry, error: e };
  }
}

const linkError = ref<unknown>(null);

/** The project page in the default browser: a user action (rule 7). */
async function openPage(url: string): Promise<void> {
  linkError.value = null;
  try {
    await useClient().openUrl(url);
  } catch (e) {
    linkError.value = e;
  }
}

function close(): void {
  open.value = false;
}

function listen(on: boolean): void {
  if (on) {
    window.addEventListener('keydown', onOutsideKey, true);
    document.addEventListener('focusin', onFocusIn);
  } else {
    window.removeEventListener('keydown', onOutsideKey, true);
    document.removeEventListener('focusin', onFocusIn);
  }
}
onBeforeUnmount(() => listen(false));

watch(
  open,
  async (isOpen) => {
    listen(isOpen);
    if (isOpen) {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      query.value = '';
      ownShown.value = null;
      opened.value = null;
      scrollTop.value = 0;
      void load();
      await nextTick();
      panel.value?.focus();
    } else {
      await nextTick();
      if (returnFocus?.isConnected) returnFocus.focus();
      returnFocus = null;
    }
  },
  { immediate: true },
);

/** The focus stops of the dialog, in order. */
function stops(): HTMLElement[] {
  if (!panel.value) return [];
  return [
    ...panel.value.querySelectorAll<HTMLElement>('button, input, a[href], [tabindex="0"]'),
  ].filter((el) => !el.hasAttribute('disabled'));
}

/** Tab cycles inside the dialog; Escape closes it; plain keys stay out of the app's shortcuts. */
function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    close();
    return;
  }
  if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
  if (e.key !== 'Tab' || !panel.value) return;
  const all = stops();
  const first = all[0];
  const last = all[all.length - 1];
  if (!first || !last) {
    e.preventDefault();
    return;
  }
  if (document.activeElement === panel.value) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
  } else if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** A key whose target is outside the dialog is handled as if it were in the dialog. */
function onOutsideKey(e: KeyboardEvent): void {
  if (!panel.value || (e.target instanceof Node && panel.value.contains(e.target))) return;
  if (e.key === 'Tab') {
    e.preventDefault();
    panel.value.focus();
  }
  onKeyDown(e);
}

/** Focus that moves to the page behind the dialog is taken back to it. */
function onFocusIn(e: FocusEvent): void {
  const target = e.target;
  if (!panel.value || !(target instanceof Element) || panel.value.contains(target)) return;
  panel.value.focus();
}
</script>

<template>
  <div v-if="open" class="backdrop" @mousedown.self="close">
    <div
      ref="panel"
      class="panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fm-licenses-title"
      tabindex="-1"
      data-testid="licenses-dialog"
      @keydown="onKeyDown"
    >
      <h2 id="fm-licenses-title" class="title">{{ t('settings.about.licenses.title') }}</h2>

      <section class="own" aria-labelledby="fm-licenses-own">
        <h3 id="fm-licenses-own" class="heading">{{ t('settings.about.licenses.own') }}</h3>
        <p class="lead">{{ t('settings.about.licenses.ownLine') }}</p>
        <div class="own-buttons">
          <UiButton
            v-for="own in list?.own ?? []"
            :key="own.id"
            variant="secondary"
            :aria-pressed="ownShown === own.id"
            :aria-label="t('settings.about.licenses.showText', { license: own.id })"
            :data-testid="`own-license-${own.id}`"
            @click="ownShown = ownShown === own.id ? null : own.id"
          >
            {{ own.id }}
          </UiButton>
        </div>
        <pre
          v-if="ownText"
          class="text"
          tabindex="0"
          :aria-label="t('settings.about.licenses.showText', { license: ownShown ?? '' })"
          data-testid="own-license-text"
          >{{ ownText }}</pre>
      </section>

      <section class="libraries" aria-labelledby="fm-licenses-libraries">
        <h3 id="fm-licenses-libraries" class="heading">
          {{ t('settings.about.licenses.libraries') }}
        </h3>
        <p v-if="list" class="lead" data-testid="licenses-count">
          {{ t('settings.about.licenses.count', { count: list.total }) }}
        </p>
        <input
          v-model="query"
          class="filter"
          type="search"
          :placeholder="t('settings.about.licenses.filter')"
          :aria-label="t('settings.about.licenses.filter')"
          data-testid="licenses-filter"
        />
        <p v-if="error" role="alert" class="error"><ErrorText :error="error" /></p>
        <p v-else-if="list && list.total === 0" class="lead">
          {{ t('settings.about.licenses.empty') }}
        </p>
        <p v-else-if="list && !libraries.length" class="lead" role="status">
          {{ t('settings.about.licenses.noMatch', { query: query.trim() }) }}
        </p>
        <div
          v-show="libraries.length"
          ref="scroller"
          class="scroller"
          :style="{ height: `${Math.min(ROWS, libraries.length) * ROW}px` }"
          data-testid="licenses-list"
          @scroll="onScroll"
        >
          <ul
            class="rows"
            :aria-label="t('settings.about.licenses.libraries')"
            :style="{ height: `${libraries.length * ROW}px` }"
          >
            <li
              v-for="row in rows"
              :key="row.index % (range.end - range.start || 1)"
              class="row"
              :style="{ transform: `translateY(${row.index * ROW}px)` }"
              :aria-setsize="libraries.length"
              :aria-posinset="row.index + 1"
            >
              <button
                type="button"
                class="row-button"
                :aria-expanded="same(row.lib, opened?.lib)"
                aria-controls="fm-license-detail"
                data-testid="license-row"
                @click="toggle(row.lib)"
              >
                <span class="name"
                  ><bdi>{{ row.lib.name }}</bdi></span
                >
                <span class="version"
                  ><bdi>{{ row.lib.version }}</bdi></span
                >
                <span class="spdx"
                  ><bdi>{{ row.lib.license }}</bdi></span
                >
              </button>
            </li>
          </ul>
        </div>
        <div id="fm-license-detail" class="detail" data-testid="license-detail">
          <template v-if="opened">
            <p class="detail-head">
              <strong
                ><bdi>{{ opened.lib.name }} {{ opened.lib.version }}</bdi></strong
              >
              · <bdi>{{ opened.lib.license }}</bdi> ·
              {{ t(`settings.about.licenses.${opened.lib.kind}`) }}
            </p>
            <p v-if="opened.error" role="alert" class="error">
              <ErrorText :error="opened.error" />
            </p>
            <p v-else-if="opened.text === null" class="lead" role="status">
              {{ t('settings.about.licenses.loading') }}
            </p>
            <pre
              v-else
              class="text"
              tabindex="0"
              :aria-label="`${opened.lib.name} ${opened.lib.version}`"
              data-testid="license-text"
              >{{ opened.text }}</pre>
            <div class="detail-actions">
              <UiButton data-testid="license-project-page" @click="openPage(opened.lib.url)">
                {{ t('settings.about.licenses.projectPage') }}
              </UiButton>
              <UiButton
                :disabled="opened.text === null"
                data-testid="license-copy"
                @click="opened.text !== null && copy(opened.text)"
              >
                {{ t('settings.about.licenses.copy') }}
              </UiButton>
              <span class="status" role="status">
                <template v-if="copyStatus === 'copied'">{{ t('common.copied') }}</template>
                <template v-else-if="copyStatus === 'failed'">{{ t('copy.failed') }}</template>
              </span>
            </div>
            <p v-if="linkError" role="alert" class="error"><ErrorText :error="linkError" /></p>
          </template>
        </div>
      </section>

      <div class="actions">
        <UiButton variant="secondary" data-testid="licenses-close" @click="close">
          {{ t('common.close') }}
        </UiButton>
      </div>
    </div>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--fm-z-popover);
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 8vh;
  background: var(--fm-scrim);
}
.panel {
  display: flex;
  flex-direction: column;
  gap: var(--fm-space-3);
  width: min(640px, 92vw);
  max-height: 84vh;
  padding: var(--fm-space-4);
  overflow: auto;
  border: 1px solid var(--fm-border);
  border-radius: var(--fm-radius-md);
  background-color: var(--fm-bg);
  box-shadow: var(--fm-shadow-2);
}
.panel:focus {
  outline: none;
}
.title {
  margin: 0;
  font-size: var(--fm-text-lg);
  font-weight: 600;
}
.heading {
  margin: 0 0 var(--fm-space-1);
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.lead {
  margin: 0 0 var(--fm-space-2);
  color: var(--fm-muted);
}
.own-buttons {
  display: flex;
  gap: var(--fm-space-2);
}
.text {
  max-height: 180px;
  margin: var(--fm-space-2) 0 0;
  padding: var(--fm-space-2) var(--fm-space-3);
  overflow: auto;
  border-radius: var(--fm-radius-sm);
  background-color: var(--fm-surface);
  font-family: var(--fm-font-mono, monospace);
  font-size: var(--fm-text-xs);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.text:focus-visible,
.row-button:focus-visible,
.filter:focus-visible {
  outline: 2px solid var(--fm-accent);
  outline-offset: -2px;
}
.filter {
  box-sizing: border-box;
  width: 100%;
  height: 28px;
  margin-bottom: var(--fm-space-2);
  padding: 0 var(--fm-space-2);
  border: 1px solid var(--fm-border);
  border-radius: var(--fm-radius-sm);
  background-color: var(--fm-bg);
  color: var(--fm-fg);
  font: inherit;
}
.scroller {
  position: relative;
  overflow-y: auto;
  border: 1px solid var(--fm-border);
  border-radius: var(--fm-radius-sm);
}
.rows {
  position: relative;
  margin: 0;
  padding: 0;
  list-style: none;
}
.row {
  position: absolute;
  inset-inline: 0;
  top: 0;
  height: 36px;
}
.row-button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 12em);
  gap: var(--fm-space-3);
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0 var(--fm-space-3);
  border: 0;
  border-bottom: 1px solid var(--fm-border);
  background-color: transparent;
  color: var(--fm-fg);
  font: inherit;
  text-align: start;
}
.row-button[aria-expanded='true'] {
  background-color: var(--fm-surface);
}
.name,
.spdx {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.version,
.spdx {
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
.detail-head {
  margin: var(--fm-space-2) 0 0;
}
.detail-actions {
  display: flex;
  align-items: center;
  gap: var(--fm-space-2);
  margin-top: var(--fm-space-2);
}
.status {
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
}
.error {
  margin: 0;
  color: var(--fm-danger);
}
.actions {
  display: flex;
  justify-content: flex-end;
  padding-top: var(--fm-space-1);
}
</style>
