//! Updating a downloaded catalog family (E62.6): the new files in, the old
//! ones to the trash, what the user gave the faces kept.
//!
//! The Lato fixture server serves Cagliostro Regular as `Lato-Regular.ttf`
//! and Asul Bold as `Lato-Bold.ttf`. The "new version" server lists a
//! later date and serves a Cagliostro Regular with other bytes (the same
//! PostScript name) and no bold: the bold style is gone in it.

use fm_api::catalog::{
    CatalogId, CatalogUpdateStatus, LeftReason, UpdateCatalogFamilyRequest,
    UpdateCatalogFamilyResponse,
};
use fm_api::organization::{QuickCollectionRequest, TagFacesRequest};

use super::*;
use crate::catalog::tests::{fixture, index_fixture, lato_font};
use crate::test_support::LocalServer;

const GOOGLE: CatalogId = CatalogId::GoogleFonts;
const NEW_VERSION: &str = "2026-11-30";

/// Cagliostro Regular with other bytes: a font, the same PostScript name.
fn new_regular() -> Vec<u8> {
    let mut bytes = lato_font("regular");
    bytes.extend_from_slice(&[0; 16]);
    bytes
}

/// The catalog after an update: a later date for Lato, and `regular` as its
/// only static file, named `name`.
fn new_version_server(name: &'static str, regular: Vec<u8>) -> LocalServer {
    LocalServer::start_with(move |base| {
        let index = String::from_utf8(index_fixture())
            .expect("utf-8 index")
            .replace("2025-09-16", NEW_VERSION);
        let list = format!(
            r#"{{"manifest":{{"files":[],"fileRefs":[
 {{"filename":"static/{name}","url":"{base}/f/regular"}},
 {{"filename":"Lato[wght].ttf","url":"{base}/f/variable"}}]}}}}"#
        );
        vec![
            ("/metadata/fonts".to_owned(), 200, index.into_bytes()),
            (
                "/download/list?family=Lato".to_owned(),
                200,
                list.into_bytes(),
            ),
            ("/f/regular".to_owned(), 200, regular.clone()),
            (
                "/f/variable".to_owned(),
                200,
                fixture("fonts/google-repo/castoro/Castoro[wght].ttf"),
            ),
        ]
    })
}

struct Updating {
    lib: Lib,
    source: Source,
    trash: Arc<MockTrash>,
    folder: PathBuf,
    /// The server of the new version; it serves while the test runs.
    _server: LocalServer,
}

impl Updating {
    /// Lato downloaded into a scanned library at 2025-09-16, then the
    /// catalog refreshed from a server that has `regular` at a later date.
    fn new(label: &str, regular: Vec<u8>) -> Self {
        Self::named(label, "Lato-Regular.ttf", regular)
    }

    /// As [`Self::new`], the new regular file named `name`.
    fn named(label: &str, name: &'static str, regular: Vec<u8>) -> Self {
        let (lib, source, _old) = downloading(label);
        download_lato(&lib, source.id);
        let server = new_version_server(name, regular);
        let trash = Arc::new(MockTrash::new(lib.dir.path().join("trash")));
        let catalogs = Catalogs::new(
            lib.paths.data.join(CATALOGS_DIR),
            Arc::new(crate::catalog::HttpFetcher::new()),
            vec![Arc::new(GoogleFonts::with_base_url(server.base()))],
        );
        let lib = Lib {
            api: lib
                .api
                .with_catalogs(catalogs)
                .with_trash(Arc::clone(&trash) as Arc<dyn Trash>),
            ..lib
        };
        let folder = lib.root.join("Lato");
        Self {
            lib,
            source,
            trash,
            folder,
            _server: server,
        }
    }

    /// Refreshes the catalog: the update check then reports Lato.
    fn refreshed(self) -> Self {
        self.lib
            .api
            .refresh_catalog(CatalogRef { id: GOOGLE })
            .expect("refresh");
        self
    }

    fn update(&self, dry_run: bool) -> ApiResult<UpdateCatalogFamilyResponse> {
        self.lib
            .api
            .update_catalog_family(UpdateCatalogFamilyRequest {
                id: GOOGLE,
                family: "Lato".into(),
                dry_run,
            })
    }

    /// The live face of the file `name` in the family folder.
    fn face(&self, name: &str) -> FaceId {
        let path = self.folder.join(name);
        self.lib
            .api
            .faces_at(fm_platform::Os::current(), &[path])
            .expect("faces")
            .first()
            .copied()
            .unwrap_or_else(|| panic!("no face for {name}"))
    }

    /// The names of the files in the mock trash (`3-Lato-Bold.ttf` →
    /// `Lato-Bold.ttf`), sorted.
    fn trashed(&self) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(self.trash.dir())
            .map(|dir| {
                dir.flatten()
                    .map(|e| e.file_name().to_string_lossy().into_owned())
                    .filter(|n| !n.ends_with(".info"))
                    .map(|n| {
                        n.split_once('-')
                            .map_or(n.clone(), |(_, rest)| rest.to_owned())
                    })
                    .collect()
            })
            .unwrap_or_default();
        names.sort();
        names
    }

    fn in_folder(&self) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(&self.folder)
            .expect("folder")
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| !n.starts_with('.'))
            .collect();
        names.sort();
        names
    }
}

fn activate(lib: &Lib, face: FaceId, mode: ActivationMode) {
    let outcomes = lib
        .api
        .activate(ActivateRequest {
            target: Target::Faces { faces: vec![face] },
            mode,
            on_conflict: ConflictPolicy::default(),
        })
        .expect("activate");
    assert!(
        outcomes.iter().all(|o| o.outcome == OutcomeStatus::Done),
        "{outcomes:?}"
    );
}

#[test]
fn an_update_trashes_the_downloaded_files_writes_the_new_ones_and_keeps_what_the_user_gave() {
    // A new file name: the new face is a new face, and takes over.
    let up = Updating::named("catalog-update-happy", "Lato-Book.ttf", new_regular()).refreshed();
    let lib = &up.lib;
    let updates = lib
        .api
        .check_updates(CheckUpdatesRequest { cached_only: true })
        .expect("check");
    assert!(
        updates.iter().any(|u| u.family == "Lato"
            && u.status == CatalogUpdateStatus::UpdateAvailable
            && u.available_version.as_deref() == Some(NEW_VERSION)),
        "{updates:?}"
    );

    // What the user gave the faces, and both active, in two modes.
    let regular = up.face("Lato-Regular.ttf");
    let bold = up.face("Lato-Bold.ttf");
    lib.api
        .tag_faces(TagFacesRequest {
            faces: vec![regular],
            tags: vec!["poster".into()],
            families: Vec::new(),
        })
        .expect("tag");
    lib.api
        .update_user_meta(UserMetaUpdate {
            faces: vec![regular],
            families: Vec::new(),
            favorite: None,
            rating: Some(4),
            notes: None,
        })
        .expect("rate");
    lib.api
        .add_to_quick_collection(QuickCollectionRequest {
            faces: vec![regular],
        })
        .expect("quick");
    activate(lib, regular, ActivationMode::Permanent);
    activate(lib, bold, ActivationMode::Session);
    // A file the download did not write.
    std::fs::write(up.folder.join("notes.txt"), b"mine").expect("own file");

    let rx = lib.api.subscribe();
    let got = up.update(false).expect("update");
    assert!(!got.dry_run);
    assert_eq!(got.from_version.as_deref(), Some("2025-09-16"));
    assert_eq!(got.to_version.as_deref(), Some(NEW_VERSION));
    assert_eq!(got.active, 2);
    assert_eq!(got.trashed.len(), 2, "{got:?}");
    assert_eq!(
        up.trashed(),
        vec!["Lato-Bold.ttf".to_owned(), "Lato-Regular.ttf".to_owned()]
    );
    assert_eq!(got.left.len(), 1, "{got:?}");
    assert!(got.left[0].path.ends_with("notes.txt"));
    assert_eq!(got.left[0].reason, LeftReason::NotDownloaded);
    assert_eq!(
        up.in_folder(),
        vec!["Lato-Book.ttf".to_owned(), "notes.txt".to_owned()]
    );
    assert_eq!(
        std::fs::read(up.folder.join("Lato-Book.ttf")).expect("new file"),
        new_regular()
    );
    assert_eq!(got.missing_styles, vec!["Asul Bold".to_owned()]);
    assert!(got.error.is_none(), "{got:?}");

    // The new face carries the tag, the rating and the Quick Collection place.
    let new = up.face("Lato-Book.ttf");
    assert_ne!(new, regular, "a new file is a new face");
    assert_eq!(got.faces, vec![new]);
    let meta = lib.api.lock().face_meta(new).expect("meta");
    assert_eq!(meta.tags.values().cloned().collect::<Vec<_>>(), ["poster"]);
    assert_eq!(meta.rating, Some(4));
    let quick = lib.api.quick_collection().expect("quick");
    assert_eq!(
        quick.faces.iter().map(|f| f.id).collect::<Vec<_>>(),
        vec![new]
    );

    // Active again from the new file, in its mode; the bold stays off.
    let active = lib.api.list_active().expect("active");
    assert_eq!(active.len(), 1, "{active:?}");
    assert_eq!(active[0].face, new);
    assert_eq!(active[0].mode, ActivationMode::Permanent);
    let registered = lib.activator.list_active().expect("os list");
    assert_eq!(registered.len(), 1);
    assert_eq!(registered[0].path, up.folder.join("Lato-Book.ttf"));
    assert_eq!(got.outcomes.len(), 1);

    // The provenance, the mark and the event.
    let download = got.download.as_ref().expect("recorded");
    assert_eq!(download.version.as_deref(), Some(NEW_VERSION));
    let listed = lib.api.list_catalog_downloads().expect("downloads");
    assert_eq!(&listed[0], download);
    assert_eq!(listed[0].files.len(), 1);
    let after = lib
        .api
        .check_updates(CheckUpdatesRequest { cached_only: true })
        .expect("check");
    assert!(!after.iter().any(|u| u.family == "Lato"), "{after:?}");
    let mut seen = false;
    while let Ok(event) = rx.recv_timeout(Duration::from_millis(200)) {
        if let Event::CatalogFamilyUpdated {
            catalog,
            family,
            version,
        } = event
        {
            assert_eq!(catalog, GOOGLE);
            assert_eq!(family, "Lato");
            assert_eq!(version.as_deref(), Some(NEW_VERSION));
            seen = true;
        }
    }
    assert!(seen, "CatalogFamilyUpdated");
}

#[test]
fn a_dry_run_names_what_goes_and_what_is_left_and_changes_nothing() {
    let up = Updating::new("catalog-update-dry", new_regular()).refreshed();
    let regular = up.face("Lato-Regular.ttf");
    activate(&up.lib, regular, ActivationMode::Session);
    // The bold file changed since it was downloaded; another file was moved
    // into the folder by the user.
    let mut changed = lato_font("bold");
    changed.extend_from_slice(b"edited");
    std::fs::write(up.folder.join("Lato-Bold.ttf"), &changed).expect("edit");
    std::fs::write(up.folder.join("Extra.otf"), b"not ours").expect("own file");

    let got = up.update(true).expect("dry run");
    assert!(got.dry_run);
    assert_eq!(got.active, 1);
    assert_eq!(got.trashed.len(), 1, "{got:?}");
    assert!(got.trashed[0].ends_with("Lato-Regular.ttf"));
    let left: Vec<(String, LeftReason)> = got
        .left
        .iter()
        .map(|l| {
            (
                Path::new(&l.path)
                    .file_name()
                    .expect("name")
                    .to_string_lossy()
                    .into_owned(),
                l.reason,
            )
        })
        .collect();
    assert_eq!(
        left,
        vec![
            ("Lato-Bold.ttf".to_owned(), LeftReason::Changed),
            ("Extra.otf".to_owned(), LeftReason::NotDownloaded),
        ]
    );
    assert!(got.download.is_none());
    assert!(up.trashed().is_empty(), "nothing moved");
    assert_eq!(up.lib.api.list_active().expect("active").len(), 1);

    // The update leaves the changed file and does not replace it.
    let done = up.update(false).expect("update");
    assert_eq!(done.trashed.len(), 1);
    assert_eq!(up.trashed(), vec!["Lato-Regular.ttf".to_owned()]);
    assert_eq!(
        std::fs::read(up.folder.join("Lato-Bold.ttf")).expect("bold"),
        changed,
        "the changed file is where it was"
    );
}

#[test]
fn a_new_file_that_is_not_a_font_changes_nothing_on_disk() {
    let up = Updating::new("catalog-update-bad", b"<html>not a font</html>".to_vec()).refreshed();
    let regular = up.face("Lato-Regular.ttf");
    activate(&up.lib, regular, ActivationMode::Session);
    let before = up.in_folder();
    let e = up.update(false).expect_err("not a font");
    assert_eq!(e.code, ErrorCode::Io, "{e:?}");
    assert_eq!(up.in_folder(), before);
    assert!(up.trashed().is_empty());
    assert_eq!(
        std::fs::read(up.folder.join("Lato-Regular.ttf")).expect("old"),
        lato_font("regular")
    );
    let active = up.lib.api.list_active().expect("active");
    assert_eq!(active.len(), 1, "still active: {active:?}");
    assert_eq!(active[0].face, regular);
    assert_eq!(
        up.lib.api.list_catalog_downloads().expect("downloads")[0]
            .version
            .as_deref(),
        Some("2025-09-16")
    );
}

#[test]
fn a_file_the_trash_refuses_puts_back_what_moved_and_activates_again() {
    let up = Updating::new("catalog-update-refused", new_regular()).refreshed();
    let bold = up.face("Lato-Bold.ttf");
    activate(&up.lib, bold, ActivationMode::Permanent);
    // Bold goes first (by path), then Regular is refused.
    up.trash.refuse(up.folder.join("Lato-Regular.ttf"));
    let e = up.update(false).expect_err("refused");
    assert_eq!(e.code, ErrorCode::Io, "{e:?}");
    assert!(e.message.contains("Lato-Regular.ttf"), "{e:?}");
    assert_eq!(
        up.in_folder(),
        vec!["Lato-Bold.ttf".to_owned(), "Lato-Regular.ttf".to_owned()],
        "the bold file is back"
    );
    assert!(up.trashed().is_empty());
    let active = up.lib.api.list_active().expect("active");
    assert_eq!(active.len(), 1, "{active:?}");
    assert_eq!(active[0].face, bold);
    assert_eq!(active[0].mode, ActivationMode::Permanent);
}

#[test]
fn only_a_downloaded_family_with_a_newer_version_is_updated() {
    let up = Updating::new("catalog-update-refusals", new_regular());
    // Not refreshed yet: the cached list has the downloaded version.
    let e = up.update(false).expect_err("no update");
    assert_eq!(e.code, ErrorCode::Conflict, "{e:?}");
    let e = up
        .lib
        .api
        .update_catalog_family(UpdateCatalogFamilyRequest {
            id: GOOGLE,
            family: "Bebas Neue".into(),
            dry_run: true,
        })
        .expect_err("never downloaded");
    assert_eq!(e.code, ErrorCode::NotFound, "{e:?}");
    assert!(up.trashed().is_empty());
    assert_eq!(up.in_folder().len(), 2);
    let _ = &up.source;
}

#[test]
fn a_new_file_of_the_same_name_keeps_the_face_and_what_the_user_gave() {
    let up = Updating::new("catalog-update-same-name", new_regular()).refreshed();
    let regular = up.face("Lato-Regular.ttf");
    up.lib
        .api
        .tag_faces(TagFacesRequest {
            faces: vec![regular],
            tags: vec!["poster".into()],
            families: Vec::new(),
        })
        .expect("tag");
    activate(&up.lib, regular, ActivationMode::Session);
    let got = up.update(false).expect("update");
    assert_eq!(
        up.trashed(),
        vec!["Lato-Bold.ttf".to_owned(), "Lato-Regular.ttf".to_owned()]
    );
    assert_eq!(
        std::fs::read(up.folder.join("Lato-Regular.ttf")).expect("new file"),
        new_regular()
    );
    assert_eq!(got.faces, vec![up.face("Lato-Regular.ttf")]);
    let face = got.faces[0];
    let meta = up.lib.api.lock().face_meta(face).expect("meta");
    assert_eq!(meta.tags.values().cloned().collect::<Vec<_>>(), ["poster"]);
    let active = up.lib.api.list_active().expect("active");
    assert_eq!(active.len(), 1, "{active:?}");
    assert_eq!(active[0].face, face);
    assert_eq!(active[0].mode, ActivationMode::Session);
}

#[test]
fn a_face_that_cannot_be_deactivated_stops_the_update_before_any_file_moves() {
    let up = Updating::new("catalog-update-stuck", new_regular()).refreshed();
    let bold = up.face("Lato-Bold.ttf");
    let regular = up.face("Lato-Regular.ttf");
    activate(&up.lib, regular, ActivationMode::Session);
    activate(&up.lib, bold, ActivationMode::Permanent);
    // The OS refuses to deregister the bold file.
    up.lib.activator.fail_on(
        up.folder.join("Lato-Bold.ttf"),
        fm_platform::activator::ActivationErrorKind::Os,
    );
    let e = up.update(false).expect_err("still registered");
    assert_eq!(e.code, ErrorCode::Io, "{e:?}");
    assert!(e.message.contains("Asul Bold"), "{e:?}");
    assert!(up.trashed().is_empty(), "no file moved");
    assert_eq!(
        up.in_folder(),
        vec!["Lato-Bold.ttf".to_owned(), "Lato-Regular.ttf".to_owned()]
    );
    let mut active: Vec<(FaceId, ActivationMode)> = up
        .lib
        .api
        .list_active()
        .expect("active")
        .into_iter()
        .map(|a| (a.face, a.mode))
        .collect();
    active.sort_by_key(|(face, _)| *face);
    let mut want = vec![
        (bold, ActivationMode::Permanent),
        (regular, ActivationMode::Session),
    ];
    want.sort_by_key(|(face, _)| *face);
    assert_eq!(active, want, "the regular face is active again");
    assert_eq!(up.lib.activator.list_active().expect("os").len(), 2);
}

/// A trash that makes the OS activation service fail once a file went in:
/// every step after the swap then meets a failing activator.
#[derive(Debug)]
struct BreaksActivation {
    inner: Arc<MockTrash>,
    activator: Arc<MockActivator>,
}

impl Trash for BreaksActivation {
    fn trash(
        &self,
        path: &std::path::Path,
    ) -> Result<fm_platform::trash::Trashed, fm_platform::trash::TrashError> {
        let item = self.inner.trash(path)?;
        self.activator.set_unavailable(true);
        Ok(item)
    }

    fn restore(
        &self,
        item: &fm_platform::trash::Trashed,
    ) -> Result<(), fm_platform::trash::TrashError> {
        self.inner.restore(item)
    }
}

#[test]
fn a_step_that_fails_after_the_swap_is_the_answers_error_and_the_update_is_announced() {
    let up = Updating::named("catalog-update-after", "Lato-Book.ttf", new_regular()).refreshed();
    let bold = up.face("Lato-Bold.ttf");
    let regular = up.face("Lato-Regular.ttf");
    activate(&up.lib, bold, ActivationMode::Session);
    activate(&up.lib, regular, ActivationMode::Permanent);
    let breaking = Arc::new(BreaksActivation {
        inner: Arc::clone(&up.trash),
        activator: Arc::clone(&up.lib.activator),
    });
    let up = Updating {
        lib: Lib {
            api: up.lib.api.with_trash(breaking as Arc<dyn Trash>),
            ..up.lib
        },
        ..up
    };
    let rx = up.lib.api.subscribe();
    let got = up.update(false).expect("the files are swapped: an answer");
    assert_eq!(
        up.trashed(),
        vec!["Lato-Bold.ttf".to_owned(), "Lato-Regular.ttf".to_owned()]
    );
    assert!(up.folder.join("Lato-Book.ttf").is_file());
    assert!(got.error.is_some(), "{got:?}");
    let book = up.face("Lato-Book.ttf");
    // The permanent group was tried although nothing works: the regular
    // style's new face is named with the reason. Bold has no new face.
    assert_eq!(got.missing_styles, vec!["Asul Bold".to_owned()], "{got:?}");
    assert_eq!(got.outcomes.len(), 1, "{got:?}");
    assert_eq!(got.outcomes[0].face, book);
    assert!(
        matches!(got.outcomes[0].outcome, OutcomeStatus::Failed { .. }),
        "{got:?}"
    );
    let mut seen = false;
    while let Ok(event) = rx.recv_timeout(Duration::from_millis(200)) {
        if let Event::CatalogFamilyUpdated { family, .. } = event {
            assert_eq!(family, "Lato");
            seen = true;
        }
    }
    assert!(seen, "the update is announced");
}
