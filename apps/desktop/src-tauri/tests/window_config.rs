//! The main window's settings in the shipped `tauri.conf.json` that features
//! depend on (ADR 0017).

#![allow(clippy::expect_used, clippy::panic)]

use std::path::Path;

use serde_json::Value;

fn config() -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tauri.conf.json");
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).expect("json")
}

/// E34.1: Tauri's drag-drop handler replaces WebView2's drop target on
/// Windows, so with it on the page gets no `dragenter`/`dragleave` and a font
/// dragged out of the window is never activated (nor dropped on a collection).
#[test]
fn the_main_window_leaves_html_drag_and_drop_to_the_webview() {
    let window = &config()["app"]["windows"][0];
    assert_eq!(window["dragDropEnabled"], Value::Bool(false), "{window}");
}

/// Grid thumbnails are object URLs (`blob:`) used as CSS mask images, which
/// the content security policy checks under `img-src`. Without `blob:` there
/// every card stays blank and the only trace is a policy violation in the
/// webview; Playwright runs without the policy and cannot catch it.
#[test]
fn the_policy_lets_the_grid_show_blob_thumbnails() {
    let img_src = directive("img-src");
    assert!(
        img_src.split_whitespace().any(|s| s == "blob:"),
        "{img_src}"
    );
}

/// E35.5: Tauri's IPC is a `fetch` to its own scheme (`ipc://localhost` on
/// macOS and Linux, `http://ipc.localhost` on Windows), which the policy checks
/// under `connect-src` (else `default-src 'self'`). Blocked, every command
/// falls back to the message channel, which hands each answer to the page as
/// script text to evaluate: raw bytes become a JSON number array again and the
/// grid's thumbnails filled the JS heap with garbage. Playwright runs without
/// the policy and cannot catch it.
#[test]
fn the_policy_lets_the_ipc_use_its_own_scheme() {
    let connect_src = directive("connect-src");
    for scheme in ["ipc:", "http://ipc.localhost"] {
        assert!(
            connect_src.split_whitespace().any(|s| s == scheme),
            "{scheme} missing: {connect_src}"
        );
    }
}

/// One directive of the shipped content security policy, with its name.
fn directive(name: &str) -> String {
    let csp = config()["app"]["security"]["csp"]
        .as_str()
        .expect("csp string")
        .to_owned();
    csp.split(';')
        .map(str::trim)
        .find(|d| d.split_whitespace().next() == Some(name))
        .unwrap_or_else(|| panic!("{name} directive missing: {csp}"))
        .to_owned()
}

/// E62.7 criterion 9: the installers say who made the app, its website and
/// what it is, and Linux packages carry the AppStream data with the same facts.
#[test]
fn the_installers_say_who_made_the_app() {
    let bundle = &config()["bundle"];
    assert_eq!(bundle["publisher"], fm_api::about::AUTHOR);
    assert_eq!(
        bundle["copyright"],
        format!("© {} {}", fm_api::about::FIRST_YEAR, fm_api::about::AUTHOR)
    );
    assert_eq!(bundle["homepage"], fm_api::about::WEBSITE);
    assert_eq!(bundle["category"], "GraphicsAndDesign");
    for key in ["shortDescription", "longDescription"] {
        assert!(bundle[key].as_str().is_some_and(|s| !s.is_empty()), "{key}");
    }
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    for package in ["deb", "rpm", "appimage"] {
        let files = &bundle["linux"][package]["files"];
        let source = files["/usr/share/metainfo/app.fontfu.desktop.metainfo.xml"]
            .as_str()
            .unwrap_or_else(|| panic!("{package}: no AppStream file"));
        let xml = std::fs::read_to_string(dir.join(source)).expect("metainfo");
        assert!(xml.contains("<id>app.fontfu.desktop</id>"), "{package}");
        assert!(xml.contains(&format!("<name>{}</name>", fm_api::about::AUTHOR)));
        assert!(xml.contains(&format!(
            "<project_license>{}</project_license>",
            fm_api::about::LICENSE
        )));
        assert!(xml.contains(&format!(
            "<url type=\"homepage\">{}</url>",
            fm_api::about::WEBSITE
        )));
    }
}

/// E64.8 criterion 1: the installers' metadata give the site. The Windows
/// installers (NSIS and MSI) and the Linux packages take their home page from
/// `bundle.homepage`; the AppStream file says it as its homepage URL.
#[test]
fn the_installers_give_the_site() {
    assert_eq!(fm_api::about::WEBSITE, "https://fontfu.app");
    assert_eq!(config()["bundle"]["homepage"], fm_api::about::WEBSITE);
}

/// E64.8 criterion 1, rule 7: nothing in the app requests the site by itself.
/// The webview may load nothing from the network: no directive of the policy
/// names the site, a wildcard or a whole `https:` scheme. Links to the site
/// open in the browser on a click (the About tiles, tested end to end).
#[test]
fn the_webview_never_requests_the_site() {
    let csp = config()["app"]["security"]["csp"]
        .as_str()
        .expect("csp string")
        .to_owned();
    for directive in csp.split(';').map(str::trim) {
        for source in directive.split_whitespace().skip(1) {
            assert!(
                !source.contains("fontfu.app")
                    && source != "*"
                    && source != "https:"
                    && source != "http:",
                "{directive}"
            );
        }
    }
}

/// E62.7 criterion 5: an installer build makes the list of the libraries
/// shipped in the app after the frontend build (which records the npm half).
#[test]
fn the_build_makes_the_list_of_licences() {
    let before = config()["build"]["beforeBuildCommand"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    let build = before.find("pnpm build &&").expect("frontend build");
    let licenses = before.find("pnpm build:licenses").expect("licence list");
    assert!(build < licenses, "{before}");
}

/// Every `pnpm <name>` step of the installer build names a script of the
/// desktop package. `pnpm licenses` was pnpm's own command, not the script,
/// and failed the Tauri build (E62.7, CI on PR #819).
#[test]
fn every_build_step_runs_a_script_of_the_package() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let text = std::fs::read_to_string(dir.join("../package.json")).expect("package.json");
    let package: Value = serde_json::from_str(&text).expect("package.json is JSON");
    let scripts = package["scripts"].as_object().expect("scripts");
    let before = config()["build"]["beforeBuildCommand"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    for step in before.split("&&").map(str::trim) {
        let name = step
            .strip_prefix("pnpm ")
            .unwrap_or_else(|| panic!("{step} is not a pnpm script"));
        let name = name.strip_prefix("run ").unwrap_or(name);
        // pnpm runs its own command of this name and not the script.
        assert!(
            !matches!(
                name,
                "licenses" | "install" | "update" | "list" | "publish" | "pack"
            ),
            "{name} is a pnpm command"
        );
        assert!(scripts.contains_key(name), "no script {name}: {before}");
    }
}
