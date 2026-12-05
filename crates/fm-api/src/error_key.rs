//! Every error's own code (E59.2): one list, here.
//!
//! An [`ErrorCode`] says what kind of thing went wrong (nine kinds); an
//! [`ErrorKey`] says which error it is. A key is a name, not a number: two
//! parts in camelCase joined by a dot, the thing and what happened
//! (`folder.notFound`, `collection.nameTaken`, `export.licenseForbids`).
//! Once released a key is never renamed, renumbered or used for another
//! error; `released_keys_never_change` holds the list.
//!
//! Each key has its kind, its English sentence with `{placeholders}` and one
//! sample of its values. The sentence is made from the values in one place,
//! [`ErrorKey::render`]: the core says it in English (the CLI and MCP stay
//! English), and the window says it in the user's language from the same
//! key and values. A path, a file name or a font's name is always a value,
//! never part of the sentence's fixed words.
//!
//! `pnpm gen:types` writes this list into `apps/desktop/src/api/types.ts`
//! (`ERROR_KEYS`); it is the one source the website's pages on error codes
//! will be generated from.
//!
//! A bug ([`ErrorCode::Internal`]) has no key: it has one general message for
//! the user and its detail for the log.

use std::collections::BTreeMap;
use std::fmt;

use crate::ErrorCode;

/// An error's values by name (`path` → `D:\Fonts`).
pub type ErrorParams = BTreeMap<String, String>;

/// Defines [`ErrorKey`]: one line per key, its variant, its name, its kind,
/// its English sentence and one sample of its values.
macro_rules! error_keys {
    ($(
        $variant:ident = $key:literal, $code:ident, $message:literal
            { $($param:ident : $sample:literal),* $(,)? };
    )*) => {
        /// Which error it is; see the [module](self).
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
        pub enum ErrorKey {
            $(
                #[doc = concat!("`", $key, "`: ", $message)]
                $variant,
            )*
        }

        impl ErrorKey {
            /// Every key, in the order of the list.
            pub const ALL: &'static [ErrorKey] = &[$(ErrorKey::$variant),*];

            /// The stable name (`folder.notFound`).
            pub const fn as_str(self) -> &'static str {
                match self { $(Self::$variant => $key),* }
            }

            /// The kind of error it is.
            pub const fn code(self) -> ErrorCode {
                match self { $(Self::$variant => ErrorCode::$code),* }
            }

            /// The English sentence with its `{placeholders}`.
            pub const fn message(self) -> &'static str {
                match self { $(Self::$variant => $message),* }
            }

            /// One sample of the values, by name.
            pub const fn sample(self) -> &'static [(&'static str, &'static str)] {
                match self { $(Self::$variant => &[$((stringify!($param), $sample)),*]),* }
            }

            /// The Rust name of the variant, for the test that proves every
            /// key is used.
            #[doc(hidden)]
            pub const fn variant_name(self) -> &'static str {
                match self { $(Self::$variant => stringify!($variant)),* }
            }
        }
    };
}

impl ErrorKey {
    /// The key called `name`, if this version knows it.
    pub fn parse(name: &str) -> Option<Self> {
        Self::ALL.iter().copied().find(|k| k.as_str() == name)
    }

    /// The names of the values the sentence takes, in order.
    pub fn placeholders(self) -> Vec<&'static str> {
        placeholders(self.message())
    }

    /// The English sentence with `params` filled in. A value the sentence
    /// does not take is ignored; a missing one stays as `{name}`.
    pub fn render(self, params: &ErrorParams) -> String {
        render(self.message(), params)
    }
}

impl fmt::Display for ErrorKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// `params` as [`ErrorParams`]; in debug builds, checks that they are the
/// values `key`'s sentence takes.
pub fn params_of<V: fmt::Display>(
    key: ErrorKey,
    params: impl IntoIterator<Item = (&'static str, V)>,
) -> ErrorParams {
    let params: ErrorParams = params
        .into_iter()
        .map(|(name, value)| (name.to_owned(), value.to_string()))
        .collect();
    debug_assert!(
        {
            let mut want = key.placeholders();
            want.sort_unstable();
            want.dedup();
            want == params.keys().map(String::as_str).collect::<Vec<_>>()
        },
        "{key} takes {:?}, given {:?}",
        key.placeholders(),
        params.keys().collect::<Vec<_>>()
    );
    params
}

/// The `{names}` in `template`, in order.
fn placeholders(template: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        let after = &rest[open + 1..];
        let Some(close) = after.find('}') else { break };
        out.push(&after[..close]);
        rest = &after[close + 1..];
    }
    out
}

/// `template` with every `{name}` that `params` has replaced by its value.
fn render(template: &str, params: &ErrorParams) -> String {
    let mut out = String::with_capacity(template.len() + 16);
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        let Some(close) = after.find('}') else {
            out.push_str(&rest[open..]);
            return out;
        };
        let name = &after[..close];
        match params.get(name) {
            Some(value) => out.push_str(value),
            None => {
                out.push('{');
                out.push_str(name);
                out.push('}');
            }
        }
        rest = &after[close + 1..];
    }
    out.push_str(rest);
    out
}

error_keys! {
    // --- fm-api: settings, setup, update, cleanup, library ---
    SettingsCacheSizeOutOfRange = "settings.cacheSizeOutOfRange", InvalidRequest,
        "The cache size must be between {min} and {max} MB." { min: "64", max: "10240" };
    SettingsRescanIntervalOutOfRange = "settings.rescanIntervalOutOfRange", InvalidRequest,
        "The rescan interval must be between 0 (off) and {max} minutes." { max: "1440" };
    DownloadFolderNotAbsolute = "downloadFolder.notAbsolute", InvalidRequest,
        "Choose the folder for installed fonts with its full path." {};
    StartAtLoginUnavailable = "startAtLogin.unavailable", Unsupported,
        "Start at login is not available on this system." {};
    StartAtLoginNotTurnedOn = "startAtLogin.notTurnedOn", Io,
        "Start at login could not be turned on: the system refused the login entry." {};
    StartAtLoginNotTurnedOff = "startAtLogin.notTurnedOff", Io,
        "Start at login could not be turned off: the system refused to remove the login entry." {};
    LanguageUnknown = "language.unknown", InvalidRequest,
        "This language is not in the list of languages." {};
    ThemeUnknown = "theme.unknown", InvalidRequest,
        "This theme does not exist." {};
    SetupUnavailable = "setup.unavailable", Unsupported,
        "The first-run setup is not available here." {};
    SetupDownloadFolderChosen = "setup.downloadFolderChosen", InvalidRequest,
        "The folder for installed fonts is answered by choosing it, not by skipping it." {};
    McpUnavailable = "mcp.unavailable", Unsupported,
        "The MCP server is not available here." {};
    EndpointUnavailable = "endpoint.unavailable", Unsupported,
        "The local API is not available here." {};
    AdobePluginsUnavailable = "adobePlugin.unavailable", Unsupported,
        "Plugins for Adobe apps are not available here." {};
    AdobePluginAppMissing = "adobePlugin.appMissing", NotFound,
        "{app} is not on this computer." { app: "InDesign" };
    AdobePluginNoPackage = "adobePlugin.noPackage", NotFound,
        "This copy of Font Fu carries no plugin for {app}." { app: "Photoshop" };
    AdobePluginInstallerMissing = "adobePlugin.installerMissing", Unsupported,
        "Installing the plugin needs the Creative Cloud desktop app 5.7 or later. The plugin file is in {path}."
        { path: "/Applications/Font Fu.app/Contents/Resources/plugins" };
    AdobePluginNotOurs = "adobePlugin.notOurs", PermissionDenied,
        "Font Fu did not install the plugin in {app}, so it leaves it alone." { app: "Illustrator" };
    AdobePluginNeedsAdministrator = "adobePlugin.needsAdministrator", PermissionDenied,
        "The Creative Cloud installer asked for an administrator. Font Fu installs plugins for you only, so it stopped." {};
    AdobePluginInstallFailed = "adobePlugin.installFailed", Io,
        "The Creative Cloud installer could not install the plugin in {app}." { app: "Photoshop" };
    AdobePluginRemoveFailed = "adobePlugin.removeFailed", Io,
        "The Creative Cloud installer could not remove the plugin from {app}." { app: "Photoshop" };
    AdobePluginLedgerNotSaved = "adobePlugin.ledgerNotSaved", Io,
        "Font Fu could not save its list of installed plugins in {path}."
        { path: "/Users/a/Library/Application Support/Font Fu/adobe-plugins.json" };
    UpdateQuitInstallRefused = "update.quitInstallRefused", Unsupported,
        "Font Fu cannot install updates when you quit here. {reason}"
        { reason: "This copy of Font Fu does not update itself." };
    UpdateNoLongerOffered = "update.noLongerOffered", Conflict,
        "Version {version} is no longer the update on offer. Check for updates again."
        { version: "1.4.0" };
    UpdateConfirmMajor = "update.confirmMajor", InvalidRequest,
        "Version {version} is a major update. Confirm it a second time to install it."
        { version: "2.0.0" };
    UpdateBadVersion = "update.badVersion", InvalidRequest,
        "\"{version}\" is not a version number." { version: "1.x" };
    CleanupPlanOtherVersion = "cleanupPlan.otherVersion", InvalidRequest,
        "This plan was made by another version of Font Fu. Plan the cleanup again." {};
    CleanupPlanFileTwice = "cleanupPlan.fileTwice", InvalidRequest,
        "{path} is in the plan twice." { path: "D:\\Fonts\\Inter-Regular.ttf" };
    CleanupDraftNotACopy = "cleanupDraft.notACopy", InvalidRequest,
        "{path} is not a copy of this font." { path: "D:\\Fonts\\Inter-Regular.ttf" };
    CleanupDraftNamedTwice = "cleanupDraft.namedTwice", InvalidRequest,
        "{path} is named twice." { path: "D:\\Fonts\\Inter-Regular.ttf" };
    CleanupDraftSystemCopyStays = "cleanupDraft.systemCopyStays", InvalidRequest,
        "A copy in a system font folder always stays. Font Fu never moves system fonts." {};
    CleanupDraftKeepOneCopy = "cleanupDraft.keepOneCopy", InvalidRequest,
        "Keep at least one copy of the font." {};
    DuplicateSetGone = "duplicateSet.gone", NotFound,
        "{set} is not a duplicate set any more." { set: "3f2a9c" };
    FolderPairSameFolder = "folderPair.sameFolder", InvalidRequest,
        "Choose two different folders." {};
    FolderPairGone = "folderPair.gone", NotFound,
        "{keep} and {remove} do not hold the same fonts any more."
        { keep: "D:\\Fonts", remove: "D:\\Old fonts" };
    FolderPairNotASide = "folderPair.notASide", NotFound,
        "{folder} is not a side of this folder pair." { folder: "D:\\Old fonts" };
    FolderPairSourceRootKept = "folderPair.sourceRootKept", InvalidRequest,
        "{folder} is a folder you added to the library: it can be the side that is kept, never the side that is removed."
        { folder: "D:\\Fonts" };
    FolderPairSystemFolderKept = "folderPair.systemFolderKept", InvalidRequest,
        "{folder} is a system font folder: it can be the side that is kept, never the side that is removed."
        { folder: "C:\\Windows\\Fonts" };
    FolderPairLibraryFolderKept = "folderPair.libraryFolderKept", InvalidRequest,
        "{folder} is the library folder: it can be the side that is kept, never the side that is removed."
        { folder: "D:\\Font Library" };
    PreferredFolderNotAbsolute = "preferredFolder.notAbsolute", InvalidRequest,
        "Choose each preferred folder with its full path." {};
    KeepCopyNoKeep = "keepCopy.noKeep", InvalidRequest,
        "Choose the copy to keep." {};
    KeepCopyNoTrash = "keepCopy.noTrash", InvalidRequest,
        "Choose at least one copy to move to the trash." {};
    KeepCopyKeepIsTrashed = "keepCopy.keepIsTrashed", InvalidRequest,
        "The copy to keep cannot also move to the trash." {};
    KeepCopyListedTwice = "keepCopy.listedTwice", InvalidRequest,
        "{path} is listed twice." { path: "D:\\Fonts\\Inter-Regular.ttf" };
    KeepCopyNotADuplicate = "keepCopy.notADuplicate", InvalidRequest,
        "{path} is not a duplicate any more." { path: "D:\\Fonts\\Inter-Regular.ttf" };
    KeepCopyNotOfKept = "keepCopy.notOfKept", InvalidRequest,
        "{path} is not a copy of the font you keep." { path: "D:\\Old fonts\\Inter-Regular.ttf" };
    ApiServerTooOld = "api.serverTooOld", Unsupported,
        "The client speaks API {client} but Font Fu serves API {served}: update Font Fu to a version that serves API {major}.x."
        { client: "2.0.0", served: "1.4.0", major: "2" };
    ApiClientTooOld = "api.clientTooOld", Unsupported,
        "The client speaks API {client} but Font Fu serves API {served}: update the client to a version built for API {major}.x."
        { client: "1.9.0", served: "2.1.0", major: "2" };
    FontUnnamed = "font.unnamed", InvalidRequest,
        "Name a font: a face id or a font name." {};
    FontNotCalled = "font.notCalled", NotFound,
        "No font in the library is called \"{font}\"." { font: "Inter Bold" };
    FontAmbiguous = "font.ambiguous", InvalidRequest,
        "\"{font}\" matches {count} fonts. Use one of their ids instead."
        { font: "Inter", count: "18" };
    FontAmbiguousFamily = "font.ambiguousFamily", InvalidRequest,
        "\"{font}\" matches {count} families. Name one family." { font: "Inter", count: "2" };

    // --- fm-core: the api module ---
    SourceNotFound = "source.notFound", NotFound,
        "Source {id} was not found." { id: "4" };
    FolderNotFound = "folder.notFound", NotFound,
        "The folder {path} was not found." { path: "D:\\Fonts" };
    FolderInsideSource = "folder.insideSource", Conflict,
        "This folder is inside {folder}, which is already in the library." { folder: "D:\\Fonts" };
    ImportCopyNotAvailable = "import.copyNotAvailable", Unsupported,
        "Copying fonts into a folder is not available in this version yet." {};
    CatalogsNotAvailable = "catalogs.notAvailable", Unsupported,
        "Online catalogs is not available in this version yet." {};
    LayoutsNotAvailable = "layouts.notAvailable", Unsupported,
        "Saving layouts is not available in this version yet." {};
    LayoutExportNotAvailable = "layoutExport.notAvailable", Unsupported,
        "Exporting layouts is not available in this version yet." {};
    TrashNotAvailable = "trash.notAvailable", Unsupported,
        "Moving files to the trash is not available in this version yet." {};
    ReceiptAppDataNotAvailable = "receipt.appDataNotAvailable", Unsupported,
        "Keeping receipts in the app's data folder is not available in this version yet." {};
    ReceiptNotTrashed = "receipt.notTrashed", Io,
        "The old receipt could not be moved to the trash: {reason}"
        { reason: "The system did not allow the move." };
    ReceiptNotNextToFont = "receipt.notNextToFont", InvalidRequest,
        "The receipt cannot be kept next to this font: its folder is a system folder, paused or not there. Keep it in the app's data folder instead." {};
    SetFileNotAbsolute = "setFile.notAbsolute", InvalidRequest,
        "Choose where the set file is." {};
    CompareSameCopy = "compare.sameCopy", InvalidRequest,
        "Choose two different copies to compare." {};
    ExportNothingPicked = "export.nothingPicked", InvalidRequest,
        "Pick at least one font and one format." {};
    ExportNoOutputFolder = "export.noOutputFolder", InvalidRequest,
        "Choose an output folder." {};
    ExportFamilyEmpty = "export.familyEmpty", InvalidRequest,
        "The family has no fonts to export." {};
    ExportLicenseForbids = "export.licenseForbids", PermissionDenied,
        "{reasons}. Declare a web license for the family to export it."
        { reasons: "Inter Bold: Embedding restricted" };
    SnippetNoFontPicked = "snippet.noFontPicked", InvalidRequest,
        "Pick at least one font." {};
    SpecimenNoFile = "specimen.noFile", InvalidRequest,
        "Choose a file to save the specimen to." {};
    SpecimenPdfNeedsApp = "specimen.pdfNeedsApp", Unsupported,
        "PDF export needs the Font Fu app running." {};
    BriefLimitOutOfRange = "brief.limitOutOfRange", InvalidRequest,
        "Ask for 1 to {max} fonts." { max: "50" };
    DownloadNotAddedFolder = "download.notAddedFolder", InvalidRequest,
        "Fonts can be downloaded only into a folder you added." {};
    McpNoGrantNeeded = "mcp.noGrantNeeded", InvalidRequest,
        "{tool} needs no grant: only the tools that change something do." { tool: "search_fonts" };
    DuplicateSetNotFound = "duplicateSet.notFound", NotFound,
        "Duplicate set {id} was not found." { id: "3f2a9c" };
    DecisionNotFound = "decision.notFound", NotFound,
        "Decision {id} was not found." { id: "12" };
    InstallNoDownloadFolder = "install.noDownloadFolder", Conflict,
        "Choose the folder for installed fonts first, under Settings → Online catalogs." {};
    InstallRelativeDownloadFolder = "install.relativeDownloadFolder", Conflict,
        "Choose the folder for installed fonts with its full path, under Settings → Online catalogs." {};
    InstallSystemFolder = "install.systemFolder", Conflict,
        "Fonts cannot be installed into a system font folder. Choose another folder under Settings → Online catalogs." {};
    InstallSystemFolderChosen = "install.systemFolderChosen", Conflict,
        "Fonts cannot be installed into a system font folder. Choose another folder." {};
    InstallNotSaved = "install.notSaved", Io,
        "The downloaded fonts could not be saved." {};
    InstallFolderNotMade = "install.folderNotMade", Io,
        "The folder for installed fonts could not be made." {};

    // --- fm-core: activation (fm-platform's activation errors) ---
    ActivationFileNotFound = "activation.fileNotFound", NotFound,
        "The font file was not found." {};
    ActivationAccessDenied = "activation.accessDenied", PermissionDenied,
        "The system did not allow access to the font file or the font settings." {};
    ActivationUnsupported = "activation.unsupported", Unsupported,
        "This font cannot be activated on this system." {};
    ActivationSystemFailed = "activation.systemFailed", Io,
        "The system could not change the font's activation." {};

    // --- fm-core: settings ---
    SettingsNotRead = "settings.notRead", Io,
        "The settings file could not be read." {};
    SettingsNotValid = "settings.notValid", InvalidRequest,
        "The settings file is not valid. Fix or remove it to use the defaults." {};
    SettingsNotSaved = "settings.notSaved", Io,
        "The settings could not be saved." {};

    // --- the shell (apps/desktop/src-tauri) and fm-platform's errors it maps ---
    FileNotLocal = "file.notLocal", InvalidRequest,
        "Choose a file on this computer." {};
    UrlNotHttps = "url.notHttps", InvalidRequest,
        "Only https addresses can be opened." {};
    BrowserNotOpened = "browser.notOpened", Io,
        "The browser could not be opened." {};
    FileManagerNotOpened = "fileManager.notOpened", Io,
        "The file manager could not be opened." {};
    FolderPairNoLibraryFont = "folderPair.noLibraryFont", NotFound,
        "The folder holds no font of the library." {};
    PrintDialogNotOpened = "printDialog.notOpened", Io,
        "The print dialog could not be opened." {};
    ActivationNotAvailable = "activation.notAvailable", Unsupported,
        "Font activation is not available on this system." {};
    AppLanguageNotAvailable = "appLanguage.notAvailable", InvalidRequest,
        "This language is not available." {};
    HelpPageNotFound = "helpPage.notFound", NotFound,
        "This help page does not exist." {};
    UpdateDownloadGone = "update.downloadGone", NotFound,
        "The downloaded update is gone." {};
    UpdateNotSigned = "update.notSigned", PermissionDenied,
        "The update was not installed: it is not signed with Font Fu's release key. Download Font Fu from its releases page instead." {};
    UpdateNotInstalled = "update.notInstalled", Io,
        "The update could not be downloaded or installed. Try again later." {};
    UpdateServerUnreachable = "update.serverUnreachable", Io,
        "Font Fu could not reach its release server. Check your connection and try again." {};
    UpdateNotOffered = "update.notOffered", Unsupported,
        "{reason}" { reason: "This copy of Font Fu does not update itself." };
    UpdateNoneOnOffer = "update.noneOnOffer", NotFound,
        "No update is on offer. Check for updates first." {};

    // --- MockApi (the same errors the rest of the core gives from E59.3) ---
    FaceNotFound = "face.notFound", NotFound,
        "Face {id} was not found." { id: "12" };
    FamilyNotFound = "family.notFound", NotFound,
        "Family {id} was not found." { id: "3" };
    CollectionNotFound = "collection.notFound", NotFound,
        "Collection {id} was not found." { id: "7" };
    SetNotFound = "set.notFound", NotFound,
        "Set {id} was not found." { id: "5" };
    CharacterNotFound = "character.notFound", NotFound,
        "Character U+{codePoint} was not found." { codePoint: "0416" };
    ActionNotFound = "action.notFound", NotFound,
        "Action {id} was not found." { id: "9" };
    CleanupNotFound = "cleanup.notFound", NotFound,
        "Cleanup {id} was not found." { id: "21" };
    SidecarConflictNotFound = "sidecarConflict.notFound", NotFound,
        "Sidecar conflict {id} was not found." { id: "2" };
    FoundryNotFound = "foundry.notFound", NotFound,
        "The foundry \"{name}\" was not found." { name: "Klim Type Foundry" };
    FoundryMergeNotFound = "foundryMerge.notFound", NotFound,
        "A merge of the foundry \"{name}\" was not found." { name: "Klim" };
    VirtualStyleNotFound = "virtualStyle.notFound", NotFound,
        "Virtual style {id} was not found." { id: "4" };
    ComparisonNotFound = "comparison.notFound", NotFound,
        "Comparison {id} was not found." { id: "6" };
    CleanupSessionNotFound = "cleanupSession.notFound", NotFound,
        "Session {id} was not found." { id: "8" };
    SetFileNotFound = "setFile.notFound", NotFound,
        "The set file {path} was not found." { path: "D:\\Sets\\Brand.fmset" };
    CollectionColorUnknown = "collection.colorUnknown", InvalidRequest,
        "Pick one of the eight collection colours." {};
    RuleGroupEmpty = "ruleGroup.empty", InvalidRequest,
        "Every group of a smart collection's rules needs at least one rule." {};
    RuleWeightReversed = "rule.weightReversed", InvalidRequest,
        "The lowest weight of a rule is above its highest." {};
    RuleWidthReversed = "rule.widthReversed", InvalidRequest,
        "The narrowest width of a rule is above its widest." {};
    CollectionSelfReference = "collection.selfReference", InvalidRequest,
        "The rules of \"{name}\" include the collection itself." { name: "Display faces" };
    SmartCollectionIncludesItself = "smartCollection.includesItself", InvalidRequest,
        "A smart collection's rules cannot include the collection itself." {};
    SubsetNoPreset = "subset.noPreset", InvalidRequest,
        "Pick at least one character set to keep." {};
    SubsetUnknownPreset = "subset.unknownPreset", InvalidRequest,
        "There is no character set called \"{name}\". Pick one of: {presets}."
        { name: "Klingon", presets: "latin, latin-ext, cyrillic, greek" };
    SubsetNoRange = "subset.noRange", InvalidRequest,
        "Enter at least one Unicode range to keep." {};
    SubsetBadRange = "subset.badRange", InvalidRequest,
        "\"{value}\" is not a Unicode range. Write it like U+0000-00FF, U+0131 or U+4??."
        { value: "U+ZZZZ" };
    SubsetNoText = "subset.noText", InvalidRequest,
        "Type or paste the text whose characters to keep." {};
    SubsetNoCharacters = "subset.noCharacters", InvalidRequest,
        "{font}: The font has none of the characters to keep. Choose other characters, or export it without a subset."
        { font: "Inter Bold" };
    LanguagePresetUnknown = "languagePreset.unknown", InvalidRequest,
        "Unknown language preset \"{code}\". Use a preset code such as \"en\" or \"sr-Cyrl\"." { code: "xx" };
    VirtualStyleInSmartCollection = "virtualStyle.inSmartCollection", InvalidRequest,
        "A virtual style goes in a manual collection or a set, not a smart collection." {};
    VirtualStyleNoHolder = "virtualStyle.noHolder", InvalidRequest,
        "Choose one collection or one set for the virtual style." {};
    VirtualStyleUnnamed = "virtualStyle.unnamed", InvalidRequest,
        "Give the style a name." {};
    VirtualStyleNotVariable = "virtualStyle.notVariable", InvalidRequest,
        "“{font}” is not a variable font, so it has no instances to pin." { font: "Inter Bold" };
    VirtualStyleNoAxis = "virtualStyle.noAxis", InvalidRequest,
        "“{font}” has no axis “{axis}”. Its axes are {axes}."
        { font: "Inter Variable", axis: "GRAD", axes: "wdth, wght" };
    VirtualStyleAxisOutOfRange = "virtualStyle.axisOutOfRange", InvalidRequest,
        "{axis} ({tag}) goes from {min} to {max}; {value} is outside it."
        { axis: "Weight", tag: "wght", min: "100", max: "900", value: "950" };
    VirtualStyleNameTaken = "virtualStyle.nameTaken", Conflict,
        "“{font}” already has a style named “{name}” here." { font: "Inter Variable", name: "Semi" };
    CollectionNameTaken = "collection.nameTaken", Conflict,
        "A collection named \"{name}\" already exists here." { name: "Display faces" };
    CollectionUnnamed = "collection.unnamed", InvalidRequest,
        "Give the collection a name." {};
    SmartCollectionRulesAndGroup = "smartCollection.rulesAndGroup", InvalidRequest,
        "Give a smart collection rules or a rule group, not both." {};
    ManualCollectionNoRules = "manualCollection.noRules", InvalidRequest,
        "A manual collection has no rules; make a smart collection instead." {};
    CollectionInsideItself = "collection.insideItself", InvalidRequest,
        "A collection cannot go inside itself or one of its children." {};
    SmartCollectionFillsItself = "smartCollection.fillsItself", InvalidRequest,
        "A smart collection fills itself from its rules." {};
    SourceNoFolder = "source.noFolder", InvalidRequest,
        "Choose a folder to add." {};
    SourceNoCopyFolder = "source.noCopyFolder", InvalidRequest,
        "Choose a library folder to copy the fonts into." {};
    SourceAlreadyAdded = "source.alreadyAdded", Conflict,
        "This folder is already in the library." {};
    SourceSystemNotRemovable = "source.systemNotRemovable", PermissionDenied,
        "System fonts cannot be removed." {};
    CharacterNotACharacter = "character.notACharacter", InvalidRequest,
        "U+{codePoint} is not a character." { codePoint: "D800" };
    FoundryUnknownNotMerged = "foundry.unknownNotMerged", InvalidRequest,
        "The unknown foundry cannot be merged." {};
    FoundryMergedIntoItself = "foundry.mergedIntoItself", InvalidRequest,
        "A foundry cannot be merged into itself." {};
    GlyphTraitUnknown = "glyphTrait.unknown", InvalidRequest,
        "There is no glyph trait {id}. The traits are {traits}."
        { id: "stencil", traits: "a.double-story, g.single-story" };
    ImageUnreadable = "image.unreadable", Unsupported,
        "This image could not be read." {};
    PreviewSizeOutOfRange = "preview.sizeOutOfRange", InvalidRequest,
        "Preview size must be between 8 and 300 px." {};
    CompareFontCount = "compare.fontCount", InvalidRequest,
        "Compare 2 to 4 fonts." {};
    CompareTextTooLong = "compare.textTooLong", InvalidRequest,
        "Comparison text must be at most 500 characters." {};
    TagUnnamed = "tag.unnamed", InvalidRequest,
        "Give the tag a name." {};
    TagNoFonts = "tag.noFonts", InvalidRequest,
        "Choose the fonts to tag." {};
    RatingOutOfRange = "rating.outOfRange", InvalidRequest,
        "A rating is 1 to 5 stars, or 0 to clear it." {};
    SetUnnamed = "set.unnamed", InvalidRequest,
        "Give the set a name." {};
    SetFileNotSaved = "setFile.notSaved", Io,
        "The set could not be saved there." {};
    SetFileNotASetFile = "setFile.notASetFile", InvalidRequest,
        "This file is not a Font Fu set file." {};
    LicenseSeatsNegative = "license.seatsNegative", InvalidRequest,
        "The number of seats cannot be below 0." {};
    LicenseBadDate = "license.badDate", InvalidRequest,
        "\"{date}\" is not a date. Write the purchase date as YYYY-MM-DD, for example 2026-03-01."
        { date: "12/03/2024" };
    ReceiptFileMissing = "receipt.fileMissing", InvalidRequest,
        "The receipt file is not there. Pick the file again." {};
    AxisValueNotANumber = "axis.valueNotANumber", InvalidRequest,
        "An axis value must be a number." {};
    SpecimenCollectionEmpty = "specimen.collectionEmpty", InvalidRequest,
        "The collection {name} is empty. Add fonts to it to export a specimen." { name: "Display faces" };
    SpecimenEmbeddingRestricted = "specimen.embeddingRestricted", PermissionDenied,
        "{fonts}: Embedding restricted and no license declared, so the font may not be embedded in a specimen. Declare a license for the family to export it."
        { fonts: "Inter Bold, Inter Black" };
    DocumentUnreadable = "document.unreadable", NotFound,
        "This document's fonts could not be read." {};
    DocumentTypeUnsupported = "document.typeUnsupported", Unsupported,
        "Font Fu reads the fonts of .indd, .ai, .psd, .sketch, .fig, .docx and .pptx documents only." {};
    McpToolNotAllowed = "mcp.toolNotAllowed", PermissionDenied,
        "AI assistants may not use {tool} yet. Turn on \"{label}\" in Settings → AI assistants to allow it."
        { tool: "activate_fonts", label: "Activate fonts" };
    McpUserRefused = "mcp.userRefused", PermissionDenied,
        "The user did not allow {tool}. Nothing was changed." { tool: "activate_fonts" };
    McpRequestGone = "mcp.requestGone", NotFound,
        "This request from an AI assistant was already answered or timed out." {};
    LayoutNameTaken = "layout.nameTaken", Conflict,
        "There is already a layout named “{name}”." { name: "Poster" };
    LayoutNotFromPreset = "layout.notFromPreset", InvalidRequest,
        "Only a layout that started from a preset can be reset to its original." {};
    LayoutVersionGone = "layoutVersion.gone", NotFound,
        "That version is no longer kept." {};
    LayoutVersionInvalid = "layoutVersion.invalid", InvalidRequest,
        "This version cannot be restored: it is not a valid layout." {};
    LayoutExportBadScale = "layoutExport.badScale", InvalidRequest,
        "A layout exports at 1x or 2x." {};
    LayoutExportUnknownBlock = "layoutExport.unknownBlock", InvalidRequest,
        "A font was given for a block that does not exist." {};
    LayoutGone = "layout.gone", NotFound,
        "That layout no longer exists." {};
    LayoutFileUnreadable = "layout.fileUnreadable", InvalidRequest,
        "This layout file cannot be read. Fix it by hand or save over it." {};
    LayoutBadName = "layout.badName", InvalidRequest,
        "That is not a layout name the app can use." {};
    LayoutUnnamed = "layout.unnamed", InvalidRequest,
        "A layout needs a name." {};
    ComparisonUnnamed = "comparison.unnamed", InvalidRequest,
        "A comparison needs a name." {};
    ComparisonFontCount = "comparison.fontCount", InvalidRequest,
        "A comparison holds {min} to {max} fonts, not {count}." { min: "2", max: "6", count: "9" };
    ComparisonFontTwice = "comparison.fontTwice", InvalidRequest,
        "A comparison names each font once." {};
    CatalogOffRefresh = "catalog.offRefresh", Conflict,
        "Turn on {catalog} before refreshing it." { catalog: "google" };
    CatalogOff = "catalog.off", Conflict,
        "{catalog} is turned off. Turn it on to fetch its fonts." { catalog: "google" };
    CatalogFamilyNotListed = "catalog.familyNotListed", NotFound,
        "{family} is not in the {catalog} list. Refresh the catalog." { family: "Inter", catalog: "google" };
    DuplicateSetNotACopy = "duplicateSet.notACopy", InvalidRequest,
        "{path} is not a copy of {set}." { path: "D:\\Fonts\\Inter-Regular.ttf", set: "3f2a9c" };
    CleanupPlanChoiceNotAConflict = "cleanupPlan.choiceNotAConflict", InvalidRequest,
        "A choice names a value that is not a conflict of this plan." {};
    CleanupSessionNotAFile = "cleanupSession.notAFile", InvalidRequest,
        "{path} is not a file of this session." { path: "D:\\Fonts\\Inter-Regular.ttf" };
    CleanupSessionNotHidden = "cleanupSession.notHidden", InvalidRequest,
        "{path} is not a hidden copy." { path: "D:\\Fonts\\Inter-Regular.ttf" };
    // --- E59.3 A: fm-core: the index, search, collections, rules, tags, sets, sources, duplicates and cleanup ---
    TagNotFound = "tag.notFound", NotFound,
        "Tag {id} was not found." { id: "11" };
    SmartCollectionNotActivatable = "smartCollection.notActivatable", Unsupported,
        "Activating a smart collection is not available yet." {};
    FontFileNotRead = "fontFile.notRead", Io,
        "The font file could not be read." {};
    MetadataMergeNoConflict = "metadataMerge.noConflict", InvalidRequest,
        "Face {kept} has no conflict on that field with face {take}." { kept: "12", take: "14" };
    IndexFolderNotMade = "index.folderNotMade", Io,
        "The library index folder could not be created." {};
    IndexMadeByNewer = "index.madeByNewer", Unsupported,
        "The library index was made by a newer Font Fu. Update the app to open it." {};
    IndexNotReadOrWritten = "index.notReadOrWritten", Io,
        "The library index could not be read or written." {};
    GlyphNotFound = "glyph.notFound", NotFound,
        "The glyph '{glyph}' (U+{codePoint}) of face {face} was not found."
        { glyph: "Ж", codePoint: "0416", face: "12" };
    GlyphTraitNoValue = "glyphTrait.noValue", InvalidRequest,
        "{traitId} has no value {value}. Its values are {values}."
        { traitId: "stencil", value: "maybe", values: "yes, no" };
    GlyphTraitNoNumber = "glyphTrait.noNumber", InvalidRequest,
        "{traitId} measures no number; ask for one of its values." { traitId: "stencil" };
    GlyphTraitNoSuchMeasure = "glyphTrait.noSuchMeasure", InvalidRequest,
        "{traitId} has no measure {measure}. Its measures are {measures}."
        { traitId: "contrast", measure: "angle", measures: "ratio" };
    GlyphTraitNoMeasure = "glyphTrait.noMeasure", InvalidRequest,
        "{traitId} has no measure." { traitId: "stencil" };
    GlyphTraitRangeUnbounded = "glyphTrait.rangeUnbounded", InvalidRequest,
        "A range on {traitId} needs a lower or an upper bound." { traitId: "contrast" };
    GlyphTraitBoundNotANumber = "glyphTrait.boundNotANumber", InvalidRequest,
        "A bound on {traitId} is not a number." { traitId: "contrast" };
    GlyphTraitRangeEmpty = "glyphTrait.rangeEmpty", InvalidRequest,
        "The range on {traitId} is empty: {min} is above {max}."
        { traitId: "contrast", min: "0.8", max: "0.2" };
    SetNameTaken = "set.nameTaken", Conflict,
        "There is already a set named “{name}”." { name: "Brand" };
    SetFaceNotRead = "set.faceNotRead", Conflict,
        "“{family} {style}” has not been read yet. Scan the library, then export the set again."
        { family: "Inter", style: "Bold" };
    SidecarNotRead = "sidecar.notRead", Io,
        "A sidecar metadata file could not be read." {};
    SidecarNotWritten = "sidecar.notWritten", Io,
        "A sidecar metadata file could not be written." {};
    SourceListNotSaved = "sourceList.notSaved", Io,
        "The list of library folders could not be saved." {};
    SourceFontsActive = "source.fontsActive", Conflict,
        "Deactivate the fonts of this folder before removing it." {};
    VirtualStyleAxisTwice = "virtualStyle.axisTwice", InvalidRequest,
        "The axis “{axis}” is given twice." { axis: "wght" };
    KeepCopyKeepGone = "keepCopy.keepGone", NotFound,
        "The copy to keep is not there any more, so nothing was moved: {path}."
        { path: "D:\\Fonts\\Inter-Regular.ttf" };
    CleanupStillApplyingUndo = "cleanup.stillApplyingUndo", Busy,
        "This cleanup is still being applied. Cancel it or wait, then undo." {};
    CleanupStillApplyingShow = "cleanup.stillApplyingShow", Busy,
        "This cleanup is still being applied. Cancel it or wait, then show the copy." {};
    InventoryNotSaved = "inventory.notSaved", Io,
        "The license inventory could not be saved there." {};
    SetFileNotOpened = "setFile.notOpened", Io,
        "The set file could not be opened." {};

    // --- E59.3 B: fm-core: export, web export, subsets, previews, the Studio, specimens and print, receipts, documents ---
    FontFileNotPreviewable = "fontFile.notPreviewable", Unsupported,
        "This file is not a font the preview can show." {};
    FontFileNoSuchFace = "fontFile.noSuchFace", NotFound,
        "Face {index} of the font file was not found." { index: "3" };
    FaceMalformed = "face.malformed", Unsupported,
        "This face cannot be rendered: its font data is malformed." {};
    GlyphMalformed = "glyph.malformed", Unsupported,
        "This glyph cannot be exported: the font data is malformed." {};
    GlyphNoOutlines = "glyph.noOutlines", Unsupported,
        "This font has no outlines to export." {};
    PalettesMalformed = "palettes.malformed", Unsupported,
        "The font's palettes cannot be read: its font data is malformed." {};
    LanguagePresetDidYouMean = "languagePreset.didYouMean", InvalidRequest,
        "Unknown language preset \"{code}\". Did you mean {suggestions}?"
        { code: "sr", suggestions: "\"sr-Cyrl\" or \"sr-Latn\"" };
    ImageNoText = "image.noText", InvalidRequest,
        "No text was found in this image." {};
    ImageTooLarge = "image.tooLarge", InvalidRequest,
        "The image file is too large; crop it to the text." {};
    ImageTextTooSmall = "image.textTooSmall", InvalidRequest,
        "The text in this image is too small; use a larger screenshot." {};
    ImageSideTooLarge = "image.sideTooLarge", InvalidRequest,
        "The image is larger than {max} px on a side; crop it to the text." { max: "4096" };
    ImageNotPng = "image.notPng", Unsupported,
        "Only PNG images can be read." {};
    ImagePngKindUnsupported = "image.pngKindUnsupported", Unsupported,
        "This kind of PNG cannot be read; save it as an 8-bit grey or colour PNG without interlacing." {};
    ImageNotSaved = "image.notSaved", Io,
        "The image could not be saved." {};
    PreviewNoText = "preview.noText", InvalidRequest,
        "Type some text to preview." {};
    PreviewTextTooLong = "preview.textTooLong", InvalidRequest,
        "Preview text must be at most 10,000 characters." {};
    TagInvalid = "tag.invalid", InvalidRequest,
        "An axis or feature tag must be four characters, like wght." {};
    ColorNotHex = "color.notHex", InvalidRequest,
        "A colour must be CSS hex, like #1a1a1a." {};
    PreviewCacheNotOpened = "previewCache.notOpened", Io,
        "The preview cache could not be opened." {};
    PreviewNotCached = "preview.notCached", Io,
        "A preview could not be cached." {};
    LayoutBlockNoFont = "layoutBlock.noFont", InvalidRequest,
        "A block has no font to be set in." {};
    LayoutNotSaved = "layout.notSaved", Io,
        "The layout could not be saved." {};
    LayoutFileNotRead = "layout.fileNotRead", Io,
        "The layout file could not be read." {};
    LayoutsFolderNotRead = "layouts.folderNotRead", Io,
        "The layouts folder could not be read." {};
    LayoutHistoryNotRead = "layoutHistory.notRead", Io,
        "The layout history could not be read." {};
    LayoutVersionNotKept = "layoutVersion.notKept", Io,
        "The previous version of the layout could not be kept." {};
    LayoutVersionNotRead = "layoutVersion.notRead", Io,
        "The version could not be read." {};
    ReceiptNotCopied = "receipt.notCopied", Io,
        "The receipt could not be copied." {};
    ReceiptNotAFile = "receipt.notAFile", InvalidRequest,
        "The receipt must be a file." {};
    ReceiptTooManyNamed = "receipt.tooManyNamed", InvalidRequest,
        "The folder \"{folder}\" already holds too many receipts named like this one."
        { folder: "D:\\Licenses" };
    SpecimenNotSaved = "specimen.notSaved", Io,
        "The specimen could not be saved." {};
    SpecimenNotPrepared = "specimen.notPrepared", Io,
        "The specimen could not be prepared." {};
    SpecimenPdfNotPrinted = "specimen.pdfNotPrinted", Io,
        "The PDF specimen could not be printed." {};
    OutputFolderNotOpened = "outputFolder.notOpened", Io,
        "The output folder could not be opened." {};
    OutputFolderNotMade = "outputFolder.notMade", Io,
        "The output folder could not be created." {};
    OutputFolderIsAFile = "outputFolder.isAFile", InvalidRequest,
        "The output folder is a file. Choose a folder." {};
    ExportFaceFailed = "exportFace.failed", InvalidRequest,
        "{font}: {reason}" { font: "Inter Bold", reason: "The font is damaged and cannot be converted." };
    ExportFileExists = "export.fileExists", InvalidRequest,
        "{name} already exists in the output folder. Choose another folder, or move the file first."
        { name: "Inter-Bold.woff2" };
    ExportNameClash = "export.nameClash", InvalidRequest,
        "Two of the fonts would both be written as {name}. Export them separately."
        { name: "Inter-Bold.woff2" };
    WebFontNotWritten = "webFont.notWritten", Io,
        "The web font could not be written." {};
    WebFontType1 = "webFont.type1", Unsupported,
        "This is a Type 1 font. Only TrueType and OpenType fonts can be converted to web fonts." {};
    WebFontNotSfnt = "webFont.notSfnt", Unsupported,
        "This file is not a TrueType or OpenType font." {};
    WebFontDamaged = "webFont.damaged", Unsupported,
        "The font is damaged and cannot be converted." {};
    WebFontTooLarge = "webFont.tooLarge", Unsupported,
        "The font is too large for a web font." {};
    WebFontTooManyTables = "webFont.tooManyTables", Unsupported,
        "The font has too many tables for a web font." {};
    SubsetFontDamaged = "subset.fontDamaged", Unsupported,
        "The font is damaged and cannot be subset." {};
    SubsetCffUnsupported = "subset.cffUnsupported", Unsupported,
        "Fonts with PostScript (CFF) outlines cannot be subset yet. Export them without a subset." {};
    SubsetLicenseForbids = "subset.licenseForbids", PermissionDenied,
        "The font's license does not allow subsetting. Export it without a subset." {};
    SubsetFailed = "subset.failed", Unsupported,
        "The font could not be subset." {};

    // --- E59.3 C: fm-core: catalogs and installs, updates, the scanner, the endpoint, logging, startup ---
    CatalogNotRefreshed = "catalog.notRefreshed", Io,
        "{catalog} could not be refreshed. {reason}" { catalog: "Google Fonts", reason: "The catalog could not be reached. Check the connection and try again." };
    CatalogPreviewsUnavailable = "catalog.previewsUnavailable", Unsupported,
        "Catalog previews are not available here." {};
    CatalogPreviewNotFetched = "catalog.previewNotFetched", Io,
        "The preview of {family} could not be fetched. {reason}" { family: "Lato", reason: "The catalog took too long to answer. Try again later." };
    CatalogFamilyNotDownloaded = "catalog.familyNotDownloaded", Io,
        "{family} could not be downloaded. {reason}" { family: "Lato", reason: "The downloaded fonts could not be saved." };
    CatalogNotAvailable = "catalog.notAvailable", Unsupported,
        "{catalog} is not available in this version." { catalog: "Fontshare" };
    CatalogCacheUnreadable = "catalog.cacheUnreadable", Io,
        "The {catalog} cache cannot be read. Refresh the catalog." { catalog: "Google Fonts" };
    CatalogTooSlow = "catalog.tooSlow", Io,
        "The catalog took too long to answer. Try again later." {};
    CatalogUnreachable = "catalog.unreachable", Io,
        "The catalog could not be reached. Check the connection and try again." {};
    CatalogAnsweredError = "catalog.answeredError", Io,
        "The catalog answered with an error ({status}). Try again later." { status: "503 Service Unavailable" };
    CatalogTooMuchData = "catalog.tooMuchData", Io,
        "The catalog sent more data than Font Fu accepts." {};
    CatalogBadIndex = "catalog.badIndex", Io,
        "The catalog sent an index Font Fu cannot read." {};
    CatalogIncompleteIndex = "catalog.incompleteIndex", Io,
        "The catalog sent an incomplete index Font Fu cannot read." {};
    CatalogBadFileList = "catalog.badFileList", Io,
        "The catalog sent a file list Font Fu cannot read." {};
    CatalogBadFile = "catalog.badFile", Io,
        "The catalog sent a file Font Fu cannot read." {};
    CatalogCacheNotSaved = "catalog.cacheNotSaved", Io,
        "The catalog cache could not be saved." {};
    CatalogFamilyNotFound = "catalog.familyNotFound", NotFound,
        "The {catalog} family \"{family}\" was not found." { catalog: "Fontshare", family: "Satoshi" };
    CatalogNotDownloaded = "catalog.notDownloaded", NotFound,
        "{family} was never downloaded from {catalog}." { family: "Lato", catalog: "Google Fonts" };
    CatalogNoUpdate = "catalog.noUpdate", Conflict,
        "{catalog} has no newer version of {family}. Check for updates first." { catalog: "Google Fonts", family: "Lato" };
    CatalogUpdateNotTrashed = "catalog.updateNotTrashed", Io,
        "{family} was not updated: {file} could not be moved to the trash. Nothing was changed. {reason}" { family: "Lato", file: "Lato-Bold.ttf", reason: "The file is open in another app." };
    CatalogUpdateNotDeactivated = "catalog.updateNotDeactivated", Io,
        "{family} was not updated: {font} could not be deactivated. Nothing was changed. {reason}" { family: "Lato", font: "Lato Bold", reason: "The system refused the change." };
    CatalogUpdateNotSaved = "catalog.updateNotSaved", Io,
        "{family} was not updated: the new files could not be saved. The old files were put back. {reason}" { family: "Lato", reason: "The disk is full." };
    LicenseNotFound = "license.notFound", NotFound,
        "{name} {version} is not one of the libraries shipped in Font Fu." { name: "serde", version: "1.0.0" };
    EndpointFileNotRemoved = "endpoint.fileNotRemoved", Io,
        "The local API file could not be removed." {};
    EndpointTokenNotSaved = "endpoint.tokenNotSaved", Io,
        "The local API token could not be saved." {};
    EndpointFileNotWritten = "endpoint.fileNotWritten", Io,
        "The local API file could not be written." {};
    LoggingAlreadySetUp = "logging.alreadySetUp", Conflict,
        "Logging is already set up." {};
    LogFileNotOpened = "logFile.notOpened", Io,
        "The log file could not be opened." {};
    SourceFolderNotOpened = "sourceFolder.notOpened", Io,
        "The source folder could not be opened." {};
    SourceNotAFolder = "source.notAFolder", InvalidRequest,
        "The source is not a folder." {};
    FolderUnreadable = "folder.unreadable", Io,
        "A folder could not be read." {};
    FolderUnreadableToEnd = "folder.unreadableToEnd", Io,
        "A folder could not be read to the end." {};
    FileUnreadable = "file.unreadable", Io,
        "A file could not be read." {};
    LinkBroken = "link.broken", Io,
        "A link points to nothing." {};
    LinkNotFollowed = "link.notFollowed", Io,
        "A link could not be followed." {};
    WatchNotStarted = "watch.notStarted", Io,
        "File changes cannot be watched." {};
    SourceFolderNotWatched = "sourceFolder.notWatched", Io,
        "The source folder could not be watched." {};
    AppFolderNotCreated = "appFolder.notCreated", Io,
        "An app folder could not be created." {};
    UpdateCheckNotSaved = "updateCheck.notSaved", Io,
        "The time of the last update check could not be saved." {};
    UpdateNotSaved = "update.notSaved", Io,
        "The downloaded update could not be saved." {};
    UpdateNotPrepared = "update.notPrepared", Io,
        "The update could not be prepared." {};
    UpdateNoticeNotSaved = "updateNotice.notSaved", Io,
        "The update notice could not be saved." {};

    // --- E59.3 D: the CLI, the client, the endpoint, the MCP server and the shell ---
    // The CLI (fm).
    CollectionNotNamed = "collection.notNamed", InvalidRequest,
        "Name a collection: its id or its name." {};
    CollectionNotCalled = "collection.notCalled", NotFound,
        "No collection in the library is called \"{name}\"." { name: "Display faces" };
    CollectionAmbiguous = "collection.ambiguous", InvalidRequest,
        "\"{name}\" matches {count} collections. Use one of their ids instead."
        { name: "Display", count: "2" };
    SetNotNamed = "set.notNamed", InvalidRequest,
        "Name a set: its id or its name." {};
    SetNotCalled = "set.notCalled", NotFound,
        "No set in the library is called \"{name}\"." { name: "Brand refresh" };
    SetAmbiguous = "set.ambiguous", InvalidRequest,
        "\"{name}\" matches {count} sets. Use one of their ids instead."
        { name: "Brand", count: "2" };
    ActivationNeedsTheApp = "activation.needsTheApp", Unsupported,
        "Font Fu must be running to activate fonts; start it and try again." {};
    SetFileNotWritten = "setFile.notWritten", Io,
        "The set could not be written to {path}." { path: "D:\\Sets\\brand.json" };
    SetExportNotAnExport = "setExport.notAnExport", InvalidRequest,
        "{path} is not a set exported by Font Fu." { path: "D:\\Sets\\brand.json" };
    FileNotRead = "file.notRead", Io,
        "{path} could not be read." { path: "D:\\Sets\\brand.json" };
    FileAlreadyExists = "file.alreadyExists", InvalidRequest,
        "{path} already exists. Use --force to replace it." { path: "D:\\Out\\inter.png" };
    PathNotFound = "path.notFound", Io,
        "The path could not be found." {};
    PathNotUnicode = "path.notUnicode", InvalidRequest,
        "The path is not valid Unicode. Choose another path." {};
    PreviewNotWritten = "preview.notWritten", Io,
        "The preview could not be written to {path}." { path: "D:\\Out\\inter.png" };
    CleanupPlanNotWritten = "cleanupPlan.notWritten", Io,
        "The plan could not be written to {path}." { path: "D:\\Out\\plan.json" };
    CleanupPlanNotAPlan = "cleanupPlan.notAPlan", InvalidRequest,
        "{path} is not a cleanup plan made by Font Fu." { path: "D:\\Out\\plan.json" };
    CleanupApplyNeedsYes = "cleanupApply.needsYes", InvalidRequest,
        "With --json, fm duplicates apply cannot ask. Add --yes to apply the plan." {};
    ManPagesNotWritten = "manPages.notWritten", Io,
        "The man pages could not be written to {path}." { path: "D:\\Out\\man" };
    CommandLineNotValid = "commandLine.notValid", InvalidRequest,
        "The command line is not valid. See fm --help." {};
    PreviewStdoutWithJson = "preview.stdoutWithJson", InvalidRequest,
        "--out - writes the PNG to stdout and cannot be used with --json. Name a file." {};
    AppFoldersNotFound = "appFolders.notFound", Io,
        "The app folders could not be found." {};
    // The client (fm-client).
    LocalApiTokenRefused = "localApi.tokenRefused", PermissionDenied,
        "Font Fu did not accept the token of its local API. Check the token in Font Fu under Settings > Local API, or restart Font Fu." {};
    LocalApiNotRunning = "localApi.notRunning", Io,
        "Font Fu is not running, or its local API does not answer." {};
    LocalApiConnectionLost = "localApi.connectionLost", Io,
        "The connection to Font Fu was lost." {};
    // The endpoint (fm-endpoint): HTTP and the pipe.
    EndpointMcpOff = "endpoint.mcpOff", NotFound,
        "The MCP server is off. Turn it on in Settings > AI assistants." {};
    EndpointTokenRequired = "endpoint.tokenRequired", PermissionDenied,
        "A valid token is required (Authorization: Bearer <token>)." {};
    EndpointBadVersionHeader = "endpoint.badVersionHeader", InvalidRequest,
        "The {header} header must be a version like {version}."
        { header: "Fm-Api-Version", version: "1.4.0" };
    EndpointVersionTakesGet = "endpoint.versionTakesGet", InvalidRequest,
        "The version route takes GET." {};
    EndpointEventsTakeGet = "endpoint.eventsTakeGet", InvalidRequest,
        "The event stream takes GET." {};
    EndpointRoutesTakePost = "endpoint.routesTakePost", InvalidRequest,
        "Every route takes POST." {};
    EndpointRouteNotFound = "endpoint.routeNotFound", NotFound,
        "The route {route} was not found." { route: "/v1/no_such_method" };
    EndpointBodyTooLarge = "endpoint.bodyTooLarge", InvalidRequest,
        "The request body is too large." {};
    EndpointBodyUnreadable = "endpoint.bodyUnreadable", InvalidRequest,
        "The request body could not be read." {};
    EndpointFromWebPage = "endpoint.fromWebPage", PermissionDenied,
        "Requests from a web page are not allowed." {};
    EndpointBadHost = "endpoint.badHost", PermissionDenied,
        "The Host header must be 127.0.0.1 or localhost with this port." {};
    EndpointNotJsonForMethod = "endpoint.notJsonForMethod", InvalidRequest,
        "The request is not valid JSON for this method." {};
    EndpointNoRequestTaken = "endpoint.noRequestTaken", InvalidRequest,
        "This method takes no request." {};
    EndpointWindowOnly = "endpoint.windowOnly", PermissionDenied,
        "Only the Font Fu window can change what AI assistants may do." {};
    IpcMessageTooLong = "ipc.messageTooLong", InvalidRequest,
        "The message is longer than 1 MiB." {};
    IpcNotJson = "ipc.notJson", InvalidRequest,
        "The message is not valid JSON." {};
    IpcOtherVersion = "ipc.otherVersion", Unsupported,
        "The client sent message version {client}, but Font Fu speaks version {served}."
        { client: "2", served: "1" };
    IpcNoMethod = "ipc.noMethod", Unsupported,
        "Font Fu has no method `{method}`." { method: "list_fontz" };
    IpcNotARequest = "ipc.notARequest", InvalidRequest,
        "The message is not a request." {};
    // The MCP server (fm-mcp).
    McpMutationsRefused = "mcp.mutationsRefused", PermissionDenied,
        "Font Fu does not allow AI assistants to change fonts here." {};
    McpBadArguments = "mcp.badArguments", InvalidRequest,
        "The arguments for {tool} are not valid: {reason}."
        { tool: "search_fonts", reason: "missing field `query`" };
    McpToolNotFound = "mcp.toolNotFound", NotFound,
        "The tool {tool} was not found." { tool: "delete_everything" };
    GlyphTraitBadFilter = "glyphTrait.badFilter", InvalidRequest,
        "This glyph trait filter cannot be read: {reason}."
        { reason: "\"O.roundness>0.9\": use >= or <=" };
    GlyphTraitValueAndRange = "glyphTrait.valueAndRange", InvalidRequest,
        "A glyph trait takes a value or a range, not both." {};
    McpSourceAndFolder = "mcp.sourceAndFolder", InvalidRequest,
        "Give source_id or folder, not both." {};
    McpHalfFolderPair = "mcp.halfFolderPair", InvalidRequest,
        "A folder pair needs keep_folder and remove_folder." {};
    McpManyScopes = "mcp.manyScopes", InvalidRequest,
        "Give one scope: source_id, folder, set_ids, or keep_folder with remove_folder." {};
    McpLanguagesAndText = "mcp.languagesAndText", InvalidRequest,
        "Give either languages or text, not both." {};
    McpNoLanguagesOrText = "mcp.noLanguagesOrText", InvalidRequest,
        "Give languages or text to check." {};
    McpManyTargets = "mcp.manyTargets", InvalidRequest,
        "Give only one of face_ids, family_id, collection_id or set_id." {};
    McpNoTarget = "mcp.noTarget", InvalidRequest,
        "Give face_ids, family_id, collection_id or set_id to activate." {};
    McpPreviewTextTooLong = "mcp.previewTextTooLong", InvalidRequest,
        "Preview text must be at most {max} characters." { max: "500" };
    McpPresetsAndText = "mcp.presetsAndText", InvalidRequest,
        "Give either subset_presets or subset_text, not both." {};
    McpNoSpecimenFolder = "mcp.noSpecimenFolder", InvalidRequest,
        "Choose a folder for the specimen." {};
    McpSpecimenExists = "mcp.specimenExists", Conflict,
        "{path} is already there. Pass overwrite to replace it."
        { path: "D:\\Out\\inter-specimen.pdf" };

}

#[cfg(test)]
mod tests;
