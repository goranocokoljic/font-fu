//! The Adobe apps on this computer and Adobe's Unified Plugin Installer
//! Agent (E30.3, ADR 0018 "Distribution").
//!
//! | OS | Apps | The installer agent (looked for, never assumed) | Developer folders |
//! |----|------|------------------------------------------------|-------------------|
//! | Windows | `%ProgramFiles%\Adobe\Adobe <App> <year>\` | under `%CommonProgramFiles%` and `%CommonProgramFiles(x86)%` | `%APPDATA%\Adobe\{UXP\Plugins\External,CEP\extensions}` |
//! | macOS | `/Applications/Adobe <App> <year>/` | under `/Library/Application Support/Adobe` and the user's `~/Library` | `~/Library/Application Support/Adobe/{UXP/Plugins/External,CEP/extensions}` |
//! | Linux | none: Adobe makes none of the three apps for Linux | none | none |
//!
//! Each OS's paths are plain data in `src/{windows,macos,linux}/adobe.rs`
//! ([`AdobeLayout`]); the search over them is here, so the tests run it on
//! every CI runner against a folder tree that fakes a machine.
//!
//! The agent is started as the user, never elevated (rule 4). An agent that
//! needs an administrator is reported as [`AgentError::NeedsAdministrator`]
//! and nothing else is tried.

use std::ffi::OsString;
use std::fmt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, PoisonError};

/// An Adobe app Font Fu has a plugin for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AdobeApp {
    /// Photoshop (UXP).
    Photoshop,
    /// InDesign (UXP).
    InDesign,
    /// Illustrator (CEP).
    Illustrator,
}

/// An app found on this computer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FoundApp {
    /// The version its folder names (`2025`), the newest when there are several.
    pub version: String,
    /// The app's folder.
    pub folder: PathBuf,
}

/// One command of the installer agent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AgentCommand {
    /// Install a `.ccx` or `.zxp` file.
    Install(PathBuf),
    /// Remove an installed plugin by its name.
    Remove(String),
    /// List every installed plugin.
    ListAll,
}

/// What the agent printed and whether it said it succeeded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AgentOutput {
    /// Exit status 0.
    pub success: bool,
    /// Standard output and standard error, in that order.
    pub text: String,
}

/// Why the agent did not run.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AgentError {
    /// The agent wants an administrator (Windows refuses to start it without
    /// elevation, or it said so). Font Fu does not elevate (rule 4).
    NeedsAdministrator(String),
    /// The agent could not be started.
    Launch(String),
}

impl fmt::Display for AgentError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NeedsAdministrator(d) => {
                write!(f, "the installer agent needs an administrator: {d}")
            }
            Self::Launch(d) => write!(f, "the installer agent could not be started: {d}"),
        }
    }
}

impl std::error::Error for AgentError {}

/// The Adobe side of this computer.
pub trait AdobeMachine: Send + Sync + fmt::Debug {
    /// Whether Adobe makes these apps for this system (`false` on Linux).
    fn supported(&self) -> bool;
    /// The app, when it is installed.
    fn find_app(&self, app: AdobeApp) -> Option<FoundApp>;
    /// The installer agent's program, when it is installed.
    fn find_agent(&self) -> Option<PathBuf>;
    /// Runs the agent at `agent` with one command, as the user.
    fn run_agent(&self, agent: &Path, command: &AgentCommand) -> Result<AgentOutput, AgentError>;
    /// The version of a plugin loaded by hand from the developer folder:
    /// a UXP folder `<id>_<version>` (Photoshop, InDesign) or a CEP folder
    /// `<id>` with its `CSXS/manifest.xml` (Illustrator).
    fn developer_plugin(&self, app: AdobeApp, id: &str) -> Option<String>;
}

/// How the agent takes its commands on one OS.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FlagStyle {
    /// `/install`, `/remove`, `/list all` (Windows).
    Slash,
    /// `--install`, `--remove`, `--list all` (macOS).
    DoubleDash,
}

/// Where one app lives inside an apps folder: the folder name's start
/// (`Adobe Photoshop `, then the year) and the program inside, any of which
/// proves the app is there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppPattern {
    /// The app.
    pub app: AdobeApp,
    /// The folder name before the version (`Adobe Photoshop `).
    pub prefix: &'static str,
    /// The program inside, relative to the folder; `{version}` stands for the
    /// folder's version.
    pub programs: Vec<&'static str>,
}

/// One OS's paths, as plain data.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AdobeLayout {
    /// The folders the apps are installed in.
    pub app_roots: Vec<PathBuf>,
    /// The apps.
    pub apps: Vec<AppPattern>,
    /// Every place Adobe's pages name for the agent, in the order tried.
    pub agent_candidates: Vec<PathBuf>,
    /// The agent's command style.
    pub flags: FlagStyle,
    /// The UXP developer folder (`…/UXP/Plugins/External`).
    pub uxp_developer: Option<PathBuf>,
    /// The user's CEP extensions folder.
    pub cep_extensions: Option<PathBuf>,
}

impl AdobeLayout {
    /// The arguments of one command.
    pub fn args(&self, command: &AgentCommand) -> Vec<OsString> {
        let flag = |name: &str| -> OsString {
            match self.flags {
                FlagStyle::Slash => format!("/{name}").into(),
                FlagStyle::DoubleDash => format!("--{name}").into(),
            }
        };
        match command {
            AgentCommand::Install(file) => vec![flag("install"), file.as_os_str().to_owned()],
            AgentCommand::Remove(name) => vec![flag("remove"), name.into()],
            AgentCommand::ListAll => vec![flag("list"), "all".into()],
        }
    }

    /// The newest installed copy of `app`.
    pub fn find_app(&self, app: AdobeApp) -> Option<FoundApp> {
        let pattern = self.apps.iter().find(|p| p.app == app)?;
        let mut found: Vec<FoundApp> = Vec::new();
        for root in &self.app_roots {
            let Ok(entries) = std::fs::read_dir(root) else {
                continue;
            };
            for entry in entries.flatten() {
                let name = entry.file_name();
                let Some(version) = name.to_str().and_then(|n| n.strip_prefix(pattern.prefix))
                else {
                    continue;
                };
                let folder = entry.path();
                let present = pattern
                    .programs
                    .iter()
                    .any(|p| folder.join(p.replace("{version}", version)).exists());
                if present && !version.is_empty() {
                    found.push(FoundApp {
                        version: version.to_owned(),
                        folder,
                    });
                }
            }
        }
        found
            .into_iter()
            .max_by(|a, b| version_order(&a.version, &b.version))
    }

    /// The first agent candidate that is a file.
    pub fn find_agent(&self) -> Option<PathBuf> {
        self.agent_candidates.iter().find(|p| p.is_file()).cloned()
    }

    /// See [`AdobeMachine::developer_plugin`].
    pub fn developer_plugin(&self, app: AdobeApp, id: &str) -> Option<String> {
        match app {
            AdobeApp::Photoshop | AdobeApp::InDesign => {
                let dir = self.uxp_developer.as_ref()?;
                let prefix = format!("{id}_");
                std::fs::read_dir(dir)
                    .ok()?
                    .flatten()
                    .filter(|e| e.path().is_dir())
                    .filter_map(|e| {
                        e.file_name()
                            .to_str()
                            .and_then(|n| n.strip_prefix(&prefix))
                            .map(str::to_owned)
                    })
                    .max_by(|a, b| version_order(a, b))
            }
            AdobeApp::Illustrator => {
                let manifest = self
                    .cep_extensions
                    .as_ref()?
                    .join(id)
                    .join("CSXS")
                    .join("manifest.xml");
                let text = std::fs::read_to_string(manifest).ok()?;
                xml_attribute(&text, "ExtensionBundleVersion")
            }
        }
    }
}

/// Orders `2025` before `2026` and `0.9.0` before `0.10.0`: number by number,
/// text after numbers.
pub fn version_order(a: &str, b: &str) -> std::cmp::Ordering {
    let parts = |v: &str| -> Vec<(u64, String)> {
        v.split(['.', ' ', '-'])
            .map(|p| (p.parse::<u64>().unwrap_or(0), p.to_owned()))
            .collect()
    };
    parts(a).cmp(&parts(b))
}

/// The value of `name="…"` in an XML text, without an XML parser: the CEP
/// manifest's bundle attributes are plain.
fn xml_attribute(text: &str, name: &str) -> Option<String> {
    let start = text.find(&format!("{name}=\""))? + name.len() + 2;
    let end = text[start..].find('"')? + start;
    Some(text[start..end].to_owned())
}

/// The machine this program runs on.
#[derive(Debug)]
pub struct SystemAdobe {
    layout: Option<AdobeLayout>,
}

impl SystemAdobe {
    /// The machine with `layout`; `None` is a system Adobe makes no apps for.
    pub fn new(layout: Option<AdobeLayout>) -> Self {
        Self { layout }
    }
}

impl AdobeMachine for SystemAdobe {
    fn supported(&self) -> bool {
        self.layout.is_some()
    }

    fn find_app(&self, app: AdobeApp) -> Option<FoundApp> {
        self.layout.as_ref()?.find_app(app)
    }

    fn find_agent(&self) -> Option<PathBuf> {
        self.layout.as_ref()?.find_agent()
    }

    fn run_agent(&self, agent: &Path, command: &AgentCommand) -> Result<AgentOutput, AgentError> {
        let layout = self
            .layout
            .as_ref()
            .ok_or_else(|| AgentError::Launch("no Adobe apps on this system".into()))?;
        let mut cmd = Command::new(agent);
        cmd.args(layout.args(command))
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        crate::windows::adobe::no_window(&mut cmd);
        let output = cmd.output().map_err(|e| {
            if needs_elevation(&e) {
                AgentError::NeedsAdministrator(e.to_string())
            } else {
                AgentError::Launch(e.to_string())
            }
        })?;
        let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
        text.push_str(&String::from_utf8_lossy(&output.stderr));
        if !output.status.success() && says_administrator(&text) {
            return Err(AgentError::NeedsAdministrator(text));
        }
        Ok(AgentOutput {
            success: output.status.success(),
            text,
        })
    }

    fn developer_plugin(&self, app: AdobeApp, id: &str) -> Option<String> {
        self.layout.as_ref()?.developer_plugin(app, id)
    }
}

/// Windows refuses to start a program that requires elevation from a process
/// that has none: `ERROR_ELEVATION_REQUIRED` (740). No prompt is shown.
fn needs_elevation(e: &std::io::Error) -> bool {
    e.raw_os_error() == Some(740)
}

/// Whether the agent's own words say it wants an administrator.
pub fn says_administrator(text: &str) -> bool {
    let lower = text.to_lowercase();
    [
        "administrator",
        "elevat",
        "admin privilege",
        "root privilege",
        "sudo",
    ]
    .iter()
    .any(|w| lower.contains(w))
}

/// The Adobe side of the computer this program runs on.
pub fn system() -> Arc<dyn AdobeMachine> {
    let get = |name: &str| std::env::var_os(name);
    let env = crate::paths::Env(&get);
    #[cfg(windows)]
    let layout = crate::windows::adobe::layout(&env);
    #[cfg(target_os = "macos")]
    let layout = crate::macos::adobe::layout(&env);
    #[cfg(target_os = "linux")]
    let layout = crate::linux::adobe::layout(&env);
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    let layout = {
        let _ = env;
        None
    };
    Arc::new(SystemAdobe::new(layout))
}

/// An Adobe machine in memory, for tests: apps, an agent, developer plugins
/// and the agent's answers are set by the test; every agent command is kept.
#[derive(Debug, Default)]
pub struct MockAdobeMachine {
    state: Mutex<MockState>,
}

#[derive(Debug, Default)]
struct MockState {
    unsupported: bool,
    apps: Vec<(AdobeApp, String)>,
    agent: Option<PathBuf>,
    developer: Vec<(AdobeApp, String, String)>,
    /// What `ListAll` prints.
    listing: String,
    /// The next answer to Install or Remove; `None` is success with no text.
    next: Option<Result<AgentOutput, AgentError>>,
    commands: Vec<AgentCommand>,
}

impl MockAdobeMachine {
    /// A machine with no Adobe app and no agent.
    pub fn new() -> Self {
        Self::default()
    }

    fn state(&self) -> std::sync::MutexGuard<'_, MockState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// A system Adobe makes no apps for (Linux).
    pub fn unsupported(self) -> Self {
        self.state().unsupported = true;
        self
    }

    /// `app` is installed in `version`.
    pub fn with_app(self, app: AdobeApp, version: &str) -> Self {
        self.state().apps.push((app, version.into()));
        self
    }

    /// The agent is installed.
    pub fn with_agent(self) -> Self {
        self.state().agent = Some(PathBuf::from("/mock/UnifiedPluginInstallerAgent"));
        self
    }

    /// A plugin with `id` in `version` is loaded by hand into `app`.
    pub fn with_developer_plugin(self, app: AdobeApp, id: &str, version: &str) -> Self {
        self.state()
            .developer
            .push((app, id.into(), version.into()));
        self
    }

    /// What the agent's `ListAll` prints from now on.
    pub fn set_listing(&self, text: &str) {
        self.state().listing = text.into();
    }

    /// The agent's answer to the next Install or Remove.
    pub fn answer_next(&self, answer: Result<AgentOutput, AgentError>) {
        self.state().next = Some(answer);
    }

    /// Every command the agent was given, in order.
    pub fn commands(&self) -> Vec<AgentCommand> {
        self.state().commands.clone()
    }
}

impl AdobeMachine for MockAdobeMachine {
    fn supported(&self) -> bool {
        !self.state().unsupported
    }

    fn find_app(&self, app: AdobeApp) -> Option<FoundApp> {
        let state = self.state();
        state
            .apps
            .iter()
            .find(|(a, _)| *a == app)
            .map(|(_, v)| FoundApp {
                version: v.clone(),
                folder: PathBuf::from(format!("/mock/Adobe {app:?} {v}")),
            })
    }

    fn find_agent(&self) -> Option<PathBuf> {
        self.state().agent.clone()
    }

    fn run_agent(&self, _agent: &Path, command: &AgentCommand) -> Result<AgentOutput, AgentError> {
        let mut state = self.state();
        state.commands.push(command.clone());
        if *command == AgentCommand::ListAll {
            return Ok(AgentOutput {
                success: true,
                text: state.listing.clone(),
            });
        }
        state.next.take().unwrap_or(Ok(AgentOutput {
            success: true,
            text: String::new(),
        }))
    }

    fn developer_plugin(&self, app: AdobeApp, id: &str) -> Option<String> {
        let state = self.state();
        state
            .developer
            .iter()
            .find(|(a, i, _)| *a == app && i == id)
            .map(|(_, _, v)| v.clone())
    }
}

#[cfg(test)]
mod tests;
