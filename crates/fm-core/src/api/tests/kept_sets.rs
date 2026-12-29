//! The duplicate sets are built once and kept (E65.10, ADR 0027): one build
//! for every request that needs them, a new one after each change they
//! depend on, the same answers with and without them, and an index that
//! answers other requests while a build runs.

use std::sync::atomic::Ordering;
use std::sync::mpsc::channel;

use fm_api::cleanup::{
    ApplyCleanupRequest, CleanupPlan, CleanupScope, DecideSetRequest, DuplicateAnswer,
    PlanCleanupRequest, RemoveAs, ShowHiddenRequest, TakeBackDecisionRequest, UndoCleanupRequest,
};
use fm_api::cleanup_draft::{
    CleanupDraftUpdate, DuplicateSummary, DuplicateSummaryRequest, DuplicatesOverview,
    DuplicatesOverviewRequest, PlanDraftRequest, SetDecision,
};
use fm_api::library::{
    DuplicateSetFilter, DuplicateSetSort, KeeperOutcome, KeeperPolicy, KeeperRule,
    PreviewKeeperPolicyRequest, RecommendationFilter,
};

use super::cleanup::{apply, library, session};
use super::*;

/// A library with one copy of three files in `zcopy/0/`, so three sets.
fn copies(label: &str) -> (Lib, TempDir, Vec<PathBuf>) {
    let trash = TempDir::new(&format!("{label}-trash"));
    let (lib, made) = library(
        label,
        1,
        Arc::new(MockTrash::new(trash.path().join("trash"))),
    );
    (lib, trash, made)
}

fn source_of(lib: &Lib) -> SourceId {
    lib.api.list_sources().expect("sources")[0].id
}

fn folder(lib: &Lib) -> String {
    lib.root.join("zcopy").display().to_string()
}

/// How often the sets were built, and how often every set was weighed.
fn built(lib: &Lib) -> [usize; 2] {
    let [sets, weighed] = &lib.api.duplicate_sets.built;
    [sets.load(Ordering::SeqCst), weighed.load(Ordering::SeqCst)]
}

/// Forgets everything kept, so the next request reads and builds.
fn forget(lib: &Lib) {
    lib.api.duplicate_sets.forget();
    lib.api.lock().forget_derived();
}

fn all() -> Page {
    Page {
        offset: 0,
        limit: 500,
    }
}

fn list(lib: &Lib, scope: DuplicateScope, sort: DuplicateSetSort) -> Paged<DuplicateSet> {
    lib.api
        .list_duplicate_sets(ListDuplicateSetsRequest {
            scope,
            page: all(),
            sort,
            ..Default::default()
        })
        .expect("sets")
}

fn plan(lib: &Lib, scope: CleanupScope) -> CleanupPlan {
    let mut plan = lib
        .api
        .plan_cleanup(PlanCleanupRequest {
            scope,
            ..Default::default()
        })
        .expect("plan");
    // The moment it was made is no part of the answer.
    plan.planned_at = String::new();
    plan
}

/// The listing in both orders: by name, where only the page is weighed, and
/// by the bytes freed, where every set is.
type Listed = [Paged<DuplicateSet>; 2];

fn listed(lib: &Lib) -> Listed {
    [DuplicateSetSort::Name, DuplicateSetSort::Frees]
        .map(|sort| list(lib, DuplicateScope::Library, sort))
}

/// After a change the next listing is the new one: not `before`, and what a
/// core that keeps nothing answers.
fn is_new(lib: &Lib, before: &Listed, what: &str) -> Listed {
    let now = listed(lib);
    assert_ne!(&now[0], &before[0], "{what}: by name");
    assert_ne!(&now[1], &before[1], "{what}: by bytes freed");
    forget(lib);
    assert_eq!(now, listed(lib), "{what}: as built from nothing");
    now
}

/// Every answer that is made from the sets.
#[derive(Debug, PartialEq)]
struct Answers {
    listed: Vec<Paged<DuplicateSet>>,
    plans: Vec<CleanupPlan>,
    draft: CleanupPlan,
    overview: Vec<DuplicatesOverview>,
    previews: Vec<KeeperPolicyPreview>,
    summaries: Vec<DuplicateSummary>,
    pairs: Paged<FolderPair>,
    pair_files: Paged<FolderPairFile>,
}

/// Asks for every answer, `before` each request.
fn answers(lib: &Lib, before: impl Fn()) -> Answers {
    let scopes = || {
        [
            DuplicateScope::Library,
            DuplicateScope::Source {
                source: source_of(lib),
            },
            DuplicateScope::Folder { path: folder(lib) },
            DuplicateScope::Folder {
                path: lib.root.join("barlow").display().to_string(),
            },
        ]
    };
    let mut listed = Vec::new();
    for scope in scopes() {
        for sort in [
            DuplicateSetSort::Name,
            DuplicateSetSort::Frees,
            DuplicateSetSort::Copies,
        ] {
            before();
            listed.push(list(lib, scope.clone(), sort));
        }
    }
    before();
    listed.push(
        lib.api
            .list_duplicate_sets(ListDuplicateSetsRequest {
                page: Page {
                    offset: 1,
                    limit: 1,
                },
                filter: DuplicateSetFilter {
                    recommendation: Some(RecommendationFilter::HasRecommendation),
                    ..Default::default()
                },
                ..Default::default()
            })
            .expect("a filtered page"),
    );
    let ids: Vec<String> = listed[0].items.iter().map(|s| s.id.clone()).collect();
    let mut wanted: Vec<CleanupScope> = scopes().into_iter().map(Into::into).collect();
    wanted.extend(ids.iter().map(|id| CleanupScope::Sets {
        ids: vec![id.clone()],
    }));
    wanted.push(CleanupScope::FolderPair {
        keep: lib.root.join("bebasneue").display().to_string(),
        remove: folder(lib),
        other_levels: true,
    });
    let plans = wanted
        .into_iter()
        .map(|scope| {
            before();
            plan(lib, scope)
        })
        .collect();
    before();
    let mut draft = lib
        .api
        .plan_cleanup_draft(PlanDraftRequest::default())
        .expect("the draft's plan");
    draft.planned_at = String::new();
    let overview = scopes()
        .into_iter()
        .map(|scope| {
            before();
            lib.api
                .duplicates_overview(DuplicatesOverviewRequest { scope })
                .expect("overview")
        })
        .collect();
    let previews = scopes()
        .into_iter()
        .map(|scope| {
            before();
            lib.api
                .preview_keeper_policy(PreviewKeeperPolicyRequest {
                    scope,
                    policy: most_glyphs(),
                })
                .expect("preview")
        })
        .collect();
    let summaries = scopes()
        .into_iter()
        .map(|scope| {
            before();
            lib.api
                .duplicate_summary(DuplicateSummaryRequest { scope })
                .expect("summary")
        })
        .collect();
    before();
    let pairs = lib
        .api
        .list_folder_pairs(ListFolderPairsRequest {
            min_shared: Some(1),
            ..Default::default()
        })
        .expect("pairs");
    let pair = pairs.items.first().expect("a pair of folders");
    before();
    let pair_files = lib
        .api
        .list_folder_pair_files(ListFolderPairFilesRequest {
            a: pair.a.path.clone(),
            b: pair.b.path.clone(),
            side: None,
            only_here: false,
            levels: None,
            page: all(),
        })
        .expect("pair files");
    Answers {
        listed,
        plans,
        draft,
        overview,
        previews,
        summaries,
        pairs,
        pair_files,
    }
}

/// A policy that weighs a fact of the copies.
fn most_glyphs() -> KeeperPolicy {
    KeeperPolicy {
        rules: vec![KeeperRule::MostGlyphs, KeeperRule::Path],
        ..KeeperPolicy::default()
    }
}

fn set_policy(lib: &Lib, policy: KeeperPolicy) {
    lib.api
        .update_settings(SettingsUpdate {
            keeper_policy: Some(policy),
            ..Default::default()
        })
        .expect("policy");
}

fn keep_all(lib: &Lib, set: &DuplicateSet) {
    lib.api
        .update_cleanup_draft(CleanupDraftUpdate::Decide {
            set: set.id.clone(),
            decision: SetDecision::KeepAll,
        })
        .expect("decide");
}

#[test]
fn nothing_is_built_at_start_and_one_build_serves_every_request() {
    let (lib, _trash, _) = copies("api-kept-once");
    assert_eq!(built(&lib), [0, 0], "a start and a scan build nothing");
    assert_eq!(lib.api.kept_duplicate_bytes(), 0);

    let first = list(&lib, DuplicateScope::Library, DuplicateSetSort::Name);
    assert_eq!(first.total, 3);
    assert_eq!(built(&lib), [1, 0], "the page alone is weighed");
    let sets = lib.api.kept_duplicate_bytes();
    assert!(sets > 0);

    // Every scope, page and plan is cut from that one build; an order by the
    // recommendation weighs every set, once.
    // Counted in the build itself, so a request that goes around the kept
    // sets is seen too.
    let builds = crate::duplicate_sets::BUILDS.with(std::cell::Cell::get);
    assert!(builds >= 1, "this thread built the first list");
    answers(&lib, || {});
    assert_eq!(
        crate::duplicate_sets::BUILDS.with(std::cell::Cell::get),
        builds,
        "a request built sets of its own"
    );
    assert_eq!(built(&lib), [1, 1]);
    assert!(
        lib.api.kept_duplicate_bytes() > sets,
        "the recommendations are counted"
    );
}

#[test]
fn the_draft_is_applied_when_the_page_is_cut_and_drops_nothing() {
    let (lib, _trash, _) = copies("api-kept-draft");
    let before = listed(&lib);
    let undecided = || {
        lib.api
            .list_duplicate_sets(ListDuplicateSetsRequest {
                page: all(),
                filter: DuplicateSetFilter {
                    undecided: true,
                    ..Default::default()
                },
                ..Default::default()
            })
            .expect("undecided")
    };
    assert_eq!(undecided().total, 3);
    keep_all(&lib, &before[0].items[0]);
    let left = undecided();
    assert_eq!(left.total, 2, "the decided set left the queue");
    assert!(left.items.iter().all(|s| s.id != before[0].items[0].id));
    assert_eq!(listed(&lib), before, "the whole listing still has it");
    lib.api
        .update_cleanup_draft(CleanupDraftUpdate::TakeBack {
            set: before[0].items[0].id.clone(),
        })
        .expect("take back");
    assert_eq!(undecided().total, 3);
    lib.api
        .update_cleanup_draft(CleanupDraftUpdate::Clear)
        .expect("clear");
    assert_eq!(built(&lib), [1, 1], "nothing was built again");
}

/// Criterion 4: the kept sets change no answer. The draft holds a decision
/// and a policy that weighs facts is saved in the second round, so the
/// draft's plan and the facts take part.
#[test]
fn every_answer_is_the_same_with_and_without_the_kept_sets() {
    let (lib, _trash, _) = copies("api-kept-same");
    let sets = list(&lib, DuplicateScope::Library, DuplicateSetSort::Name);
    keep_all(&lib, &sets.items[0]);
    for policy in [KeeperPolicy::default(), most_glyphs()] {
        set_policy(&lib, policy);
        let kept = answers(&lib, || {});
        let once = built(&lib)[0];
        let fresh = answers(&lib, || forget(&lib));
        assert!(built(&lib)[0] > once + 20, "each request built its own");
        assert_eq!(kept, fresh);
        assert!(kept.listed[0].total == 3 && kept.plans[0].leaving().count() == 3);
        assert_eq!(
            kept.listed[2 * 3].total,
            3,
            "the sets of the copies' folder"
        );
        assert_eq!(
            kept.listed[3 * 3].total,
            1,
            "the set of one family's folder"
        );
        assert!(!kept.pair_files.items.is_empty());
        // In the folder of the copies each set has one copy in scope.
        for set in &kept.listed[2 * 3].items {
            assert!(
                set.copies
                    .iter()
                    .all(|c| c.in_scope == c.path.contains("zcopy"))
            );
            assert_eq!(set.copies.iter().filter(|c| c.in_scope).count(), 1);
        }
        assert_eq!((kept.summaries[0].copies, kept.summaries[2].copies), (6, 3));
    }

    // A scope cut from the library's sets is the scope's own build.
    let reads = lib.api.lock().set_reads().expect("reads");
    for scope in [
        DuplicateScope::Folder { path: folder(&lib) },
        DuplicateScope::Source {
            source: source_of(&lib),
        },
        DuplicateScope::Folder {
            path: lib.root.join("nothing").display().to_string(),
        },
    ] {
        let own = crate::duplicate_sets::sets_with(&reads.files, &scope, &reads.decided);
        let whole = lib.api.library_sets().expect("sets");
        let mut cut: Vec<DuplicateSet> = crate::duplicate_sets::of_scope(&whole.sets, &scope)
            .into_iter()
            .cloned()
            .collect();
        crate::duplicate_sets::mark_scope(&mut cut, &scope);
        for set in &mut cut {
            set.recommendation = None;
        }
        assert_eq!(cut, own, "{scope:?}");
    }
}

#[test]
fn a_scan_that_changed_the_files_gives_a_new_listing() {
    let (lib, _trash, made) = copies("api-kept-scan");
    let before = listed(&lib);
    let third = lib.root.join("zcopy").join("third.ttf");
    std::fs::copy(&made[0], &third).expect("copy");
    lib.scan(None, true);
    let more = is_new(&lib, &before, "a file came");
    assert!(more[0].items.iter().any(|s| s.copies.len() == 3));
    std::fs::remove_file(&third).expect("remove");
    lib.scan(None, true);
    is_new(&lib, &more, "a file went");
}

#[test]
fn a_cleanup_and_its_undo_give_a_new_listing() {
    let (lib, _trash, _) = copies("api-kept-cleanup");
    let before = listed(&lib);
    let (_, events) = apply(
        &lib,
        ApplyCleanupRequest {
            plan: plan(&lib, CleanupScope::Folder { path: folder(&lib) }),
            name: None,
            choices: Vec::new(),
        },
    );
    let done = session(&lib, &events);
    let after = is_new(&lib, &before, "applied");
    assert_eq!(after[0].total, 0);
    lib.api
        .undo_cleanup_session(UndoCleanupRequest {
            session: done.id,
            paths: Vec::new(),
        })
        .expect("undo");
    assert_eq!(is_new(&lib, &after, "undone")[0].total, 3);
}

#[test]
fn an_answered_set_gives_a_new_listing() {
    let (lib, _trash, _) = copies("api-kept-answer");
    for answer in [DuplicateAnswer::NotDuplicates, DuplicateAnswer::KeepBoth] {
        let before = listed(&lib);
        let set = before[0].items[1].id.clone();
        let made = lib
            .api
            .decide_duplicate_set(DecideSetRequest {
                set: set.clone(),
                answer,
            })
            .expect("answer");
        let after = is_new(&lib, &before, "answered");
        assert!(after[0].items.iter().all(|s| s.id != set), "{answer:?}");
        lib.api
            .take_back_duplicate_decision(TakeBackDecisionRequest { decision: made.id })
            .expect("take back");
        assert_eq!(is_new(&lib, &after, "taken back"), before);
    }
}

#[test]
fn a_hidden_copy_and_one_shown_again_give_a_new_listing() {
    let (lib, _trash, made) = copies("api-kept-hidden");
    let before = listed(&lib);
    let mut hide = plan(
        &lib,
        CleanupScope::Sets {
            ids: vec![before[0].items[0].id.clone()],
        },
    );
    for file in &mut hide.files {
        if file.action == fm_api::cleanup::CleanupAction::Trash {
            file.action = fm_api::cleanup::CleanupAction::Hide;
        }
    }
    hide.request.remove_as = RemoveAs::Hide;
    let copy = hide.leaving().next().expect("a copy").path.clone();
    assert!(made.iter().any(|p| *p == Path::new(&copy)));
    apply(
        &lib,
        ApplyCleanupRequest {
            plan: hide,
            name: None,
            choices: Vec::new(),
        },
    );
    let after = is_new(&lib, &before, "hidden");
    assert_eq!(after[0].total, 2);
    lib.api
        .show_hidden_copies(ShowHiddenRequest { paths: vec![copy] })
        .expect("show");
    assert_eq!(is_new(&lib, &after, "shown")[0].total, 3);
}

#[test]
fn a_source_paused_resumed_added_or_removed_gives_a_new_listing() {
    let (lib, _trash, made) = copies("api-kept-source");
    let before = listed(&lib);
    let source = source_of(&lib);
    let pause = |paused| {
        lib.api
            .set_source_paused(SetSourcePausedRequest { source, paused })
            .expect("pause");
    };
    pause(true);
    let paused = is_new(&lib, &before, "paused");
    assert_eq!(paused[0].total, 0);
    pause(false);
    assert_eq!(is_new(&lib, &paused, "resumed"), before);

    let other = lib.dir.path().join("Other");
    std::fs::create_dir_all(&other).expect("folder");
    std::fs::copy(&made[0], other.join("another.ttf")).expect("copy");
    let added = lib
        .api
        .add_source(AddSourceRequest {
            path: other.display().to_string(),
            mode: ImportMode::IndexInPlace,
        })
        .expect("source");
    lib.scan(Some(added.id), true);
    let more = is_new(&lib, &before, "added");
    lib.api.remove_source(added.id).expect("remove");
    assert_eq!(is_new(&lib, &more, "removed"), before);
}

#[test]
fn another_policy_weighs_the_sets_again_and_builds_none() {
    let (lib, _trash, _) = copies("api-kept-policy");
    let before = listed(&lib);
    assert_eq!(built(&lib), [1, 1]);
    let mut policy = KeeperPolicy {
        rules: vec![KeeperRule::PreferredFolder, KeeperRule::Path],
        ..KeeperPolicy::default()
    };
    policy.preferred_folders = vec![folder(&lib)];
    set_policy(&lib, policy);
    let after = listed(&lib);
    assert_eq!(built(&lib), [1, 2], "the sets are the same");
    for set in after.iter().flat_map(|p| &p.items) {
        let keeper = set.recommendation.as_ref().and_then(|r| r.keeper.clone());
        assert!(keeper.is_some_and(|k| k.contains("zcopy")), "{set:?}");
    }
    is_new(&lib, &before, "another policy");
}

/// The languages I work in decide through the guard, and a fact the policy
/// weighs is read again when it changed.
#[test]
fn my_languages_and_a_weighed_fact_weigh_the_sets_again() {
    let (lib, _trash, made) = copies("api-kept-languages");
    let before = listed(&lib);
    lib.api
        .update_settings(SettingsUpdate {
            my_languages: Some(vec!["en".into()]),
            ..Default::default()
        })
        .expect("languages");
    let with = is_new(&lib, &before, "a language");
    for set in with.iter().flat_map(|p| &p.items) {
        let rec = set.recommendation.as_ref().expect("recommendation");
        assert_eq!(rec.my_languages, fm_api::settings::MyLanguagesStatus::Set);
        assert_ne!(rec.outcome, KeeperOutcome::AllSystem);
    }

    set_policy(
        &lib,
        KeeperPolicy {
            rules: vec![KeeperRule::UserMetadata, KeeperRule::Path],
            ..KeeperPolicy::default()
        },
    );
    let before = listed(&lib);
    let builds = built(&lib);
    assert_eq!(listed(&lib), before);
    assert_eq!(built(&lib), builds, "the same facts are weighed once");
    let of = |page: &Paged<DuplicateSet>| {
        page.items
            .iter()
            .find(|s| s.copies.iter().any(|c| Path::new(&c.path) == made[0]))
            .cloned()
            .expect("its set")
    };
    let copy = of(&before[1])
        .copies
        .iter()
        .find(|c| Path::new(&c.path) == made[0])
        .and_then(|c| c.face)
        .expect("face");
    lib.api
        .update_user_meta(UserMetaUpdate {
            families: Vec::new(),
            faces: vec![copy],
            favorite: Some(true),
            rating: None,
            notes: None,
        })
        .expect("favorite");
    let after = listed(&lib);
    assert_eq!(
        built(&lib),
        [builds[0], builds[1] + 1],
        "weighed, not built"
    );
    for page in &after {
        let rec = of(page).recommendation.expect("recommendation");
        assert_eq!(rec.keeper.as_deref().map(Path::new), Some(&*made[0]));
    }
    is_new(&lib, &before, "a favorite");
}

/// Criterion 5: while a build is held back, once of the sets and once of
/// their recommendations, the font files and the sample texts are answered.
#[test]
fn the_index_answers_while_a_listing_is_built() {
    let (lib, _trash, _) = copies("api-kept-lock");
    let face = lib
        .api
        .get_family(lib.family("Bebas Neue").id)
        .expect("family")
        .faces[0]
        .id;
    let lib = Arc::new(lib);
    for sort in [DuplicateSetSort::Name, DuplicateSetSort::Frees] {
        let (building_tx, building) = channel();
        let (release, held) = channel::<()>();
        // The build of the sets in the first round, their weighing in the
        // second: the sets are kept by then.
        *lock(&lib.api.duplicate_sets.on_build) = Some(Box::new(move || {
            building_tx.send(()).expect("building");
            held.recv_timeout(WAIT).expect("released");
        }));
        let listing = {
            let lib = Arc::clone(&lib);
            std::thread::spawn(move || list(&lib, DuplicateScope::Library, sort))
        };
        building.recv_timeout(WAIT).expect("the build began");
        let (answered_tx, answered) = channel();
        let asking = {
            let lib = Arc::clone(&lib);
            std::thread::spawn(move || {
                lib.api.font_source(face).expect("font source");
                lib.api
                    .sample_texts(SampleTextRequest {
                        faces: vec![face],
                        text: "Sample".into(),
                    })
                    .expect("sample texts");
                answered_tx.send(()).expect("answered");
            })
        };
        let got = answered.recv_timeout(Duration::from_secs(10));
        assert!(!listing.is_finished(), "the build is still held back");
        release.send(()).expect("release");
        assert!(got.is_ok(), "the index waited for the build ({sort:?})");
        asking.join().expect("asking");
        assert_eq!(listing.join().expect("listing").total, 3);
        *lock(&lib.api.duplicate_sets.on_build) = None;
    }
    assert_eq!(built(&lib), [1, 1]);
}
