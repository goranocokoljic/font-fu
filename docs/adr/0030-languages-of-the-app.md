# 0030 — Languages of the app: the catalogs, their tags, one plural table, and what "System" finds

Status: Accepted (2026-11-29, E59.1)

## Context

Font Fu shipped English and German (E19). A new language was registered in three places:
`CATALOGS` in `src/i18n/index.ts`, a hand-written list of `include_str!` in
`src-tauri/src/shell_text.rs`, and a value of `fm_api::settings::Language`. Two of the
three are native, so each language cost a full three-system CI run. The shell's `count`
knew two plural forms (`one` for 1, else `other`), the rule of English and German only:
Serbian and Croatian have three (`1 font`, `2 fonta`, `5 fontova`, `21 font`), so the tray
would have said `2 fontova`. And "System" matched only a tag's language (`de-AT` → `de`),
which cannot tell Serbian in Latin from Serbian in Cyrillic, or Portuguese of Brazil from
Portuguese of Portugal.

E59 adds seven languages. This record prepares the native side once for all of them.

## Decision

Decided by Goran, 29 Nov 2026 (the epic E59); the fall-backs of "System" are drafted here
and confirmed in E59.13.

1. **The catalogs and their tags.** A catalog is `apps/desktop/src/locales/<tag>.json`;
   `<tag>` is a lower-case BCP 47 tag: `en`, `de`, `es`, `fr`, `it`, `pt-br`, `pt-pt`,
   `sr-latn`, `hr`. Serbian is Latin only (ekavian); Portuguese has two catalogs.
2. **The shell embeds every catalog.** `src-tauri/build.rs` writes
   `$OUT_DIR/catalogs.rs` with every `<tag>.json` of the folder; `shell_text` reads that
   list. A catalog added later needs no change in Rust. A test proves the embedded list is
   the folder's list, and the shell's label tests run over whatever is embedded.
3. **`Language` gains the seven values at once** (rule 6 of `CLAUDE.md`; E59 is in
   `contract_epics`): `Es`, `Fr`, `Hr`, `It`, `PtBr` (wire name `pt-br`), `PtPt`
   (`pt-pt`) and `SrLatn` (`sr-latn`). Nothing is removed or renamed; `pnpm gen:types`
   only adds values. A value whose catalog is not there yet is not offered in Settings
   (the list is the catalogs) and reads as English, in the window (`resolveLocale`) and in
   the shell (`initial_locale`), as an unknown one did.
4. **One plural table, in fm-app, with no new crate.** `PLURAL_RULES` in `shell_text.rs`
   gives each language one of four rules, written for whole numbers from CLDR:
   - `one` for 1, else `other` — en, de;
   - `one` for 1, `many` for a whole million, else `other` — es, it, pt-pt;
   - `one` for 0 and 1, `many` for a whole million, else `other` — fr, pt-br;
   - `one` for 1, 21, 31 … (not 11), `few` for 2–4, 22–24 … (not 12–14), else `other` —
     sr, hr.

   A language the table does not have counts like English. `count` takes `zero` for 0
   when the catalog has it, else the form the rule names, else `other`; then the same in
   English; then the key. The window keeps `Intl.PluralRules`.
5. **One fixture, checked from both sides.** `fixtures/plural-rules/cases.json` holds
   `[tag, number, form]` for every catalog tag and every number from 0 to 200, 1,000 and
   1,000,000. `src/i18n/plurals.test.ts` proves it against `Intl.PluralRules`;
   `shell_text.rs` proves `count` against it. So the menu and the window cannot disagree.
   Where a reading of the rules differs from `Intl.PluralRules` (Portuguese of Brazil
   counts 0 as `one`), the fixture follows `Intl.PluralRules`.
6. **A catalog gives exactly the forms of its language.** The catalog test asks every
   counted message for the forms `Intl.PluralRules` names for the catalog's language
   (`zero` may be added) and reports a missing or needless form by key.
7. **What "System" finds.** `matchLocale` (window) and `shell_text::resolve_in` (shell)
   run one rule; `fixtures/locale-match/cases.json` holds both to it. For an OS tag, case
   and `_` aside, the first catalog of:
   1. the tag itself;
   2. its language and script (`sr-Latn-RS` → `sr-latn`);
   3. its language and region (`pt-BR` → `pt-br`);
   4. its language (`de-AT` → `de`);
   5. another catalog of the same language: Serbian in Cyrillic or with no script reads
      `sr-latn` while no Cyrillic catalog exists; Portuguese with no region or Brazil's
      reads `pt-br`, any other region `pt-pt`, and each stands in for the other while one
      catalog is missing.

   Nothing found → the next preferred language, then English. `set_shell_locale` takes
   any tag the rule resolves and refuses the others, as before.

## Consequences

- A new language is a frontend change: its catalog (and the import in `CATALOGS`). The
  `Language` value is already there for the seven of E59; a language after them adds one
  value under rule 6.
- A language with a plural rule the table does not have adds a row (and maybe a rule) to
  `PLURAL_RULES` and its tag to the fixture; the fixture tests fail until both sides agree.
- A Serbian Cyrillic catalog, when it comes, is found by `sr`, `sr-Cyrl` and `sr-RS` with
  no change to the rule.
