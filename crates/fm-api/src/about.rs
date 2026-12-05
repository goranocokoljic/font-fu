//! Who made Font Fu, under which licence and where it lives (E62.7).
//!
//! The one place that sets these facts: the author, the licence, the website
//! and the repository come from the workspace's `Cargo.toml`
//! (`[workspace.package]`), and [`AppInfo::font_fu`] fills every field of
//! [`AppInfo`] that says them. The core, `MockApi`, `fm --version --json` and
//! the MCP server's app information all go through it, so they say the same.

use serde::{Deserialize, Serialize};

use crate::library::{AppInfo, FileDragSupport, Platform};
use crate::{API_VERSION, ApiVersion, common::Timestamp};

/// Who made Font Fu (`authors` of the workspace).
pub const AUTHOR: &str = env!("CARGO_PKG_AUTHORS");

/// Font Fu's own licence, an SPDX expression.
pub const LICENSE: &str = env!("CARGO_PKG_LICENSE");

/// The website.
pub const WEBSITE: &str = env!("CARGO_PKG_HOMEPAGE");

/// The source code.
pub const REPOSITORY: &str = env!("CARGO_PKG_REPOSITORY");

/// The year of the copyright line when the build does not say its own date
/// (a local build): the year Font Fu was first released.
pub const FIRST_YEAR: u32 = 2026;

/// The guide for translators, in the repository.
const TRANSLATIONS_PATH: &str = "/blob/main/apps/desktop/src/locales/README.md";

/// The bug report form of the repository (`.github/ISSUE_TEMPLATE/bug_report.yml`).
const BUG_TEMPLATE: &str = "bug_report.yml";

/// Font Fu's own licence texts by SPDX id: the user picks one (`MIT OR Apache-2.0`).
pub const OWN_LICENSES: [(&str, &str); 2] = [
    ("MIT", include_str!("../../../LICENSE-MIT")),
    ("Apache-2.0", include_str!("../../../LICENSE-APACHE")),
];

/// Where a library shipped in the app comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum LibraryKind {
    /// A Rust crate the app links.
    Crate,
    /// An npm package bundled into the window's frontend.
    Npm,
}

/// One library shipped in the app (E62.7), without its licence text
/// ([`LicenseTextRequest`] reads that).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryLicense {
    /// The library's name (`tauri`, `vue`).
    pub name: String,
    /// Its version.
    pub version: String,
    /// Its licence, an SPDX expression.
    pub license: String,
    /// Its project page.
    pub url: String,
    /// A Rust crate or an npm package.
    pub kind: LibraryKind,
}

/// Which libraries [`LibraryService::list_licenses`](crate::LibraryService::list_licenses) lists.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct ListLicensesRequest {
    /// Only the libraries whose name contains this, in any case; all when
    /// absent or blank.
    #[serde(default)]
    pub query: Option<String>,
}

/// Font Fu's own licence: one of the two the user may pick.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct OwnLicense {
    /// The SPDX id (`MIT`, `Apache-2.0`).
    pub id: String,
    /// The full text.
    pub text: String,
}

/// The licences of Font Fu and of the libraries shipped in it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LicenseList {
    /// How many libraries the app ships, whatever the query.
    pub total: u32,
    /// The libraries the query matches, by name, then version.
    pub libraries: Vec<LibraryLicense>,
    /// Font Fu's own licences ([`OWN_LICENSES`]).
    pub own: Vec<OwnLicense>,
}

/// The licence text of one shipped library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct LicenseTextRequest {
    /// The library's name.
    pub name: String,
    /// Its version.
    pub version: String,
}

/// A shipped library with its licence text: the shape of the list the build
/// makes (`scripts/licenses/licenses.mjs`), and what the core and `MockApi` hold.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct ShippedLibrary {
    /// A Rust crate or an npm package.
    pub kind: LibraryKind,
    /// Its name.
    pub name: String,
    /// Its version.
    pub version: String,
    /// Its licence, an SPDX expression.
    pub license: String,
    /// Its project page.
    pub url: String,
    /// The licence text.
    pub text: String,
}

/// [`LicenseList`] for `query` over `libraries`: the matching ones by name
/// (case-insensitive), then version, and Font Fu's own licences.
pub fn license_list(libraries: &[ShippedLibrary], query: Option<&str>) -> LicenseList {
    let needle = query.map(str::trim).unwrap_or_default().to_lowercase();
    let mut matching: Vec<LibraryLicense> = libraries
        .iter()
        .filter(|l| needle.is_empty() || l.name.to_lowercase().contains(&needle))
        .map(|l| LibraryLicense {
            name: l.name.clone(),
            version: l.version.clone(),
            license: l.license.clone(),
            url: l.url.clone(),
            kind: l.kind,
        })
        .collect();
    matching.sort_by(|a, b| {
        a.name
            .to_lowercase()
            .cmp(&b.name.to_lowercase())
            .then_with(|| a.name.cmp(&b.name))
            .then_with(|| a.version.cmp(&b.version))
    });
    LicenseList {
        total: u32::try_from(libraries.len()).unwrap_or(u32::MAX),
        libraries: matching,
        own: OWN_LICENSES
            .iter()
            .map(|(id, text)| OwnLicense {
                id: (*id).to_owned(),
                text: (*text).to_owned(),
            })
            .collect(),
    }
}

/// The licence text of `req`'s library, or `license.notFound`.
pub fn license_text(
    libraries: &[ShippedLibrary],
    req: &LicenseTextRequest,
) -> crate::ApiResult<String> {
    libraries
        .iter()
        .find(|l| l.name == req.name && l.version == req.version)
        .map(|l| l.text.clone())
        .ok_or_else(|| {
            crate::ApiError::coded(
                crate::ErrorKey::LicenseNotFound,
                [("name", &req.name), ("version", &req.version)],
            )
        })
}

/// What a build knows about itself.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Build {
    /// The app version (semver).
    pub version: String,
    /// The short commit hash; `None` for a local build.
    pub commit: Option<String>,
    /// When it was built (RFC 3339, UTC); `None` for a local build.
    pub date: Option<Timestamp>,
}

impl AppInfo {
    /// Font Fu's [`AppInfo`] for `build` on `platform`, with every fact of
    /// this module filled in. Platform notes and file drag are the caller's.
    pub fn font_fu(name: impl Into<String>, platform: Platform, build: Build) -> Self {
        let year = copyright_year(build.date.as_deref());
        Self {
            name: name.into(),
            report_problem_url: Some(report_problem_url(&build.version, API_VERSION, platform)),
            release_notes_url: Some(release_notes_url(&build.version)),
            version: build.version,
            api_version: API_VERSION,
            platform,
            platform_notes: Vec::new(),
            file_drag: FileDragSupport::default(),
            author: Some(AUTHOR.to_owned()),
            copyright: Some(format!("© {year} {AUTHOR}")),
            copyright_year: Some(year),
            license: Some(LICENSE.to_owned()),
            website: Some(WEBSITE.to_owned()),
            repository: Some(REPOSITORY.to_owned()),
            translations_url: Some(format!("{REPOSITORY}{TRANSLATIONS_PATH}")),
            commit: build.commit,
            build_date: build.date,
            arch: Some(std::env::consts::ARCH.to_owned()),
        }
    }
}

/// The year of an RFC 3339 build date, or [`FIRST_YEAR`] without one.
pub fn copyright_year(date: Option<&str>) -> u32 {
    date.and_then(|d| d.get(..4))
        .and_then(|y| y.parse().ok())
        .unwrap_or(FIRST_YEAR)
}

/// The release notes of `version`: its release on GitHub (tag `v<version>`;
/// build metadata after `+` is not part of the tag).
pub fn release_notes_url(version: &str) -> String {
    let version = version.split('+').next().unwrap_or(version);
    format!("{REPOSITORY}/releases/tag/v{}", encode(version))
}

/// A new bug report with the version, the API version and the system filled
/// in, nothing else (the fields of the bug report form by their ids).
pub fn report_problem_url(version: &str, api: ApiVersion, platform: Platform) -> String {
    let os = match platform {
        Platform::Windows => "Windows",
        Platform::Macos => "macOS",
        Platform::Linux => "Linux",
    };
    format!(
        "{REPOSITORY}/issues/new?template={BUG_TEMPLATE}&os={}&app-version={}&api-version={}",
        encode(os),
        encode(version),
        encode(&api.to_string()),
    )
}

/// Percent-encodes everything but the unreserved characters of RFC 3986.
fn encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for b in value.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(b));
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lib(kind: LibraryKind, name: &str, version: &str) -> ShippedLibrary {
        ShippedLibrary {
            kind,
            name: name.into(),
            version: version.into(),
            license: "MIT".into(),
            url: format!("https://example.org/{name}"),
            text: format!("{name} licence"),
        }
    }

    fn libraries() -> Vec<ShippedLibrary> {
        vec![
            lib(LibraryKind::Npm, "vue", "3.5.44"),
            lib(LibraryKind::Crate, "tauri", "2.12.4"),
            lib(LibraryKind::Crate, "Tauri-utils", "2.0.0"),
            lib(LibraryKind::Crate, "anyhow", "1.0.0"),
        ]
    }

    #[test]
    fn the_list_is_sorted_by_name_and_filtered_by_name() {
        let all = license_list(&libraries(), None);
        assert_eq!(all.total, 4);
        let names: Vec<&str> = all.libraries.iter().map(|l| l.name.as_str()).collect();
        assert_eq!(names, ["anyhow", "tauri", "Tauri-utils", "vue"]);
        let some = license_list(&libraries(), Some("  TAURI "));
        assert_eq!(some.total, 4, "the count is of every library");
        let names: Vec<&str> = some.libraries.iter().map(|l| l.name.as_str()).collect();
        assert_eq!(names, ["tauri", "Tauri-utils"]);
        assert!(license_list(&libraries(), Some("zzz")).libraries.is_empty());
        assert_eq!(license_list(&libraries(), Some(" ")).libraries.len(), 4);
    }

    #[test]
    fn the_list_carries_font_fu_own_licences() {
        let own = license_list(&[], None).own;
        let ids: Vec<&str> = own.iter().map(|l| l.id.as_str()).collect();
        assert_eq!(ids, ["MIT", "Apache-2.0"]);
        assert!(own[0].text.contains("Permission is hereby granted"));
        assert!(own[1].text.contains("Apache License"));
    }

    #[test]
    fn a_text_is_found_by_name_and_version() {
        let req = |name: &str, version: &str| LicenseTextRequest {
            name: name.into(),
            version: version.into(),
        };
        assert_eq!(
            license_text(&libraries(), &req("tauri", "2.12.4")).as_deref(),
            Ok("tauri licence")
        );
        let e = license_text(&libraries(), &req("tauri", "9.9.9")).unwrap_err();
        assert_eq!(e.code, crate::ErrorCode::NotFound);
        assert_eq!(e.key.as_deref(), Some("license.notFound"));
    }

    #[test]
    fn the_build_list_reads() {
        let json = r#"[{"kind":"crate","name":"tauri","version":"2.12.4","license":"Apache-2.0 OR MIT","url":"https://tauri.app","text":"T"}]"#;
        let list: Vec<ShippedLibrary> = serde_json::from_str(json).expect("list");
        assert_eq!(list[0].kind, LibraryKind::Crate);
        assert_eq!(list[0].text, "T");
    }

    fn build(date: Option<&str>) -> Build {
        Build {
            version: "1.0.0".into(),
            commit: Some("1a2b3c4".into()),
            date: date.map(str::to_owned),
        }
    }

    #[test]
    fn the_facts_come_from_the_workspace() {
        assert_eq!(AUTHOR, "Goran Ocokoljic");
        assert_eq!(LICENSE, "MIT OR Apache-2.0");
        assert_eq!(WEBSITE, "https://fontfu.app");
        assert_eq!(REPOSITORY, "https://github.com/goranocokoljic/font-manager");
    }

    #[test]
    fn app_info_says_who_made_it_and_where_it_lives() {
        let info = AppInfo::font_fu(
            "Font Fu",
            Platform::Windows,
            build(Some("2027-03-01T10:00:00Z")),
        );
        assert_eq!(info.version, "1.0.0");
        assert_eq!(info.api_version, API_VERSION);
        assert_eq!(info.author.as_deref(), Some("Goran Ocokoljic"));
        assert_eq!(info.copyright.as_deref(), Some("© 2027 Goran Ocokoljic"));
        assert_eq!(info.copyright_year, Some(2027));
        assert_eq!(info.license.as_deref(), Some("MIT OR Apache-2.0"));
        assert_eq!(info.website.as_deref(), Some("https://fontfu.app"));
        assert_eq!(
            info.repository.as_deref(),
            Some("https://github.com/goranocokoljic/font-manager")
        );
        assert_eq!(
            info.translations_url.as_deref(),
            Some(
                "https://github.com/goranocokoljic/font-manager/blob/main/apps/desktop/src/locales/README.md"
            )
        );
        assert_eq!(
            info.release_notes_url.as_deref(),
            Some("https://github.com/goranocokoljic/font-manager/releases/tag/v1.0.0")
        );
        assert_eq!(info.commit.as_deref(), Some("1a2b3c4"));
        assert_eq!(info.build_date.as_deref(), Some("2027-03-01T10:00:00Z"));
        assert_eq!(info.arch.as_deref(), Some(std::env::consts::ARCH));
    }

    #[test]
    fn a_local_build_has_no_commit_and_the_first_year() {
        let info = AppInfo::font_fu(
            "Font Fu",
            Platform::Linux,
            Build {
                version: "1.0.0".into(),
                ..Build::default()
            },
        );
        assert_eq!(info.commit, None);
        assert_eq!(info.build_date, None);
        assert_eq!(info.copyright.as_deref(), Some("© 2026 Goran Ocokoljic"));
        assert_eq!(copyright_year(Some("x")), FIRST_YEAR);
    }

    #[test]
    fn a_problem_report_carries_the_versions_and_the_system_only() {
        let api = ApiVersion {
            major: 1,
            minor: 0,
            patch: 0,
        };
        assert_eq!(
            report_problem_url("1.0.0", api, Platform::Macos),
            "https://github.com/goranocokoljic/font-manager/issues/new?template=bug_report.yml\
             &os=macOS&app-version=1.0.0&api-version=1.0.0"
        );
        assert!(report_problem_url("1.0.0 beta", api, Platform::Windows).contains("1.0.0%20beta"));
    }

    #[test]
    fn release_notes_drop_build_metadata() {
        assert!(release_notes_url("1.0.0+1a2b3c4").ends_with("/releases/tag/v1.0.0"));
    }

    #[test]
    fn the_fields_are_optional_on_the_wire() {
        // An answer from an older build, before E62.7, still reads.
        let json = r#"{"name":"Font Fu","version":"0.1.0","apiVersion":{"major":0,"minor":26,"patch":0},"platform":"linux"}"#;
        let info: AppInfo = serde_json::from_str(json).expect("older AppInfo");
        assert_eq!(info.author, None);
        assert_eq!(info.report_problem_url, None);
        let json = serde_json::to_value(AppInfo::font_fu("Font Fu", Platform::Linux, build(None)))
            .expect("json");
        for key in [
            "author",
            "copyright",
            "copyrightYear",
            "license",
            "website",
            "repository",
            "reportProblemUrl",
            "translationsUrl",
            "releaseNotesUrl",
            "commit",
            "buildDate",
            "arch",
        ] {
            assert!(json.get(key).is_some(), "{key}");
        }
    }
}
