<script setup lang="ts">
// Settings › Appearance (board 15): the colour themes as `ThemeCard`s in one row, light or dark
// as three choice cards with small figures, the interface size (E58.8) as three choice cards,
// and the language as a setting row. Every choice saves and applies at once.
import { computed, onBeforeUnmount, ref } from 'vue';
import { useClient } from '../../api/client';
import type { InterfaceSize, Language, SettingsUpdate, Theme } from '../../api/types';
import {
  isTranslated,
  languageChoices,
  localeName,
  resolveLocale,
  t,
  TRANSLATIONS_URL,
} from '../../i18n';
import ErrorText from '../ErrorText.vue';
import { useSettingsStore } from '../../stores/settings';
import { useThemesStore } from '../../stores/themes';
import ThemeCard from '../ThemeCard.vue';
import UiChoiceCards, { type ChoiceCard } from '../ui/UiChoiceCards.vue';
import UiSelect from '../ui/UiSelect.vue';
import UiSettingGroup from '../ui/UiSettingGroup.vue';
import UiSettingRow from '../ui/UiSettingRow.vue';
import SettingsSection from './SettingsSection.vue';

const store = useSettingsStore();
const themes = useThemesStore();
const s = computed(() => store.settings);

/** Each change is saved at once. */
function choose(patch: SettingsUpdate): void {
  void store.update(patch);
}

/** The locale "System" resolves to on this computer, by its own name. */
const systemLocaleName = computed(() => {
  const preferred = navigator.languages?.length ? navigator.languages : [navigator.language];
  return localeName(resolveLocale('system', preferred));
});

const languageOptions = computed(() => [
  { value: 'system', label: t('language.system', { name: systemLocaleName.value }) },
  ...languageChoices().map((tag) => ({ value: tag, label: localeName(tag) })),
]);

/** A failed opening of the translations' folder, said under its line. */
const helpError = ref<unknown>(null);

/** Opens the catalogs' folder of the repository in the browser (E59.12): a user action. */
async function openTranslations(): Promise<void> {
  helpError.value = null;
  try {
    await useClient().openUrl(TRANSLATIONS_URL);
  } catch (e) {
    helpError.value = e;
  }
}
const schemes = computed<ChoiceCard<Theme>[]>(() =>
  (['system', 'light', 'dark'] as const).map((value) => ({
    value,
    title: t(`settings.appearance.themes.${value}`),
  })),
);

/**
 * The figures of the light and dark cards: the active theme's own paper in that mode (half
 * and half for "Same as the system"), so each shows what the choice gives in this theme.
 */
const paperStyle = computed(() => {
  const theme = themes.active;
  if (!theme) return {};
  return {
    '--light': theme.light.bg,
    '--light-border': theme.light.border,
    '--dark': theme.dark.bg,
    '--dark-border': theme.dark.border,
  };
});

/**
 * The size of the interface text at 100 per cent, read from the design token so the cards'
 * lines follow it; 13 px until the page has its styles.
 */
function baseTextPx(): number {
  const token = getComputedStyle(document.documentElement).getPropertyValue('--fm-text-md');
  const px = parseFloat(token);
  return Number.isFinite(px) && px > 0 ? px : 13;
}

/**
 * The interface sizes as fm-api sends them, with their factors. Each card's line names the per
 * cent and the text size it gives; the size is rounded down to a whole pixel, as board 15
 * writes it (19 px at 150 per cent).
 */
const sizes = computed<ChoiceCard<InterfaceSize>[]>(() => {
  const base = baseTextPx();
  return (s.value?.interfaceSizes ?? []).map((choice) => {
    const factor = choice.factor ?? 1;
    const px = Math.floor(base * factor);
    return {
      value: choice.size,
      title: t(`settings.appearance.sizes.${choice.size}`),
      line:
        factor === 1
          ? t('settings.appearance.sizeLineDefault', { px })
          : t('settings.appearance.sizeLine', { percent: Math.round(factor * 100), px }),
    };
  });
});

const sizeGroup = ref<HTMLElement | null>(null);

/** Stops waiting for the resize a size choice causes; also when the section closes first. */
let stopSettling: (() => void) | undefined;
onBeforeUnmount(() => stopSettling?.());

/**
 * Saves the size; the shell (or, in browser mode, the page) applies it at once. The whole
 * page then reflows at the new size, so the chosen card is kept in view and keeps the focus:
 * after the next frames and once more when the window reports its new size (the webview's
 * zoom changes the viewport).
 */
async function chooseSize(size: InterfaceSize): Promise<void> {
  const saved = await store.update({ interfaceSize: size });
  if (!saved) return;
  const settle = () => {
    const card = sizeGroup.value?.querySelector<HTMLElement>(
      `[role="radio"][data-value="${CSS.escape(size)}"]`,
    );
    if (!card) return;
    card.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (document.activeElement !== card) card.focus({ preventScroll: true });
  };
  requestAnimationFrame(() => requestAnimationFrame(settle));
  stopSettling?.();
  window.addEventListener('resize', settle, { once: true });
  const timer = window.setTimeout(() => stopSettling?.(), 1000);
  stopSettling = () => {
    window.clearTimeout(timer);
    window.removeEventListener('resize', settle);
    stopSettling = undefined;
  };
}

function chooseLanguage(value: string): void {
  choose({ language: value as Language });
}
</script>

<template>
  <SettingsSection
    id="appearance"
    :heading="t('settings.sections.appearance')"
    :lead="t('settings.lead.appearance')"
  >
    <template v-if="s">
      <fieldset class="group">
        <legend class="heading">{{ t('settings.appearance.colorTheme') }}</legend>
        <div class="theme-cards">
          <ThemeCard
            v-for="theme in themes.themes"
            :key="theme.id"
            :theme="theme"
            :scheme="themes.scheme"
            :checked="themes.active?.id === theme.id"
            @choose="themes.choose"
          />
        </div>
      </fieldset>
      <section class="group" aria-labelledby="scheme-heading">
        <h3 id="scheme-heading" class="heading">{{ t('settings.appearance.theme') }}</h3>
        <UiChoiceCards
          name="theme"
          :columns="3"
          :label="t('settings.appearance.theme')"
          :model-value="s.theme"
          :options="schemes"
          @update:model-value="choose({ theme: $event })"
        >
          <template #figure="{ option }">
            <span
              class="paper"
              :class="option.value"
              :style="paperStyle"
              data-testid="scheme-figure"
            />
          </template>
        </UiChoiceCards>
      </section>
      <section
        ref="sizeGroup"
        class="group"
        aria-labelledby="size-heading"
        aria-describedby="size-note"
        data-testid="interface-size"
      >
        <h3 id="size-heading" class="heading">{{ t('settings.appearance.interfaceSize') }}</h3>
        <p id="size-note" class="note">{{ t('settings.appearance.interfaceSizeNote') }}</p>
        <UiChoiceCards
          name="interface-size"
          :columns="3"
          :label="t('settings.appearance.interfaceSize')"
          :model-value="s.interfaceSize ?? 'default'"
          :options="sizes"
          @update:model-value="chooseSize"
        />
      </section>
      <UiSettingGroup :heading="t('language.label')">
        <UiSettingRow v-slot="{ control }" :title="t('language.label')" :line="t('language.hint')">
          <UiSelect
            v-bind="control"
            name="language"
            :model-value="s.language ?? 'system'"
            :options="languageOptions"
            @update:model-value="chooseLanguage"
          />
        </UiSettingRow>
      </UiSettingGroup>
      <!-- E59.12: one quiet line, in the language shown, for a reader who found a mistake. -->
      <p v-if="isTranslated()" class="translate-help" data-testid="translation-help">
        {{ t('language.mistake') }}
        <a
          class="link"
          :href="TRANSLATIONS_URL"
          @click.prevent="openTranslations"
          @auxclick.prevent="openTranslations"
          >{{ t('language.improve') }}</a
        >
      </p>
      <p v-if="helpError" role="alert" class="translate-error"><ErrorText :error="helpError" /></p>
    </template>
  </SettingsSection>
</template>

<style scoped>
.group {
  margin: 0 0 var(--fm-space-5);
  padding: 0;
  border: 0;
}
/* The small-caps heading of UiSettingGroup, over cards that are not setting rows. */
.heading {
  margin: 0 0 var(--fm-space-2);
  padding: 0;
  color: var(--fm-muted);
  font-size: var(--fm-text-xs);
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
/* The group's note between its heading and the cards (board 15). */
.note {
  max-width: 64ch;
  margin: 0 0 var(--fm-space-3);
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
/* The line under the Language setting: quiet, the link underlined in the text colour. */
.translate-help {
  margin: calc(-1 * var(--fm-space-3)) 0 var(--fm-space-5);
  padding: 0 var(--fm-space-4);
  color: var(--fm-muted);
  font-size: var(--fm-text-sm);
}
.translate-help .link {
  color: var(--fm-fg);
  text-decoration: underline;
}
.translate-help .link:focus-visible {
  outline: 2px solid var(--fm-accent);
  outline-offset: 2px;
}
.translate-error {
  margin: 0 0 var(--fm-space-5);
  padding: 0 var(--fm-space-4);
  color: var(--fm-danger);
  font-size: var(--fm-text-sm);
}
/* The themes in one row, however many there are. */
.theme-cards {
  display: grid;
  grid-auto-columns: minmax(0, 1fr);
  grid-auto-flow: column;
  gap: var(--fm-space-3);
}
/* Light or dark: a small sheet of the theme's paper in that mode. */
.paper {
  box-sizing: border-box;
  display: block;
  width: 36px;
  height: 20px;
  border-radius: var(--fm-radius-sm);
}
.paper.light {
  border: 1px solid var(--light-border, var(--fm-border-strong));
  background: var(--light, var(--fm-bg));
}
.paper.dark {
  border: 1px solid var(--dark-border, var(--fm-border-strong));
  background: var(--dark, var(--fm-fg));
}
.paper.system {
  border: 1px solid var(--fm-border-strong);
  background: linear-gradient(
    to right,
    var(--light, var(--fm-bg)) 0 50%,
    var(--dark, var(--fm-fg)) 50% 100%
  );
}
</style>
