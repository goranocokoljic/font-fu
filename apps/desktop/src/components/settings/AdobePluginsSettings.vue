<script setup lang="ts">
// Settings › Adobe apps (E30.3, ADR 0018): Font Fu's plugin in Photoshop, InDesign and
// Illustrator. fm-core decides each app's state and what the user can do (`actions`); this
// section only draws them: one setting row per app, its state as the row's line, one button
// per action. Without the Creative Cloud installer a note says what installing needs and the
// row offers the plugin file instead. On Linux, where Adobe makes none of the three apps,
// the section says so and nothing else. A button that disappears after its action (Install
// becomes Remove) hands focus to the button that replaces it, else to the section heading.
import { computed, nextTick, onMounted, ref } from 'vue';
import { useClient } from '../../api/client';
import type {
  AdobeHost,
  AdobePlugin,
  AdobePluginAction,
  AdobePluginsStatus,
} from '../../api/types';
import { errorCode, errorMessage, t, type MessageKey } from '../../i18n';
import ErrorText from '../ErrorText.vue';
import UiButton from '../ui/UiButton.vue';
import UiSettingGroup from '../ui/UiSettingGroup.vue';
import UiSettingRow from '../ui/UiSettingRow.vue';
import SettingsSection from './SettingsSection.vue';

const status = ref<AdobePluginsStatus | null>(null);
/** A failure to read the state; a failed action is said on its app's row. */
const loadError = ref<unknown>(null);
/** The app whose action is running; every button waits meanwhile. */
const busy = ref<AdobeHost | null>(null);
/** The last failed action, said on its app's row. */
const failed = ref<{ host: AdobeHost; error: unknown } | null>(null);
const root = ref<HTMLElement | null>(null);

onMounted(load);

async function load(): Promise<void> {
  try {
    status.value = await useClient().adobePlugins();
    loadError.value = null;
  } catch (e) {
    loadError.value = e;
  }
}

/** The names Adobe gives its apps; never translated. */
const APP_NAMES: Record<AdobeHost, string> = {
  photoshop: 'Photoshop',
  indesign: 'InDesign',
  illustrator: 'Illustrator',
};

const appTitle = (p: AdobePlugin) =>
  p.appVersion ? `${APP_NAMES[p.host]} ${p.appVersion}` : APP_NAMES[p.host];

/** The row's line: where the plugin stands, in one sentence. */
function stateLine(p: AdobePlugin): string {
  const version = p.pluginVersion ?? '';
  switch (p.state) {
    case 'appMissing':
      return t('settings.adobe.state.appMissing');
    case 'notInstalled':
      return t('settings.adobe.state.notInstalled');
    case 'installed':
      return t('settings.adobe.state.installed', { version });
    case 'outdated':
      return t('settings.adobe.state.outdated', {
        version,
        bundled: status.value?.bundledVersion ?? '',
      });
    case 'installedElsewhere':
      return t('settings.adobe.state.installedElsewhere', { version });
    case 'developerLoaded':
      return t('settings.adobe.state.developerLoaded', { version });
  }
}

const actionText = (a: AdobePluginAction) => t(`settings.adobe.actions.${a}` as MessageKey);
const actionLabel = (a: AdobePluginAction, p: AdobePlugin) =>
  t(`settings.adobe.actionLabels.${a}` as MessageKey, { app: APP_NAMES[p.host] });

/** The group's note: the version of the plugins this copy carries, or that it carries none. */
const bundledNote = computed(() =>
  status.value?.bundledVersion
    ? t('settings.adobe.bundled', { version: status.value.bundledVersion })
    : t('settings.adobe.noPackage'),
);

async function run(p: AdobePlugin, action: AdobePluginAction): Promise<void> {
  if (busy.value) return;
  busy.value = p.host;
  failed.value = null;
  const client = useClient();
  const req = { host: p.host };
  try {
    if (action === 'install' || action === 'update')
      status.value = await client.installAdobePlugin(req);
    else if (action === 'remove') status.value = await client.removeAdobePlugin(req);
    else await client.showAdobePluginPackage(req);
  } catch (e) {
    failed.value = { host: p.host, error: e };
    // What the core says now: a failed install may still have changed something.
    await load();
  } finally {
    busy.value = null;
  }
  await nextTick();
  refocus(p.host, action);
}

/**
 * A button that is gone (Install became Remove) left focus on the page: it goes to the button
 * of the same action if the row still has it, else to the row's first button, else to the
 * section's heading.
 */
function refocus(host: AdobeHost, action: AdobePluginAction): void {
  const active = document.activeElement;
  if (active && active !== document.body && active.isConnected) return;
  const row = root.value?.querySelector<HTMLElement>(`[data-testid="adobe-${host}"]`);
  const target =
    row?.querySelector<HTMLElement>(`button[data-action="${action}"]`) ??
    row?.querySelector<HTMLElement>('button') ??
    root.value?.querySelector<HTMLElement>('[data-section-heading]');
  target?.focus();
}

const rowError = (host: AdobeHost) =>
  failed.value?.host === host ? errorMessage(failed.value.error) : undefined;
const rowErrorCode = (host: AdobeHost) =>
  failed.value?.host === host ? errorCode(failed.value.error) : null;
</script>

<template>
  <div ref="root">
    <SettingsSection
      id="adobe"
      :heading="t('settings.sections.adobe')"
      :lead="status?.supported ? t('settings.adobe.note') : undefined"
    >
      <p v-if="loadError" role="alert" class="error"><ErrorText :error="loadError" /></p>
      <template v-if="status">
        <p v-if="!status.supported" class="panel" data-testid="adobe-unsupported">
          {{ t('settings.adobe.unsupported') }}
        </p>
        <template v-else>
          <p v-if="!status.installerFound" class="panel" data-testid="adobe-no-installer">
            {{ t('settings.adobe.noInstaller') }}
          </p>
          <UiSettingGroup :heading="t('settings.adobe.appsTitle')" :note="bundledNote">
            <UiSettingRow
              v-for="p in status.hosts"
              :key="p.host"
              :title="appTitle(p)"
              :line="stateLine(p)"
              :error="rowError(p.host)"
              :error-code="rowErrorCode(p.host)"
              :data-testid="`adobe-${p.host}`"
              :data-state="p.state"
            >
              <template v-if="p.actions.length" #default="{ control }">
                <UiButton
                  v-for="a in p.actions"
                  :key="a"
                  :data-action="a"
                  :aria-label="actionLabel(a, p)"
                  :aria-describedby="control['aria-describedby']"
                  :aria-disabled="busy ? 'true' : undefined"
                  @click="run(p, a)"
                >
                  {{ actionText(a) }}
                </UiButton>
              </template>
            </UiSettingRow>
          </UiSettingGroup>
        </template>
      </template>
    </SettingsSection>
  </div>
</template>

<style scoped>
/* The quiet panel of About: the surface tone, no border. */
.panel {
  max-width: 60ch;
  margin: 0 0 var(--fm-space-5);
  padding: var(--fm-space-3) var(--fm-space-4);
  border-radius: var(--fm-radius-lg);
  background-color: var(--fm-surface);
  color: var(--fm-muted);
}
.error {
  margin: 0 0 var(--fm-space-3);
  color: var(--fm-danger);
}
</style>
