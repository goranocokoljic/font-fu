<script setup lang="ts">
// Settings › About (board 15): one quiet panel with the logotype, one line on what Font Fu
// is, the version, "API 1.0 · <system>" and "Copy details"; under a hairline in the same
// panel, who made it and its licence (E62.7). Under the panel six tiles: Website, Source
// code, What's new, Report a problem, Help translate (links that open in the browser, and only
// on a click: rule 7) and Licenses (the dialog). Then, where this copy updates itself, the
// state of updates as the title of one setting row, the update levels as choice cards, and the
// platform notes in a quiet panel; last, the privacy line (E36.2): Font Fu collects no data,
// and a link to the policy. Every fact and address comes from AppInfo (fm_api::about).
import { computed, ref } from 'vue';
import { aboutDetails, apiShort, platformName } from '../../api/about';
import { useClient } from '../../api/client';
import type { UpdateLevel } from '../../api/types';
import { isDemo } from '../../demo';
import { errorCode, errorMessage, formatDate, t, type MessageKey } from '../../i18n';
import { useAppStore } from '../../stores/app';
import { useSettingsStore } from '../../stores/settings';
import { useUpdatesStore } from '../../stores/updates';
import AppLogo from '../AppLogo.vue';
import ErrorText from '../ErrorText.vue';
import UiButton from '../ui/UiButton.vue';
import UiIcon from '../ui/UiIcon.vue';
import type { IconName } from '../ui/icons';
import { useCopy } from '../useCopy';
import LicensesDialog from './LicensesDialog.vue';
import UiChoiceCards, { type ChoiceCard } from '../ui/UiChoiceCards.vue';
import UiSettingGroup from '../ui/UiSettingGroup.vue';
import UiSettingRow from '../ui/UiSettingRow.vue';
import SettingsSection from './SettingsSection.vue';

/** The privacy policy (`PRIVACY.md`, E36.2); only a click opens it, in the browser. */
const PRIVACY_URL = 'https://github.com/goranocokoljic/font-manager/blob/main/PRIVACY.md';

const store = useSettingsStore();
const app = useAppStore();
const updates = useUpdatesStore();
const s = computed(() => store.settings);

/** The line of each level's card; "install when I quit" has its two notes as its line. */
const levelLine = (level: UpdateLevel): string =>
  level === 'installOnQuit'
    ? `${t('updates.level.majorAsks')} ${t('updates.level.sessionEnds')}`
    : t(`updates.level.${level}Line` as MessageKey);

/**
 * The update levels this copy offers (E55.10), as cards: only those fm-api lists, so no
 * combination of the two settings it refuses is shown; none where it does not update itself.
 */
const levels = computed<ChoiceCard<UpdateLevel>[]>(() =>
  (updates.overview?.levels ?? []).map((level) => ({
    value: level,
    title: t(`updates.level.${level}` as MessageKey),
    line: levelLine(level),
  })),
);

/** Saves the level (both settings at once), then reads the status under the control again. */
async function chooseLevel(level: UpdateLevel): Promise<void> {
  await store.update({ updateLevel: level });
  await updates.loadOverview();
}

/** The title of the status row: where "Check for updates" is, else what the last check found. */
const stateTitle = computed(() => {
  if (updates.status === 'checking') return t('updates.checking');
  if (updates.status === 'upToDate') return t('updates.upToDate');
  if ((updates.status === 'available' || updates.status === 'installing') && updates.update)
    return t('updates.available', { version: updates.update.version });
  const outcome = updates.overview?.lastCheck?.outcome;
  // A version the last check found but nothing offers now (the store is idle): it was found
  // before this start and may be the version running now, installed since. Never "available".
  if (outcome?.type === 'found') return t('updates.notCheckedSinceStart');
  if (outcome?.type === 'upToDate') return t('updates.upToDate');
  if (outcome?.type === 'failed') return t('updates.lastCheckFailed');
  return t('updates.lastCheck.never');
});

/** The row's line: when the last check ran and what it found; none before the first check. */
const lastCheckText = computed(() => {
  const last = updates.overview?.lastCheck;
  if (!last) return undefined;
  const ms = Date.parse(last.at);
  const when = Number.isFinite(ms) ? formatDate(ms) : last.at;
  const outcome = last.outcome;
  if (outcome.type === 'found')
    return t('updates.lastCheck.found', { when, version: outcome.version });
  if (outcome.type === 'failed')
    return t('updates.lastCheck.failed', { when, message: outcome.message });
  return t('updates.lastCheck.upToDate', { when });
});

/** "Copy details": the build's facts as plain text, with "Copied" next to the button. */
const { status: detailsStatus, copy: copyDetails } = useCopy();

/** One of the five link tiles: its address comes from AppInfo; none without it (an old build). */
interface LinkTile {
  id: string;
  icon: IconName;
  title: string;
  line: string;
  url: string;
}

const tiles = computed<LinkTile[]>(() => {
  const info = app.info;
  if (!info) return [];
  const host = (url: string) => url.replace(/^https:\/\//, '').replace(/\/$/, '');
  const all: (LinkTile | null)[] = [
    info.website
      ? {
          id: 'website',
          icon: 'globe',
          title: t('settings.about.tiles.website'),
          line: host(info.website),
          url: info.website,
        }
      : null,
    info.repository
      ? {
          id: 'source',
          icon: 'code',
          title: t('settings.about.tiles.source'),
          line: t('settings.about.tiles.sourceLine'),
          url: info.repository,
        }
      : null,
    info.releaseNotesUrl
      ? {
          id: 'whats-new',
          icon: 'sparkles',
          title: t('settings.about.tiles.whatsNew'),
          line: t('settings.about.tiles.whatsNewLine', { version: info.version }),
          url: info.releaseNotesUrl,
        }
      : null,
    info.reportProblemUrl
      ? {
          id: 'report',
          icon: 'alert',
          title: t('settings.about.tiles.report'),
          line: t('settings.about.tiles.reportLine'),
          url: info.reportProblemUrl,
        }
      : null,
    info.translationsUrl
      ? {
          id: 'translate',
          icon: 'languages',
          title: t('settings.about.tiles.translate'),
          line: t('settings.about.tiles.translateLine'),
          url: info.translationsUrl,
        }
      : null,
  ];
  return all.filter((tile): tile is LinkTile => tile !== null);
});

/** A failed opening of a tile's address, said under the tiles. */
const linkError = ref<unknown>(null);

/** Opens a tile's address in the default browser: a user action (rule 7). */
async function openTile(url: string): Promise<void> {
  linkError.value = null;
  try {
    await useClient().openUrl(url);
  } catch (e) {
    linkError.value = e;
  }
}

const licensesOpen = ref(false);

/** A failed opening of the privacy policy, said under its line. */
const privacyError = ref<unknown>(null);

/** Opens the privacy policy in the default browser: a user action (rule 7). */
async function openPrivacy(): Promise<void> {
  privacyError.value = null;
  try {
    await useClient().openUrl(PRIVACY_URL);
  } catch (e) {
    privacyError.value = e;
  }
}

/** A failed check, said on the status row; the dialog says its own errors. */
const checkError = computed(() =>
  updates.error && !updates.open ? errorMessage(updates.error) : undefined,
);
</script>

<template>
  <SettingsSection id="about" :heading="t('settings.sections.about')">
    <template v-if="app.info">
      <!-- The board's wordmark only stands in for the logotype, at its size. -->
      <div class="hero" data-testid="app-info">
        <div class="hero-top">
          <div class="identity">
            <AppLogo class="brand" data-testid="app-logo" />
            <p class="tagline">{{ t('settings.about.tagline') }}</p>
          </div>
          <div class="version">
            <span class="number"
              ><span class="sr-only">{{ app.info.name }} </span
              ><bdi>{{ app.info.version }}</bdi></span
            >
            <span class="meta"
              >{{ t('settings.about.api', { version: apiShort(app.info.apiVersion) }) }} ·
              <span class="sr-only">{{ t('home.info.platform') }} </span
              ><bdi>{{ platformName(app.info.platform) }}</bdi></span
            >
            <span class="copy-details">
              <span class="status" role="status" data-testid="copy-details-status">
                <template v-if="detailsStatus === 'copied'">{{ t('common.copied') }}</template>
                <template v-else-if="detailsStatus === 'failed'">{{ t('copy.failed') }}</template>
              </span>
              <UiButton
                variant="secondary"
                data-testid="copy-details"
                @click="copyDetails(aboutDetails(app.info))"
              >
                {{ t('settings.about.copyDetails') }}
              </UiButton>
            </span>
          </div>
        </div>
        <p class="credits" data-testid="about-credits">
          <span v-if="app.info.author" data-testid="about-author">{{
            t('settings.about.madeBy', { author: app.info.author })
          }}</span>
          <span data-testid="about-copyright">{{
            t('settings.about.copyright', { year: String(app.info.copyrightYear ?? 2026) })
          }}</span>
        </p>
      </div>
      <nav class="tiles" :aria-label="t('settings.about.links')" data-testid="about-tiles">
        <a
          v-for="tile in tiles"
          :key="tile.id"
          class="tile"
          :href="tile.url"
          :data-testid="`about-tile-${tile.id}`"
          @click.prevent="openTile(tile.url)"
          @auxclick.prevent="openTile(tile.url)"
        >
          <UiIcon :name="tile.icon" :size="20" class="tile-icon" />
          <span class="tile-title">{{ tile.title }}</span>
          <span class="tile-line">{{ tile.line }}</span>
        </a>
        <button
          type="button"
          class="tile"
          aria-haspopup="dialog"
          data-testid="about-tile-licenses"
          @click="licensesOpen = true"
        >
          <UiIcon name="bookmark" :size="20" class="tile-icon" />
          <span class="tile-title">{{ t('settings.about.tiles.licenses') }}</span>
          <span class="tile-line">{{ t('settings.about.tiles.licensesLine') }}</span>
        </button>
      </nav>
      <p v-if="linkError" role="alert" class="link-error"><ErrorText :error="linkError" /></p>
      <LicensesDialog v-model:open="licensesOpen" />
      <!-- Hidden where Flatpak or a package manager installs the updates; the
           platform notes below say so (ADR 0012). -->
      <!-- The browser demo (E64.5) has nothing to update: one line instead. -->
      <section v-if="isDemo" class="updates" aria-labelledby="updates-title">
        <h3 id="updates-title" class="heading">{{ t('updates.title') }}</h3>
        <p class="demo-line" data-testid="demo-unavailable">{{ t('demo.unavailable') }}</p>
      </section>
      <section v-else-if="updates.support?.offered" class="updates" aria-labelledby="updates-title">
        <h3 id="updates-title" class="heading">{{ t('updates.title') }}</h3>
        <UiSettingGroup>
          <UiSettingRow
            live
            :title="stateTitle"
            :line="lastCheckText"
            :error="checkError"
            :error-code="checkError ? errorCode(updates.error) : null"
          >
            <UiButton
              :disabled="updates.status === 'checking' || updates.status === 'installing'"
              @click="updates.check()"
            >
              {{ t('updates.check') }}
            </UiButton>
            <UiButton
              v-if="updates.status === 'available' && updates.update && !updates.open"
              @click="updates.open = true"
            >
              {{ t('updates.showVersion', { version: updates.update.version }) }}
            </UiButton>
          </UiSettingRow>
          <UiSettingRow
            v-if="updates.overview?.waiting"
            :title="t('updates.waiting', { version: updates.overview.waiting })"
          >
            <UiButton @click="updates.openDialog()">{{ t('updates.installNow') }}</UiButton>
          </UiSettingRow>
        </UiSettingGroup>
        <!-- E55.10: one control over "Check automatically" and "Install updates when I
             quit"; fm-api maps each level to the two settings. -->
        <!-- Not a region of its own: the cards' radio group carries the name, and a second
             region named "…updates" would sit inside "Updates". -->
        <div v-if="s && levels.length" class="levels">
          <h3 id="update-level-heading" class="heading">{{ t('updates.level.legend') }}</h3>
          <UiChoiceCards
            name="update-level"
            :label="t('updates.level.legend')"
            :columns="1"
            :model-value="updates.overview?.level ?? null"
            :options="levels"
            @update:model-value="chooseLevel"
          />
        </div>
      </section>
      <section aria-labelledby="platform-notes-title">
        <h3 id="platform-notes-title" class="heading">
          {{ t('settings.about.platformNotes') }}
        </h3>
        <div class="panel notes-panel">
          <ul
            v-if="app.info.platformNotes?.length"
            class="notes"
            aria-labelledby="platform-notes-title"
          >
            <li v-for="note in app.info.platformNotes" :key="note">{{ note }}</li>
          </ul>
          <p v-else class="empty">{{ t('settings.about.noPlatformNotes') }}</p>
        </div>
      </section>
    </template>
    <section class="privacy-section" aria-labelledby="privacy-title" data-testid="privacy">
      <h3 id="privacy-title" class="heading">{{ t('settings.about.privacy.title') }}</h3>
      <p class="privacy">
        {{ t('settings.about.privacy.line') }}
        <a
          class="link"
          :href="PRIVACY_URL"
          @click.prevent="openPrivacy"
          @auxclick.prevent="openPrivacy"
          >{{ t('settings.about.privacy.link') }}</a
        >
      </p>
      <p v-if="privacyError" role="alert" class="privacy-error">
        <ErrorText :error="privacyError" />
      </p>
    </section>
  </SettingsSection>
</template>

<style scoped>
.demo-line {
  margin: 0;
  color: var(--fm-muted);
}
/* The quiet panel: the surface tone, no border. */
.hero,
.panel {
  border-radius: var(--fm-radius-lg);
  background-color: var(--fm-surface);
}
.hero {
  margin: var(--fm-space-4) 0 var(--fm-space-4);
  padding: var(--fm-space-6) var(--fm-space-5) var(--fm-space-4);
}
.hero-top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--fm-space-3) var(--fm-space-5);
}
/* Under a hairline in the same panel: the author at the start, the licence at the end. */
.credits {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--fm-space-1) var(--fm-space-4);
  margin: var(--fm-space-5) 0 0;
  padding-top: var(--fm-space-3);
  border-top: 1px solid var(--fm-border);
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
.copy-details {
  display: inline-flex;
  align-items: center;
  gap: var(--fm-space-2);
  margin-top: var(--fm-space-2);
}
.status {
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
}
.tiles {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--fm-space-3);
  margin: 0 0 var(--fm-space-5);
}
.tile {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: auto auto;
  column-gap: var(--fm-space-3);
  align-items: center;
  padding: var(--fm-space-3) var(--fm-space-4);
  border: 0;
  border-radius: var(--fm-radius-lg);
  background-color: var(--fm-surface);
  color: var(--fm-fg);
  font: inherit;
  text-align: start;
  text-decoration: none;
  cursor: pointer;
}
.tile:focus-visible {
  outline: 2px solid var(--fm-accent);
  outline-offset: 2px;
}
.tile-icon {
  grid-row: 1 / span 2;
  color: var(--fm-muted);
}
.tile-title {
  font-weight: 600;
  overflow-wrap: anywhere;
}
/* The line wraps: a long translation is never cut (the i18n layout sweep). */
.tile-line {
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
  overflow-wrap: anywhere;
}
.link-error {
  margin: 0 0 var(--fm-space-5);
  color: var(--fm-danger);
  font-size: var(--fm-text-sm);
}
.identity {
  min-width: 0;
}
.brand {
  block-size: 72px;
  max-inline-size: 100%;
  margin-block-end: var(--fm-space-3);
}
.tagline {
  margin: 0;
  color: var(--fm-muted);
}
.version {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  margin: 0;
}
.number {
  font-size: var(--fm-text-xl);
  font-weight: 600;
}
.meta {
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
.levels {
  margin: 0 0 var(--fm-space-5);
}
/* The small-caps heading of UiSettingGroup, over the groups of this section. */
.heading {
  margin: 0 0 var(--fm-space-2);
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.notes-panel {
  padding: var(--fm-space-3) var(--fm-space-4);
  color: var(--fm-muted);
}
.notes {
  margin: 0;
  padding-inline-start: 20px;
}
.notes li + li {
  margin-top: 6px;
}
.empty {
  margin: 0;
}
.privacy-section {
  margin-top: var(--fm-space-5);
}
.privacy {
  margin: 0 0 var(--fm-space-5);
  color: var(--fm-muted);
}
.privacy .link {
  color: var(--fm-fg);
  text-decoration: underline;
}
.privacy .link:focus-visible {
  outline: 2px solid var(--fm-accent);
  outline-offset: 2px;
}
.privacy-error {
  margin: 0 0 var(--fm-space-5);
  color: var(--fm-danger);
  font-size: var(--fm-text-sm);
}
</style>
