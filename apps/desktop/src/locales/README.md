# Translations of Font Fu

Every word the app shows comes from one file per language in this folder:
`en.json` is the English source, and every other `<tag>.json` translates it
(`de.json` German, `fr.json` French, `pt-br.json` Portuguese of Brazil,
`pt-pt.json` Portuguese of Portugal, `sr-latn.json` Serbian in Latin script …).
In the app, a translated language shows a line under Settings → Appearance →
Language: "Found a mistake in this translation? Help improve it." Its link
opens this folder.

## Correct a sentence

You found a wrong or clumsy sentence and want to fix it. You do not need to
build the app.

1. Open the file of your language here (for example `fr.json`) and find the
   sentence: search the file for a few of its words.
2. Change only the text between the quotes on the right of the colon.
   Do not change:
   - the **key** on the left (`"openSettings":`): the app finds the sentence by it;
   - a **`{placeholder}`** such as `{count}`, `{name}` or `{path}`: the app puts
     a number or a name there. Keep each one, spelled the same; you may move it
     inside the sentence;
   - the **forms of a counted message**, such as
     `{ "one": "{count} police", "other": "{count} polices" }`: correct the text
     of each form, keep the form names.
3. Use the words of [the glossary](../../../../dev-docs/i18n/glossary.md): it
   says how each language calls a font, a style, a family, a collection …,
   the tone and the button form, and what is never translated (Font Fu,
   OpenType, file names).
4. Send the correction:
   - on GitHub, open the file, click the pencil ("Edit this file"), make the
     change and choose "Propose changes". GitHub makes the pull request for you;
   - or open an issue that quotes the sentence as it is and as it should be.

A check runs on every pull request: `src/i18n/catalog.test.ts` reports a
missing or changed key, a lost `{placeholder}`, or a plural form your language
does not use. When it fails, its message names the key.

## Add a language

A language whose value is already in `Language` (`crates/fm-api/src/settings.rs`:
English, German, Spanish, French, Croatian, Italian, Portuguese of Brazil and of
Portugal, Serbian in Latin script, ADR 0030) needs one file and one line:

1. Copy `en.json` to `<tag>.json`, where `<tag>` is the lower-case BCP 47 tag
   of the `Language` value (`hr`, `pt-pt`). Set `meta.name` to the language's
   own name (`Hrvatski`): the Language setting lists it by that name, after
   English, from A to Z.
2. Translate every value, as in "Correct a sentence" above. A counted message
   gives exactly the forms of your language's plural rule
   (`Intl.PluralRules`: `one`, `two`, `few`, `many`, `other`); `zero` may be
   added and, when present, is used for 0.
3. Add one line to `CATALOGS` in `src/i18n/index.ts` (import the file).
4. Add your language's row to `src/i18n/formats.test.ts`: one number with
   thousands, one date and "two hours ago", as your language writes them.
   The test fails for a catalog without a row.
5. Run `pnpm test`. The catalog test must report nothing.

That is all. Being registered is enough for the rest: the native Help menu and
the tray embed every `<tag>.json` of this folder by themselves
(`src-tauri/build.rs`); `e2e/i18n.spec.ts` checks, for every file here, that
choosing the language relabels the main window, Settings and the command
palette without English left over, that "System" follows a browser in that
language, and that the first-run setup starts in it; `e2e/i18n-layout.spec.ts`
opens every view in the language at 100 and 150 per cent and fails on a page
wider than the window, a cut-off button or tab label, or a toolbar control out
of reach. When a longer word does not fit, the layout makes room for it; the
translation is not shortened until it is wrong.

### A language that is not in `Language` yet

Only then is a native change needed (rule 6 of `CLAUDE.md`: a human decides):

- add a value to `Language` in `crates/fm-api/src/settings.rs` whose wire name
  is the tag (`#[serde(rename = "pt-br")]` for a tag with a region), then
  `pnpm gen:types`;
- a language whose plural rule is not in `PLURAL_RULES` of
  `src-tauri/src/shell_text.rs` adds it there;
- add its tag to the plural fixture `fixtures/plural-rules/cases.json`
  (`[tag, number, form]` for 0–200, 1,000 and 1,000,000, as
  `Intl.PluralRules` says them). `src/i18n/plurals.test.ts` and the shell's
  tests both read it, so the window and the menu count alike.

## Add or change a string

Add it to `en.json` and to every other catalog in the same change; the
catalog test fails otherwise. In a `.vue` template write `{{ t('group.key') }}`
— `src/i18n/templates.test.ts` fails on literal text and on literal
`aria-label`, `title` or `placeholder` values. Format numbers and dates
with `formatNumber` and `formatDate`, never by hand.

## Errors

Every error a user can meet has its own code (`folder.notFound`, E59.2) and
its values (`path`). The `errors` group says each code in full:
`errors.folder.notFound` is `"The folder {path} was not found."` in English,
the core's own sentence (`ERROR_KEYS` in `src/api/types.ts`, generated from
`crates/fm-api/src/error_key.rs`), and the same in every other language with
the same placeholders. A code the core adds needs its message in `en.json`
and every catalog; `src/i18n/catalog.test.ts` fails on one missing, extra, or
whose English drifts from the core's sentence. The nine general lines
(`errors.notFound` …) stay for an error without a code of its own.

Show an error with `<ErrorText :error="e" />` (message, values in `<bdi>`,
the code after it), a toast with `toast.showError(e)`, or, where a sentence of
its own says the message, `errorMessage(e)` and `<ErrorCode :error="e" />`
beside it. The code is never translated (DESIGN.md, "Errors").

## Right-to-left languages

A catalog for a language written right to left (Arabic, Hebrew, Persian, Urdu …)
mirrors the chrome by itself: `textDirection` in `src/i18n/index.ts` knows the
language, and the app sets `dir="rtl"` on the root. For that to work:

- Write CSS with logical properties (`margin-inline-start`, `inset-inline-end`,
  `text-align: start`), never `left`/`right`. `src/styles/logical.test.ts`
  fails on a physical one; its allow-list names the few that must not mirror.
- An icon that points along the line (`▸`) gets the class `fm-directional`.
- Read Left/Right arrow keys through `inlineKey()`, so "next" follows the screen.
- Text the user chose (samples, notes) gets `dir="auto"`; names and paths go
  in `<bdi>`. Both keep their own direction in either chrome.

To see the mirrored layout before a catalog exists, set the OS (or browser)
language to the pseudo-locale `ar-XB`: English text in right-to-left chrome.
In browser mode: `pnpm test:e2e e2e/rtl.spec.ts`, or screenshots with
`FM_SCREENS_LOCALE=ar-XB`.
