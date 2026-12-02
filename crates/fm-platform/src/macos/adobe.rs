//! macOS: where the Adobe apps, the Unified Plugin Installer Agent and the
//! developer folders are (ADR 0018 "Distribution"). Plain data, so the tests
//! run on every CI runner.

use std::path::PathBuf;

use crate::adobe::{AdobeApp, AdobeLayout, AppPattern, FlagStyle};
use crate::paths::Env;

/// The agent below an Application Support folder, as Adobe's page on the
/// agent names it.
const AGENT: &str = "Adobe/Adobe Desktop Common/RemoteComponents/UPI/UnifiedPluginInstallerAgent/UnifiedPluginInstallerAgent.app/Contents/MacOS/UnifiedPluginInstallerAgent";

/// The layout from the environment of this user.
pub(crate) fn layout(env: &Env) -> Option<AdobeLayout> {
    let support = env
        .dir("HOME")
        .map(|home| home.join("Library").join("Application Support"));
    let mut agent_candidates = vec![PathBuf::from("/Library/Application Support").join(AGENT)];
    if let Some(user) = &support {
        agent_candidates.push(user.join(AGENT));
    }
    let adobe = support.map(|s| s.join("Adobe"));
    Some(AdobeLayout {
        app_roots: vec![PathBuf::from("/Applications")],
        apps: vec![
            AppPattern {
                app: AdobeApp::Photoshop,
                prefix: "Adobe Photoshop ",
                programs: vec!["Adobe Photoshop {version}.app"],
            },
            AppPattern {
                app: AdobeApp::InDesign,
                prefix: "Adobe InDesign ",
                programs: vec!["Adobe InDesign {version}.app"],
            },
            AppPattern {
                app: AdobeApp::Illustrator,
                prefix: "Adobe Illustrator ",
                programs: vec!["Adobe Illustrator.app", "Adobe Illustrator {version}.app"],
            },
        ],
        agent_candidates,
        flags: FlagStyle::DoubleDash,
        uxp_developer: adobe
            .as_ref()
            .map(|d| d.join("UXP").join("Plugins").join("External")),
        cep_extensions: adobe.map(|d| d.join("CEP").join("extensions")),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    #[test]
    fn the_agent_is_looked_for_in_the_system_and_the_user_library() {
        let get = |name: &str| -> Option<OsString> { (name == "HOME").then(|| "/Users/a".into()) };
        let layout = layout(&Env(&get)).expect("macOS has Adobe apps");
        assert_eq!(layout.agent_candidates.len(), 2);
        assert!(layout.agent_candidates[0].starts_with("/Library/Application Support/Adobe"));
        assert!(
            layout.agent_candidates[1].starts_with("/Users/a/Library/Application Support/Adobe")
        );
        assert_eq!(layout.flags, FlagStyle::DoubleDash);
        assert_eq!(layout.app_roots, vec![PathBuf::from("/Applications")]);
    }
}
