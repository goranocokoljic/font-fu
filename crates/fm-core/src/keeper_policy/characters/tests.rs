use std::collections::HashMap;
use std::path::{Path, PathBuf};

use super::*;
use crate::parser::parse_file;

fn set(points: impl IntoIterator<Item = u32>) -> CodePointSet {
    CodePointSet::from_code_points(points)
}

/// The PostScript name and the characters of each face of a font file.
fn faces_of(path: &Path) -> Vec<(String, CodePointSet)> {
    parse_file(path)
        .unwrap_or_else(|e| panic!("{}: {e}", path.display()))
        .faces
        .into_iter()
        .map(|f| {
            let points = set(f.code_points.iter().copied());
            (f.postscript_name.unwrap_or_default(), points)
        })
        .collect()
}

/// The allowance against the labelled pairs of one font: the few characters
/// a tool adds or leaves out are within it, and the next larger difference,
/// a version with more letters, is far from it. The numbers of ADR 0027.
#[test]
fn the_allowance_follows_the_labelled_pairs() {
    let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../fixtures");
    let cases: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../fixtures/duplicates/design-cases.json"
    ))
    .expect("design cases");
    let mut differences: Vec<usize> = Vec::new();
    let mut pairs = 0;
    for pair in cases["pairs"].as_array().expect("pairs") {
        if pair["label"] != "oneFont" {
            continue;
        }
        pairs += 1;
        let of = |side: &str| {
            let path = fixtures.join(pair[side].as_str().expect("path"));
            faces_of(&path).remove(0).1
        };
        let (a, b) = (of("a"), of("b"));
        differences.extend([only_in(&a, &b).len(), only_in(&b, &a).len()]);
    }
    assert_eq!(pairs, 31);
    differences.retain(|&n| n > 0);
    differences.sort_unstable();
    assert_eq!(differences, [1, 2, 2, 2, 3, 3, 3, 3, 3, 15, 48, 134]);
    assert_eq!(
        differences.iter().filter(|&&n| n < 15).max(),
        Some(&ALLOWANCE)
    );
}

#[test]
fn a_set_less_another_and_two_sets_together() {
    let (a, b) = (set([0x41, 0x42, 0x416, 0x1F600]), set([0x42, 0x43, 0x20AC]));
    assert_eq!(a.minus(&b), set([0x41, 0x416, 0x1F600]));
    assert_eq!(a.minus(&a), CodePointSet::default());
    let mut both = a.clone();
    both.add(&b);
    assert_eq!(both, set([0x41, 0x42, 0x43, 0x416, 0x20AC, 0x1F600]));
}

/// How many characters the files of one PostScript name in the reference
/// library have that another lacks: the numbers ADR 0027 records. Run it
/// with `--no-capture`.
#[test]
fn the_reference_library() {
    let Some(library) = std::env::var_os("FM_REFERENCE_LIBRARY") else {
        eprintln!("skipped: FM_REFERENCE_LIBRARY is not set");
        return;
    };
    let mut folders = vec![PathBuf::from(library)];
    let mut by_name: HashMap<String, Vec<CodePointSet>> = HashMap::new();
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).expect("folder") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                folders.push(path);
            } else if fm_api::library::format_from_extension(&path.to_string_lossy()).is_some() {
                for (name, points) in faces_of(&path) {
                    if !name.is_empty() {
                        by_name.entry(name).or_default().push(points);
                    }
                }
            }
        }
    }
    let mut by_count: std::collections::BTreeMap<usize, usize> = std::collections::BTreeMap::new();
    for copies in by_name.values() {
        for (i, a) in copies.iter().enumerate() {
            for b in &copies[i + 1..] {
                *by_count.entry(only_in(a, b).len()).or_default() += 1;
                *by_count.entry(only_in(b, a).len()).or_default() += 1;
            }
        }
    }
    let all: usize = by_count.values().sum();
    let within: usize = by_count.range(..=ALLOWANCE).map(|(_, n)| n).sum();
    println!("{within} of {all} within the allowance: {by_count:?}");
    assert!(within * 10 >= all * 9, "{within} of {all}");
}
