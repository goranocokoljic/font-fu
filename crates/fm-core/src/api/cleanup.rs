//! The cleanup requests of [`CoreApi`] (E56.7): plan, apply on a job,
//! cancel, list and undo sessions. The plan is `crate::cleanup`, the apply
//! and undo `crate::resolve::cleanup`; this file reads what they need.

use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;

use fm_api::activation::{
    ActivateRequest, ActivationMode, DeactivateRequest, OutcomeStatus, Target,
};
use fm_api::cleanup::{
    ApplyCleanupRequest, CLEANUP_PLAN_VERSION, CleanupAction, CleanupPlan, CleanupScope,
    CleanupSession, DecideSetRequest, DuplicateDecision, HiddenCopy, MetadataConflict,
    MetadataField, MetadataValue, PlanCleanupRequest, ShowHiddenRequest, TakeBackDecisionRequest,
    UndoCleanupRequest,
};
use fm_api::cleanup_draft::{DuplicateSummary, DuplicateSummaryRequest, PlanDraftRequest};
use fm_api::event::Event;
use fm_api::library::{DuplicateScope, DuplicateSet};
use fm_api::{ActivationService, ApiError, ApiResult, ErrorCode, ErrorKey, FaceId, JobId};

use super::{CoreApi, check_scope, folder_roots, lock};
use crate::activation::ActivationManager;
use crate::index::{MergeField, MergeValue};

fn field(f: MergeField) -> MetadataField {
    match f {
        MergeField::Rating => MetadataField::Rating,
        MergeField::License => MetadataField::License,
        MergeField::Notes => MetadataField::Notes,
    }
}

fn value(v: MergeValue) -> MetadataValue {
    match v {
        MergeValue::Rating(stars) => MetadataValue::Rating { stars },
        MergeValue::License(license, seats) => MetadataValue::License { license, seats },
        MergeValue::Notes(text) => MetadataValue::Notes { text },
    }
}

/// Moves an activation from `leaving` to `kept` through `activation`:
/// deactivates first (one font of a name at a time), then activates; when
/// the kept copy cannot be activated, the leaving copy is activated again.
fn move_activation(
    activation: &ActivationManager,
    leaving: &[FaceId],
    kept: &[FaceId],
    mode: ActivationMode,
) -> Result<(), String> {
    let refused =
        "Its activation could not be moved to the copy that is kept, so it was not moved.";
    activation
        .deactivate(DeactivateRequest {
            target: Some(Target::Faces {
                faces: leaving.to_vec(),
            }),
            except: None,
        })
        .map_err(|_| refused.to_owned())?;
    let activate = |faces: &[FaceId]| {
        activation.activate(ActivateRequest {
            target: Target::Faces {
                faces: faces.to_vec(),
            },
            mode,
            on_conflict: fm_api::activation::ConflictPolicy::KeepExisting,
        })
    };
    let ok = activate(kept).is_ok_and(|outcomes| {
        outcomes
            .iter()
            .all(|o| matches!(o.outcome, OutcomeStatus::Done | OutcomeStatus::Unchanged))
    });
    if ok {
        return Ok(());
    }
    if let Err(e) = activate(leaving) {
        tracing::warn!(error = %e.message, "activating a copy again after a failed activation move");
    }
    Err(refused.to_owned())
}

impl CoreApi {
    pub(super) fn cleanup_plan(&self, req: PlanCleanupRequest) -> ApiResult<CleanupPlan> {
        self.cleanup_plan_with_rows(req).map(|(plan, _)| plan)
    }

    /// The plan, and its sets by their row of the overview (E65.4).
    pub(super) fn cleanup_plan_with_rows(
        &self,
        req: PlanCleanupRequest,
    ) -> ApiResult<(CleanupPlan, fm_api::cleanup_draft::SetRows)> {
        let settings = self.settings.read()?;
        let langs = &settings.my_languages;
        let names = crate::keeper_policy::LanguageNames::load(langs)?;
        // The index is held to read, and free while the plan is made.
        let (reads, roots, active, decided) = {
            let index = self.lock();
            if let CleanupScope::Source { source } = req.scope
                && !index.sources()?.iter().any(|s| s.id == source)
            {
                return Err(ApiError::coded(ErrorKey::SourceNotFound, [("id", source)]));
            }
            (
                index.set_reads()?,
                folder_roots(&index)?,
                index.active_files()?,
                index.decided_answers()?,
            )
        };
        let library = self.duplicate_sets.library(reads);
        let files = &library.files;
        let faces = crate::cleanup::faces_weighed(files, &library.sets, &req);
        let compared = crate::cleanup::faces_compared(files, &library.sets, &req);
        let (facts, characters) = {
            let index = self.lock();
            let facts = if crate::keeper_policy::needs_facts(&settings.keeper_policy, langs) {
                index.copy_facts(&faces)?
            } else {
                HashMap::new()
            };
            (facts, index.face_characters(&compared)?)
        };
        let exists = |p: &str| std::fs::symlink_metadata(p).is_ok();
        let ctx = crate::cleanup::PlanContext {
            files,
            sets: &library.sets,
            roots: &roots,
            facts: &facts,
            characters: &characters,
            active: &active,
            policy: &settings.keeper_policy,
            my_languages: langs,
            names: &names,
            exists: &exists,
            decided: &decided,
        };
        let planned = crate::cleanup::plan(&ctx, &req)?;
        // The metadata conflicts of each set's leaving copies (E56.5).
        let faces_of: HashMap<&str, Vec<FaceId>> = files
            .iter()
            .map(|f| (f.path.as_str(), f.faces.iter().map(|x| x.face).collect()))
            .collect();
        let mut sets: Vec<&str> = Vec::new();
        for f in planned
            .files
            .iter()
            .filter(|f| f.action != CleanupAction::Stays)
        {
            if !sets.contains(&f.set.as_str()) {
                sets.push(&f.set);
            }
        }
        let mut conflicts = Vec::new();
        let index = self.lock();
        for set in sets {
            let group: Vec<_> = planned
                .files
                .iter()
                .filter(|f| f.set == set && f.action != CleanupAction::Stays)
                .collect();
            let kept: BTreeSet<&str> = group
                .iter()
                .flat_map(|f| f.kept.iter().chain(f.also_kept.iter()))
                .map(String::as_str)
                .collect();
            let kept: Vec<FaceId> = kept
                .iter()
                .filter_map(|p| faces_of.get(p))
                .flatten()
                .copied()
                .collect();
            let leaving: Vec<FaceId> = group.iter().flat_map(|f| f.faces.iter().copied()).collect();
            for c in index.merge_plan(&kept, &leaving)?.conflicts {
                conflicts.push(MetadataConflict {
                    set: set.to_owned(),
                    kept_face: c.kept_face,
                    field: field(c.field),
                    default_from: c.default_from,
                    default: value(c.default),
                    other_face: c.other_face,
                    other: value(c.other),
                });
            }
        }
        let planned_at = index.now()?;
        drop(index);
        let frees = planned
            .files
            .iter()
            .filter(|f| f.action == CleanupAction::Trash)
            .fold(0u32, |sum, f| sum.saturating_add(f.size));
        let plan = CleanupPlan {
            version: CLEANUP_PLAN_VERSION,
            planned_at,
            request: req,
            sets: planned.sets,
            files: planned.files,
            conflicts,
            frees,
            my_languages: planned.my_languages,
            answers: Vec::new(),
            draft: None,
        };
        Ok((plan, planned.rows))
    }

    /// Plans the stored draft as one plan (E56.15).
    pub(super) fn cleanup_plan_draft(&self, req: &PlanDraftRequest) -> ApiResult<CleanupPlan> {
        let (draft, reads) = {
            let index = self.lock();
            (index.cleanup_draft()?, index.set_reads()?)
        };
        let sets = self.duplicate_sets.library(reads).sets;
        fm_api::cleanup_draft::plan_draft(&draft, &sets, req, |r| self.cleanup_plan(r))
    }

    /// The duplicates of a scope, counted, without a plan (E56.15).
    pub(super) fn cleanup_summary(
        &self,
        req: &DuplicateSummaryRequest,
    ) -> ApiResult<DuplicateSummary> {
        let reads = {
            let index = self.lock();
            check_scope(&index, &req.scope)?;
            index.set_reads()?
        };
        let library = self.duplicate_sets.library(reads);
        let mut sets: Vec<DuplicateSet> =
            crate::duplicate_sets::of_scope(&library.sets, &req.scope)
                .into_iter()
                .cloned()
                .collect();
        crate::duplicate_sets::mark_scope(&mut sets, &req.scope);
        let faces: Vec<FaceId> = sets
            .iter()
            .flat_map(|s| s.copies.iter().filter_map(|c| c.face))
            .collect();
        let families = self.lock().families_of(&faces)?;
        let in_scope: std::collections::HashSet<&str> = sets
            .iter()
            .flat_map(|s| s.copies.iter().filter(|c| c.in_scope))
            .map(|c| c.path.as_str())
            .collect();
        Ok(DuplicateSummary::from_sets(
            &sets,
            |p| in_scope.contains(p),
            |f| families.get(&f).copied(),
        ))
    }

    pub(super) fn cleanup_apply(&self, req: ApplyCleanupRequest) -> ApiResult<JobId> {
        let resolver = self.resolver()?.clone();
        resolver.check_cleanup(&req)?;
        // A plan of the draft (E56.15): its answers are recorded, and what it
        // holds leaves the draft, before any file moves.
        for a in &req.plan.answers {
            let answered = self.decision_make(DecideSetRequest {
                set: a.set.clone(),
                answer: a.answer,
            });
            if let Err(e) = answered
                && e.code != fm_api::ErrorCode::NotFound
            {
                return Err(e);
            }
        }
        if let Some(planned) = &req.plan.draft {
            let index = self.lock();
            let mut draft = index.cleanup_draft()?;
            draft.take_planned(planned);
            index.set_cleanup_draft(&draft)?;
        }
        let job = JobId(
            self.next_job
                .fetch_add(1, std::sync::atomic::Ordering::Relaxed),
        );
        resolver.register_cleanup(job);
        let activation = self.activation.clone();
        let files = Arc::clone(&self.files);
        let events = Arc::clone(&self.events);
        let spawned = std::thread::Builder::new()
            .name("fm-cleanup".into())
            .spawn(move || {
                let mover = move |leaving: &[FaceId], kept: &[FaceId], mode: ActivationMode| {
                    move_activation(&activation, leaving, kept, mode)
                };
                let result = resolver.apply_cleanup(job, &req, &mover);
                // The next scan reads the moved files' state from the index again.
                *lock(&files) = None;
                if let Err(error) = result {
                    events.send(&Event::JobFailed { job, error });
                }
            });
        if let Err(e) = spawned {
            return Err(ApiError::new(
                ErrorCode::Internal,
                format!("starting the cleanup failed: {e}"),
            ));
        }
        Ok(job)
    }

    pub(super) fn cleanup_cancel(&self, job: JobId) -> ApiResult<()> {
        self.resolver()?.cancel_cleanup(job)
    }

    pub(super) fn cleanup_sessions(&self) -> ApiResult<Vec<CleanupSession>> {
        self.resolver()?.list_sessions()
    }

    pub(super) fn cleanup_undo(&self, req: UndoCleanupRequest) -> ApiResult<CleanupSession> {
        let session = self.resolver()?.undo_session(&req)?;
        *lock(&self.files) = None;
        Ok(session)
    }

    pub(super) fn hidden_list(&self) -> ApiResult<Vec<HiddenCopy>> {
        self.resolver()?.hidden_copies()
    }

    pub(super) fn hidden_show(&self, req: ShowHiddenRequest) -> ApiResult<Vec<HiddenCopy>> {
        let shown = self.resolver()?.show_hidden(&req)?;
        // The next scan reads the shown files' state from the index again.
        *lock(&self.files) = None;
        Ok(shown)
    }

    pub(super) fn decision_make(&self, req: DecideSetRequest) -> ApiResult<DuplicateDecision> {
        let library = self.library_sets()?;
        let set = library
            .sets
            .iter()
            .find(|s| s.id == req.set)
            .ok_or_else(|| ApiError::coded(ErrorKey::DuplicateSetNotFound, [("id", &req.set)]))?;
        // One hash per copy: a new identical copy changes the answer's key.
        let mut hashes: Vec<String> = set.copies.iter().map(|c| c.hash.clone()).collect();
        hashes.sort();
        let mut index = self.lock();
        let id = index.decide_set(&set.id, &hashes, req.answer)?;
        let made = index
            .duplicate_decisions()?
            .into_iter()
            .find(|d| d.id == id)
            .ok_or_else(|| ApiError::coded(ErrorKey::DecisionNotFound, [("id", id)]))?;
        Ok(made)
    }

    pub(super) fn decision_list(&self) -> ApiResult<Vec<DuplicateDecision>> {
        let index = self.lock();
        let mut out = index.duplicate_decisions()?;
        if out.is_empty() {
            return Ok(out);
        }
        // A decision whose set no longer has exactly its files is outdated:
        // the set is listed again.
        let files = index.duplicate_set_files(&crate::duplicate_sets::system_folders())?;
        drop(index);
        let current: std::collections::HashSet<String> =
            crate::duplicate_sets::sets(&files, &DuplicateScope::Library)
                .iter()
                .map(crate::duplicate_sets::set_key)
                .collect();
        for d in &mut out {
            d.outdated = !current.contains(&fm_api::cleanup::decision_key(&d.set, &d.hashes));
        }
        Ok(out)
    }

    pub(super) fn decision_take_back(&self, req: TakeBackDecisionRequest) -> ApiResult<()> {
        Ok(self.lock().take_back_decision(req.decision)?)
    }
}
