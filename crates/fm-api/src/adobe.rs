//! Font Fu's plugins for Adobe apps (E30.3, ADR 0018 "Distribution"): which
//! of Photoshop, InDesign and Illustrator are on this computer, whether Font
//! Fu's plugin is installed in each and in which version, and what the user
//! can do about it.
//!
//! The rules (what a state is, which actions it offers) are in `fm-core`
//! (`fm_core::adobe_plugins`); finding the apps and running Adobe's Unified
//! Plugin Installer Agent is in `fm-platform`.

use serde::{Deserialize, Serialize};

/// An Adobe app Font Fu has a plugin for.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, specta::Type,
)]
#[serde(rename_all = "camelCase")]
pub enum AdobeHost {
    /// Photoshop: the UXP plugin (`font-fu-photoshop_<version>.ccx`).
    Photoshop,
    /// InDesign: the UXP plugin (`font-fu-indesign_<version>.ccx`).
    #[serde(rename = "indesign")]
    InDesign,
    /// Illustrator: the CEP extension (`font-fu-illustrator_<version>.zxp`).
    Illustrator,
}

impl AdobeHost {
    /// Every host, in the order Settings lists them.
    pub const ALL: [Self; 3] = [Self::Photoshop, Self::InDesign, Self::Illustrator];

    /// The app's name as Adobe writes it.
    pub const fn app_name(self) -> &'static str {
        match self {
            Self::Photoshop => "Photoshop",
            Self::InDesign => "InDesign",
            Self::Illustrator => "Illustrator",
        }
    }
}

/// Where Font Fu's plugin stands in one app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum AdobePluginState {
    /// The app is not on this computer: nothing to install.
    AppMissing,
    /// The app is here; Font Fu's plugin is not.
    NotInstalled,
    /// Font Fu installed the plugin, in the version this app carries.
    Installed,
    /// Font Fu installed the plugin, in an older version than this app carries.
    Outdated,
    /// The plugin is installed, but not by Font Fu (a double click on the
    /// file, another tool): shown, and left alone.
    InstalledElsewhere,
    /// The plugin is loaded by hand from the developer folder (ADR 0018,
    /// "Loading a plugin for development"): shown, and left alone.
    DeveloperLoaded,
}

/// What the user can do for one app's plugin; Settings shows one button each.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum AdobePluginAction {
    /// Install the plugin this app carries.
    Install,
    /// Replace an older plugin Font Fu installed with the one this app carries.
    Update,
    /// Remove the plugin Font Fu installed.
    Remove,
    /// Show the plugin file in its folder: the Creative Cloud installer is
    /// not on this computer, so the user installs the file another way.
    ShowPackage,
}

/// Font Fu's plugin in one Adobe app.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AdobePlugin {
    /// The app.
    pub host: AdobeHost,
    /// The app's version as its folder names it (`2025`); `None` when the app
    /// is not here.
    pub app_version: Option<String>,
    /// Where the plugin stands.
    pub state: AdobePluginState,
    /// The installed plugin's version; `None` when none is installed.
    pub plugin_version: Option<String>,
    /// The plugin file this app carries; `None` when this build has none.
    pub package: Option<String>,
    /// What the user can do, in the order Settings shows the buttons; empty
    /// for an app that is not here and for a plugin Font Fu leaves alone.
    pub actions: Vec<AdobePluginAction>,
}

/// The Adobe apps on this computer and Font Fu's plugin in each.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AdobePluginsStatus {
    /// Whether Adobe's apps exist for this system; `false` on Linux, which
    /// has none of the three (ADR 0018). `hosts` is empty then.
    pub supported: bool,
    /// Whether Adobe's Unified Plugin Installer Agent (with the Creative Cloud
    /// desktop app 5.7 or later) was found. Without it Font Fu does not
    /// install; it shows the plugin file instead.
    pub installer_found: bool,
    /// The version of the plugins this app carries (the app's own version);
    /// `None` when this build carries no plugin files (a development build).
    pub bundled_version: Option<String>,
    /// One entry per app, in [`AdobeHost::ALL`] order.
    pub hosts: Vec<AdobePlugin>,
}

/// Install, update, remove or show the plugin of one app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct AdobePluginRequest {
    /// The app.
    pub host: AdobeHost,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_wire_format_is_camel_case() {
        let status = AdobePluginsStatus {
            supported: true,
            installer_found: false,
            bundled_version: Some("0.4.0".into()),
            hosts: vec![AdobePlugin {
                host: AdobeHost::InDesign,
                app_version: Some("2025".into()),
                state: AdobePluginState::DeveloperLoaded,
                plugin_version: Some("0.1.0".into()),
                package: None,
                actions: vec![AdobePluginAction::ShowPackage],
            }],
        };
        assert_eq!(
            serde_json::to_value(&status).expect("json"),
            serde_json::json!({
                "supported": true,
                "installerFound": false,
                "bundledVersion": "0.4.0",
                "hosts": [{
                    "host": "indesign",
                    "appVersion": "2025",
                    "state": "developerLoaded",
                    "pluginVersion": "0.1.0",
                    "package": null,
                    "actions": ["showPackage"],
                }],
            })
        );
        let req: AdobePluginRequest =
            serde_json::from_value(serde_json::json!({ "host": "illustrator" })).expect("req");
        assert_eq!(req.host, AdobeHost::Illustrator);
    }

    #[test]
    fn all_lists_the_hosts_in_settings_order() {
        assert_eq!(
            AdobeHost::ALL.map(AdobeHost::app_name),
            ["Photoshop", "InDesign", "Illustrator"]
        );
    }
}
