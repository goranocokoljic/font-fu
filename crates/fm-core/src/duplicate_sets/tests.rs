use serde::Deserialize;
use serde_json::{Value, json};

use super::*;

/// One row of `fixtures/duplicates/set-cases.json`.
#[derive(Deserialize)]
struct Case {
    name: String,
    #[serde(default)]
    scope: DuplicateScope,
    /// Keys of the sets answered "not duplicates" or "keep both" (E56.8).
    #[serde(default)]
    decided: HashSet<String>,
    files: Vec<CaseFile>,
    #[serde(default)]
    answer: Option<CaseAnswer>,
    sets: Value,
}

#[derive(Deserialize)]
struct CaseFile {
    path: String,
    hash: String,
    format: Option<FontFormat>,
    source: u32,
    kind: String,
    faces: Vec<CaseFace>,
}

#[derive(Deserialize)]
struct CaseFace {
    face: u32,
    name: String,
    version: Option<String>,
    /// The drawing hint (E65.3); equal hints draw alike.
    #[serde(default)]
    drawing: Option<String>,
    /// The characters it maps (E65.4).
    #[serde(default)]
    characters: String,
}

/// What the keeper policy answers for the set of a case (E65.4).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CaseAnswer {
    pub(crate) outcome: fm_api::library::KeeperOutcome,
    /// The rule that decides between the copies that draw alike.
    pub(crate) decided_by: fm_api::library::KeeperRule,
    pub(crate) kept: Vec<CaseKept>,
    pub(crate) removed: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct CaseKept {
    pub(crate) path: String,
    pub(crate) because: fm_api::library::KeptBecause,
    #[serde(default)]
    pub(crate) characters: u32,
    #[serde(default)]
    pub(crate) sentence: Option<String>,
}

/// A case that states the policy's answer: its files, the characters of
/// their faces and the answer.
pub(crate) struct Answered {
    pub(crate) name: String,
    pub(crate) files: Vec<SetFile>,
    pub(crate) characters: crate::keeper_policy::Characters,
    pub(crate) answer: CaseAnswer,
}

pub(crate) fn answered_cases() -> Vec<Answered> {
    cases()
        .into_iter()
        .filter_map(|mut case| {
            let answer = case.answer.take()?;
            let characters = case
                .files
                .iter()
                .flat_map(|f| &f.faces)
                .map(|x| {
                    let points = x.characters.chars().map(u32::from);
                    let set = crate::coverage::CodePointSet::from_code_points(points);
                    (FaceId(x.face), Arc::new(set))
                })
                .collect();
            Some(Answered {
                files: files(&case),
                name: case.name,
                characters,
                answer,
            })
        })
        .collect()
}

/// A drawing for a hint of the case file: equal hints give equal drawings,
/// others correlate weakly.
pub(crate) fn drawn(hint: &str) -> Arc<Fingerprint> {
    let mut seed = hint
        .bytes()
        .fold(7u32, |n, b| n.wrapping_mul(31).wrapping_add(b.into()));
    let vector = (0..64)
        .map(|_| {
            seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            ((seed >> 16) % 1000) as f32 / 1000.0
        })
        .collect();
    Arc::new(Fingerprint {
        vector,
        x_height_ratio: 0.7,
        contrast: 0.2,
        stroke_width: 0.2,
        width_class: 5.0,
        advance_ratio: 1.1,
    })
}

/// The fields of a set the case file states.
pub(crate) fn summary(sets: &[DuplicateSet]) -> Value {
    sets.iter()
        .map(|s| {
            json!({
                "id": s.id,
                "level": s.level,
                "postscriptName": s.postscript_name,
                "formatsDiffer": s.formats_differ,
                "groups": s.groups,
                "drawingNotCompared": s.drawing_not_compared,
                "copies": s.copies.iter().map(|c| json!({
                    "path": c.path,
                    "face": c.face,
                    "version": c.version,
                    "system": c.system,
                    "inScope": c.in_scope,
                    "identicalWith": c.identical_with,
                    "otherSets": c.other_sets,
                })).collect::<Vec<_>>(),
            })
        })
        .collect()
}

fn cases() -> Vec<Case> {
    serde_json::from_str(include_str!(
        "../../../../fixtures/duplicates/set-cases.json"
    ))
    .expect("set-cases.json")
}

fn files(case: &Case) -> Vec<SetFile> {
    case.files
        .iter()
        .map(|f| SetFile {
            path: f.path.clone(),
            size: 1000,
            hash: f.hash.clone(),
            format: f.format,
            source: SourceId(f.source),
            in_library_folder: f.kind == "libraryFolder",
            system: f.kind == "system",
            faces: f
                .faces
                .iter()
                .map(|x| SetFace {
                    face: FaceId(x.face),
                    name: x.name.clone(),
                    version: x.version.clone(),
                    drawing: x.drawing.as_deref().map(drawn),
                })
                .collect(),
        })
        .collect()
}

#[test]
fn every_case_of_the_case_file_gives_its_sets() {
    let cases = cases();
    assert!(cases.len() >= 10);
    for case in &cases {
        let got = summary(&sets_with(&files(case), &case.scope, &case.decided));
        assert_eq!(got, case.sets, "{}", case.name);
    }
}

#[test]
fn the_order_of_the_files_does_not_change_the_sets() {
    for case in &cases() {
        let mut reversed = files(case);
        reversed.reverse();
        let mut a = sets(&files(case), &case.scope);
        let mut b = sets(&reversed, &case.scope);
        // An identical set names the first face of the first file it meets.
        for s in a.iter_mut().chain(b.iter_mut()) {
            if s.level == DuplicateLevel::Identical {
                s.postscript_name = None;
                for c in &mut s.copies {
                    c.face = None;
                    c.version = None;
                }
            }
        }
        assert_eq!(summary(&a), summary(&b), "{}", case.name);
    }
}

/// The groups are the same whatever the order the files come in: every case,
/// and a library of near drawings where each is close to the next one only.
#[test]
fn shuffled_files_give_the_same_groups() {
    let chain: Vec<SetFile> = (0..9u16)
        .map(|i| {
            // Alike when at most two steps apart (the x-height allowance).
            let mut drawing = (*drawn("one design")).clone();
            drawing.x_height_ratio = 0.7 + f32::from(i) * 0.004;
            SetFile {
                path: format!("/f/{i}.ttf"),
                size: 1,
                hash: format!("h{i}"),
                format: Some(FontFormat::Ttf),
                source: SourceId(1),
                in_library_folder: false,
                system: false,
                faces: vec![SetFace {
                    face: FaceId(i.into()),
                    name: "A".into(),
                    version: None,
                    drawing: Some(Arc::new(drawing)),
                }],
            }
        })
        .collect();
    let groups = |files: &[SetFile]| -> Vec<(String, Vec<Vec<String>>, bool)> {
        sets(files, &DuplicateScope::Library)
            .into_iter()
            .map(|s| (s.id, s.groups, s.drawing_not_compared))
            .collect()
    };
    let path = |i: u32| format!("/f/{i}.ttf");
    // Every two copies of a group draw alike: the chain is cut, not joined.
    let cut: Vec<Vec<String>> = [[0, 1, 2], [3, 4, 5], [6, 7, 8]]
        .iter()
        .map(|g| g.iter().map(|&i| path(i)).collect())
        .collect();
    assert_eq!(groups(&chain)[0].1, cut);
    let mut libraries: Vec<Vec<SetFile>> = cases().iter().map(files).collect();
    libraries.push(chain);
    let mut seed = 1u64;
    for mut library in libraries {
        let expected = groups(&library);
        for set in sets(&library, &DuplicateScope::Library) {
            let mut grouped = set.groups.concat();
            grouped.sort();
            let copies: Vec<String> = set.copies.iter().map(|c| c.path.clone()).collect();
            assert_eq!(grouped, copies, "each copy in exactly one group");
        }
        for _ in 0..20 {
            for i in (1..library.len()).rev() {
                seed = seed
                    .wrapping_mul(6_364_136_223_846_793_005)
                    .wrapping_add(1_442_695_040_888_963_407);
                library.swap(i, ((seed >> 33) as usize) % (i + 1));
            }
            assert_eq!(groups(&library), expected);
        }
    }
}

/// The groups say nothing about the id and the level, so an answer the user
/// gave before (its key: the id and the hashes) still holds.
#[test]
fn a_different_drawing_changes_neither_the_id_nor_the_level_nor_the_key() {
    for case in &cases() {
        let with = files(case);
        let mut without = with.clone();
        for face in without.iter_mut().flat_map(|f| f.faces.iter_mut()) {
            face.drawing = None;
        }
        let strip = |files: &[SetFile]| -> Vec<(String, DuplicateSet)> {
            sets(files, &case.scope)
                .into_iter()
                .map(|mut s| {
                    s.groups.clear();
                    s.drawing_not_compared = false;
                    (set_key(&s), s)
                })
                .collect()
        };
        assert_eq!(strip(&with), strip(&without), "{}", case.name);
    }
}

#[test]
fn an_empty_library_and_a_single_file_have_no_sets() {
    assert!(sets(&[], &DuplicateScope::Library).is_empty());
    let one = SetFile {
        path: "/a.ttf".into(),
        size: 1,
        hash: "aa".into(),
        format: Some(FontFormat::Ttf),
        source: SourceId(1),
        in_library_folder: false,
        system: false,
        faces: vec![SetFace {
            face: FaceId(1),
            name: "A".into(),
            version: None,
            drawing: None,
        }],
    };
    assert!(sets(&[one], &DuplicateScope::Library).is_empty());
}

#[test]
fn every_version_case_is_read_as_the_case_file_says() {
    #[derive(Deserialize)]
    struct VersionCase {
        version: String,
        readable: bool,
    }
    let cases: Vec<VersionCase> = serde_json::from_str(include_str!(
        "../../../../fixtures/duplicates/version-cases.json"
    ))
    .expect("version-cases.json");
    assert!(cases.len() >= 11);
    let file = |path: &str, version: Option<&str>| SetFile {
        path: path.into(),
        size: 1,
        hash: path.into(),
        format: Some(FontFormat::Ttf),
        source: SourceId(1),
        in_library_folder: false,
        system: false,
        faces: vec![SetFace {
            face: FaceId(1),
            name: "A".into(),
            version: version.map(Into::into),
            drawing: None,
        }],
    };
    for case in &cases {
        let v = case.version.as_str();
        assert_eq!(version_key(Some(v)).is_some(), case.readable, "{v:?}");
        // Beside a copy without a version: the same value when it is none.
        let files = [file("/a.ttf", Some(v)), file("/b.ttf", None)];
        let set = &sets(&files, &DuplicateScope::Library)[0];
        let level = if case.readable {
            DuplicateLevel::OtherVersion
        } else {
            DuplicateLevel::SameVersion
        };
        assert_eq!(set.level, level, "{v:?}");
        assert_eq!(set.copies[0].version.as_deref(), Some(v), "unchanged");
        let stated = (!v.trim().is_empty()).then_some(case.readable);
        assert_eq!(set.copies[0].version_readable, stated, "{v:?}");
        assert_eq!(set.copies[1].version_readable, None);
    }
}

#[test]
fn versions_compare_by_digit_runs_and_no_version_is_its_own_value() {
    let key = |v: Option<&str>| version_key(v);
    assert_eq!(key(Some("Version 1.000")), key(Some(" version 1.0")));
    assert_ne!(key(Some("Version 2.9")), key(Some("Version 2.10")));
    assert_eq!(key(None), key(Some("   ")));
    assert_ne!(key(None), key(Some("1.0")));
}

#[test]
fn digit_runs_past_u64_are_one_value_and_a_page_holds_at_most_500_sets() {
    assert_eq!(
        version_key(Some("1.99999999999999999999")),
        version_key(Some("1.99999999999999999998"))
    );
    let files: Vec<SetFile> = (0..1002)
        .map(|i| SetFile {
            path: format!("/f/{i}.ttf"),
            size: 1,
            hash: format!("h{}", i / 2),
            format: Some(FontFormat::Ttf),
            source: SourceId(1),
            in_library_folder: false,
            system: false,
            faces: Vec::new(),
        })
        .collect();
    let page = list(
        &files,
        &ListDuplicateSetsRequest {
            page: fm_api::common::Page {
                offset: 0,
                limit: 10_000,
            },
            ..Default::default()
        },
    );
    assert_eq!((page.total, page.items.len()), (501, MAX_PAGE as usize));
}

/// The version strings of the reference library that are not versions, with
/// their count, so the rule is checked against real fonts (E65.2). Prints
/// the first 40 distinct forms: run it with `--no-capture`.
#[test]
fn the_reference_library_shows_which_version_strings_are_not_readable() {
    let Some(library) = std::env::var_os("FM_REFERENCE_LIBRARY") else {
        eprintln!("skipped: FM_REFERENCE_LIBRARY is not set");
        return;
    };
    let mut folders = vec![PathBuf::from(library)];
    let (mut faces, mut without, mut readable) = (0u32, 0u32, 0u32);
    let mut unreadable: BTreeMap<String, u32> = BTreeMap::new();
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(&folder).expect("folder") {
            let path = entry.expect("entry").path();
            if path.is_dir() {
                folders.push(path);
                continue;
            }
            if fm_api::library::format_from_extension(&path.to_string_lossy()).is_none() {
                continue;
            }
            for face in crate::parser::parse_file(&path).expect("font file").faces {
                faces += 1;
                match version_is_readable(face.version.as_deref()) {
                    None => without += 1,
                    Some(true) => readable += 1,
                    Some(false) => {
                        *unreadable
                            .entry(face.version.unwrap_or_default())
                            .or_default() += 1;
                    }
                }
            }
        }
    }
    let count: u32 = unreadable.values().sum();
    println!(
        "{faces} faces: {readable} readable, {count} not readable in {} forms, {without} without a version string",
        unreadable.len()
    );
    for (form, n) in unreadable.iter().take(40) {
        println!("{n:>6}  {form:?}");
    }
    assert!(readable > 0, "the library holds fonts with a version");
}
