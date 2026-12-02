//! The search over a folder tree that fakes a machine, on every runner.

use std::path::{Path, PathBuf};

use super::*;

/// A fresh folder for one test, removed when it drops.
struct Tree(PathBuf);

impl Tree {
    fn new(label: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("fm-adobe-{label}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("temp dir");
        Self(dir)
    }

    fn file(&self, rel: &str, text: &str) -> PathBuf {
        let path = self.0.join(rel);
        std::fs::create_dir_all(path.parent().expect("parent")).expect("dirs");
        std::fs::write(&path, text).expect("write");
        path
    }

    fn dir(&self, rel: &str) -> PathBuf {
        let path = self.0.join(rel);
        std::fs::create_dir_all(&path).expect("dirs");
        path
    }
}

impl Drop for Tree {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn layout(root: &Path) -> AdobeLayout {
    AdobeLayout {
        app_roots: vec![root.join("Apps"), root.join("Missing")],
        apps: vec![
            AppPattern {
                app: AdobeApp::Photoshop,
                prefix: "Adobe Photoshop ",
                programs: vec!["Photoshop.exe"],
            },
            AppPattern {
                app: AdobeApp::Illustrator,
                prefix: "Adobe Illustrator ",
                programs: vec!["Adobe Illustrator.app", "Adobe Illustrator {version}.app"],
            },
        ],
        agent_candidates: vec![root.join("first/agent"), root.join("second/agent")],
        flags: FlagStyle::Slash,
        uxp_developer: Some(root.join("UXP/External")),
        cep_extensions: Some(root.join("CEP/extensions")),
    }
}

#[test]
fn the_newest_app_folder_with_its_program_wins() {
    let tree = Tree::new("apps");
    tree.file("Apps/Adobe Photoshop 2025/Photoshop.exe", "");
    tree.file("Apps/Adobe Photoshop 2026/Photoshop.exe", "");
    // A folder left behind by an uninstall, without the program: not an app.
    tree.dir("Apps/Adobe Photoshop 2027");
    tree.dir("Apps/Adobe Illustrator 2025/Adobe Illustrator 2025.app");
    let layout = layout(&tree.0);
    let ps = layout.find_app(AdobeApp::Photoshop).expect("Photoshop");
    assert_eq!(ps.version, "2026");
    assert!(ps.folder.ends_with("Adobe Photoshop 2026"));
    assert_eq!(
        layout.find_app(AdobeApp::Illustrator).map(|a| a.version),
        Some("2025".into()),
        "the program name may carry the version"
    );
    assert_eq!(
        layout.find_app(AdobeApp::InDesign),
        None,
        "no pattern, no app"
    );
}

#[test]
fn no_apps_folder_is_no_app() {
    let tree = Tree::new("noapps");
    assert_eq!(layout(&tree.0).find_app(AdobeApp::Photoshop), None);
}

#[test]
fn the_agent_is_the_first_candidate_that_is_a_file() {
    let tree = Tree::new("agent");
    let layout = layout(&tree.0);
    assert_eq!(layout.find_agent(), None, "looked for, not assumed");
    tree.dir("first/agent"); // a folder of that name is not the program
    let second = tree.file("second/agent", "");
    assert_eq!(layout.find_agent(), Some(second));
}

#[test]
fn the_agent_commands_follow_the_os_style() {
    let tree = Tree::new("flags");
    let mut layout = layout(&tree.0);
    let file = PathBuf::from("font-fu-photoshop_0.4.0.ccx");
    assert_eq!(
        layout.args(&AgentCommand::Install(file.clone())),
        vec![OsString::from("/install"), file.clone().into_os_string()]
    );
    assert_eq!(
        layout.args(&AgentCommand::ListAll),
        vec![OsString::from("/list"), OsString::from("all")]
    );
    layout.flags = FlagStyle::DoubleDash;
    assert_eq!(
        layout.args(&AgentCommand::Remove("Font Fu for Photoshop".into())),
        vec![
            OsString::from("--remove"),
            OsString::from("Font Fu for Photoshop")
        ]
    );
}

#[test]
fn developer_plugins_are_read_from_their_folders() {
    let tree = Tree::new("dev");
    let layout = layout(&tree.0);
    assert_eq!(
        layout.developer_plugin(AdobeApp::Photoshop, "8d1a4073"),
        None
    );
    tree.dir("UXP/External/8d1a4073_0.1.0");
    tree.dir("UXP/External/8d1a4073_0.10.0");
    tree.dir("UXP/External/50f93fdc_0.9.0");
    tree.file("UXP/External/8d1a4073_9.9.9", ""); // a file, not a plugin folder
    assert_eq!(
        layout.developer_plugin(AdobeApp::Photoshop, "8d1a4073"),
        Some("0.10.0".into())
    );
    tree.file(
        "CEP/extensions/org.fontmanager.illustrator/CSXS/manifest.xml",
        r#"<ExtensionManifest Version="11.0" ExtensionBundleId="org.fontmanager.illustrator" ExtensionBundleVersion="0.3.1">"#,
    );
    assert_eq!(
        layout.developer_plugin(AdobeApp::Illustrator, "org.fontmanager.illustrator"),
        Some("0.3.1".into())
    );
    assert_eq!(
        layout.developer_plugin(AdobeApp::Illustrator, "other"),
        None
    );
}

#[test]
fn versions_order_by_number() {
    use std::cmp::Ordering::Less;
    assert_eq!(version_order("0.9.0", "0.10.0"), Less);
    assert_eq!(version_order("2025", "2026"), Less);
}

#[test]
fn an_agent_that_asks_for_an_administrator_is_recognised() {
    assert!(says_administrator(
        "Error: Administrator privileges are required"
    ));
    assert!(says_administrator("This operation requires elevation."));
    assert!(!says_administrator(
        "Font Fu for Photoshop installed successfully"
    ));
}

#[test]
fn a_system_without_adobe_apps_finds_nothing() {
    let machine = SystemAdobe::new(None);
    assert!(!machine.supported());
    assert_eq!(machine.find_app(AdobeApp::Photoshop), None);
    assert_eq!(machine.find_agent(), None);
    assert!(matches!(
        machine.run_agent(Path::new("/x"), &AgentCommand::ListAll),
        Err(AgentError::Launch(_))
    ));
}

#[test]
fn the_system_machine_matches_the_os() {
    assert_eq!(
        system().supported(),
        cfg!(any(windows, target_os = "macos"))
    );
}

#[test]
fn a_missing_agent_program_is_a_launch_error() {
    let tree = Tree::new("launch");
    let machine = SystemAdobe::new(Some(layout(&tree.0)));
    let err = machine
        .run_agent(&tree.0.join("no-such-agent"), &AgentCommand::ListAll)
        .expect_err("no program");
    assert!(matches!(err, AgentError::Launch(_)), "{err:?}");
}
