//! Windows: where the Adobe apps, the Unified Plugin Installer Agent and the
//! developer folders are (ADR 0018 "Distribution"). Plain data, so the tests
//! run on every CI runner.

use std::path::PathBuf;

use crate::adobe::{AdobeApp, AdobeLayout, AppPattern, FlagStyle};
use crate::paths::Env;

/// The agent below a Common Files folder, as Adobe's page on the agent names it.
const AGENT: &str = r"Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe";

/// The layout from the environment of this user.
pub(crate) fn layout(env: &Env) -> Option<AdobeLayout> {
    let program_files = env.dir("ProgramFiles");
    let mut agent_candidates: Vec<PathBuf> = Vec::new();
    for name in ["CommonProgramFiles", "CommonProgramFiles(x86)"] {
        if let Some(common) = env.dir(name) {
            agent_candidates.push(common.join(AGENT));
        }
    }
    // Without the Common Files variables, the folder Windows puts under Program Files.
    if agent_candidates.is_empty()
        && let Some(pf) = &program_files
    {
        agent_candidates.push(pf.join("Common Files").join(AGENT));
    }
    let app_data = env.dir("APPDATA").map(|d| d.join("Adobe"));
    Some(AdobeLayout {
        app_roots: program_files
            .map(|pf| pf.join("Adobe"))
            .into_iter()
            .collect(),
        apps: vec![
            AppPattern {
                app: AdobeApp::Photoshop,
                prefix: "Adobe Photoshop ",
                programs: vec!["Photoshop.exe"],
            },
            AppPattern {
                app: AdobeApp::InDesign,
                prefix: "Adobe InDesign ",
                programs: vec!["InDesign.exe"],
            },
            AppPattern {
                app: AdobeApp::Illustrator,
                prefix: "Adobe Illustrator ",
                programs: vec![r"Support Files\Contents\Windows\Illustrator.exe"],
            },
        ],
        agent_candidates,
        flags: FlagStyle::Slash,
        uxp_developer: app_data
            .as_ref()
            .map(|d| d.join("UXP").join("Plugins").join("External")),
        cep_extensions: app_data.map(|d| d.join("CEP").join("extensions")),
    })
}

/// Starts the agent without a console window.
#[cfg(windows)]
pub(crate) fn no_window(cmd: &mut std::process::Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    #[test]
    fn the_agent_is_looked_for_under_both_common_files_folders() {
        let get = |name: &str| -> Option<OsString> {
            match name {
                "ProgramFiles" => Some(r"C:\Program Files".into()),
                "CommonProgramFiles" => Some(r"C:\Program Files\Common Files".into()),
                "CommonProgramFiles(x86)" => Some(r"C:\Program Files (x86)\Common Files".into()),
                "APPDATA" => Some(r"C:\Users\a\AppData\Roaming".into()),
                _ => None,
            }
        };
        let layout = layout(&Env(&get)).expect("Windows has Adobe apps");
        assert_eq!(
            layout.agent_candidates.len(),
            2,
            "{:?}",
            layout.agent_candidates
        );
        assert!(layout.agent_candidates[1].starts_with(r"C:\Program Files (x86)\Common Files"));
        assert_eq!(layout.flags, FlagStyle::Slash);
        assert_eq!(
            layout.uxp_developer,
            Some(
                PathBuf::from(r"C:\Users\a\AppData\Roaming")
                    .join("Adobe")
                    .join("UXP")
                    .join("Plugins")
                    .join("External")
            )
        );
    }

    #[test]
    fn without_common_files_the_agent_is_looked_for_under_program_files() {
        let get = |name: &str| -> Option<OsString> {
            (name == "ProgramFiles").then(|| r"C:\Program Files".into())
        };
        let layout = layout(&Env(&get)).expect("Windows has Adobe apps");
        assert_eq!(
            layout.agent_candidates.len(),
            1,
            "{:?}",
            layout.agent_candidates
        );
        assert!(layout.agent_candidates[0].starts_with(r"C:\Program Files"));
    }
}
