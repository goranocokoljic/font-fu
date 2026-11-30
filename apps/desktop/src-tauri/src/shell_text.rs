//! The native shell's labels (the Help menu, Settings…, the help window's title, the tray)
//! in the language the UI shows (E19.2). They come from the UI's own message
//! catalogs (`src/locales/<tag>.json`, the `shell` group), so a new locale needs
//! no Rust change for its words; the UI tells the shell its locale through the
//! `set_shell_locale` command at start and whenever the Language setting changes.

use std::collections::HashMap;
use std::sync::{Mutex, OnceLock, PoisonError};

use fm_api::settings::Language;
use fm_api::{ApiError, ApiResult, ErrorKey};
use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime};

/// The catalogs the app ships, by locale tag: every `<tag>.json` of
/// `src/locales`, embedded by `build.rs` (E59.1, ADR 0030), so a new catalog
/// needs no change here.
const SOURCES: &[(&str, &str)] = include!(concat!(env!("OUT_DIR"), "/catalogs.rs"));

/// The locale every missing label falls back to.
pub const FALLBACK_LOCALE: &str = "en";

fn catalogs() -> &'static HashMap<&'static str, Value> {
    static CATALOGS: OnceLock<HashMap<&'static str, Value>> = OnceLock::new();
    CATALOGS.get_or_init(|| {
        SOURCES
            .iter()
            .filter_map(|(tag, json)| match serde_json::from_str(json) {
                Ok(value) => Some((*tag, value)),
                Err(e) => {
                    tracing::warn!(error = %e, locale = tag, "a message catalog is not valid JSON");
                    None
                }
            })
            .collect()
    })
}

/// Whether the app ships a catalog for `tag`.
pub fn is_known(tag: &str) -> bool {
    catalogs().contains_key(tag)
}

fn lookup(tag: &str, key: &str) -> Option<&'static Value> {
    catalogs()
        .get(tag)?
        .pointer(&format!("/{}", key.replace('.', "/")))
}

/// The label `key` (`shell.tray.open`) in `tag`, else in English, else the key.
pub fn text(tag: &str, key: &str) -> String {
    [tag, FALLBACK_LOCALE]
        .iter()
        .find_map(|t| lookup(t, key)?.as_str())
        .map_or_else(|| key.to_owned(), str::to_owned)
}

/// A plural rule: which form of a counted message a whole number takes. The
/// CLDR rules (what `Intl.PluralRules` uses in the window) for the languages
/// the app ships, written for whole numbers (E59.1, ADR 0030).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PluralRule {
    /// `one` for 1, else `other` (en, de).
    One,
    /// `one` for 1, `many` for a whole million, else `other` (es, it, pt-pt).
    OneMany,
    /// `one` for 0 and 1, `many` for a whole million, else `other` (fr, pt-br).
    ZeroOneMany,
    /// `one` for 1, 21, 31 … (not 11), `few` for 2–4, 22–24 … (not 12–14),
    /// else `other` (sr, hr).
    OneFew,
}

/// The rule of each language, by catalog tag or primary language; a language
/// not listed counts like English.
const PLURAL_RULES: &[(&str, PluralRule)] = &[
    ("en", PluralRule::One),
    ("de", PluralRule::One),
    ("es", PluralRule::OneMany),
    ("it", PluralRule::OneMany),
    ("pt-pt", PluralRule::OneMany),
    ("pt", PluralRule::ZeroOneMany),
    ("fr", PluralRule::ZeroOneMany),
    ("sr", PluralRule::OneFew),
    ("hr", PluralRule::OneFew),
];

fn plural_rule(tag: &str) -> PluralRule {
    let primary = tag.split('-').next().unwrap_or(tag);
    [tag, primary]
        .iter()
        .find_map(|t| PLURAL_RULES.iter().find(|(name, _)| name == t))
        .map_or(PluralRule::One, |(_, rule)| *rule)
}

/// The plural form (`one`, `few`, `many`, `other`) `n` takes in `tag`.
fn plural_form(tag: &str, n: usize) -> &'static str {
    let million = n != 0 && n.is_multiple_of(1_000_000);
    match plural_rule(tag) {
        PluralRule::One | PluralRule::OneMany if n == 1 => "one",
        PluralRule::ZeroOneMany if n <= 1 => "one",
        PluralRule::OneMany | PluralRule::ZeroOneMany if million => "many",
        PluralRule::OneFew if n % 10 == 1 && n % 100 != 11 => "one",
        PluralRule::OneFew if (2..=4).contains(&(n % 10)) && !(12..=14).contains(&(n % 100)) => {
            "few"
        }
        _ => "other",
    }
}

/// The counted label `key` for `n`, `{count}` filled in: the `zero` form for 0
/// when the catalog has one, else the form the language's plural rule names
/// (`PLURAL_RULES`), else `other`; then the same in English, then the key.
/// `fixtures/plural-rules/cases.json` holds the window's `Intl.PluralRules` to it.
pub fn count(tag: &str, key: &str, n: usize) -> String {
    count_in(lookup, tag, key, n)
}

/// [`count`] over the catalogs `find` reads.
fn count_in<'a>(
    find: impl Fn(&str, &str) -> Option<&'a Value>,
    tag: &str,
    key: &str,
    n: usize,
) -> String {
    for t in [tag, FALLBACK_LOCALE] {
        let Some(forms) = find(t, key).and_then(Value::as_object) else {
            continue;
        };
        let form = (n == 0)
            .then(|| forms.get("zero"))
            .flatten()
            .or_else(|| forms.get(plural_form(t, n)))
            .or_else(|| forms.get("other"));
        if let Some(form) = form.and_then(Value::as_str) {
            return form.replace("{count}", &n.to_string());
        }
    }
    key.to_owned()
}

/// The catalog an OS language tag finds among the ones `has` knows: the tag
/// itself (`de`, `sr-latn`, case and `_` aside), its language and script
/// (`sr-Latn-RS` → `sr-latn`), its language and region, its language, then
/// another catalog of the same language: Serbian without a Cyrillic catalog
/// reads Latin; Portuguese reads `pt-br` with no region or Brazil's, `pt-pt`
/// with any other, each the other's stand-in. `None` when nothing matches.
/// The window's `matchLocale` runs the same rule;
/// `fixtures/locale-match/cases.json` holds both to it.
pub fn resolve_in(tag: &str, has: impl Fn(&str) -> bool) -> Option<String> {
    let lower = tag.trim().to_ascii_lowercase().replace('_', "-");
    let mut parts = lower.split('-').filter(|p| !p.is_empty());
    let language = parts.next()?;
    let rest: Vec<&str> = parts.collect();
    let script = rest
        .iter()
        .find(|p| p.len() == 4 && p.bytes().all(|b| b.is_ascii_alphabetic()));
    let region = rest.iter().find(|p| {
        (p.len() == 2 && p.bytes().all(|b| b.is_ascii_alphabetic()))
            || (p.len() == 3 && p.bytes().all(|b| b.is_ascii_digit()))
    });
    let mut candidates = vec![lower.clone()];
    candidates.extend(script.map(|s| format!("{language}-{s}")));
    candidates.extend(region.map(|r| format!("{language}-{r}")));
    candidates.push(language.to_owned());
    match language {
        "sr" if script.is_some_and(|s| *s == "latn") => {
            candidates.extend(["sr-latn".to_owned(), "sr-cyrl".to_owned()]);
        }
        "sr" => candidates.extend(["sr-cyrl".to_owned(), "sr-latn".to_owned()]),
        "pt" if region.is_some_and(|r| *r != "br") => {
            candidates.extend(["pt-pt".to_owned(), "pt-br".to_owned()]);
        }
        "pt" => candidates.extend(["pt-br".to_owned(), "pt-pt".to_owned()]),
        _ => {}
    }
    candidates.into_iter().find(|c| has(c))
}

/// The shipped catalog an OS language tag finds ([`resolve_in`]).
pub fn resolve(tag: &str) -> Option<String> {
    resolve_in(tag, is_known)
}

/// The locale the shell starts in: the chosen language, or English for
/// "System" until the UI, which reads the OS's languages, says otherwise.
pub fn initial_locale(language: Language) -> String {
    serde_json::to_value(language)
        .ok()
        .and_then(|v| v.as_str().map(str::to_owned))
        .filter(|tag| is_known(tag))
        .unwrap_or_else(|| FALLBACK_LOCALE.to_owned())
}

/// The locale the shell's labels are in; managed state.
#[derive(Debug)]
pub struct ShellLocale(Mutex<String>);

impl ShellLocale {
    /// Labels in `tag`.
    pub fn new(tag: impl Into<String>) -> Self {
        Self(Mutex::new(tag.into()))
    }

    /// The locale now.
    pub fn get(&self) -> String {
        self.0
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone()
    }

    fn set(&self, tag: &str) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = tag.to_owned();
    }
}

/// The locale of `app`'s shell labels; English when none is managed.
pub fn current<R: Runtime>(app: &AppHandle<R>) -> String {
    app.try_state::<ShellLocale>()
        .map_or_else(|| FALLBACK_LOCALE.to_owned(), |s| s.get())
}

/// Shows the shell's labels in the catalog `tag` finds ([`resolve`]): the Help
/// menu, an open help window and the tray. `InvalidRequest` for a locale the
/// app has no catalog for.
pub fn apply<R: Runtime>(app: &AppHandle<R>, tag: &str) -> ApiResult<()> {
    let Some(found) = resolve(tag) else {
        return Err(ApiError::of(ErrorKey::AppLanguageNotAvailable)
            .with_detail(format!("no catalog for locale {tag:?}")));
    };
    let tag = found.as_str();
    match app.try_state::<ShellLocale>() {
        Some(state) => state.set(tag),
        None => {
            app.manage(ShellLocale::new(tag));
        }
    }
    crate::help::relabel(app, tag);
    crate::menu::relabel(app, tag);
    crate::tray::relabel(app, tag);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_come_from_the_locale_then_english_then_the_key() {
        assert_eq!(text("en", "shell.tray.open"), "Open Font Fu");
        assert_eq!(text("de", "shell.tray.open"), "Font Fu öffnen");
        assert_eq!(
            text("de", "shell.helpPages.keyboard-shortcuts"),
            "Tastenkürzel"
        );
        assert_eq!(text("xx", "shell.tray.quit"), "Quit Font Fu");
        assert_eq!(text("de", "shell.nope"), "shell.nope");
    }

    #[test]
    fn counts_pick_zero_one_and_other() {
        let key = "shell.tray.active";
        assert_eq!(count("en", key, 0), "No fonts active");
        assert_eq!(count("en", key, 1), "1 font active");
        assert_eq!(count("en", key, 12), "12 fonts active");
        assert_eq!(count("de", key, 0), "Keine Schriften aktiv");
        assert_eq!(count("de", key, 1), "1 Schrift aktiv");
        assert_eq!(count("de", key, 3), "3 Schriften aktiv");
        assert_eq!(count("de", "shell.nope", 3), "shell.nope");
    }

    #[test]
    fn spanish_labels_the_menu_and_the_tray_with_its_plural_forms() {
        // E59.6: es.json is embedded like every catalog, and its counted
        // labels give the `many` form Spanish uses for a whole million.
        assert!(is_known("es"));
        assert_eq!(text("es", "shell.tray.open"), "Abrir Font Fu");
        assert_eq!(text("es", "shell.settings"), "Configuración…");
        assert_eq!(text("es", "shell.duplicates"), "Duplicados");
        assert_eq!(
            text("es", "shell.helpPages.keyboard-shortcuts"),
            "Atajos de teclado"
        );
        let key = "shell.tray.active";
        assert_eq!(count("es", key, 0), "Ninguna fuente activa");
        assert_eq!(count("es", key, 1), "1 fuente activa");
        assert_eq!(count("es", key, 3), "3 fuentes activas");
        assert_eq!(count("es", key, 1_000_000), "1000000 de fuentes activas");
        assert_eq!(initial_locale(Language::Es), "es");
        assert_eq!(resolve("es-MX").as_deref(), Some("es"));
        assert_eq!(resolve("es-ES").as_deref(), Some("es"));
    }

    #[test]
    fn french_labels_the_menu_and_the_tray_with_its_plural_forms() {
        // E59.7: fr.json is embedded like every catalog; French counts 0 and 1
        // as `one` and a whole million as `many`, and the zero form wins for 0.
        assert!(is_known("fr"));
        assert_eq!(text("fr", "shell.tray.open"), "Ouvrir Font Fu");
        assert_eq!(text("fr", "shell.settings"), "Paramètres…");
        assert_eq!(text("fr", "shell.duplicates"), "Doublons");
        assert_eq!(
            text("fr", "shell.helpPages.keyboard-shortcuts"),
            "Raccourcis clavier"
        );
        let key = "shell.tray.active";
        assert_eq!(count("fr", key, 0), "Aucune police active");
        assert_eq!(count("fr", key, 1), "1 police active");
        assert_eq!(count("fr", key, 3), "3 polices actives");
        assert_eq!(count("fr", key, 1_000_000), "1000000 de polices actives");
        assert_eq!(initial_locale(Language::Fr), "fr");
        assert_eq!(resolve("fr-FR").as_deref(), Some("fr"));
        assert_eq!(resolve("fr-CA").as_deref(), Some("fr"));
    }

    #[test]
    fn italian_labels_the_menu_and_the_tray_with_its_plural_forms() {
        // E59.8: it.json is embedded like every catalog; Italian counts 1 as
        // `one`, a whole million as `many`, and the zero form wins for 0.
        assert!(is_known("it"));
        assert_eq!(text("it", "shell.tray.open"), "Apri Font Fu");
        assert_eq!(text("it", "shell.settings"), "Impostazioni…");
        assert_eq!(text("it", "shell.duplicates"), "Duplicati");
        assert_eq!(
            text("it", "shell.helpPages.keyboard-shortcuts"),
            "Scorciatoie da tastiera"
        );
        let key = "shell.tray.active";
        assert_eq!(count("it", key, 0), "Nessun font attivo");
        assert_eq!(count("it", key, 1), "1 font attivo");
        assert_eq!(count("it", key, 3), "3 font attivi");
        assert_eq!(count("it", key, 1_000_000), "1000000 di font attivi");
        assert_eq!(initial_locale(Language::It), "it");
        assert_eq!(resolve("it-IT").as_deref(), Some("it"));
        assert_eq!(resolve("it-CH").as_deref(), Some("it"));
    }

    #[test]
    fn brazilian_portuguese_labels_the_menu_and_the_tray_with_its_plural_forms() {
        // E59.9: pt-br.json is embedded like every catalog; Brazilian Portuguese
        // counts 0 and 1 as `one`, a whole million as `many`, and the zero form
        // wins for 0. Portuguese with no region, or Brazil's, reads it.
        assert!(is_known("pt-br"));
        assert_eq!(text("pt-br", "shell.tray.open"), "Abrir o Font Fu");
        assert_eq!(text("pt-br", "shell.settings"), "Configurações…");
        assert_eq!(text("pt-br", "shell.duplicates"), "Duplicatas");
        assert_eq!(
            text("pt-br", "shell.helpPages.keyboard-shortcuts"),
            "Atalhos de teclado"
        );
        let key = "shell.tray.active";
        assert_eq!(count("pt-br", key, 0), "Nenhuma fonte ativa");
        assert_eq!(count("pt-br", key, 1), "1 fonte ativa");
        assert_eq!(count("pt-br", key, 3), "3 fontes ativas");
        assert_eq!(count("pt-br", key, 1_000_000), "1000000 de fontes ativas");
        assert_eq!(initial_locale(Language::PtBr), "pt-br");
        assert_eq!(resolve("pt-BR").as_deref(), Some("pt-br"));
        assert_eq!(resolve("pt").as_deref(), Some("pt-br"));
    }

    #[test]
    fn european_portuguese_labels_the_menu_and_the_tray_with_its_plural_forms() {
        // E59.15: pt-pt.json is embedded like every catalog; European Portuguese
        // counts only 1 as `one` (0 is `other`), a whole million as `many`, and
        // the zero form wins for 0. Portugal's Portuguese, or any region but
        // Brazil's, reads it; Portuguese with no region stays Brazilian.
        assert!(is_known("pt-pt"));
        assert_eq!(text("pt-pt", "shell.tray.open"), "Abrir o Font Fu");
        assert_eq!(text("pt-pt", "shell.settings"), "Definições…");
        assert_eq!(text("pt-pt", "shell.duplicates"), "Duplicados");
        assert_eq!(
            text("pt-pt", "shell.helpPages.keyboard-shortcuts"),
            "Atalhos de teclado"
        );
        let key = "shell.tray.active";
        assert_eq!(count("pt-pt", key, 0), "Nenhum tipo de letra ativo");
        assert_eq!(count("pt-pt", key, 1), "1 tipo de letra ativo");
        assert_eq!(count("pt-pt", key, 3), "3 tipos de letra ativos");
        assert_eq!(
            count("pt-pt", key, 1_000_000),
            "1000000 de tipos de letra ativos"
        );
        assert_eq!(initial_locale(Language::PtPt), "pt-pt");
        for os in ["pt-PT", "pt_PT", "pt-AO", "pt-MZ", "pt-CV"] {
            assert_eq!(resolve(os).as_deref(), Some("pt-pt"), "{os}");
        }
        assert_eq!(resolve("pt").as_deref(), Some("pt-br"));
        assert_eq!(resolve("pt-BR").as_deref(), Some("pt-br"));
    }

    #[test]
    fn serbian_labels_the_menu_and_the_tray_with_its_plural_forms() {
        // E59.10: sr-latn.json is embedded like every catalog; Serbian counts
        // 1, 21, 31 … as `one`, 2–4, 22–24 … as `few`, the rest (11–14 too) as
        // `other`, and the words around the number agree with it. A Serbian
        // system in either script, or with none named, reads it.
        assert!(is_known("sr-latn"));
        assert_eq!(text("sr-latn", "shell.tray.open"), "Otvori Font Fu");
        assert_eq!(text("sr-latn", "shell.settings"), "Podešavanja…");
        assert_eq!(text("sr-latn", "shell.duplicates"), "Duplikati");
        assert_eq!(
            text("sr-latn", "shell.helpPages.keyboard-shortcuts"),
            "Prečice na tastaturi"
        );
        let key = "shell.tray.active";
        assert_eq!(count("sr-latn", key, 0), "Nema aktivnih fontova");
        assert_eq!(count("sr-latn", key, 1), "1 aktivan font");
        assert_eq!(count("sr-latn", key, 2), "2 aktivna fonta");
        assert_eq!(count("sr-latn", key, 5), "5 aktivnih fontova");
        assert_eq!(count("sr-latn", key, 11), "11 aktivnih fontova");
        assert_eq!(count("sr-latn", key, 21), "21 aktivan font");
        assert_eq!(count("sr-latn", key, 22), "22 aktivna fonta");
        assert_eq!(initial_locale(Language::SrLatn), "sr-latn");
        for os in ["sr-Latn-RS", "sr-Cyrl-RS", "sr", "sr_RS"] {
            assert_eq!(resolve(os).as_deref(), Some("sr-latn"), "{os}");
        }
    }

    #[test]
    fn croatian_labels_the_menu_and_the_tray_with_its_plural_forms() {
        // E59.11: hr.json is embedded like every catalog; Croatian counts like
        // Serbian (1, 21 … `one`; 2–4, 22–24 … `few`; the rest, 11–14 too,
        // `other`), in its own words. A Croatian system starts in it, and
        // Croatian and Serbian never stand in for each other.
        assert!(is_known("hr"));
        assert_eq!(text("hr", "shell.tray.open"), "Otvori Font Fu");
        assert_eq!(text("hr", "shell.settings"), "Postavke…");
        assert_eq!(text("hr", "shell.fileMenu"), "Datoteka");
        assert_eq!(
            text("hr", "shell.helpPages.keyboard-shortcuts"),
            "Prečaci tipkovnice"
        );
        let key = "shell.tray.active";
        assert_eq!(count("hr", key, 0), "Nema aktivnih fontova");
        assert_eq!(count("hr", key, 1), "1 aktivan font");
        assert_eq!(count("hr", key, 2), "2 aktivna fonta");
        assert_eq!(count("hr", key, 5), "5 aktivnih fontova");
        assert_eq!(count("hr", key, 11), "11 aktivnih fontova");
        assert_eq!(count("hr", key, 21), "21 aktivan font");
        assert_eq!(count("hr", key, 22), "22 aktivna fonta");
        assert_eq!(initial_locale(Language::Hr), "hr");
        for os in ["hr-HR", "hr", "hr_HR", "hr-BA"] {
            assert_eq!(resolve(os).as_deref(), Some("hr"), "{os}");
        }
        assert_eq!(resolve("sr-Latn-RS").as_deref(), Some("sr-latn"));
    }

    #[test]
    fn english_labels_match_the_core_and_the_help_pages() {
        use fm_core::lifecycle;
        assert_eq!(text("en", "shell.tray.open"), lifecycle::MENU_OPEN);
        assert_eq!(
            text("en", "shell.tray.deactivateSession"),
            lifecycle::MENU_DEACTIVATE_SESSION
        );
        assert_eq!(text("en", "shell.tray.quit"), lifecycle::MENU_QUIT);
        assert_eq!(text("en", "shell.settings"), lifecycle::MENU_SETTINGS);
        assert_eq!(text("de", "shell.settings"), "Einstellungen…");
        assert_eq!(text("en", "shell.duplicates"), lifecycle::MENU_DUPLICATES);
        assert_eq!(text("de", "shell.duplicates"), "Duplikate");
        for n in [0, 1, 7] {
            assert_eq!(
                count("en", "shell.tray.active", n),
                lifecycle::active_label(n)
            );
        }
        for page in crate::help::HELP_PAGES {
            assert_eq!(
                text("en", &format!("shell.helpPages.{}", page.slug)),
                page.title
            );
        }
    }

    #[test]
    fn every_shipped_locale_has_every_shell_label() {
        let keys = [
            "shell.helpWindowTitle",
            "shell.helpMenu",
            "shell.about",
            "shell.settings",
            "shell.duplicates",
            "shell.fileMenu",
            "shell.tray.tooltip",
            "shell.tray.open",
            "shell.tray.deactivateSession",
            "shell.tray.quit",
        ];
        for (tag, _) in SOURCES {
            assert!(is_known(tag), "{tag} parses");
            for key in keys {
                assert!(
                    lookup(tag, key).and_then(Value::as_str).is_some(),
                    "{tag}: {key}"
                );
            }
            for page in crate::help::HELP_PAGES {
                let key = format!("shell.helpPages.{}", page.slug);
                assert!(lookup(tag, &key).is_some(), "{tag}: {key}");
            }
            assert!(lookup(tag, "shell.tray.active.other").is_some(), "{tag}");
        }
    }

    #[test]
    fn the_initial_locale_is_the_chosen_one_or_english_for_system() {
        assert_eq!(initial_locale(Language::System), "en");
        assert_eq!(initial_locale(Language::En), "en");
        assert_eq!(initial_locale(Language::De), "de");
        // A language whose catalog is not there yet reads as English.
        for (language, tag) in [
            (Language::Es, "es"),
            (Language::Fr, "fr"),
            (Language::Hr, "hr"),
            (Language::It, "it"),
            (Language::PtBr, "pt-br"),
            (Language::PtPt, "pt-pt"),
            (Language::SrLatn, "sr-latn"),
        ] {
            let expected = if is_known(tag) { tag } else { "en" };
            assert_eq!(initial_locale(language), expected, "{tag}");
        }
    }

    fn fixture(name: &str) -> Value {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../fixtures")
            .join(name)
            .join("cases.json");
        let text = std::fs::read_to_string(&path).expect("the fixture is there");
        serde_json::from_str(&text).expect("the fixture is JSON")
    }

    /// A catalog whose counted label `k` names each form it gives.
    fn forms(names: &[&str]) -> Value {
        let forms: serde_json::Map<String, Value> = names
            .iter()
            .map(|f| ((*f).to_owned(), Value::from(format!("{f} {{count}}"))))
            .collect();
        serde_json::json!({ "k": forms })
    }

    #[test]
    fn count_picks_the_form_the_plural_fixture_names_for_every_language() {
        let all = forms(&["one", "few", "many", "other"]);
        let cases = fixture("plural-rules");
        let cases = cases["cases"].as_array().expect("cases");
        assert!(cases.len() >= 9 * 203, "every language, every number");
        for case in cases {
            let tag = case[0].as_str().expect("tag");
            let n = usize::try_from(case[1].as_u64().expect("number")).expect("fits");
            let form = case[2].as_str().expect("form");
            let find = |_: &str, key: &str| all.get(key);
            assert_eq!(
                count_in(find, tag, "k", n),
                format!("{form} {n}"),
                "{tag} {n}"
            );
        }
    }

    #[test]
    fn zero_wins_for_0_and_a_missing_form_falls_back_to_other_then_english() {
        let with_zero = forms(&["zero", "one", "few", "other"]);
        let find = |_: &str, key: &str| with_zero.get(key);
        assert_eq!(count_in(find, "fr", "k", 0), "zero 0");
        assert_eq!(count_in(find, "sr-latn", "k", 0), "zero 0");
        assert_eq!(count_in(find, "sr-latn", "k", 22), "few 22");
        // No `many` here: a million reads `other`.
        assert_eq!(count_in(find, "es", "k", 1_000_000), "other 1000000");
        let no_zero = forms(&["one", "other"]);
        let find = |_: &str, key: &str| no_zero.get(key);
        assert_eq!(count_in(find, "pt-br", "k", 0), "one 0");
        assert_eq!(count_in(find, "hr", "k", 3), "other 3");
        // A catalog that lacks the message reads English, with English's rule.
        let english = forms(&["one", "other"]);
        let find = |tag: &str, key: &str| (tag == "en").then(|| english.get(key)).flatten();
        assert_eq!(count_in(find, "hr", "k", 21), "other 21");
        assert_eq!(count_in(find, "hr", "k", 1), "one 1");
        assert_eq!(count_in(|_, _| None, "hr", "k", 1), "k");
    }

    #[test]
    fn every_catalog_in_the_locales_folder_is_embedded() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/locales");
        let mut on_disk: Vec<String> = std::fs::read_dir(dir)
            .expect("the locales folder")
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| p.extension().is_some_and(|x| x == "json"))
            .filter_map(|p| Some(p.file_stem()?.to_str()?.to_owned()))
            .collect();
        on_disk.sort();
        let embedded: Vec<String> = SOURCES.iter().map(|(t, _)| (*t).to_owned()).collect();
        assert_eq!(embedded, on_disk);
        assert!(is_known("en") && is_known("de"));
    }

    #[test]
    fn a_system_tag_finds_its_catalog_as_the_window_does() {
        let cases = fixture("locale-match");
        for case in cases["cases"].as_array().expect("cases") {
            let tag = case["tag"].as_str().expect("tag");
            let catalogs: Vec<&str> = case["catalogs"]
                .as_array()
                .expect("catalogs")
                .iter()
                .filter_map(Value::as_str)
                .collect();
            let expected = case["expected"].as_str().map(str::to_owned);
            assert_eq!(
                resolve_in(tag, |c| catalogs.contains(&c)),
                expected,
                "{tag} among {catalogs:?}"
            );
        }
        assert_eq!(resolve("de-AT").as_deref(), Some("de"));
        assert_eq!(resolve("xx"), None);
    }
}
