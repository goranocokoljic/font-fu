//! E65.4: the policy inside each group of copies that draw alike, and the
//! character guard.

use fm_api::library::DuplicateScope;

use super::*;
use crate::duplicate_sets::sets;
use crate::duplicate_sets::tests::{answered_cases, drawn};

const DRAWS_DIFFERENTLY: &str = "Kept: it draws differently from the other copies of this name.";

fn mapping(path: &str, characters: &str) -> Candidate {
    let points = characters.chars().map(u32::from);
    Candidate {
        characters: Some(Arc::new(CodePointSet::from_code_points(points))),
        ..copy(path)
    }
}

fn run_groups(copies: &[Candidate], groups: &[&[&str]], my: &[&str]) -> KeeperRecommendation {
    let groups: Vec<Vec<String>> = groups.iter().map(|g| langs(g)).collect();
    let my = langs(my);
    let names = LanguageNames::load(&my).expect("names");
    recommend(copies, &groups, &policy(&[KeeperRule::Path]), &my, &names)
}

/// The three cases of seven copies in the shared case file, which both mocks
/// run too: another font, characters of its own, and the allowance.
#[test]
fn seven_copies_give_the_answer_of_the_shared_cases() {
    let cases = answered_cases();
    assert_eq!(cases.len(), 3);
    for case in cases {
        let mut all = sets(&case.files, &DuplicateScope::Library);
        assert_eq!(all.len(), 1, "{}", case.name);
        apply_to_sets(
            &mut all,
            &case.files,
            &case.characters,
            &KeeperPolicy::default(),
            &[],
            &LanguageNames::default(),
        );
        let rec = all[0].recommendation.as_ref().expect("recommendation");
        assert_eq!(rec.outcome, case.answer.outcome, "{}", case.name);
        let want: Vec<(&str, KeptBecause)> = case
            .answer
            .kept
            .iter()
            .map(|k| (k.path.as_str(), k.because))
            .collect();
        assert_eq!(kept(rec), want, "{}", case.name);
        for (got, want) in rec.keep.iter().zip(&case.answer.kept) {
            assert_eq!(got.characters_only_here.count, want.characters);
            if let Some(sentence) = &want.sentence {
                assert_eq!(&got.sentence, sentence, "{}", case.name);
            }
        }
        assert_eq!(
            rec.keeper.as_deref(),
            Some(case.answer.kept[0].path.as_str())
        );
        let mut gone = removed(rec);
        gone.sort_unstable();
        assert_eq!(gone, case.answer.removed, "{}", case.name);
        for r in &rec.remove {
            assert_eq!(
                r.reason.rule, case.answer.decided_by,
                "{}: {r:?}",
                case.name
            );
        }
    }
}

#[test]
fn every_group_gets_its_keeper_and_no_copy_goes_for_one_of_another_group() {
    let mut newest = copy("/d.ttf");
    newest.version = Some("9.0".into());
    let copies = [copy("/a.ttf"), copy("/b.ttf"), copy("/c.ttf"), newest];
    let groups: Vec<Vec<String>> = vec![langs(&["/b.ttf", "/c.ttf"]), langs(&["/a.ttf", "/d.ttf"])];
    let rec = recommend(
        &copies,
        &groups,
        &KeeperPolicy::default(),
        &[],
        &LanguageNames::default(),
    );
    assert_eq!(rec.outcome, KeeperOutcome::SeveralFonts);
    // In the order of the groups; the newest version wins its own group only.
    assert_eq!(
        kept(&rec),
        [
            ("/b.ttf", KeptBecause::Policy),
            ("/d.ttf", KeptBecause::Policy)
        ]
    );
    assert_eq!(removed(&rec), ["/c.ttf", "/a.ttf"]);
    assert_eq!(rec.remove[0].reason.rule, KeeperRule::Path);
    assert_eq!(rec.remove[1].reason.rule, KeeperRule::NewestVersion);
    // The same copies as one font: one keeper.
    let one = run(&copies, &KeeperPolicy::default(), &[]);
    assert_eq!(one.outcome, KeeperOutcome::Keeper);
    assert_eq!(kept(&one), [("/d.ttf", KeptBecause::Policy)]);
}

#[test]
fn the_guards_and_the_system_copies_stay_inside_their_group() {
    let mut system = copy("/sys.ttf");
    system.system = true;
    let copies = [
        covering("/a.ttf", &["de"]),
        copy("/b.ttf"),
        covering("/c.ttf", &["de"]),
        system,
    ];
    // `/a` covers German, but it is another font: `/c` is still the only
    // copy of its font that covers it.
    let rec = run_groups(
        &copies,
        &[&["/b.ttf", "/c.ttf"], &["/a.ttf"], &["/sys.ttf"]],
        &["de"],
    );
    assert_eq!(
        kept(&rec),
        [
            ("/b.ttf", KeptBecause::Policy),
            ("/a.ttf", KeptBecause::Drawing),
            ("/sys.ttf", KeptBecause::System),
            ("/c.ttf", KeptBecause::Languages),
        ]
    );
    assert!(rec.remove.is_empty());
    assert_eq!(rec.keep[1].sentence, DRAWS_DIFFERENTLY);
    assert_eq!(rec.keep[1].characters_only_here.count, 0);
    assert_eq!(rec.keep[2].sentence, DRAWS_DIFFERENTLY);
}

#[test]
fn the_character_guard_keeps_a_copy_past_the_allowance_whatever_the_rules() {
    let few = mapping("/a.ttf", "abc");
    for rules in [&[KeeperRule::Path][..], &[KeeperRule::NewestVersion], &[]] {
        // Three characters more are what a converter adds, four are a loss.
        let rec = run(
            &[few.clone(), mapping("/b.ttf", "abcdef")],
            &policy(rules),
            &[],
        );
        assert_eq!(removed(&rec), ["/b.ttf"]);
        let rec = run(
            &[few.clone(), mapping("/b.ttf", "abcdefg")],
            &policy(rules),
            &[],
        );
        assert_eq!(
            kept(&rec),
            [
                ("/a.ttf", KeptBecause::Policy),
                ("/b.ttf", KeptBecause::Drawing)
            ]
        );
        let b = &rec.keep[1];
        assert_eq!(b.characters_only_here.count, 4);
        assert_eq!(b.characters_only_here.first[0], "d (U+0064)");
        assert_eq!(b.characters_only_here.code_points[0], Some(0x64));
        assert_eq!(
            b.sentence,
            "Kept: it has 4 characters the kept copy does not have."
        );
        // One copy has everything the other has: a keeper, not "keep both".
        assert_eq!(rec.outcome, KeeperOutcome::Keeper);
    }
}

#[test]
fn only_the_first_ten_characters_are_named() {
    let rec = run(
        &[mapping("/a.ttf", ""), mapping("/b.ttf", "abcdefghijklmnop")],
        &policy(&[]),
        &[],
    );
    let only = &rec.keep[1].characters_only_here;
    assert_eq!((only.count, only.first.len()), (16, 10));
    assert_eq!(only.code_points.len(), 10);
}

#[test]
fn copies_that_each_have_characters_the_other_lacks_are_keep_both() {
    let rec = run(
        &[mapping("/a.ttf", "abcdefg"), mapping("/b.ttf", "tuvwxyz")],
        &policy(&[]),
        &[],
    );
    assert_eq!(rec.outcome, KeeperOutcome::KeepBoth);
    assert_eq!(rec.keep.len(), 2);
}

#[test]
fn controls_spaces_and_private_use_are_no_loss() {
    let noise = "\u{1}\u{2}\u{3}\u{4}\u{A0}\u{2003}\u{2009}\u{3000}\u{AD}\u{200D}\u{E000}\u{E001}\u{F020}\u{F8FF}\u{F0000}\u{100000}";
    let rec = run(
        &[
            mapping("/a.ttf", "abc"),
            mapping("/b.ttf", &format!("abc{noise}")),
        ],
        &policy(&[]),
        &[],
    );
    assert_eq!(removed(&rec), ["/b.ttf"]);
}

#[test]
fn a_copy_the_language_guard_keeps_is_not_reported_by_the_character_guard() {
    let mut guarded = mapping("/b.ttf", "abcdefghij");
    guarded.facts = covering("/b.ttf", &["de"]).facts;
    let copies = [
        mapping("/a.ttf", "abc"),
        guarded,
        // Its characters are those the language guard already kept.
        mapping("/c.ttf", "abcdefghij"),
    ];
    let rec = run(&copies, &policy(&[KeeperRule::Path]), &["de"]);
    assert_eq!(
        kept(&rec),
        [
            ("/a.ttf", KeptBecause::Policy),
            ("/b.ttf", KeptBecause::Languages)
        ]
    );
    assert_eq!(rec.keep[1].characters_only_here, GlyphChange::default());
    assert_eq!(removed(&rec), ["/c.ttf"]);
}

#[test]
fn a_font_only_removed_copies_of_two_groups_hold_is_not_lost() {
    // `/b` and `/d` are removed, each for a copy of its own group, and only
    // they hold `Y`.
    let holding = |path: &str| {
        let mut c = copy(path);
        c.holds = vec![HeldFont {
            name: "Y".into(),
            holders: langs(&["/b.ttc", "/d.ttc"]),
        }];
        c
    };
    let copies = [
        copy("/a.ttf"),
        holding("/b.ttc"),
        copy("/c.ttf"),
        holding("/d.ttc"),
    ];
    let rec = run_groups(
        &copies,
        &[&["/a.ttf", "/b.ttc"], &["/c.ttf", "/d.ttc"]],
        &[],
    );
    assert_eq!(removed(&rec), ["/d.ttc"]);
    assert_eq!(rec.keep[2].because, KeptBecause::LastCopy);
}

#[test]
fn a_copy_no_group_names_is_not_removed_for_one_of_a_group() {
    let rec = run_groups(&[copy("/a.ttf"), copy("/b.ttf")], &[&["/a.ttf"]], &[]);
    assert_eq!(rec.outcome, KeeperOutcome::SeveralFonts);
    assert!(rec.remove.is_empty());
}

/// `list_duplicates` divides a near group as the set of the name does, also
/// when the group holds only some files of the name.
#[test]
fn a_near_group_keeps_a_copy_of_each_font() {
    let mut files: Vec<SetFile> = ["/a.ttf", "/b.ttf", "/c.ttf"]
        .iter()
        .map(|p| file(p, &["X"]))
        .collect();
    for (f, hint) in files.iter_mut().zip(["roman", "roman", "blackletter"]) {
        f.hash = f.path.clone();
        f.faces[0].drawing = Some(drawn(hint));
    }
    let mut groups = [DuplicateGroup {
        kind: DuplicateKind::Near,
        postscript_name: Some("X".into()),
        copies: vec![
            group_copy("/a.ttf", 1),
            group_copy("/b.ttf", 2),
            group_copy("/c.ttf", 3),
        ],
    }];
    apply_to_groups(
        &mut groups,
        &files,
        &HashMap::new(),
        &Characters::new(),
        &KeeperPolicy::default(),
        &[],
        &LanguageNames::default(),
    );
    let got: Vec<(&str, bool)> = groups[0]
        .copies
        .iter()
        .map(|c| (c.path.as_str(), c.keep))
        .collect();
    assert_eq!(got, [("/a.ttf", true), ("/c.ttf", true), ("/b.ttf", false)]);
    let problems: Vec<String> = groups[0].problems().into_iter().map(|p| p.path).collect();
    assert_eq!(problems, ["/b.ttf"]);
}

#[test]
fn a_preview_counts_the_sets_of_several_fonts_on_their_own() {
    let mut several = set_of(&[copy("/a.ttf"), copy("/b.ttf")]);
    several.groups = vec![langs(&["/a.ttf"]), langs(&["/b.ttf"])];
    let one = set_of(&[copy("/c.ttf"), copy("/d.ttf")]);
    let got = preview(
        &[several, one],
        &[],
        &Characters::new(),
        &KeeperPolicy::default(),
        &KeeperPolicy::default(),
        &[],
        &LanguageNames::default(),
    );
    assert_eq!(
        (got.sets, got.with_keeper, got.keep_both, got.several_fonts),
        (2, 1, 0, 1)
    );
}
