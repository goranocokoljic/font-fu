// The UI's message catalogs (`src/locales/*.json`) and the one way to read them.
// Every user-visible string goes through `t`; numbers and dates through `Intl`.
// `src/locales/README.md` explains how to add a locale.
import { ref } from 'vue';
import type { ApiError, Language } from '../api/types';
import de from '../locales/de.json';
import en from '../locales/en.json';
import es from '../locales/es.json';
import fr from '../locales/fr.json';
import hr from '../locales/hr.json';
import it from '../locales/it.json';
import ptBr from '../locales/pt-br.json';
import ptPt from '../locales/pt-pt.json';
import srLatn from '../locales/sr-latn.json';

/** The forms of a counted message, chosen by `Intl.PluralRules`; `zero` wins for 0. */
export interface PluralForms {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}

/** A message catalog: nested groups of messages. */
export interface Catalog {
  [key: string]: string | PluralForms | Catalog;
}

type Keys<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string
    ? `${P}${K}`
    : T[K] extends { other: string }
      ? `${P}${K}`
      : Keys<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Every message in the English catalog, as a dotted path (`settings.title`). */
export type MessageKey = Keys<typeof en>;

/** The value a message's `{name}` placeholder takes; numbers are formatted. */
export type MessageParams = Record<string, string | number>;

/** The catalogs that ship, by locale tag. English is complete by definition. */
export const CATALOGS: Readonly<Record<string, Catalog>> = {
  en,
  de,
  es,
  fr,
  hr,
  it,
  'pt-br': ptBr,
  'pt-pt': ptPt,
  'sr-latn': srLatn,
};

/** The locale every missing message falls back to. */
export const FALLBACK_LOCALE = 'en';

/** The locales that ship, in catalog order. */
export const LOCALES: readonly string[] = Object.keys(CATALOGS);

/** A locale's own name for itself (`Deutsch`), from its catalog's `meta.name`; the tag without one. */
export function localeName(tag: string): string {
  const name = (CATALOGS[tag]?.meta as Catalog | undefined)?.name;
  return typeof name === 'string' ? name : tag;
}

/**
 * The locales the Language setting offers, in its order (E59.12): English first, then the
 * others by their own names from A to Z (`Deutsch`, `Español`, `Français` …), compared as
 * words, accents aside. A catalog added later takes its place by itself.
 */
export function languageChoices(): string[] {
  const collator = new Intl.Collator('und', { sensitivity: 'base' });
  const others = LOCALES.filter((tag) => tag !== FALLBACK_LOCALE).sort((a, b) =>
    collator.compare(localeName(a), localeName(b)),
  );
  return [FALLBACK_LOCALE, ...others];
}

/**
 * The catalogs' folder of the repository, which the line under the Language setting opens
 * in the browser (E59.12) for a reader who found a mistake. Only a click opens it.
 */
export const TRANSLATIONS_URL =
  'https://github.com/goranocokoljic/font-manager/tree/main/apps/desktop/src/locales';

/**
 * The pseudo-locale for checking the right-to-left layout (the CLDR "bidi"
 * pseudo-locale): English messages in mirrored chrome. No catalog and no
 * Language setting: only an OS (or browser) that prefers it shows it.
 */
export const PSEUDO_RTL = 'ar-XB';

/** Languages written right to left (their primary subtag). */
const RTL_LANGUAGES = new Set([
  'ar',
  'arc',
  'ckb',
  'dv',
  'fa',
  'he',
  'iw',
  'ks',
  'ps',
  'sd',
  'ug',
  'ur',
  'yi',
]);

/** Scripts written right to left (a tag's script subtag wins over its language). */
const RTL_SCRIPTS = new Set(['adlm', 'arab', 'hebr', 'nkoo', 'rohg', 'syrc', 'thaa']);

/** The direction a locale's UI runs in: `rtl` for Arabic, Hebrew, Persian, Urdu … */
export function textDirection(tag: string): 'ltr' | 'rtl' {
  const parts = tag.toLowerCase().split(/[-_]/);
  const script = parts.find((p, i) => i > 0 && /^[a-z]{4}$/.test(p));
  if (script) return RTL_SCRIPTS.has(script) ? 'rtl' : 'ltr';
  return RTL_LANGUAGES.has(parts[0] ?? '') ? 'rtl' : 'ltr';
}

const current = ref<string>(FALLBACK_LOCALE);

/** The locale the UI shows now. */
export function locale(): string {
  return current.value;
}

/** Shows the UI in `tag` (a key of `CATALOGS` or `PSEUDO_RTL`); an unknown tag shows English. */
export function setLocale(tag: string): void {
  current.value = tag in CATALOGS || tag === PSEUDO_RTL ? tag : FALLBACK_LOCALE;
}

/**
 * Whether the UI shows a translation now: a catalog other than English. The line that asks
 * for help with a translation (E59.12) shows only then; the pseudo-locale is English text.
 */
export function isTranslated(): boolean {
  return current.value !== FALLBACK_LOCALE && current.value in CATALOGS;
}

/** The direction the UI runs in now; the root element's `dir` follows it. */
export function direction(): 'ltr' | 'rtl' {
  return textDirection(current.value);
}

/**
 * `key` read in the inline direction: in right-to-left chrome ArrowLeft goes
 * forward, so it reads as ArrowRight (and the other way round). Code that moves
 * "next" on ArrowRight then follows what the user sees. Other keys pass through.
 */
export function inlineKey(key: string): string {
  if (direction() !== 'rtl') return key;
  if (key === 'ArrowLeft') return 'ArrowRight';
  if (key === 'ArrowRight') return 'ArrowLeft';
  return key;
}

/**
 * The catalog an OS language tag finds among `catalogs`: the tag itself (`de`,
 * `sr-latn`, case and `_` aside), its language and script (`sr-Latn-RS` finds
 * `sr-latn`), its language and region, its language, then another catalog of the
 * same language: Serbian without a Cyrillic catalog reads Latin; Portuguese reads
 * `pt-br` with no region or Brazil's, `pt-pt` with any other, each the other's
 * stand-in. `undefined` when nothing matches. The shell's `shell_text::resolve`
 * runs the same rule; `fixtures/locale-match/cases.json` holds both to it.
 */
export function matchLocale(tag: string, catalogs: readonly string[]): string | undefined {
  const lower = tag.trim().toLowerCase().replace(/_/g, '-');
  const [language, ...rest] = lower.split('-').filter((p) => p !== '');
  if (!language) return undefined;
  const script = rest.find((p) => /^[a-z]{4}$/.test(p));
  const region = rest.find((p) => /^([a-z]{2}|\d{3})$/.test(p));
  const candidates = [lower];
  if (script) candidates.push(`${language}-${script}`);
  if (region) candidates.push(`${language}-${region}`);
  candidates.push(language);
  if (language === 'sr')
    candidates.push(...(script === 'latn' ? ['sr-latn', 'sr-cyrl'] : ['sr-cyrl', 'sr-latn']));
  if (language === 'pt')
    candidates.push(...(region && region !== 'br' ? ['pt-pt', 'pt-br'] : ['pt-br', 'pt-pt']));
  return candidates.find((c) => catalogs.includes(c));
}

/**
 * The locale for the Language setting: an explicit choice when a catalog has it
 * (a language whose catalog is not there yet reads as English); for "system" (or
 * nothing), the first of the OS's preferred languages that finds a catalog
 * (`matchLocale`: `de-AT` finds `de`, `sr-Latn-RS` finds `sr-latn`), else English.
 */
export function resolveLocale(
  language: Language | null | undefined,
  preferred: readonly string[],
): string {
  if (language && language !== 'system') {
    return language in CATALOGS ? language : FALLBACK_LOCALE;
  }
  for (const tag of preferred) {
    if (tag.toLowerCase() === PSEUDO_RTL.toLowerCase()) return PSEUDO_RTL;
    const found = matchLocale(tag, LOCALES);
    if (found) return found;
  }
  return FALLBACK_LOCALE;
}

function isPlural(value: unknown): value is PluralForms {
  return (
    typeof value === 'object' && value !== null && typeof (value as PluralForms).other === 'string'
  );
}

function lookup(catalog: Catalog | undefined, key: string): string | PluralForms | undefined {
  let node: string | PluralForms | Catalog | undefined = catalog;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null || isPlural(node)) return undefined;
    node = (node as Catalog)[part];
  }
  return typeof node === 'string' || isPlural(node) ? node : undefined;
}

/** Formats a number for the UI's locale. */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(current.value, options).format(value);
}

/** Formats a date (or epoch milliseconds) for the UI's locale. */
export function formatDate(
  value: Date | number,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' },
): string {
  return new Intl.DateTimeFormat(current.value, options).format(value);
}

/** The units `formatRelativeTime` steps through, with their length in seconds. */
const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 86_400],
  ['month', 30 * 86_400],
  ['week', 7 * 86_400],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
];

/**
 * How long ago (or from now) `value` is, for the UI's locale, in the largest whole unit
 * (`2 hr. ago`, `yesterday`); under a minute is `now`.
 */
export function formatRelativeTime(value: Date | number, now: number = Date.now()): string {
  const seconds = Math.round(((value instanceof Date ? value.getTime() : value) - now) / 1000);
  const format = new Intl.RelativeTimeFormat(current.value, { numeric: 'auto', style: 'short' });
  for (const [unit, length] of RELATIVE_UNITS)
    if (Math.abs(seconds) >= length) return format.format(Math.trunc(seconds / length), unit);
  return format.format(0, 'second');
}

/** One `Intl.PluralRules` per locale: building one costs more than every card label of a frame. */
const pluralRules = new Map<string, Intl.PluralRules>();

function pluralRulesOf(tag: string): Intl.PluralRules {
  let rules = pluralRules.get(tag);
  if (!rules) pluralRules.set(tag, (rules = new Intl.PluralRules(tag)));
  return rules;
}

/** One plain `Intl.NumberFormat` per locale, for the counts in messages. */
const numberFormats = new Map<string, Intl.NumberFormat>();

function numberFormatOf(tag: string): Intl.NumberFormat {
  let format = numberFormats.get(tag);
  if (!format) numberFormats.set(tag, (format = new Intl.NumberFormat(tag)));
  return format;
}

function pick(forms: PluralForms, count: number, tag: string): string {
  if (count === 0 && forms.zero !== undefined) return forms.zero;
  const category = pluralRulesOf(tag).select(count) as keyof PluralForms;
  return forms[category] ?? forms.other;
}

/**
 * The message `key` in the UI's locale (English when the locale lacks it; the key
 * itself when no catalog has it), with `{name}` placeholders filled from `params`.
 * A counted message picks its plural form from `params.count`. Reading `t` in a
 * template or a computed makes it follow `setLocale`.
 */
export function t(key: MessageKey, params?: MessageParams): string {
  const tag = current.value;
  let used = tag;
  let message = lookup(CATALOGS[tag], key);
  if (message === undefined) {
    used = FALLBACK_LOCALE;
    message = lookup(CATALOGS[FALLBACK_LOCALE], key);
  }
  if (message === undefined) return key;
  const text = isPlural(message) ? pick(message, Number(params?.count ?? 0), used) : message;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name];
    if (value === undefined) return whole;
    return typeof value === 'number' ? numberFormatOf(used).format(value) : value;
  });
}

/** One piece of an error message: catalog text, or a value of the error (a path, a name, a number). */
export interface ErrorPart {
  text: string;
  /** A value of the error, shown as it is: in `<bdi>` where the message is markup. */
  value: boolean;
}

/** What `errorParts` gives: the message in pieces, the core's own sentence when it adds something, and the code. */
export interface ErrorView {
  parts: ErrorPart[];
  /**
   * The core's English sentence, for an error the catalog cannot say by its code
   * (none of its own, or one a newer core made): shown under the general line of its
   * kind, so nothing is lost. `null` when the message already says it all.
   */
  detail: string | null;
  /** The error's own code (`folder.notFound`), never translated; `null` without one. */
  code: string | null;
}

/** A value that reads as a number (`10240`, `2.5`). */
const NUMBER = /^-?\d+(\.\d+)?$/;
/**
 * The values of the error codes that are amounts (`settings.cacheSizeOutOfRange`'s
 * `{max}`, `font.ambiguous`'s `{count}`): only these are formatted for the language.
 * Every other value is shown as it is, digits too: a code point (`0416`), a face or
 * source number, a version, a name the user typed (`2024`).
 */
const AMOUNTS = new Set(['min', 'max', 'count', 'value']);

function errorValue(name: string, value: string, tag: string): string {
  if (!AMOUNTS.has(name) || !NUMBER.test(value)) return value;
  return numberFormatOf(tag).format(Number(value));
}

/** The catalog message `key` of `catalog` filled from `params`, in pieces; `undefined` when it lacks it or a value. */
function fillParts(
  message: string,
  params: Readonly<Record<string, string>>,
  tag: string,
): ErrorPart[] | undefined {
  const parts: ErrorPart[] = [];
  let at = 0;
  for (const m of message.matchAll(/\{(\w+)\}/g)) {
    const name = m[1]!;
    if (!Object.prototype.hasOwnProperty.call(params, name)) return undefined;
    if (m.index > at) parts.push({ text: message.slice(at, m.index), value: false });
    parts.push({ text: errorValue(name, params[name]!, tag), value: true });
    at = m.index + m[0].length;
  }
  if (at < message.length) parts.push({ text: message.slice(at), value: false });
  return parts;
}

/**
 * A failed request, ready to show (E59.4): the catalog's message for the error's own
 * code (`errors.folder.notFound`) with its values filled in, in the UI's locale (English
 * when the locale lacks it). An error without a code, or with one no catalog knows (a
 * newer core), shows the general line of its kind (`errors.notFound`) and the core's own
 * sentence as `detail`; in English the core's sentence is the message. Anything that is
 * not an `ApiError` shows the general line of `internal`.
 */
export function errorParts(error: unknown): ErrorView {
  const e = error as Partial<ApiError> | null | undefined;
  const sentence = typeof e?.message === 'string' ? e.message : '';
  const code = typeof e?.key === 'string' && e.key !== '' ? e.key : null;
  const params = e?.params && typeof e.params === 'object' ? e.params : {};
  const tag = current.value;
  if (code) {
    for (const used of tag === FALLBACK_LOCALE ? [tag] : [tag, FALLBACK_LOCALE]) {
      const message = lookup(CATALOGS[used], `errors.${code}`);
      if (typeof message !== 'string') continue;
      const parts = fillParts(message, params, tag);
      if (parts) return { parts, detail: null, code };
    }
  }
  const kind = typeof e?.code === 'string' ? e.code : 'internal';
  // English: the core's sentence is already in the language of the window.
  if (tag === FALLBACK_LOCALE && sentence) {
    return { parts: [{ text: sentence, value: false }], detail: null, code };
  }
  let general =
    lookup(CATALOGS[tag], `errors.${kind}`) ?? lookup(CATALOGS[FALLBACK_LOCALE], `errors.${kind}`);
  if (typeof general !== 'string') general = t('errors.internal');
  return {
    parts: [{ text: general, value: false }],
    detail: sentence && sentence !== general ? sentence : null,
    code,
  };
}

/** The text of `errorParts`: the message, then the core's sentence when it adds one. No code. */
export function errorMessage(error: unknown): string {
  const view = errorParts(error);
  const text = view.parts.map((p) => p.text).join('');
  return view.detail ? `${text} ${view.detail}` : text;
}

/** The error's own code (`folder.notFound`), never translated; `null` without one. */
export function errorCode(error: unknown): string | null {
  return errorParts(error).code;
}
