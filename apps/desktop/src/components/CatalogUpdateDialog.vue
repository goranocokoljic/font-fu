<script setup lang="ts">
// The Update dialog of downloaded catalog families (E62.6, ADR 0014): one family from its
// "Update" button, or every family with an update from "Update all". It shows what the core
// says each update would do (its dry run): the files that go to the trash and the files left
// where they are, then asks once. While it runs it says which family it is on; at the end it
// says what happened in sentences, with what was left alone. Built like the app's update
// dialog (UpdateDialog.vue): focus and plain keys stay inside while it is open.
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import type { LeftReason, UpdateCatalogFamilyResponse } from '../api/types';
import { t, type MessageKey } from '../i18n';
import { useCatalogsStore } from '../stores/catalogs';
import ErrorText from './ErrorText.vue';
import UiButton from './ui/UiButton.vue';

const catalogs = useCatalogsStore();
const panel = ref<HTMLElement | null>(null);
let returnFocus: HTMLElement | null = null;
/** The row or bar the button that opened the dialog sits in, focusable or with a button. */
let returnPlace: HTMLElement | null = null;

/**
 * Where the focus goes when the dialog closes: the button that opened it; once the update
 * took its mark off, that button is gone, so the first button of its row or bar (another
 * family's Update, "Check for updates", the family page's Back), else the check button.
 */
function focusBack(): void {
  const candidates = [
    returnFocus,
    returnPlace?.matches('[tabindex]') ? returnPlace : null,
    returnPlace?.querySelector<HTMLElement>('button:not([disabled])') ?? null,
    document.querySelector<HTMLElement>('[data-testid="catalog-check-updates"]:not([disabled])'),
    document.querySelector<HTMLElement>('[data-top-bar] button:not([disabled])'),
  ];
  candidates.find((el) => el?.isConnected)?.focus();
}

const run = computed(() => catalogs.updateRun);
const open = computed(() => run.value !== null);
const busy = computed(() => run.value?.phase === 'planning' || run.value?.phase === 'updating');
const single = computed(() => run.value?.targets.length === 1);
const title = computed(() =>
  single.value && run.value?.targets[0]
    ? t('catalogs.updates.dialog.title', { family: run.value.targets[0].family })
    : t('catalogs.updates.dialog.titleAll'),
);

/** The last part of a path, for the list; the whole path is its tooltip. */
function fileName(path: string): string {
  return path.split(/[\\/]/).pop() || path;
}

const REASONS: Record<LeftReason, MessageKey> = {
  notDownloaded: 'catalogs.updates.dialog.leftNotDownloaded',
  changed: 'catalogs.updates.dialog.leftChanged',
  moved: 'catalogs.updates.dialog.leftMoved',
};

function versions(plan: UpdateCatalogFamilyResponse): string {
  return t('catalogs.updates.dialog.versions', {
    family: plan.family,
    from: plan.fromVersion ?? '',
    to: plan.toVersion ?? '',
  });
}

/** The sentences of one family's result: updated, then what was left alone and lost. */
function sentences(result: UpdateCatalogFamilyResponse): string[] {
  const out = [
    t('catalogs.updates.result.updated', {
      family: result.family,
      version: result.toVersion ?? '',
    }),
  ];
  if (result.left.length)
    out.push(
      t('catalogs.updates.result.left', {
        files: result.left.map((l) => fileName(l.path)).join(', '),
      }),
    );
  const skipped = result.skipped ?? [];
  if (skipped.length) out.push(t('catalogs.updates.result.skipped', { names: skipped.join(', ') }));
  const missing = result.missingStyles ?? [];
  if (missing.length)
    out.push(t('catalogs.updates.result.missing', { styles: missing.join(', ') }));
  return out;
}

const progress = computed(() => {
  const r = run.value;
  if (r?.phase !== 'updating') return null;
  const current = r.targets[r.results.length];
  return t('catalogs.updates.dialog.updating', {
    family: current?.family ?? '',
    done: r.results.length + 1,
    total: r.targets.length,
  });
});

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

watch(open, async (isOpen) => {
  listen(isOpen);
  if (isOpen) {
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    returnPlace =
      returnFocus?.parentElement?.closest<HTMLElement>(
        '[role="treeitem"], [role="listitem"], [data-top-bar], .banner',
      ) ?? null;
    await nextTick();
    panel.value?.focus();
  } else {
    await nextTick();
    focusBack();
    returnFocus = null;
    returnPlace = null;
  }
});

// The question is ready: its button takes the focus. The result: Close takes it.
watch(
  () => run.value?.phase,
  async (phase) => {
    if (phase !== 'confirming' && phase !== 'done' && phase !== 'failed') return;
    await nextTick();
    panel.value?.querySelector<HTMLElement>('[data-primary]')?.focus();
  },
);

function close(): void {
  if (!busy.value) catalogs.closeUpdate();
}

/** Tab cycles inside the dialog; Escape closes it; plain keys stay out of the list's shortcuts. */
function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    close();
    return;
  }
  if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
  if (e.key !== 'Tab' || !panel.value) return;
  const stops = [...panel.value.querySelectorAll<HTMLElement>('button, [tabindex="0"]')].filter(
    (el) => !el.hasAttribute('disabled'),
  );
  const first = stops[0];
  const last = stops[stops.length - 1];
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
  if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return;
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
  if (target.closest('[role="dialog"]')) return;
  panel.value.focus();
}
</script>

<template>
  <div v-if="run" class="backdrop" @mousedown.self="close">
    <div
      ref="panel"
      class="panel"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fm-catalog-update-title"
      tabindex="-1"
      data-testid="catalog-update-dialog"
      @keydown="onKeyDown"
    >
      <h2 id="fm-catalog-update-title" class="title">{{ title }}</h2>

      <p v-if="run.phase === 'planning'" role="status" class="lead">
        {{ t('catalogs.updates.dialog.planning') }}
      </p>

      <template v-if="run.phase === 'confirming' || run.phase === 'updating'">
        <div class="plans" tabindex="0" :aria-label="title">
          <section v-for="plan in run.plans" :key="`${plan.catalog}/${plan.family}`" class="plan">
            <h3 class="subheading">{{ versions(plan) }}</h3>
            <p v-if="!plan.trashed.length" class="lead">
              {{ t('catalogs.updates.dialog.noTrash') }}
            </p>
            <template v-else>
              <p class="lead">{{ t('catalogs.updates.dialog.trash') }}</p>
              <ul class="files" data-testid="catalog-update-trash">
                <li v-for="path in plan.trashed" :key="path" :title="path">
                  {{ fileName(path) }}
                </li>
              </ul>
            </template>
            <template v-if="plan.left.length">
              <p class="lead">{{ t('catalogs.updates.dialog.left') }}</p>
              <ul class="files" data-testid="catalog-update-left">
                <li v-for="file in plan.left" :key="file.path" :title="file.path">
                  {{ fileName(file.path) }} — {{ t(REASONS[file.reason]) }}
                </li>
              </ul>
            </template>
            <p v-if="plan.active > 0" class="lead">{{ t('catalogs.updates.dialog.active') }}</p>
          </section>
        </div>
        <p class="lead">{{ t('catalogs.updates.dialog.kept') }}</p>
      </template>

      <p v-if="progress" role="status" class="lead" data-testid="catalog-update-progress">
        {{ progress }}
      </p>

      <div
        v-if="run.phase === 'done' || run.phase === 'failed'"
        role="status"
        class="results"
        data-testid="catalog-update-result"
      >
        <template v-for="result in run.results" :key="`${result.catalog}/${result.family}`">
          <p>{{ sentences(result).join(' ') }}</p>
          <!-- A step after the swap that failed (the rescan, an activation): the files are
               updated, the reason is said. -->
          <p v-if="result.error" class="error"><ErrorText :error="result.error" /></p>
        </template>
      </div>
      <p v-if="run.error" role="alert" class="error"><ErrorText :error="run.error" /></p>

      <div class="actions">
        <template v-if="run.phase === 'confirming' || run.phase === 'updating'">
          <UiButton variant="secondary" :disabled="busy" @click="close">
            {{ t('common.cancel') }}
          </UiButton>
          <UiButton
            variant="primary"
            data-primary
            data-testid="catalog-update-confirm"
            :disabled="busy"
            @click="catalogs.runUpdate()"
          >
            {{ t('catalogs.updates.dialog.confirm') }}
          </UiButton>
        </template>
        <UiButton
          v-else
          variant="primary"
          data-primary
          data-testid="catalog-update-close"
          :disabled="busy"
          @click="close"
        >
          {{ t('catalogs.updates.dialog.close') }}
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
  padding-top: 12vh;
  background: var(--fm-scrim);
}
.panel {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(560px, 92vw);
  max-height: 76vh;
  padding: 16px;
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
.plans {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow: auto;
}
.subheading {
  margin: 0;
  font-size: var(--fm-text-md);
}
.lead,
.results p {
  margin: 0;
}
.lead {
  color: var(--fm-muted);
}
.files {
  margin: 2px 0 4px;
  padding-inline-start: 20px;
  overflow-wrap: anywhere;
}
.error {
  margin: 0;
  color: var(--fm-danger);
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 4px;
}
</style>
