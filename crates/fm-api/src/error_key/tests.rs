use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

use super::*;

/// The released keys and their kinds, one per line (`folder.notFound notFound`).
/// A new key is added here in the story that adds it; a line is never
/// changed or removed.
const RELEASED: &str = include_str!("released.txt");

fn camel(part: &str) -> bool {
    let mut chars = part.chars();
    chars.next().is_some_and(|c| c.is_ascii_lowercase()) && chars.all(|c| c.is_ascii_alphanumeric())
}

fn kind_name(code: ErrorCode) -> String {
    serde_json::to_value(code)
        .unwrap()
        .as_str()
        .unwrap()
        .to_owned()
}

#[test]
fn a_key_is_the_thing_and_what_happened_in_camel_case() {
    for &key in ErrorKey::ALL {
        let name = key.as_str();
        let parts: Vec<_> = name.split('.').collect();
        assert!(
            parts.len() == 2 && parts.iter().all(|p| camel(p)),
            "{name}: two camelCase parts joined by a dot"
        );
    }
}

#[test]
fn every_key_is_one_name() {
    let mut seen = HashMap::new();
    for &key in ErrorKey::ALL {
        if let Some(other) = seen.insert(key.as_str(), key) {
            panic!("{key:?} and {other:?} share the name {key}");
        }
        assert_eq!(ErrorKey::parse(key.as_str()), Some(key));
    }
    assert_eq!(ErrorKey::parse("folder.neverHeardOf"), None);
}

#[test]
fn a_bug_has_no_key() {
    for &key in ErrorKey::ALL {
        assert_ne!(
            key.code(),
            ErrorCode::Internal,
            "{key}: a bug has one general message"
        );
    }
}

#[test]
fn every_sample_fills_every_placeholder() {
    for &key in ErrorKey::ALL {
        let mut want = key.placeholders();
        want.sort_unstable();
        want.dedup();
        let mut have: Vec<_> = key.sample().iter().map(|(name, _)| *name).collect();
        have.sort_unstable();
        assert_eq!(
            want, have,
            "{key}: the sample names every value of the sentence"
        );
        let params = params_of(key, key.sample().iter().copied());
        let text = key.render(&params);
        assert!(!text.contains(['{', '}']), "{key}: {text}");
        assert!(
            text.ends_with(['.', '?', '!']),
            "{key}: a whole sentence: {text}"
        );
    }
}

/// The sentence without its values, its case or its punctuation: two keys
/// with the same skeleton say the same thing twice.
fn skeleton(message: &str) -> String {
    let mut out = String::new();
    let mut rest = message;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        out.push('#');
        rest = rest[open..]
            .find('}')
            .map_or("", |close| &rest[open + close + 1..]);
    }
    out.push_str(rest);
    out.chars()
        .filter(|c| c.is_alphanumeric() || *c == '#' || c.is_whitespace())
        .collect::<String>()
        .to_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

#[test]
fn no_two_keys_say_the_same_thing() {
    let mut seen: HashMap<String, ErrorKey> = HashMap::new();
    for &key in ErrorKey::ALL {
        if let Some(other) = seen.insert(skeleton(key.message()), key) {
            panic!("{key} and {other} say the same thing; keep one");
        }
    }
}

#[test]
fn released_keys_never_change() {
    let released: BTreeMap<&str, &str> = RELEASED
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| l.split_once(' ').expect("`key kind`"))
        .collect();
    for (name, kind) in &released {
        let key = ErrorKey::parse(name)
            .unwrap_or_else(|| panic!("{name} was released: it is never removed or renamed"));
        assert_eq!(
            &kind_name(key.code()),
            kind,
            "{name} was released as {kind}"
        );
    }
    for &key in ErrorKey::ALL {
        assert!(
            released.contains_key(key.as_str()),
            "{key} is new: add `{key} {}` to error_key/released.txt",
            kind_name(key.code())
        );
    }
}

fn rust_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if path.is_dir() {
            if !matches!(
                name.as_ref(),
                "target" | "node_modules" | "tests" | "error_key"
            ) {
                rust_files(&path, out);
            }
        } else if name.ends_with(".rs") && name != "tests.rs" && name != "error_key.rs" {
            out.push(path);
        }
    }
}

#[test]
fn every_key_is_used() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut files = Vec::new();
    rust_files(&root.join("crates"), &mut files);
    rust_files(&root.join("apps/desktop/src-tauri/src"), &mut files);
    let code: String = files
        .iter()
        .filter_map(|f| std::fs::read_to_string(f).ok())
        .collect::<Vec<_>>()
        .join("\n");
    for &key in ErrorKey::ALL {
        let name = format!("ErrorKey::{}", key.variant_name());
        let used = code.match_indices(&name).any(|(at, _)| {
            !code[at + name.len()..]
                .chars()
                .next()
                .is_some_and(|c| c.is_alphanumeric() || c == '_')
        });
        assert!(used, "{key} ({name}) is in the list but no code makes it");
    }
}

#[test]
fn render_fills_values_and_keeps_a_missing_one_visible() {
    let mut params = ErrorParams::new();
    params.insert("path".into(), "D:\\Fonts".into());
    assert_eq!(
        render("{path} is gone {why}.", &params),
        "D:\\Fonts is gone {why}."
    );
    assert_eq!(render("no values", &params), "no values");
    assert_eq!(render("half {open", &params), "half {open");
    assert_eq!(placeholders("{a} and {b} and {a}"), vec!["a", "b", "a"]);
}

mod source;
