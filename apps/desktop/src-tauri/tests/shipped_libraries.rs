//! The list of the libraries shipped in the app (E62.7): what `build.rs`
//! embeds reads, and in a build that made it (`FM_REQUIRE_LICENSES=1`, as CI
//! sets after `scripts/licenses/licenses.mjs build`) it lists tauri and vue,
//! each with a licence text.

use fm_api::about::{LibraryKind, ShippedLibrary};
use fm_app_lib::SHIPPED_LIBRARIES;

#[test]
fn the_embedded_list_reads_and_has_every_text() {
    let list: Vec<ShippedLibrary> =
        serde_json::from_str(SHIPPED_LIBRARIES).expect("the embedded list reads");
    for lib in &list {
        assert!(
            !lib.text.trim().is_empty(),
            "{} {}: no licence text",
            lib.name,
            lib.version
        );
        assert!(
            !lib.license.is_empty(),
            "{} {}: no licence",
            lib.name,
            lib.version
        );
    }
    if std::env::var("FM_REQUIRE_LICENSES").is_ok_and(|v| v == "1") {
        let has =
            |kind: LibraryKind, name: &str| list.iter().any(|l| l.kind == kind && l.name == name);
        assert!(has(LibraryKind::Crate, "tauri"), "tauri is not in the list");
        assert!(has(LibraryKind::Npm, "vue"), "vue is not in the list");
    } else if list.is_empty() {
        eprintln!("no list was made before this build; set FM_REQUIRE_LICENSES=1 to require it");
    }
}
