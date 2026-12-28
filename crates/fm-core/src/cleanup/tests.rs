//! The plan of a cleanup over a library made up in memory: every outcome a
//! plan can have, in one plan.

use std::collections::HashMap;

use fm_api::SourceId;
use fm_api::cleanup::{CleanupKeeper, CleanupScope, DuplicateAnswer, PlanCleanupRequest, RemoveAs};

use super::*;
use crate::duplicate_sets::SetFace;

fn file(path: &str, hash: &str, faces: &[(u32, &str, &str)], system: bool) -> SetFile {
    SetFile {
        path: path.to_owned(),
        size: 100,
        hash: hash.to_owned(),
        format: Some(fm_api::common::FontFormat::Ttf),
        source: SourceId(1),
        in_library_folder: false,
        system,
        faces: faces
            .iter()
            .map(|&(id, name, version)| SetFace {
                face: FaceId(id),
                name: name.to_owned(),
                version: Some(version.to_owned()),
                drawing: None,
            })
            .collect(),
    }
}

fn facts(languages: &[&str]) -> CopyFacts {
    CopyFacts {
        modified: None,
        glyph_count: None,
        variable: false,
        axes: Vec::new(),
        features: Vec::new(),
        activation: None,
        activation_documents: Vec::new(),
        favorite: false,
        rating: None,
        tags: Vec::new(),
        has_notes: false,
        collections: Vec::new(),
        sets: Vec::new(),
        languages_full: languages.iter().map(|&l| l.to_owned()).collect(),
        languages_locl: Vec::new(),
    }
}

/// A library with one set per outcome:
/// - `A`: identical, the second copy goes to the trash;
/// - `B`: identical, the second copy is active (its activation can move);
/// - `C`: another version, the older copy is active (it stays, no offer);
/// - `D`: identical, one copy in a system font folder;
/// - `E`: another version, the user keeps the copy that lacks one of my
///   languages, so the guard keeps the other;
/// - `F`: another version, each copy has a language the other lacks:
///   "keep both";
/// - `G1`/`G2`: a collection file with an older `G1` and a newer `G2`: the
///   `G1` set would remove it, the `G2` set keeps it;
/// - `H`: identical, the second copy is not on disk any more.
struct World {
    files: Vec<SetFile>,
    facts: HashMap<FaceId, CopyFacts>,
    characters: Characters,
    active: HashMap<String, ActivationMode>,
    gone: Vec<String>,
    languages: Vec<String>,
    decided: HashMap<String, DuplicateAnswer>,
}

impl World {
    fn new() -> Self {
        let files = vec![
            file("/lib/a/A.ttf", "a1", &[(1, "A", "1.0")], false),
            file("/lib/z/A.ttf", "a1", &[(2, "A", "1.0")], false),
            file("/lib/a/B.ttf", "b1", &[(3, "B", "1.0")], false),
            file("/lib/z/B.ttf", "b1", &[(4, "B", "1.0")], false),
            file("/lib/a/C.ttf", "c2", &[(5, "C", "2.0")], false),
            file("/lib/z/C.ttf", "c1", &[(6, "C", "1.0")], false),
            file("/sys/D.ttf", "d1", &[(7, "D", "1.0")], true),
            file("/lib/z/D.ttf", "d1", &[(8, "D", "1.0")], false),
            file("/lib/a/E.ttf", "e2", &[(9, "E", "2.0")], false),
            file("/lib/z/E.ttf", "e1", &[(10, "E", "1.0")], false),
            file("/lib/a/F.ttf", "f2", &[(11, "F", "2.0")], false),
            file("/lib/z/F.ttf", "f1", &[(12, "F", "1.0")], false),
            file("/lib/a/G1.ttf", "g1", &[(13, "G1", "2.0")], false),
            file("/lib/a/G2.ttf", "g2", &[(14, "G2", "1.0")], false),
            file(
                "/lib/z/G.ttc",
                "g3",
                &[(15, "G1", "1.0"), (16, "G2", "2.0")],
                false,
            ),
            file("/lib/a/H.ttf", "h1", &[(17, "H", "1.0")], false),
            file("/lib/z/H.ttf", "h1", &[(18, "H", "1.0")], false),
        ];
        let mut facts = HashMap::new();
        for (face, langs) in [
            (9, &["de"][..]),
            (10, &["de", "sr"][..]),
            (11, &["de"][..]),
            (12, &["sr"][..]),
        ] {
            facts.insert(FaceId(face), facts_of(langs));
        }
        let mut active = HashMap::new();
        active.insert("/lib/z/B.ttf".to_owned(), ActivationMode::Session);
        active.insert("/lib/z/C.ttf".to_owned(), ActivationMode::Permanent);
        Self {
            files,
            facts,
            characters: Characters::new(),
            active,
            gone: vec!["/lib/z/H.ttf".to_owned()],
            languages: vec!["de".to_owned(), "sr".to_owned()],
            decided: HashMap::new(),
        }
    }

    fn plan(&self, req: &PlanCleanupRequest) -> ApiResult<PlannedFiles> {
        let policy = KeeperPolicy {
            rules: vec![
                fm_api::library::KeeperRule::NewestVersion,
                fm_api::library::KeeperRule::Path,
            ],
            ..KeeperPolicy::default()
        };
        let names = LanguageNames::default();
        let exists = |p: &str| !self.gone.iter().any(|g| g == p);
        let decided = self.decided.keys().cloned().collect();
        let sets =
            crate::duplicate_sets::sets_with(&self.files, &DuplicateScope::Library, &decided);
        let ctx = PlanContext {
            files: &self.files,
            sets: &sets,
            roots: &[],
            facts: &self.facts,
            characters: &self.characters,
            active: &self.active,
            policy: &policy,
            my_languages: &self.languages,
            names: &names,
            exists: &exists,
            decided: &self.decided,
        };
        plan(&ctx, req)
    }
}

fn facts_of(languages: &[&str]) -> CopyFacts {
    facts(languages)
}

fn row<'a>(p: &'a PlannedFiles, path: &str) -> &'a CleanupFile {
    p.files
        .iter()
        .find(|f| f.path == path)
        .unwrap_or_else(|| panic!("no row for {path}: {:#?}", p.files))
}

fn outcome(p: &PlannedFiles, path: &str) -> (CleanupAction, Option<StayReason>) {
    let r = row(p, path);
    (r.action, r.reason)
}

fn request() -> PlanCleanupRequest {
    PlanCleanupRequest {
        keepers: vec![CleanupKeeper {
            set: "name:E".into(),
            keep: "/lib/a/E.ttf".into(),
        }],
        ..PlanCleanupRequest::default()
    }
}

#[test]
fn a_plan_mixes_every_outcome_and_says_why() {
    let w = World::new();
    let p = w.plan(&request()).expect("plan");
    use CleanupAction::{Stays, Trash};
    use StayReason as R;
    let cases = [
        ("/lib/a/A.ttf", Stays, Some(R::Keeper)),
        ("/lib/z/A.ttf", Trash, None),
        ("/lib/z/B.ttf", Stays, Some(R::Active)),
        ("/lib/z/C.ttf", Stays, Some(R::Active)),
        ("/sys/D.ttf", Stays, Some(R::System)),
        ("/lib/z/D.ttf", Stays, Some(R::Keeper)),
        ("/lib/a/E.ttf", Stays, Some(R::Keeper)),
        ("/lib/z/E.ttf", Stays, Some(R::MyLanguages)),
        ("/lib/a/F.ttf", Stays, Some(R::KeepBoth)),
        ("/lib/z/F.ttf", Stays, Some(R::KeepBoth)),
        ("/lib/z/G.ttc", Stays, Some(R::KeptByOtherSet)),
        ("/lib/a/G1.ttf", Stays, Some(R::Keeper)),
        ("/lib/z/H.ttf", Stays, Some(R::NotThere)),
    ];
    for (path, action, reason) in cases {
        assert_eq!(
            outcome(&p, path),
            (action, reason),
            "{path}: {:#?}",
            row(&p, path)
        );
        assert!(!row(&p, path).sentence.is_empty(), "{path} says why");
    }
    assert_eq!(
        row(&p, "/lib/z/A.ttf").kept.as_deref(),
        Some("/lib/a/A.ttf")
    );
    assert!(row(&p, "/lib/z/E.ttf").sentence.contains("only copy"));
    // The copy of `A`, and the older `G2` (the collection file is kept for it).
    let leaving: Vec<&str> = p
        .files
        .iter()
        .filter(|f| f.action != Stays)
        .map(|f| f.path.as_str())
        .collect();
    assert_eq!(leaving, vec!["/lib/z/A.ttf", "/lib/a/G2.ttf"]);
    assert_eq!(
        row(&p, "/lib/a/G2.ttf").kept.as_deref(),
        Some("/lib/z/G.ttc")
    );
    // Each file once, even the collection file of two sets.
    let mut paths: Vec<&str> = p.files.iter().map(|f| f.path.as_str()).collect();
    let n = paths.len();
    paths.dedup();
    assert_eq!(paths.len(), n);
    assert_eq!(p.my_languages, MyLanguagesStatus::Set);
}

#[test]
fn only_an_active_identical_copy_is_offered_to_move_its_activation() {
    let w = World::new();
    let p = w.plan(&request()).expect("plan");
    let b = row(&p, "/lib/z/B.ttf");
    assert_eq!(
        b.activation,
        Some(ActivationMove {
            to: "/lib/a/B.ttf".into(),
            mode: ActivationMode::Session,
            planned: false
        })
    );
    assert!(b.sentence.contains("move its activation"), "{}", b.sentence);
    assert_eq!(
        row(&p, "/lib/z/C.ttf").activation,
        None,
        "another version: no offer"
    );

    let moved = w
        .plan(&PlanCleanupRequest {
            move_activations: true,
            ..request()
        })
        .expect("plan");
    let b = row(&moved, "/lib/z/B.ttf");
    assert_eq!(b.action, CleanupAction::Trash);
    assert!(b.activation.as_ref().is_some_and(|a| a.planned));
    assert_eq!(
        outcome(&moved, "/lib/z/C.ttf"),
        (CleanupAction::Stays, Some(StayReason::Active)),
        "an active copy of another version stays, as today"
    );
}

#[test]
fn hiding_plans_hide_instead_of_the_trash() {
    let w = World::new();
    let p = w
        .plan(&PlanCleanupRequest {
            remove_as: RemoveAs::Hide,
            ..request()
        })
        .expect("plan");
    assert_eq!(row(&p, "/lib/z/A.ttf").action, CleanupAction::Hide);
    assert!(row(&p, "/lib/z/A.ttf").sentence.starts_with("Is hidden"));
}

#[test]
fn a_folder_scope_removes_only_the_copies_in_it() {
    let w = World::new();
    let p = w
        .plan(&PlanCleanupRequest {
            scope: CleanupScope::Folder {
                path: "/lib/a".into(),
            },
            keepers: vec![CleanupKeeper {
                set: "identical:a1".into(),
                keep: "/lib/z/A.ttf".into(),
            }],
            ..PlanCleanupRequest::default()
        })
        .expect("plan");
    assert_eq!(
        outcome(&p, "/lib/a/A.ttf"),
        (CleanupAction::Trash, None),
        "the user keeps the copy outside the folder"
    );
    // `H`: the policy keeps the copy in the folder; the other is outside.
    assert_eq!(
        outcome(&p, "/lib/z/H.ttf"),
        (CleanupAction::Stays, Some(StayReason::OutsideScope))
    );
}

#[test]
fn a_list_of_sets_plans_those_sets_only_and_refuses_an_unknown_one() {
    let w = World::new();
    let p = w
        .plan(&PlanCleanupRequest {
            scope: CleanupScope::Sets {
                ids: vec!["identical:a1".into()],
            },
            ..PlanCleanupRequest::default()
        })
        .expect("plan");
    assert_eq!(p.sets, 1);
    assert_eq!(p.files.len(), 2);
    let err = w
        .plan(&PlanCleanupRequest {
            scope: CleanupScope::Sets {
                ids: vec!["name:Nope".into()],
            },
            ..PlanCleanupRequest::default()
        })
        .unwrap_err();
    assert_eq!(err.code, fm_api::ErrorCode::NotFound);
    assert_eq!(err.key.as_deref(), Some("duplicateSet.gone"));
    let err = w
        .plan(&PlanCleanupRequest {
            keepers: vec![CleanupKeeper {
                set: "identical:a1".into(),
                keep: "/lib/a/B.ttf".into(),
            }],
            ..PlanCleanupRequest::default()
        })
        .unwrap_err();
    assert_eq!(err.code, fm_api::ErrorCode::InvalidRequest);
}

#[test]
fn a_collection_file_takes_the_keeper_of_its_other_set_as_also_kept() {
    let mut w = World::new();
    // Now the `G2` set removes the collection file too.
    w.files.retain(|f| f.path != "/lib/a/G2.ttf");
    w.files
        .push(file("/lib/a/G2.ttf", "g2", &[(14, "G2", "3.0")], false));
    let p = w.plan(&request()).expect("plan");
    let g = row(&p, "/lib/z/G.ttc");
    assert_eq!(g.action, CleanupAction::Trash, "{g:#?}");
    assert_eq!(g.kept.as_deref(), Some("/lib/a/G1.ttf"));
    assert_eq!(g.also_kept, vec!["/lib/a/G2.ttf".to_owned()]);
}

#[test]
fn a_folder_pair_removes_only_the_copies_on_the_side_to_remove() {
    let w = World::new();
    let p = w
        .plan(&PlanCleanupRequest {
            scope: CleanupScope::FolderPair {
                keep: "/lib/a".into(),
                remove: "/lib/z".into(),
                other_levels: false,
            },
            ..PlanCleanupRequest::default()
        })
        .expect("plan");
    // `A`: the copy on the side to remove goes, the copy kept for it stays.
    assert_eq!(outcome(&p, "/lib/z/A.ttf"), (CleanupAction::Trash, None));
    assert_eq!(
        row(&p, "/lib/z/A.ttf").kept.as_deref(),
        Some("/lib/a/A.ttf")
    );
    assert_eq!(
        outcome(&p, "/lib/a/A.ttf"),
        (CleanupAction::Stays, Some(StayReason::Keeper))
    );
    // Nothing on the side to keep ever leaves.
    assert!(
        p.files
            .iter()
            .filter(|f| f.path.starts_with("/lib/a/"))
            .all(|f| f.action == CleanupAction::Stays),
        "{:#?}",
        p.files
    );
    // `B`: active, its activation is offered, not moved.
    assert_eq!(
        outcome(&p, "/lib/z/B.ttf"),
        (CleanupAction::Stays, Some(StayReason::Active))
    );
    assert!(
        row(&p, "/lib/z/B.ttf")
            .activation
            .as_ref()
            .is_some_and(|a| !a.planned)
    );
    // `C`: another version, and the pair compares identical copies only.
    assert_eq!(
        outcome(&p, "/lib/z/C.ttf"),
        (CleanupAction::Stays, Some(StayReason::OtherLevel))
    );
    // `D`: its other copy is a system one, not on the side to keep.
    assert_eq!(
        outcome(&p, "/lib/z/D.ttf"),
        (CleanupAction::Stays, Some(StayReason::OnlyHere))
    );
    // `H`: not on disk any more.
    assert_eq!(
        outcome(&p, "/lib/z/H.ttf"),
        (CleanupAction::Stays, Some(StayReason::NotThere))
    );
}

/// The context's sets leave an answered one out (E65.10); the plan of a pair
/// must still see it, or a copy the user chose to keep goes to the trash.
#[test]
fn a_folder_pair_never_removes_a_copy_of_an_answered_set() {
    for (answer, says) in [
        (DuplicateAnswer::KeepBoth, "keep every copy"),
        (DuplicateAnswer::NotDuplicates, "not duplicates"),
    ] {
        let mut w = World::new();
        let every = sets(&w.files, &DuplicateScope::Library);
        let a = every
            .iter()
            .find(|s| s.copies.iter().any(|c| c.path == "/lib/z/A.ttf"))
            .expect("the A set");
        w.decided.insert(set_key(a), answer);
        let p = w
            .plan(&PlanCleanupRequest {
                scope: CleanupScope::FolderPair {
                    keep: "/lib/a".into(),
                    remove: "/lib/z".into(),
                    other_levels: false,
                },
                ..PlanCleanupRequest::default()
            })
            .expect("plan");
        assert_eq!(
            outcome(&p, "/lib/z/A.ttf"),
            (CleanupAction::Stays, Some(StayReason::KeepBoth))
        );
        let sentence = &row(&p, "/lib/z/A.ttf").sentence;
        assert!(sentence.contains(says), "{sentence}");
    }
}

/// A plan reads the facts of [`faces_weighed`] only (E65.10): with those it
/// is the plan made with the facts of every face, for each set and scope.
#[test]
fn the_faces_weighed_are_enough_for_the_same_plan() {
    let mut w = World::new();
    // The `G2` set would remove the collection file by its version, but it
    // alone covers Serbian there: so a plan of the `G1` set keeps it only
    // when it knows the facts of the `G2` set's copies.
    w.files.retain(|f| f.path != "/lib/a/G2.ttf");
    w.files
        .push(file("/lib/a/G2.ttf", "g2", &[(14, "G2", "3.0")], false));
    w.facts.insert(FaceId(14), facts_of(&["de"]));
    w.facts.insert(FaceId(16), facts_of(&["de", "sr"]));
    let all = sets(&w.files, &DuplicateScope::Library);
    let mut scopes = vec![
        CleanupScope::Library,
        CleanupScope::Folder {
            path: "/lib/a".into(),
        },
        CleanupScope::FolderPair {
            keep: "/lib/a".into(),
            remove: "/lib/z".into(),
            other_levels: true,
        },
    ];
    scopes.extend(all.iter().map(|s| CleanupScope::Sets {
        ids: vec![s.id.clone()],
    }));
    let every = w.facts.clone();
    for scope in scopes {
        let req = PlanCleanupRequest {
            scope,
            ..PlanCleanupRequest::default()
        };
        w.facts.clone_from(&every);
        let whole = w.plan(&req).expect("plan");
        let weighed = faces_weighed(&w.files, &all, &req);
        w.facts.retain(|face, _| weighed.contains(face));
        assert_eq!(w.plan(&req).expect("plan"), whole, "{:?}", req.scope);
    }

    // One set asks for its own copies and those of the sets they share.
    let g1 = PlanCleanupRequest {
        scope: CleanupScope::Sets {
            ids: vec!["name:G1".into()],
        },
        ..PlanCleanupRequest::default()
    };
    let mut faces = faces_weighed(&w.files, &all, &g1);
    faces.sort();
    assert_eq!(faces, [13, 14, 15, 16].map(FaceId));
    w.facts = every;
    assert_eq!(
        outcome(&w.plan(&g1).expect("plan"), "/lib/z/G.ttc"),
        (CleanupAction::Stays, Some(StayReason::KeptByOtherSet))
    );
}

/// The same for the characters (E65.4) of [`faces_compared`]: a plan of the
/// `G1` set knows that the collection file alone has characters of `G2`.
#[test]
fn the_faces_compared_are_enough_for_the_same_plan() {
    let mut w = World::new();
    w.files.retain(|f| f.path != "/lib/a/G2.ttf");
    w.files
        .push(file("/lib/a/G2.ttf", "g2", &[(14, "G2", "3.0")], false));
    w.facts.clear();
    for face in 1..=18 {
        let text = if [6, 16].contains(&face) {
            "abcdefg"
        } else {
            "abc"
        };
        let set = CodePointSet::from_code_points(text.chars().map(u32::from));
        w.characters.insert(FaceId(face), std::sync::Arc::new(set));
    }
    let all = sets(&w.files, &DuplicateScope::Library);
    let mut scopes = vec![
        CleanupScope::Library,
        CleanupScope::FolderPair {
            keep: "/lib/a".into(),
            remove: "/lib/z".into(),
            other_levels: true,
        },
    ];
    scopes.extend(all.iter().map(|s| CleanupScope::Sets {
        ids: vec![s.id.clone()],
    }));
    let every = w.characters.clone();
    for scope in scopes {
        let req = PlanCleanupRequest {
            scope,
            ..PlanCleanupRequest::default()
        };
        w.characters.clone_from(&every);
        let whole = w.plan(&req).expect("plan");
        if req.scope
            == (CleanupScope::Sets {
                ids: vec!["name:G1".into()],
            })
        {
            assert_eq!(
                outcome(&whole, "/lib/z/G.ttc"),
                (CleanupAction::Stays, Some(StayReason::KeptByOtherSet))
            );
        }
        let compared = faces_compared(&w.files, &all, &req);
        w.characters.retain(|face, _| compared.contains(face));
        assert_eq!(w.plan(&req).expect("plan"), whole, "{:?}", req.scope);
    }
}

#[test]
fn a_source_scope_plans_the_sets_with_a_copy_in_that_source() {
    let mut w = World::new();
    for f in &mut w.files {
        if f.path == "/lib/z/A.ttf" {
            f.source = SourceId(2);
        }
    }
    let p = w
        .plan(&PlanCleanupRequest {
            scope: CleanupScope::Source {
                source: SourceId(2),
            },
            ..PlanCleanupRequest::default()
        })
        .expect("plan");
    assert_eq!(p.sets, 1, "{:#?}", p.files);
    assert_eq!(outcome(&p, "/lib/z/A.ttf"), (CleanupAction::Trash, None));
    assert_eq!(row(&p, "/lib/a/A.ttf").action, CleanupAction::Stays);
    assert!(
        p.files.iter().all(|f| f.path.ends_with("/A.ttf")),
        "{:#?}",
        p.files
    );
}

/// Two fonts under one name: `/lib/a/S*.ttf` draw alike, `/lib/z/S.ttf`
/// draws differently; `T` is one font whose older copy has more characters.
fn world_of_two_fonts() -> World {
    use crate::duplicate_sets::tests::drawn;
    let mut w = World::new();
    w.files = vec![
        file("/lib/a/S1.ttf", "s1", &[(1, "S", "1.0")], false),
        file("/lib/a/S2.ttf", "s2", &[(2, "S", "2.0")], false),
        file("/lib/z/S.ttf", "s3", &[(3, "S", "3.0")], false),
        file("/lib/a/T.ttf", "t1", &[(4, "T", "2.0")], false),
        file("/lib/z/T.ttf", "t2", &[(5, "T", "1.0")], false),
    ];
    for (i, f) in w.files.iter_mut().enumerate() {
        let hint = if i == 2 { "blackletter" } else { "roman" };
        f.faces[0].drawing = Some(drawn(hint));
    }
    for (face, text) in [(4, "abc"), (5, "abcdefg")] {
        let set = CodePointSet::from_code_points(text.chars().map(u32::from));
        w.characters.insert(FaceId(face), std::sync::Arc::new(set));
    }
    w
}

fn leaving(p: &PlannedFiles) -> Vec<(&str, Option<&str>)> {
    p.files
        .iter()
        .filter(|f| f.action != CleanupAction::Stays)
        .map(|f| (f.path.as_str(), f.kept.as_deref()))
        .collect()
}

#[test]
fn no_plan_trashes_a_copy_for_a_copy_of_another_font() {
    let w = world_of_two_fonts();
    let p = w.plan(&PlanCleanupRequest::default()).expect("plan");
    // The newest copy of the name draws differently: it removes nothing.
    assert_eq!(leaving(&p), [("/lib/a/S1.ttf", Some("/lib/a/S2.ttf"))]);
    assert_eq!(
        p.rows,
        [
            ("name:S".to_owned(), None),
            ("name:T".to_owned(), Some(DuplicateLevel::OtherVersion)),
        ]
        .into()
    );
    let other = row(&p, "/lib/z/S.ttf");
    assert_eq!(other.reason, Some(StayReason::LastCopy));
    assert_eq!(other.kept.as_deref(), Some("/lib/z/S.ttf"));
    assert_eq!(
        other.sentence,
        "Kept: it draws differently from the other copies of this name."
    );
    let more = row(&p, "/lib/z/T.ttf");
    assert_eq!(
        (more.reason, more.sentence.as_str()),
        (
            Some(StayReason::LastCopy),
            "Kept: it has 4 characters the kept copy does not have."
        )
    );
}

#[test]
fn a_pick_decides_its_own_font_only_and_keeps_the_character_guard() {
    let w = world_of_two_fonts();
    let pick = |picks: &[(&str, &str)]| {
        w.plan(&PlanCleanupRequest {
            keepers: picks
                .iter()
                .map(|&(set, keep)| CleanupKeeper {
                    set: set.into(),
                    keep: keep.into(),
                })
                .collect(),
            ..PlanCleanupRequest::default()
        })
        .expect("plan")
    };
    // The copy of the other font is picked: the two others follow the policy.
    let p = pick(&[("name:S", "/lib/z/S.ttf")]);
    assert_eq!(leaving(&p), [("/lib/a/S1.ttf", Some("/lib/a/S2.ttf"))]);
    assert_eq!(
        row(&p, "/lib/z/S.ttf").sentence,
        "Kept: you chose this copy."
    );
    // One pick per font.
    let p = pick(&[
        ("name:S", "/lib/z/S.ttf"),
        ("name:S", "/lib/a/S1.ttf"),
        ("name:T", "/lib/a/T.ttf"),
    ]);
    assert_eq!(leaving(&p), [("/lib/a/S2.ttf", Some("/lib/a/S1.ttf"))]);
    assert_eq!(
        row(&p, "/lib/z/T.ttf").sentence,
        "Kept: it has 4 characters the kept copy does not have."
    );
    // The copy with more characters is picked: the other one can leave.
    let p = pick(&[("name:T", "/lib/z/T.ttf")]);
    assert!(leaving(&p).contains(&("/lib/a/T.ttf", Some("/lib/z/T.ttf"))));
}

#[test]
fn a_set_no_copy_of_which_has_every_character_keeps_both_and_says_why() {
    let mut w = world_of_two_fonts();
    let set = CodePointSet::from_code_points("tuvwxyz".chars().map(u32::from));
    w.characters.insert(FaceId(4), std::sync::Arc::new(set));
    let p = w.plan(&PlanCleanupRequest::default()).expect("plan");
    for path in ["/lib/a/T.ttf", "/lib/z/T.ttf"] {
        let r = row(&p, path);
        assert_eq!(r.reason, Some(StayReason::KeepBoth));
        assert_eq!(
            r.sentence,
            "Stays: no copy has every character the others have, so both are kept."
        );
    }
}

#[test]
fn a_folder_pair_leaves_another_font_where_it_is_and_counts_it() {
    let w = world_of_two_fonts();
    let p = w
        .plan(&PlanCleanupRequest {
            scope: CleanupScope::FolderPair {
                keep: "/lib/a".into(),
                remove: "/lib/z".into(),
                other_levels: true,
            },
            ..PlanCleanupRequest::default()
        })
        .expect("plan");
    assert!(leaving(&p).is_empty(), "{:#?}", p.files);
    let other = row(&p, "/lib/z/S.ttf");
    assert_eq!(other.reason, Some(StayReason::OnlyHere));
    assert!(other.sentence.contains("draws differently"));
    let more = row(&p, "/lib/z/T.ttf");
    assert_eq!(more.reason, Some(StayReason::LastCopy));
    assert_eq!(
        more.sentence,
        "Kept: it has 4 characters the kept copy does not have."
    );
}
