//! The plugin installer on a faked machine (E30.3): apps, the agent, the
//! developer folders and the ledger are set by each test.

use std::sync::Arc;

use crate::test_support::TempDir;
use fm_api::ErrorCode;
use fm_api::adobe::{AdobeHost, AdobePluginAction as A, AdobePluginState as S};
use fm_platform::adobe::{AgentCommand, AgentError, AgentOutput};
use fm_platform::{AdobeApp, MockAdobeMachine};

use super::*;

const VERSION: &str = "0.4.0";

/// A data folder and a package folder with every plugin file of `VERSION`.
struct Setup {
    data: TempDir,
    packages: TempDir,
}

fn setup() -> Setup {
    let packages = TempDir::new("adobe-packages");
    for host in AdobeHost::ALL {
        std::fs::write(packages.path().join(package_name(host, VERSION)), b"zip").expect("pkg");
    }
    Setup {
        data: TempDir::new("adobe-data"),
        packages,
    }
}

fn plugins(s: &Setup, machine: &Arc<MockAdobeMachine>) -> AdobePlugins {
    AdobePlugins::new(
        Arc::clone(machine) as Arc<dyn AdobeMachine>,
        Some(s.packages.path().to_path_buf()),
        VERSION,
        s.data.path(),
    )
}

fn host(status: &AdobePluginsStatus, host: AdobeHost) -> &AdobePlugin {
    status.hosts.iter().find(|h| h.host == host).expect("host")
}

fn listing(lines: &[(&str, &str)]) -> String {
    let mut text = String::from(" Status    Extension Name                Version\n");
    for (name, version) in lines {
        text.push_str(&format!("  Enabled  {name:<30}{version}\n"));
    }
    text
}

#[test]
fn package_names_carry_the_host_the_version_and_the_kind() {
    assert_eq!(
        package_name(AdobeHost::Photoshop, "1.2.3"),
        "font-fu-photoshop_1.2.3.ccx"
    );
    assert_eq!(
        package_name(AdobeHost::InDesign, "1.2.3"),
        "font-fu-indesign_1.2.3.ccx"
    );
    assert_eq!(
        package_name(AdobeHost::Illustrator, "1.2.3"),
        "font-fu-illustrator_1.2.3.zxp"
    );
}

#[test]
fn the_ids_are_the_ones_adobe_gave() {
    assert_eq!(plugin_facts(AdobeHost::Photoshop).0, "8d1a4073");
    assert_eq!(plugin_facts(AdobeHost::InDesign).0, "50f93fdc");
}

#[test]
fn a_listed_version_belongs_to_its_exact_name() {
    let text = listing(&[
        ("Font Fu for Photoshop Beta", "9.9.9"),
        ("Font Fu for Photoshop", "0.3.0"),
    ]);
    assert_eq!(
        listed_version(&text, "Font Fu for Photoshop"),
        Some("0.3.0".into())
    );
    assert_eq!(listed_version(&text, "Font Fu for InDesign"), None);
    assert_eq!(listed_version("", "Font Fu for InDesign"), None);
}

#[test]
fn linux_has_no_adobe_apps_and_says_so() {
    let s = setup();
    let machine = Arc::new(MockAdobeMachine::new().unsupported());
    let p = plugins(&s, &machine);
    let status = p.status();
    assert!(!status.supported);
    assert!(status.hosts.is_empty());
    let err = p.install(AdobeHost::Photoshop).expect_err("unsupported");
    assert_eq!(err.code, ErrorCode::Unsupported);
}

#[test]
fn an_app_that_is_not_here_has_no_button() {
    let s = setup();
    let machine = Arc::new(
        MockAdobeMachine::new()
            .with_app(AdobeApp::Photoshop, "2025")
            .with_agent(),
    );
    let p = plugins(&s, &machine);
    let status = p.status();
    assert!(status.supported && status.installer_found);
    assert_eq!(status.bundled_version.as_deref(), Some(VERSION));
    let id = host(&status, AdobeHost::InDesign);
    assert_eq!(id.state, S::AppMissing);
    assert!(id.actions.is_empty());
    assert_eq!(id.app_version, None);
    let ps = host(&status, AdobeHost::Photoshop);
    assert_eq!(ps.state, S::NotInstalled);
    assert_eq!(ps.app_version.as_deref(), Some("2025"));
    assert_eq!(ps.actions, vec![A::Install]);
    let err = p.install(AdobeHost::InDesign).expect_err("no app");
    assert_eq!(err.code, ErrorCode::NotFound);
}

#[test]
fn install_runs_the_agent_and_remembers_the_plugin_as_ours() {
    let s = setup();
    let machine = Arc::new(
        MockAdobeMachine::new()
            .with_app(AdobeApp::Illustrator, "2025")
            .with_agent(),
    );
    let p = plugins(&s, &machine);
    machine.set_listing(&listing(&[("Font Fu for Illustrator", VERSION)]));
    // Not ours yet: the listing alone makes it someone else's install.
    assert_eq!(
        host(&p.status(), AdobeHost::Illustrator).state,
        S::InstalledElsewhere
    );
    machine.set_listing(&listing(&[]));
    let status = p.install(AdobeHost::Illustrator).expect("install");
    let file = s.packages.path().join("font-fu-illustrator_0.4.0.zxp");
    assert!(machine.commands().contains(&AgentCommand::Install(file)));
    // The mock's listing did not change: the plugin reads as not installed,
    // yet it is in the ledger now.
    assert_eq!(host(&status, AdobeHost::Illustrator).state, S::NotInstalled);
    let ledger = std::fs::read_to_string(s.data.path().join(LEDGER_FILE)).expect("ledger");
    assert!(ledger.contains("\"illustrator\": \"0.4.0\""), "{ledger}");
    machine.set_listing(&listing(&[("Font Fu for Illustrator", VERSION)]));
    let ai = p
        .status()
        .hosts
        .into_iter()
        .find(|h| h.host == AdobeHost::Illustrator)
        .expect("ai");
    assert_eq!(ai.state, S::Installed);
    assert_eq!(ai.plugin_version.as_deref(), Some(VERSION));
    assert_eq!(ai.actions, vec![A::Remove]);
}

#[test]
fn an_older_plugin_of_ours_offers_update_and_remove() {
    let s = setup();
    std::fs::write(s.data.path().join(LEDGER_FILE), r#"{"photoshop":"0.3.0"}"#).expect("ledger");
    let machine = Arc::new(
        MockAdobeMachine::new()
            .with_app(AdobeApp::Photoshop, "2026")
            .with_agent(),
    );
    machine.set_listing(&listing(&[("Font Fu for Photoshop", "0.3.0")]));
    let p = plugins(&s, &machine);
    let ps = host(&p.status(), AdobeHost::Photoshop).clone();
    assert_eq!(ps.state, S::Outdated);
    assert_eq!(ps.actions, vec![A::Update, A::Remove]);
    p.install(AdobeHost::Photoshop).expect("update");
    let ledger = std::fs::read_to_string(s.data.path().join(LEDGER_FILE)).expect("ledger");
    assert!(ledger.contains("\"photoshop\": \"0.4.0\""), "{ledger}");
}

#[test]
fn remove_acts_only_on_a_plugin_font_fu_installed() {
    let s = setup();
    let machine = Arc::new(
        MockAdobeMachine::new()
            .with_app(AdobeApp::Photoshop, "2025")
            .with_app(AdobeApp::InDesign, "2025")
            .with_agent(),
    );
    machine.set_listing(&listing(&[
        ("Font Fu for Photoshop", VERSION),
        ("Font Fu for InDesign", VERSION),
    ]));
    std::fs::write(s.data.path().join(LEDGER_FILE), r#"{"indesign":"0.4.0"}"#).expect("ledger");
    let p = plugins(&s, &machine);
    let status = p.status();
    let ps = host(&status, AdobeHost::Photoshop);
    assert_eq!(ps.state, S::InstalledElsewhere);
    assert!(
        ps.actions.is_empty(),
        "no Remove for a plugin Font Fu did not install"
    );
    let err = p.remove(AdobeHost::Photoshop).expect_err("not ours");
    assert_eq!(err.code, ErrorCode::PermissionDenied);
    assert!(
        !machine
            .commands()
            .iter()
            .any(|c| matches!(c, AgentCommand::Remove(_))),
        "the agent was not asked to remove anything"
    );
    p.remove(AdobeHost::InDesign).expect("ours");
    assert_eq!(
        machine.commands().last(),
        Some(&AgentCommand::ListAll),
        "the status after the remove lists again"
    );
    assert!(
        machine
            .commands()
            .contains(&AgentCommand::Remove("Font Fu for InDesign".into()))
    );
    let ledger = std::fs::read_to_string(s.data.path().join(LEDGER_FILE)).expect("ledger");
    assert!(!ledger.contains("indesign"), "{ledger}");
}

#[test]
fn a_plugin_loaded_by_hand_is_shown_and_left_alone() {
    let s = setup();
    let machine = Arc::new(
        MockAdobeMachine::new()
            .with_app(AdobeApp::Photoshop, "2025")
            .with_app(AdobeApp::Illustrator, "2025")
            .with_agent()
            .with_developer_plugin(AdobeApp::Photoshop, "8d1a4073", "0.1.0")
            .with_developer_plugin(
                AdobeApp::Illustrator,
                "org.fontmanager.illustrator",
                "0.1.0",
            ),
    );
    let p = plugins(&s, &machine);
    let status = p.status();
    for h in [AdobeHost::Photoshop, AdobeHost::Illustrator] {
        let entry = host(&status, h);
        assert_eq!(entry.state, S::DeveloperLoaded, "{h:?}");
        assert_eq!(entry.plugin_version.as_deref(), Some("0.1.0"));
        assert!(entry.actions.is_empty());
    }
    assert_eq!(
        p.remove(AdobeHost::Photoshop).expect_err("left alone").code,
        ErrorCode::PermissionDenied
    );
    assert_eq!(
        p.install(AdobeHost::Photoshop)
            .expect_err("left alone")
            .code,
        ErrorCode::PermissionDenied
    );
    // The same id in the developer folder under another host's slot counts
    // only for that host: InDesign's id is not Photoshop's.
    assert_eq!(host(&status, AdobeHost::InDesign).state, S::AppMissing);
}

#[test]
fn without_the_agent_the_file_is_shown_instead() {
    let s = setup();
    let machine = Arc::new(MockAdobeMachine::new().with_app(AdobeApp::Photoshop, "2025"));
    let p = plugins(&s, &machine);
    let status = p.status();
    assert!(!status.installer_found);
    let ps = host(&status, AdobeHost::Photoshop);
    assert_eq!(ps.actions, vec![A::ShowPackage]);
    let pkg = s.packages.path().join("font-fu-photoshop_0.4.0.ccx");
    assert_eq!(
        ps.package.as_deref(),
        Some(pkg.display().to_string().as_str())
    );
    let err = p.install(AdobeHost::Photoshop).expect_err("no agent");
    assert_eq!(err.code, ErrorCode::Unsupported);
    assert!(err.message.contains("Creative Cloud"), "{}", err.message);
    assert!(
        err.message
            .contains(&s.packages.path().display().to_string()),
        "{}",
        err.message
    );
    assert!(machine.commands().is_empty(), "nothing ran");
}

#[test]
fn a_build_without_plugin_files_offers_nothing() {
    let s = setup();
    let machine = Arc::new(
        MockAdobeMachine::new()
            .with_app(AdobeApp::Photoshop, "2025")
            .with_agent(),
    );
    let p = AdobePlugins::new(
        Arc::clone(&machine) as Arc<dyn AdobeMachine>,
        None,
        VERSION,
        s.data.path(),
    );
    let status = p.status();
    assert_eq!(status.bundled_version, None);
    assert!(host(&status, AdobeHost::Photoshop).actions.is_empty());
    assert_eq!(
        p.install(AdobeHost::Photoshop).expect_err("no file").code,
        ErrorCode::NotFound
    );
}

#[test]
fn an_agent_that_asks_for_an_administrator_stops_the_install() {
    let s = setup();
    let machine = Arc::new(
        MockAdobeMachine::new()
            .with_app(AdobeApp::Photoshop, "2025")
            .with_agent(),
    );
    machine.answer_next(Err(AgentError::NeedsAdministrator("error 740".into())));
    let p = plugins(&s, &machine);
    let err = p.install(AdobeHost::Photoshop).expect_err("admin");
    assert_eq!(err.code, ErrorCode::PermissionDenied);
    assert_eq!(err.key.as_deref(), Some("adobePlugin.needsAdministrator"));
    assert!(
        !s.data.path().join(LEDGER_FILE).exists(),
        "nothing recorded"
    );
}

#[test]
fn a_failed_install_keeps_the_agents_words_and_records_nothing() {
    let s = setup();
    let machine = Arc::new(
        MockAdobeMachine::new()
            .with_app(AdobeApp::InDesign, "2025")
            .with_agent(),
    );
    machine.answer_next(Ok(AgentOutput {
        success: false,
        text: "Installation failed: code -404".into(),
    }));
    let p = plugins(&s, &machine);
    let err = p.install(AdobeHost::InDesign).expect_err("failed");
    assert_eq!(err.code, ErrorCode::Io);
    assert_eq!(
        err.detail.as_deref(),
        Some("Installation failed: code -404")
    );
    assert!(!s.data.path().join(LEDGER_FILE).exists());
}

#[test]
fn a_plugin_removed_outside_font_fu_is_forgotten() {
    let s = setup();
    std::fs::write(s.data.path().join(LEDGER_FILE), r#"{"photoshop":"0.4.0"}"#).expect("ledger");
    let machine = Arc::new(
        MockAdobeMachine::new()
            .with_app(AdobeApp::Photoshop, "2025")
            .with_agent(),
    );
    let p = plugins(&s, &machine);
    assert_eq!(
        host(&p.status(), AdobeHost::Photoshop).state,
        S::NotInstalled
    );
    p.remove(AdobeHost::Photoshop).expect("forget");
    assert!(
        !machine
            .commands()
            .iter()
            .any(|c| matches!(c, AgentCommand::Remove(_)))
    );
    let ledger = std::fs::read_to_string(s.data.path().join(LEDGER_FILE)).expect("ledger");
    assert!(!ledger.contains("photoshop"));
}
