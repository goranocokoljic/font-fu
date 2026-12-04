//! Updating a downloaded catalog family (E62.6, ADR 0014): the new files in,
//! the old ones to the trash.
//!
//! Only on request (rule 7): the update compares with the cached list the
//! "Update available" mark came from; its only requests are the files.
//!
//! 1. **Plan.** The files the family's newest download wrote, as its
//!    provenance lists them, go to the trash only while they are in the
//!    download's folder and their bytes still hash as recorded. Any other
//!    file in the folder (one the user put there, or one that changed since)
//!    and a written file the user moved elsewhere is left and named (rule 2).
//! 2. **Fetch.** Every new file is fetched and checked to be a font before
//!    anything on disk changes.
//! 3. **Swap.** The family's active faces are deactivated through the
//!    activation service (a face it cannot deactivate stops the update before
//!    any file moves), the old files go to the OS trash, the new files
//!    are written. A file that cannot go to the trash, or new files that
//!    cannot be saved, put back what was moved and activate the old faces
//!    again: the folder is as it was.
//! 4. **After.** The new files are recorded as the family's download, the
//!    source is rescanned, what the user gave the old faces follows the new
//!    ones by PostScript name, and the faces that were active are activated
//!    again in their mode (rule 3: the app registered them). A step that
//!    fails here is the answer's `error`: the swap is done and announced.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use fm_api::activation::{
    ActivateRequest, ActivationMode, ActivationOutcome, ActivationService, ActiveFace,
    ConflictPolicy, DeactivateRequest, OutcomeStatus, Target,
};
use fm_api::catalog::{
    CatalogDownload, CatalogDownloadFile, CatalogUpdateStatus, LeftFile, LeftReason,
    UpdateCatalogFamilyRequest, UpdateCatalogFamilyResponse,
};
use fm_api::event::Event;
use fm_api::library::{Source, SourceKind};
use fm_api::{ApiError, ApiResult, ErrorKey, FaceId};
use fm_platform::Os;
use fm_platform::paths::is_within;
use fm_platform::trash::{Trash, Trashed};

use super::{CoreApi, not_available};
use crate::catalog::{Downloaded, now_rfc3339, place_fetched};
use crate::error::FmError;
use crate::index::FaceNames;

/// What an update moves and leaves.
#[derive(Debug, Default)]
pub(super) struct UpdatePlan {
    /// The download's files that go to the trash, by path.
    pub trash: Vec<PathBuf>,
    /// The files left where they are.
    pub left: Vec<LeftFile>,
}

/// The blake3 hash of the file at `path` as lowercase hex; `None` when it
/// cannot be read.
fn hash_of(path: &Path) -> Option<String> {
    std::fs::read(path)
        .ok()
        .map(|bytes| blake3::hash(&bytes).to_hex().to_string())
}

fn same(os: Os, a: &Path, b: &Path) -> bool {
    is_within(os, a, b) && is_within(os, b, a)
}

fn shown(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

/// What updating `download`, whose files are in `folder`, moves and leaves
/// (see the [module](self)). Reads the files; changes nothing.
pub(super) fn plan_update(os: Os, download: &CatalogDownload, folder: &Path) -> UpdatePlan {
    let mut plan = UpdatePlan::default();
    let mut taken: Vec<PathBuf> = Vec::new();
    for file in &download.files {
        // Where the library has the file now, else where it was written.
        let now = file
            .path
            .as_ref()
            .map_or_else(|| folder.join(&file.name), PathBuf::from);
        if !now.is_file() {
            // Gone: the user removed it; nothing to move or to name.
            continue;
        }
        let inside = now.parent().is_some_and(|dir| same(os, dir, folder));
        let reason = if !inside {
            Some(LeftReason::Moved)
        } else if hash_of(&now).as_deref() != Some(file.hash.as_str()) {
            Some(LeftReason::Changed)
        } else {
            None
        };
        match reason {
            None => plan.trash.push(now.clone()),
            Some(reason) => plan.left.push(LeftFile {
                path: shown(&now),
                reason,
            }),
        }
        taken.push(now);
    }
    // Every other file of the folder is not the download's. The app's own
    // dot files (a temporary `.part`) and the OS's (`.DS_Store`) are not
    // the user's fonts and are not named.
    let mut others: Vec<PathBuf> = std::fs::read_dir(folder)
        .map(|entries| {
            entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.is_file())
                .filter(|p| {
                    p.file_name()
                        .is_some_and(|n| !n.to_string_lossy().starts_with('.'))
                })
                .filter(|p| !taken.iter().any(|t| same(os, t, p)))
                .collect()
        })
        .unwrap_or_default();
    others.sort();
    plan.left.extend(others.into_iter().map(|p| LeftFile {
        path: shown(&p),
        reason: LeftReason::NotDownloaded,
    }));
    plan.trash.sort();
    plan
}

impl CoreApi {
    /// [`fm_api::CatalogService::update_catalog_family`].
    pub(super) fn update_family(
        &self,
        req: UpdateCatalogFamilyRequest,
    ) -> ApiResult<UpdateCatalogFamilyResponse> {
        let catalogs = self.catalogs()?;
        let os = Os::current();
        let recorded = self
            .lock()
            .catalog_downloads()?
            .into_iter()
            .find(|d| d.catalog == req.id && d.family == req.family)
            .ok_or_else(|| {
                ApiError::coded(
                    ErrorKey::CatalogNotDownloaded,
                    [
                        ("family", req.family.clone()),
                        ("catalog", req.id.to_string()),
                    ],
                )
            })?;
        catalogs.ensure_enabled(req.id)?;
        let to_version = catalogs
            .check_updates(std::slice::from_ref(&recorded), false)?
            .into_iter()
            .find(|u| u.status == CatalogUpdateStatus::UpdateAvailable)
            .map(|u| u.available_version)
            .ok_or_else(|| {
                ApiError::coded(
                    ErrorKey::CatalogNoUpdate,
                    [
                        ("catalog", req.id.to_string()),
                        ("family", req.family.clone()),
                    ],
                )
            })?;
        let folder = PathBuf::from(&recorded.folder);
        let plan = plan_update(os, &recorded, &folder);
        let old_faces = self.faces_at(os, &plan.trash)?;
        let was_active: Vec<ActiveFace> = {
            let old: HashSet<FaceId> = old_faces.iter().copied().collect();
            self.activation
                .list_active()?
                .into_iter()
                .filter(|a| old.contains(&a.face))
                .collect()
        };
        let mut answer = UpdateCatalogFamilyResponse {
            catalog: req.id,
            family: req.family.clone(),
            from_version: recorded.version.clone(),
            to_version: to_version.clone(),
            trashed: plan.trash.iter().map(|p| shown(p)).collect(),
            left: plan.left.clone(),
            active: u32::try_from(was_active.len()).unwrap_or(u32::MAX),
            dry_run: req.dry_run,
            download: None,
            faces: Vec::new(),
            outcomes: Vec::new(),
            missing_styles: Vec::new(),
            skipped: Vec::new(),
            error: None,
        };
        if req.dry_run {
            return Ok(answer);
        }
        let trash = self
            .trash
            .as_ref()
            .ok_or_else(|| not_available(ErrorKey::TrashNotAvailable))?;
        let source = self.update_source(os, &recorded, &folder)?;

        // 2. Fetch: a failure here changes nothing.
        let fetched = catalogs.fetch(req.id, &req.family, recorded.kind)?;

        // 3. Swap.
        let old_names = self.lock().face_names(&old_faces)?;
        self.deactivate_faces(&req.family, &was_active, &old_names)?;
        let mut moved: Vec<Trashed> = Vec::with_capacity(plan.trash.len());
        for path in &plan.trash {
            match trash.trash(path) {
                Ok(item) => moved.push(item),
                Err(e) => {
                    self.put_back(trash.as_ref(), &moved, &was_active);
                    let name = path
                        .file_name()
                        .map_or_else(|| shown(path), |n| n.to_string_lossy().into_owned());
                    return Err(FmError::coded(
                        ErrorKey::CatalogUpdateNotTrashed,
                        [
                            ("family", req.family.clone()),
                            ("file", name),
                            ("reason", e.message().to_owned()),
                        ],
                    )
                    .with_detail(e.detail)
                    .into());
                }
            }
        }
        let placed = match place_fetched(&folder, &req.family, fetched) {
            Ok(placed) => placed,
            Err(e) => {
                self.put_back(trash.as_ref(), &moved, &was_active);
                // The download's own reason, without its "could not be
                // downloaded" sentence around it.
                let reason = e
                    .params()
                    .get("reason")
                    .cloned()
                    .unwrap_or_else(|| e.message().to_owned());
                let mut error = FmError::coded(
                    ErrorKey::CatalogUpdateNotSaved,
                    [("family", req.family.clone()), ("reason", reason)],
                );
                if let Some(detail) = e.detail() {
                    error = error.with_detail(detail.to_owned());
                }
                return Err(error.into());
            }
        };
        answer.skipped.clone_from(&placed.skipped);
        answer.error = placed.stopped.clone().map(ApiError::from);

        // 4. After. The files are swapped: a step that fails from here on is
        // the answer's `error`, and the faces that were active are activated
        // again whatever happened before (rule 3: the app registered them).
        let download = self.record_update(&req, &source, &placed, &mut answer);
        if let Err(e) = self.scan_and_wait(&source) {
            tracing::warn!(error = %e, "catalog update: rescan failed");
            answer.error.get_or_insert(e);
        }
        let new_paths: Vec<PathBuf> = placed.written.iter().map(|f| f.path.clone()).collect();
        let found = self.faces_at(os, &new_paths).and_then(|faces| {
            let names = self.lock().face_names(&faces)?;
            Ok((faces, names))
        });
        let (new_faces, pairs) = match found {
            Ok((new_faces, new_names)) => {
                let by_name: HashMap<&str, FaceId> = new_names
                    .iter()
                    .map(|n| (n.postscript_name.as_str(), n.face))
                    .collect();
                let mut pairs = Vec::new();
                for old in &old_names {
                    match by_name.get(old.postscript_name.as_str()) {
                        Some(&new) => pairs.push((old.face, new)),
                        None => answer.missing_styles.push(old.name.clone()),
                    }
                }
                answer.missing_styles.sort();
                answer.missing_styles.dedup();
                (new_faces, pairs)
            }
            Err(e) => {
                // The new faces are not known: the active ones cannot be
                // activated again; each is named with the reason.
                answer
                    .outcomes
                    .extend(was_active.iter().map(|a| ActivationOutcome {
                        face: a.face,
                        outcome: OutcomeStatus::Failed { error: e.clone() },
                    }));
                answer.error.get_or_insert(e);
                (Vec::new(), Vec::new())
            }
        };
        match self.lock().carry_face_meta(&pairs) {
            Ok(changed) => self.updated(&changed),
            Err(e) => {
                tracing::warn!(error = %e, "catalog update: user data not carried");
                answer.error.get_or_insert(e.into());
            }
        }
        let (outcomes, failed) = self.activate_again(&was_active, &pairs);
        answer.outcomes.extend(outcomes);
        if let Some(e) = failed {
            answer.error.get_or_insert(e);
        }
        answer.faces = new_faces;
        answer.download = Some(download);
        self.send(Event::CatalogFamilyUpdated {
            catalog: req.id,
            family: req.family,
            version: to_version,
        });
        Ok(answer)
    }

    /// The source to rescan after an update: the one the download recorded,
    /// else the watched source the folder is in.
    fn update_source(
        &self,
        os: Os,
        download: &CatalogDownload,
        folder: &Path,
    ) -> ApiResult<Source> {
        let sources = self.lock().sources()?;
        sources
            .iter()
            .find(|s| s.id == download.source && is_within(os, folder, Path::new(&s.path)))
            .or_else(|| {
                sources.iter().find(|s| {
                    s.kind == SourceKind::Watched && is_within(os, folder, Path::new(&s.path))
                })
            })
            .cloned()
            .ok_or_else(|| ApiError::of(ErrorKey::DownloadNotAddedFolder))
    }

    /// Records the new files as the family's download; a provenance that
    /// cannot be recorded is the answer's `error` (the files are on disk
    /// and rescanned either way).
    fn record_update(
        &self,
        req: &UpdateCatalogFamilyRequest,
        source: &Source,
        placed: &Downloaded,
        answer: &mut UpdateCatalogFamilyResponse,
    ) -> CatalogDownload {
        let at = now_rfc3339();
        if !placed.written.is_empty()
            && let Err(e) =
                self.lock()
                    .record_catalog_download(req.id, &req.family, source.id, &at, placed)
        {
            tracing::warn!(error = %e, "catalog update provenance not recorded");
            answer.error.get_or_insert_with(|| e.into());
        }
        let mut files: Vec<CatalogDownloadFile> = placed
            .written
            .iter()
            .map(|f| CatalogDownloadFile {
                name: f.name.clone(),
                hash: blake3::Hash::from_bytes(f.hash).to_hex().to_string(),
                path: Some(shown(&f.path)),
            })
            .collect();
        files.sort_by(|a, b| a.name.cmp(&b.name));
        CatalogDownload {
            catalog: req.id,
            family: req.family.clone(),
            catalog_family_id: placed.family_id.clone(),
            version: placed.version.clone(),
            kind: placed.kind,
            downloaded_at: at,
            source: source.id,
            folder: shown(&placed.folder),
            files,
        }
    }

    /// Deactivates `active` through the activation service. A face the
    /// service could not deactivate stops the update before any file moves:
    /// the faces it did deactivate are activated again, and the error names
    /// the face (`names`) that is still registered.
    fn deactivate_faces(
        &self,
        family: &str,
        active: &[ActiveFace],
        names: &[FaceNames],
    ) -> ApiResult<()> {
        if active.is_empty() {
            return Ok(());
        }
        let outcomes = self.activation.deactivate(DeactivateRequest {
            target: Some(Target::Faces {
                faces: active.iter().map(|a| a.face).collect(),
            }),
            except: None,
        })?;
        let Some(stuck) = outcomes
            .iter()
            .find(|o| !matches!(o.outcome, OutcomeStatus::Done | OutcomeStatus::Unchanged))
        else {
            return Ok(());
        };
        let off: Vec<ActiveFace> = active
            .iter()
            .filter(|a| {
                outcomes
                    .iter()
                    .any(|o| o.face == a.face && o.outcome == OutcomeStatus::Done)
            })
            .cloned()
            .collect();
        let pairs: Vec<(FaceId, FaceId)> = off.iter().map(|a| (a.face, a.face)).collect();
        if let (_, Some(e)) = self.activate_again(&off, &pairs) {
            tracing::warn!(error = %e, "update: faces not activated again");
        }
        let font = names
            .iter()
            .find(|n| n.face == stuck.face)
            .map_or_else(|| stuck.face.0.to_string(), |n| n.name.clone());
        let reason = match &stuck.outcome {
            OutcomeStatus::Failed { error } => error.message.clone(),
            OutcomeStatus::Skipped { reason } => reason.clone(),
            _ => String::new(),
        };
        Err(ApiError::coded(
            ErrorKey::CatalogUpdateNotDeactivated,
            [
                ("family", family.to_owned()),
                ("font", font),
                ("reason", reason),
            ],
        ))
    }

    /// Puts the files `moved` back from the trash and activates `active`
    /// again, each in its mode: an update that failed leaves the folder as
    /// it was. A file that cannot be put back is logged; it is in the trash.
    fn put_back(&self, trash: &dyn Trash, moved: &[Trashed], active: &[ActiveFace]) {
        for item in moved.iter().rev() {
            if let Err(e) = trash.restore(item) {
                tracing::warn!(path = %item.original.display(), error = ?e, "update: file not put back");
            }
        }
        let pairs: Vec<(FaceId, FaceId)> = active.iter().map(|a| (a.face, a.face)).collect();
        if let (_, Some(e)) = self.activate_again(active, &pairs) {
            tracing::warn!(error = %e, "update: faces not activated again");
        }
    }

    /// Activates the new face of each `(old, new)` pair whose old face was
    /// in `active`, in the old face's mode, with the conflict policy of the
    /// settings. Each mode is its own request: one that fails does not stop
    /// the other, and its faces are answered `Failed` with the reason, which
    /// is also the second value.
    fn activate_again(
        &self,
        active: &[ActiveFace],
        pairs: &[(FaceId, FaceId)],
    ) -> (Vec<ActivationOutcome>, Option<ApiError>) {
        let on_conflict = match self.settings.read() {
            Ok(settings) => settings.on_conflict,
            Err(e) => {
                tracing::warn!(error = %e, "update: settings not read; the default conflict policy");
                ConflictPolicy::default()
            }
        };
        let mut outcomes = Vec::new();
        let mut failed = None;
        for mode in [ActivationMode::Session, ActivationMode::Permanent] {
            let faces: Vec<FaceId> = pairs
                .iter()
                .filter(|(old, _)| active.iter().any(|a| a.face == *old && a.mode == mode))
                .map(|(_, new)| *new)
                .collect();
            if faces.is_empty() {
                continue;
            }
            match self.activation.activate(ActivateRequest {
                target: Target::Faces {
                    faces: faces.clone(),
                },
                mode,
                on_conflict,
            }) {
                Ok(done) => outcomes.extend(done),
                Err(e) => {
                    outcomes.extend(faces.into_iter().map(|face| ActivationOutcome {
                        face,
                        outcome: OutcomeStatus::Failed { error: e.clone() },
                    }));
                    failed.get_or_insert(e);
                }
            }
        }
        (outcomes, failed)
    }
}
