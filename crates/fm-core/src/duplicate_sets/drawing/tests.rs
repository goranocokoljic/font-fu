use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Deserialize;

use super::*;
use crate::fingerprint::{self, FaceFingerprint};
use crate::parser::parse_file;

/// `fixtures/duplicates/design-cases.json`: pairs a person labelled.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DesignCases {
    #[serde(rename = "about")]
    _about: String,
    pairs: Vec<Pair>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Pair {
    a: String,
    b: String,
    label: Label,
    why: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Label {
    OneFont,
    TwoFonts,
}

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures")
}

/// The PostScript name and the fingerprint of each face of a font file, as
/// a scan takes them.
fn faces_of(path: &Path) -> Vec<(String, Option<Fingerprint>)> {
    let data = std::fs::read(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    let mut parsed = parse_file(path).expect("font file");
    fingerprint::fill(&data, &mut parsed);
    parsed
        .faces
        .into_iter()
        .map(|f| {
            let drawing = match f.fingerprint {
                FaceFingerprint::Taken(print) => Some(print),
                _ => None,
            };
            (f.postscript_name.unwrap_or_default(), drawing)
        })
        .collect()
}

/// The correlation and the two differences, as ADR 0027 states them.
fn measures(a: &Fingerprint, b: &Fingerprint) -> (f32, f32, f32) {
    (
        correlation(&a.vector, &b.vector),
        (a.x_height_ratio - b.x_height_ratio).abs(),
        (a.advance_ratio - b.advance_ratio).abs() / a.advance_ratio.max(b.advance_ratio),
    )
}

/// The thresholds against the labels: no pair of two fonts is judged alike,
/// and at least 95 % of the pairs of one font are. Prints the pairs that are
/// not, and the closest pairs of two fonts: run it with `--no-capture`.
#[test]
fn the_thresholds_follow_the_labelled_pairs() {
    let cases: DesignCases = serde_json::from_str(include_str!(
        "../../../../../fixtures/duplicates/design-cases.json"
    ))
    .expect("design-cases.json");
    let mut prints: HashMap<String, Fingerprint> = HashMap::new();
    let mut one = (0u32, 0u32);
    let mut two = 0u32;
    let mut reasons = (0u32, 0u32);
    for pair in &cases.pairs {
        assert!(!pair.why.is_empty());
        for file in [&pair.a, &pair.b] {
            if !prints.contains_key(file) {
                let print = faces_of(&fixtures().join(file))
                    .swap_remove(0)
                    .1
                    .unwrap_or_else(|| panic!("{file} has no fingerprint"));
                prints.insert(file.clone(), print);
            }
        }
        let (a, b) = (&prints[&pair.a], &prints[&pair.b]);
        let alike = draws_alike(a, b);
        assert_eq!(alike, draws_alike(b, a), "symmetric");
        let (r, x, w) = measures(a, b);
        let line = format!(
            "r {r:.4}, x-height {x:.4}, width {w:.4}: {} | {} ({})",
            pair.a, pair.b, pair.why
        );
        match pair.label {
            Label::OneFont => {
                one.0 += 1;
                one.1 += u32::from(alike);
                if !alike {
                    println!("one font, not alike: {line}");
                }
            }
            Label::TwoFonts => {
                two += 1;
                if pair.why.contains("italic") {
                    reasons.0 += 1;
                } else {
                    reasons.1 += 1;
                }
                assert!(!alike, "two fonts judged alike: {line}");
                if r > 0.995 {
                    println!("two fonts, close: {line}");
                }
            }
        }
    }
    println!(
        "{} of {} one-font pairs alike, {two} two-font pairs",
        one.1, one.0
    );
    assert!(
        one.0 >= 30 && reasons.0 >= 5 && reasons.1 >= 15,
        "both labels"
    );
    assert!(f64::from(one.1) >= 0.95 * f64::from(one.0), "{one:?}");
}

fn print() -> Fingerprint {
    Fingerprint {
        vector: (0..64u8).map(|i| f32::from(i % 7) / 7.0).collect(),
        x_height_ratio: 0.7,
        contrast: 0.2,
        stroke_width: 0.2,
        width_class: 5.0,
        advance_ratio: 1.0,
    }
}

/// Each measure alone keeps two faces apart, on both sides of its threshold.
#[test]
fn every_measure_decides_on_its_own() {
    let a = print();
    assert!(draws_alike(&a, &a.clone()));
    let with = |change: fn(&mut Fingerprint)| {
        let mut b = print();
        change(&mut b);
        draws_alike(&a, &b)
    };
    assert!(with(|b| b.x_height_ratio += 0.009));
    assert!(!with(|b| b.x_height_ratio += 0.011));
    assert!(with(|b| b.advance_ratio *= 1.02));
    assert!(!with(|b| b.advance_ratio *= 1.03));
    assert!(with(|b| b.vector[0] += 0.05));
    assert!(!with(|b| b.vector[0] += 0.5));
    // A damaged measure is never alike, and another vector length neither.
    assert!(!with(|b| b.x_height_ratio = f32::NAN));
    assert!(!with(|b| b.advance_ratio = f32::NAN));
    assert!(!with(|b| b.vector[3] = f32::NAN));
    assert!(!with(|b| b.vector.truncate(32)));
}

/// The pairs of one PostScript name in the reference library, and how many
/// of them draw alike: the numbers ADR 0027 records. Prints the names whose
/// files do not all draw alike: run it with `--no-capture`.
#[test]
fn the_reference_library_shows_how_many_copies_of_a_name_draw_alike() {
    let Some(library) = std::env::var_os("FM_REFERENCE_LIBRARY") else {
        eprintln!("skipped: FM_REFERENCE_LIBRARY is not set");
        return;
    };
    let mut folders = vec![PathBuf::from(library)];
    let mut by_name: HashMap<String, Vec<Fingerprint>> = HashMap::new();
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).expect("folder") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                folders.push(path);
            } else if fm_api::library::format_from_extension(&path.to_string_lossy()).is_some() {
                for (name, print) in faces_of(&path) {
                    if let Some(print) = print.filter(|_| !name.is_empty()) {
                        by_name.entry(name).or_default().push(print);
                    }
                }
            }
        }
    }
    let count = |x: &str, y: &str| {
        let pairs: Vec<bool> = by_name
            .iter()
            .filter_map(|(name, prints)| {
                let other = by_name.get(&format!("{}{y}", name.strip_suffix(x)?))?;
                Some(draws_alike(&prints[0], &other[0]))
            })
            .collect();
        (pairs.iter().filter(|alike| **alike).count(), pairs.len())
    };
    println!(
        "Regular and Italic alike: {:?}",
        count("-Regular", "-Italic")
    );
    println!(
        "Bold and BoldItalic alike: {:?}",
        count("-Bold", "-BoldItalic")
    );
    println!(
        "Regular and Medium alike: {:?}",
        count("-Regular", "-Medium")
    );
    println!("Regular and Bold alike: {:?}", count("-Regular", "-Bold"));
    let (mut pairs, mut alike) = (0u32, 0u32);
    let mut apart: Vec<&str> = Vec::new();
    for (name, prints) in &by_name {
        let before = pairs - alike;
        for (i, a) in prints.iter().enumerate() {
            for b in &prints[i + 1..] {
                pairs += 1;
                alike += u32::from(draws_alike(a, b));
            }
        }
        if pairs - alike > before {
            apart.push(name);
        }
    }
    apart.sort_unstable();
    println!("{alike} of {pairs} pairs of one name alike; not alike: {apart:?}");
    assert!(
        f64::from(alike) >= 0.95 * f64::from(pairs),
        "{alike} of {pairs}"
    );
}
