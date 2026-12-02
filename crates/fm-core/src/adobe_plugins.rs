//! Font Fu's plugins for Adobe apps (E30.3, ADR 0018 "Distribution"): which
//! of Photoshop, InDesign and Illustrator are on this computer, whether the
//! plugin is installed in each, and Install, Update and Remove through
//! Adobe's Unified Plugin Installer Agent.
//!
//! Rules:
//! - The plugin files come with the app (`font-fu-<host>_<version>.ccx` and
//!   `.zxp` in its `plugins` folder), so an install needs no network (rule 7).
//! - Font Fu writes what it installed to `adobe-plugins.json` in the data
//!   folder. Remove acts only on a plugin listed there, as `deactivate` acts
//!   only on fonts the app registered (rule 3); a plugin installed another
//!   way, or loaded by hand from the developer folder, is shown and left alone.
//! - The agent runs as the user; one that asks for an administrator stops
//!   the install (rule 4).
//! - Without the agent nothing is installed: Settings says the Creative Cloud
//!   app is needed and shows the file instead.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use fm_api::adobe::{
    AdobeHost, AdobePlugin, AdobePluginAction, AdobePluginState, AdobePluginsStatus,
};
use fm_api::{ApiError, ApiResult, ErrorKey};
use fm_platform::adobe::{AgentCommand, AgentError, AgentOutput, version_order};
use fm_platform::{AdobeApp, AdobeMachine};

/// The file in the data folder that lists the plugins Font Fu installed.
pub const LEDGER_FILE: &str = "adobe-plugins.json";

/// The folder next to the app's resources that holds the plugin files.
pub const PACKAGE_FOLDER: &str = "plugins";

/// The plugin id, the name the installer agent knows it by, and the file
/// name's host part. The ids of the UXP plugins come from Adobe's Developer
/// Distribution portal (E30.3); they are the ids in
/// `plugins/adobe-uxp/manifests.ts` and the CEP manifest.
pub fn plugin_facts(host: AdobeHost) -> (&'static str, &'static str, &'static str) {
    match host {
        AdobeHost::Photoshop => ("8d1a4073", "Font Fu for Photoshop", "photoshop"),
        AdobeHost::InDesign => ("50f93fdc", "Font Fu for InDesign", "indesign"),
        AdobeHost::Illustrator => (
            "org.fontmanager.illustrator",
            "Font Fu for Illustrator",
            "illustrator",
        ),
    }
}

/// The plugin file of `host` in `version`: `font-fu-photoshop_0.4.0.ccx`.
pub fn package_name(host: AdobeHost, version: &str) -> String {
    let (_, _, slug) = plugin_facts(host);
    let ext = match host {
        AdobeHost::Illustrator => "zxp",
        AdobeHost::Photoshop | AdobeHost::InDesign => "ccx",
    };
    format!("font-fu-{slug}_{version}.{ext}")
}

fn app_of(host: AdobeHost) -> AdobeApp {
    match host {
        AdobeHost::Photoshop => AdobeApp::Photoshop,
        AdobeHost::InDesign => AdobeApp::InDesign,
        AdobeHost::Illustrator => AdobeApp::Illustrator,
    }
}

/// The version printed next to `name` in the agent's `list all` output, or
/// `None` when the name is not listed. The agent prints one plugin per line,
/// with its status, its name and its version; only a line where the name is
/// followed by a version-shaped word counts.
pub fn listed_version(listing: &str, name: &str) -> Option<String> {
    let needle = name.to_lowercase();
    listing.lines().find_map(|line| {
        let lower = line.to_lowercase();
        let at = lower.find(&needle)?;
        // The name must end where the version starts: "Font Fu for
        // Photoshop Beta 9.9.9" is another plugin.
        let word = line[at + needle.len()..].split_whitespace().next()?;
        let version_shaped = word.chars().next().is_some_and(|c| c.is_ascii_digit())
            && word.chars().all(|c| c.is_ascii_digit() || c == '.');
        version_shaped.then(|| word.to_owned())
    })
}

/// The plugins Font Fu installed: host slug → version.
type Ledger = BTreeMap<String, String>;

/// The plugin installer of the app.
#[derive(Debug, Clone)]
pub struct AdobePlugins {
    machine: Arc<dyn AdobeMachine>,
    /// The folder with the plugin files; `None` in a build without them.
    packages: Option<PathBuf>,
    /// The app's version: the version of the plugins it carries.
    version: String,
    /// `adobe-plugins.json` in the data folder.
    ledger: PathBuf,
}

/// What one status read found about one host, before it becomes the API type.
struct Found {
    app_version: Option<String>,
    state: AdobePluginState,
    plugin_version: Option<String>,
    package: Option<PathBuf>,
    actions: Vec<AdobePluginAction>,
}

impl AdobePlugins {
    /// The installer over `machine`, with the plugin files of `version` in
    /// `packages` and its ledger in the data folder `data`.
    pub fn new(
        machine: Arc<dyn AdobeMachine>,
        packages: Option<PathBuf>,
        version: impl Into<String>,
        data: &Path,
    ) -> Self {
        Self {
            machine,
            packages,
            version: version.into(),
            ledger: data.join(LEDGER_FILE),
        }
    }

    fn read_ledger(&self) -> Ledger {
        match std::fs::read(&self.ledger) {
            Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|e| {
                tracing::warn!(error = %e, path = %self.ledger.display(), "the plugin ledger is unreadable; Font Fu treats no plugin as its own");
                Ledger::new()
            }),
            Err(_) => Ledger::new(),
        }
    }

    fn write_ledger(&self, ledger: &Ledger) -> ApiResult<()> {
        let io = |e: std::io::Error| {
            ApiError::coded(
                ErrorKey::AdobePluginLedgerNotSaved,
                [("path", self.ledger.display())],
            )
            .with_detail(e.to_string())
        };
        if let Some(dir) = self.ledger.parent() {
            std::fs::create_dir_all(dir).map_err(io)?;
        }
        let text = serde_json::to_vec_pretty(ledger).map_err(|e| {
            ApiError::new(
                fm_api::ErrorCode::Internal,
                "The plugin list could not be written.",
            )
            .with_detail(e.to_string())
        })?;
        std::fs::write(&self.ledger, text).map_err(io)
    }

    /// The package of `host`, when this build carries it.
    fn package(&self, host: AdobeHost) -> Option<PathBuf> {
        let path = self
            .packages
            .as_ref()?
            .join(package_name(host, &self.version));
        path.is_file().then_some(path)
    }

    /// The agent's `list all` output; `None` without the agent or when it
    /// could not be run (logged).
    fn listing(&self, agent: Option<&Path>) -> Option<String> {
        let agent = agent?;
        match self.machine.run_agent(agent, &AgentCommand::ListAll) {
            Ok(out) => Some(out.text),
            Err(e) => {
                tracing::warn!(error = %e, "the installer agent could not list the plugins");
                None
            }
        }
    }

    fn find(&self, host: AdobeHost, agent: bool, listing: Option<&str>, ledger: &Ledger) -> Found {
        let (id, name, slug) = plugin_facts(host);
        let package = self.package(host);
        let Some(app) = self.machine.find_app(app_of(host)) else {
            return Found {
                app_version: None,
                state: AdobePluginState::AppMissing,
                plugin_version: None,
                package,
                actions: Vec::new(),
            };
        };
        let listed = listing.and_then(|l| listed_version(l, name));
        let ours = ledger.contains_key(slug);
        let developer = self.machine.developer_plugin(app_of(host), id);
        let (state, plugin_version) = match (listed, developer) {
            (Some(v), _) if ours => {
                let older = version_order(&v, &self.version).is_lt();
                let state = if older {
                    AdobePluginState::Outdated
                } else {
                    AdobePluginState::Installed
                };
                (state, Some(v))
            }
            (Some(v), _) => (AdobePluginState::InstalledElsewhere, Some(v)),
            (None, Some(v)) => (AdobePluginState::DeveloperLoaded, Some(v)),
            (None, None) => (AdobePluginState::NotInstalled, None),
        };
        let mut actions = Vec::new();
        if !agent {
            if package.is_some() && state == AdobePluginState::NotInstalled {
                actions.push(AdobePluginAction::ShowPackage);
            }
        } else {
            match state {
                AdobePluginState::NotInstalled if package.is_some() => {
                    actions.push(AdobePluginAction::Install);
                }
                AdobePluginState::Outdated => {
                    if package.is_some() {
                        actions.push(AdobePluginAction::Update);
                    }
                    actions.push(AdobePluginAction::Remove);
                }
                AdobePluginState::Installed => actions.push(AdobePluginAction::Remove),
                _ => {}
            }
        }
        Found {
            app_version: Some(app.version),
            state,
            plugin_version,
            package,
            actions,
        }
    }

    /// Every host's state, read fresh: the apps, the agent's list, the
    /// developer folders and the ledger.
    pub fn status(&self) -> AdobePluginsStatus {
        if !self.machine.supported() {
            return AdobePluginsStatus {
                supported: false,
                installer_found: false,
                bundled_version: None,
                hosts: Vec::new(),
            };
        }
        let agent = self.machine.find_agent();
        let listing = self.listing(agent.as_deref());
        let ledger = self.read_ledger();
        let hosts = AdobeHost::ALL
            .iter()
            .map(|&host| {
                let found = self.find(host, agent.is_some(), listing.as_deref(), &ledger);
                AdobePlugin {
                    host,
                    app_version: found.app_version,
                    state: found.state,
                    plugin_version: found.plugin_version,
                    package: found.package.map(|p| p.display().to_string()),
                    actions: found.actions,
                }
            })
            .collect();
        let bundled = self
            .packages
            .as_ref()
            .is_some_and(|_| AdobeHost::ALL.iter().any(|&h| self.package(h).is_some()));
        AdobePluginsStatus {
            supported: true,
            installer_found: agent.is_some(),
            bundled_version: bundled.then(|| self.version.clone()),
            hosts,
        }
    }

    /// Installs or updates the plugin of `host`; see
    /// [`fm_api::SettingsService::install_adobe_plugin`].
    pub fn install(&self, host: AdobeHost) -> ApiResult<AdobePluginsStatus> {
        if !self.machine.supported() {
            return Err(ApiError::of(ErrorKey::AdobePluginsUnavailable));
        }
        let app = host.app_name();
        let agent = self.machine.find_agent();
        let listing = self.listing(agent.as_deref());
        let mut ledger = self.read_ledger();
        let found = self.find(host, agent.is_some(), listing.as_deref(), &ledger);
        if found.state == AdobePluginState::AppMissing {
            return Err(ApiError::coded(
                ErrorKey::AdobePluginAppMissing,
                [("app", app)],
            ));
        }
        let Some(package) = found.package else {
            return Err(ApiError::coded(
                ErrorKey::AdobePluginNoPackage,
                [("app", app)],
            ));
        };
        let Some(agent) = agent else {
            let folder = package.parent().unwrap_or(&package).display().to_string();
            return Err(ApiError::coded(
                ErrorKey::AdobePluginInstallerMissing,
                [("path", folder)],
            ));
        };
        if matches!(
            found.state,
            AdobePluginState::InstalledElsewhere | AdobePluginState::DeveloperLoaded
        ) {
            return Err(ApiError::coded(
                ErrorKey::AdobePluginNotOurs,
                [("app", app)],
            ));
        }
        let out = self
            .machine
            .run_agent(&agent, &AgentCommand::Install(package));
        agent_result(out, ErrorKey::AdobePluginInstallFailed, app)?;
        let (_, _, slug) = plugin_facts(host);
        ledger.insert(slug.to_owned(), self.version.clone());
        self.write_ledger(&ledger)?;
        Ok(self.status())
    }

    /// Removes the plugin Font Fu installed in `host`; see
    /// [`fm_api::SettingsService::remove_adobe_plugin`].
    pub fn remove(&self, host: AdobeHost) -> ApiResult<AdobePluginsStatus> {
        if !self.machine.supported() {
            return Err(ApiError::of(ErrorKey::AdobePluginsUnavailable));
        }
        let app = host.app_name();
        let (_, name, slug) = plugin_facts(host);
        let agent = self.machine.find_agent();
        let listing = self.listing(agent.as_deref());
        let mut ledger = self.read_ledger();
        let found = self.find(host, agent.is_some(), listing.as_deref(), &ledger);
        match found.state {
            AdobePluginState::Installed | AdobePluginState::Outdated => {}
            AdobePluginState::AppMissing => {
                return Err(ApiError::coded(
                    ErrorKey::AdobePluginAppMissing,
                    [("app", app)],
                ));
            }
            AdobePluginState::NotInstalled if agent.is_some() => {
                // Removed outside Font Fu: forget it, nothing to run.
                if ledger.remove(slug).is_some() {
                    self.write_ledger(&ledger)?;
                }
                return Ok(self.status());
            }
            _ => {
                return Err(ApiError::coded(
                    ErrorKey::AdobePluginNotOurs,
                    [("app", app)],
                ));
            }
        }
        let Some(agent) = agent else {
            return Err(ApiError::coded(
                ErrorKey::AdobePluginNotOurs,
                [("app", app)],
            ));
        };
        let out = self
            .machine
            .run_agent(&agent, &AgentCommand::Remove(name.to_owned()));
        agent_result(out, ErrorKey::AdobePluginRemoveFailed, app)?;
        ledger.remove(slug);
        self.write_ledger(&ledger)?;
        Ok(self.status())
    }
}

/// The agent's answer as an API result: an administrator request is its own
/// error (rule 4); a failure keeps the agent's words as the detail.
fn agent_result(
    out: Result<AgentOutput, AgentError>,
    failed: ErrorKey,
    app: &str,
) -> ApiResult<()> {
    match out {
        Ok(out) if out.success => Ok(()),
        Ok(out) => Err(ApiError::coded(failed, [("app", app)]).with_detail(out.text)),
        Err(AgentError::NeedsAdministrator(detail)) => {
            Err(ApiError::of(ErrorKey::AdobePluginNeedsAdministrator).with_detail(detail))
        }
        Err(e @ AgentError::Launch(_)) => {
            Err(ApiError::coded(failed, [("app", app)]).with_detail(e.to_string()))
        }
    }
}

#[cfg(test)]
mod tests;
