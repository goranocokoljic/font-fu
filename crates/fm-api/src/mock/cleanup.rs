//! The mock's cleanup plan (E56.7). The mock has no index, no disk and no
//! facts of the copies, so it plans as fm-core does with none: each set's
//! keeper is the user's pick or [`DuplicateGroup::choose_keeper`]'s, a
//! system copy and an active copy stay (an active identical copy can move
//! its activation), a file another set keeps stays, and a folder pair plans
//! the identical copies of the removed side only. As in fm-core each group
//! of copies that draw alike has its own keeper, and a copy with characters
//! the kept copies lack stays (E65.4). fm-core adds the language guard, the
//! policy and the disk.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::path::Path;

use crate::ErrorKey;
use crate::activation::ActivationMode;
use crate::cleanup::{
    ActivationMove, CleanupAction, CleanupFile, CleanupScope, PlanCleanupRequest, RemoveAs,
    StayReason,
};
use crate::library::{
    CHARACTER_ALLOWANCE, DuplicateCopy, DuplicateGroup, DuplicateKind, DuplicateLevel,
    DuplicateSet, DuplicateSetCopy, character_counts,
};
use crate::mock::duplicate_sets::SetFile;
use crate::{ApiError, ApiResult, ErrorCode, FaceId};

/// `copies` outside the system folders, best first by
/// [`DuplicateGroup::choose_keeper`]: the first is the keeper.
pub(super) fn ranked(copies: &[DuplicateSetCopy]) -> Vec<String> {
    let mut group = DuplicateGroup {
        kind: DuplicateKind::Exact,
        postscript_name: None,
        copies: copies
            .iter()
            .filter(|c| !c.system)
            .map(|c| DuplicateCopy {
                path: c.path.clone(),
                size: c.size,
                hash: c.hash.clone(),
                face: c.face,
                version: c.version.clone(),
                source: c.source,
                in_library_folder: c.in_library_folder,
                keep: false,
            })
            .collect(),
    };
    group.choose_keeper();
    group.copies.into_iter().map(|c| c.path).collect()
}

/// What a set keeps: per copy the keeper of its group, and why a copy that
/// is kept stays.
#[derive(Default)]
struct Answer {
    keepers: HashMap<String, String>,
    keep: HashMap<String, (StayReason, String)>,
}

/// The copies `set` keeps, group by group; `picks` are the user's keepers.
fn answer(
    set: &DuplicateSet,
    picks: &[&str],
    characters: &HashMap<FaceId, &BTreeSet<char>>,
) -> Answer {
    let mut out = Answer::default();
    let whole = vec![set.copies.iter().map(|c| c.path.clone()).collect()];
    let groups: &[Vec<String>] = if set.several_fonts() {
        &set.groups
    } else {
        &whole
    };
    for group in groups {
        let copies: Vec<DuplicateSetCopy> = set
            .copies
            .iter()
            .filter(|c| group.contains(&c.path))
            .cloned()
            .collect();
        let of = |path: &str| -> BTreeSet<char> {
            copies
                .iter()
                .find(|c| c.path == path)
                .and_then(|c| characters.get(&c.face?))
                .map(|chars| {
                    let counts = |c: &char| character_counts(*c);
                    chars.iter().copied().filter(counts).collect()
                })
                .unwrap_or_default()
        };
        let mut left = ranked(&copies);
        let pick = picks.iter().find(|p| group.iter().any(|g| g == *p));
        let Some(keeper) = pick
            .map(|p| (*p).to_owned())
            .or_else(|| left.first().cloned())
        else {
            continue;
        };
        for path in group {
            out.keepers.insert(path.clone(), keeper.clone());
        }
        let why = if set.several_fonts() && group.len() == 1 {
            (StayReason::LastCopy, DRAWS_DIFFERENTLY.to_owned())
        } else {
            (StayReason::Keeper, sentence(StayReason::Keeper).to_owned())
        };
        out.keep.insert(keeper.clone(), why);
        left.retain(|p| *p != keeper);
        // The character guard: the copy with the most characters no kept
        // copy has stays, until no copy has more than the allowance.
        let mut held = of(&keeper);
        for c in copies.iter().filter(|c| c.system) {
            held.extend(of(&c.path));
        }
        loop {
            let mut richest: Option<(String, usize)> = None;
            for path in &left {
                let n = of(path).difference(&held).count();
                if n > CHARACTER_ALLOWANCE && richest.as_ref().is_none_or(|(_, most)| n > *most) {
                    richest = Some((path.clone(), n));
                }
            }
            let Some((path, n)) = richest else { break };
            held.extend(of(&path));
            left.retain(|p| *p != path);
            out.keep.insert(
                path,
                (
                    StayReason::LastCopy,
                    format!("Kept: it has {n} characters the kept copy does not have."),
                ),
            );
        }
    }
    out
}

/// Why the only copy of its group in a set of several fonts stays (E65.4).
const DRAWS_DIFFERENTLY: &str = "Kept: it draws differently from the other copies of this name.";

/// A plan that names a set that is gone: `duplicateSet.gone`, refused as an
/// invalid plan (`InvalidRequest`, as fm-core's planner answers; the CLI
/// exits 2) while the draft answers `NotFound` for the same sentence.
fn plan_set_gone(set: &str) -> ApiError {
    let mut e = ApiError::coded(ErrorKey::DuplicateSetGone, [("set", set)]);
    e.code = ErrorCode::InvalidRequest;
    e
}

fn name(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map_or_else(|| path.to_owned(), |n| n.to_string_lossy().into_owned())
}

fn sentence(reason: StayReason) -> &'static str {
    match reason {
        StayReason::Keeper => "Stays: it is the copy that is kept.",
        StayReason::Active => "Stays: this copy is active. Deactivate it first, then move it.",
        StayReason::System => "Stays: in a system font folder. Font Fu never moves system fonts.",
        StayReason::KeptByOtherSet => {
            "Stays: this file also holds another font, and that font's copy here is kept."
        }
        StayReason::OutsideScope => "Stays: it is outside the folder or source you clean up.",
        StayReason::OnlyHere => "Stays: it has no copy in the folder that is kept.",
        _ => "Stays.",
    }
}

/// The files of a plan of `req` over the library's sets `all`; `in_scope`
/// says whether a copy can leave, `active` which files are active. `files`
/// holds the characters of the faces.
pub(super) fn plan(
    all: &[DuplicateSet],
    files: &[SetFile],
    req: &PlanCleanupRequest,
    active: &HashMap<String, ActivationMode>,
    in_scope: &dyn Fn(&str) -> bool,
) -> ApiResult<(u32, Vec<CleanupFile>)> {
    for k in &req.keepers {
        let set = all
            .iter()
            .find(|s| s.id == k.set)
            .ok_or_else(|| plan_set_gone(&k.set))?;
        if !set.copies.iter().any(|c| c.path == k.keep) {
            return Err(ApiError::coded(
                ErrorKey::DuplicateSetNotACopy,
                [("path", &k.keep), ("set", &k.set)],
            ));
        }
    }
    let characters: HashMap<FaceId, &BTreeSet<char>> = files
        .iter()
        .flat_map(|f| f.faces.iter().map(|x| (x.face, &x.characters)))
        .collect();
    let answer_of = |set: &DuplicateSet| {
        let picks: Vec<&str> = req
            .keepers
            .iter()
            .filter(|k| k.set == set.id)
            .map(|k| k.keep.as_str())
            .collect();
        answer(set, &picks, &characters)
    };
    let leave = match req.remove_as {
        RemoveAs::Trash => (CleanupAction::Trash, "Goes to the trash"),
        RemoveAs::Hide => (CleanupAction::Hide, "Is hidden"),
    };
    let row = |set: &DuplicateSet, c: &DuplicateSetCopy, kept: Option<String>| CleanupFile {
        path: c.path.clone(),
        size: c.size,
        hash: c.hash.clone(),
        faces: c.face.into_iter().collect(),
        set: set.id.clone(),
        level: set.level,
        action: CleanupAction::Stays,
        reason: None,
        kept,
        also_kept: Vec::new(),
        sentence: String::new(),
        activation: None,
    };
    if let CleanupScope::FolderPair { keep, remove, .. } = &req.scope {
        if keep == remove {
            return Err(ApiError::of(ErrorKey::FolderPairSameFolder));
        }
        let under = |p: &str, dir: &str| Path::new(p).starts_with(dir);
        let mut files = Vec::new();
        let mut seen = HashSet::new();
        let mut sets = BTreeSet::new();
        for set in all {
            for c in set.copies.iter().filter(|c| under(&c.path, remove)) {
                let twin = set
                    .copies
                    .iter()
                    .find(|o| o.hash == c.hash && under(&o.path, keep));
                if !seen.insert(c.path.clone()) {
                    continue;
                }
                let mut r = row(set, c, twin.map(|t| t.path.clone()));
                match twin {
                    Some(t) if !c.system && !active.contains_key(&c.path) => {
                        r.action = leave.0;
                        r.sentence = format!("{}; {} stays in {keep}.", leave.1, name(&t.path));
                        sets.insert(set.id.clone());
                    }
                    Some(_) => {
                        let why = if c.system {
                            StayReason::System
                        } else {
                            StayReason::Active
                        };
                        r.reason = Some(why);
                        r.sentence = sentence(why).to_owned();
                    }
                    None => {
                        r.reason = Some(StayReason::OnlyHere);
                        r.sentence = sentence(StayReason::OnlyHere).to_owned();
                    }
                }
                files.push(r);
            }
        }
        files.sort_by(|a, b| a.set.cmp(&b.set).then_with(|| a.path.cmp(&b.path)));
        return Ok((u32::try_from(sets.len()).unwrap_or(u32::MAX), files));
    }
    let selected: Vec<&DuplicateSet> = match &req.scope {
        CleanupScope::Sets { ids } => {
            let mut out: Vec<&DuplicateSet> = Vec::new();
            for id in ids {
                let s = all
                    .iter()
                    .find(|s| s.id == *id)
                    .ok_or_else(|| plan_set_gone(id))?;
                if !out.iter().any(|o| o.id == s.id) {
                    out.push(s);
                }
            }
            out
        }
        _ => all
            .iter()
            .filter(|s| s.copies.iter().any(|c| in_scope(&c.path)))
            .collect(),
    };
    let mut files = Vec::new();
    let mut seen = HashSet::new();
    for set in &selected {
        let decided = answer_of(set);
        for c in &set.copies {
            if !seen.insert(c.path.clone()) {
                continue;
            }
            let kept = decided.keepers.get(&c.path).cloned();
            let mut r = row(set, c, kept.clone());
            let kept_elsewhere = c.other_sets.iter().any(|o| {
                all.iter()
                    .find(|s| s.id == *o)
                    .is_some_and(|s| answer_of(s).keep.contains_key(&c.path))
            });
            let why = if let Some((reason, _)) = decided.keep.get(&c.path) {
                Some(*reason)
            } else if c.system || kept.is_none() {
                Some(StayReason::System)
            } else if !in_scope(&c.path) {
                Some(StayReason::OutsideScope)
            } else if kept_elsewhere {
                Some(StayReason::KeptByOtherSet)
            } else if let Some(&mode) = active.get(&c.path) {
                if set.level == DuplicateLevel::Identical {
                    r.activation = Some(ActivationMove {
                        to: kept.clone().unwrap_or_default(),
                        mode,
                        planned: req.move_activations,
                    });
                }
                (!(req.move_activations && set.level == DuplicateLevel::Identical))
                    .then_some(StayReason::Active)
            } else {
                None
            };
            match why {
                Some(why) => {
                    r.reason = Some(why);
                    r.sentence = decided
                        .keep
                        .get(&c.path)
                        .map_or_else(|| sentence(why).to_owned(), |(_, said)| said.clone());
                }
                None => {
                    r.action = leave.0;
                    r.sentence = format!(
                        "{}; {} stays.",
                        leave.1,
                        kept.as_deref().map(name).unwrap_or_default()
                    );
                }
            }
            files.push(r);
        }
    }
    Ok((u32::try_from(selected.len()).unwrap_or(u32::MAX), files))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::SourceId;
    use crate::common::FontFormat;
    use crate::library::DuplicateScope;
    use crate::mock::duplicate_sets::{SetFace, sets};

    fn file(path: &str, hash: &str, face: u32, name: &str, version: &str, system: bool) -> SetFile {
        SetFile {
            path: path.to_owned(),
            size: 10,
            hash: hash.to_owned(),
            format: Some(FontFormat::Ttf),
            source: SourceId(1),
            in_library_folder: false,
            system,
            faces: vec![SetFace {
                face: FaceId(face),
                name: name.to_owned(),
                version: Some(version.to_owned()),
                drawing: None,
                characters: BTreeSet::new(),
            }],
        }
    }

    #[test]
    fn the_mock_plans_the_keeper_rule_with_active_and_system_copies_staying() {
        let files = vec![
            file("/a/A.ttf", "a", 1, "A", "1.0", false),
            file("/z/A.ttf", "a", 2, "A", "1.0", false),
            file("/a/B.ttf", "b", 3, "B", "1.0", false),
            file("/z/B.ttf", "b", 4, "B", "1.0", false),
            file("/sys/C.ttf", "c", 5, "C", "1.0", true),
            file("/z/C.ttf", "c", 6, "C", "1.0", false),
        ];
        let all = sets(&files, &DuplicateScope::Library);
        let active: HashMap<String, ActivationMode> =
            [("/z/B.ttf".to_owned(), ActivationMode::Session)].into();
        let (n, rows) = plan(
            &all,
            &files,
            &PlanCleanupRequest::default(),
            &active,
            &|_| true,
        )
        .expect("plan");
        assert_eq!(n, 3);
        let of = |p: &str| {
            let r = rows.iter().find(|r| r.path == p).expect("row");
            (r.action, r.reason)
        };
        assert_eq!(
            of("/a/A.ttf"),
            (CleanupAction::Stays, Some(StayReason::Keeper))
        );
        assert_eq!(of("/z/A.ttf"), (CleanupAction::Trash, None));
        assert_eq!(
            of("/z/B.ttf"),
            (CleanupAction::Stays, Some(StayReason::Active))
        );
        assert!(
            rows.iter()
                .find(|r| r.path == "/z/B.ttf")
                .and_then(|r| r.activation.as_ref())
                .is_some()
        );
        assert_eq!(
            of("/sys/C.ttf"),
            (CleanupAction::Stays, Some(StayReason::System))
        );
        assert_eq!(
            of("/z/C.ttf"),
            (CleanupAction::Stays, Some(StayReason::Keeper))
        );
    }
}
