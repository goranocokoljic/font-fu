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
        "foundry {name} was not found." { name: "Klim Type Foundry" };
    FoundryMergeNotFound = "foundryMerge.notFound", NotFound,
        "merged foundry {name} was not found." { name: "Klim" };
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
        "{family} {style}: The font has none of the characters to keep. Choose other characters, or export it without a subset."
        { family: "Inter", style: "Bold" };
    LanguagePresetUnknown = "languagePreset.unknown", InvalidRequest,
        "Unknown language preset \"{code}\"." { code: "xx" };
    VirtualStyleInSmartCollection = "virtualStyle.inSmartCollection", InvalidRequest,
        "A virtual style goes in a manual collection or a set, not a smart collection." {};
    VirtualStyleNoHolder = "virtualStyle.noHolder", InvalidRequest,
        "Choose one collection or one set for the virtual style." {};
    VirtualStyleUnnamed = "virtualStyle.unnamed", InvalidRequest,
        "Give the style a name." {};
    VirtualStyleNotVariable = "virtualStyle.notVariable", InvalidRequest,
        "“{font}” is not a variable font, so it has no instances to pin." { font: "Inter Bold" };
    VirtualStyleNoAxis = "virtualStyle.noAxis", InvalidRequest,
        "“{font}” has no axis “{axis}”." { font: "Inter Variable", axis: "GRAD" };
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
        "There is no glyph trait {id}." { id: "stencil" };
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
        "\"{date}\" is not a date. Write the purchase date as YYYY-MM-DD." { date: "12/03/2024" };
    ReceiptFileMissing = "receipt.fileMissing", InvalidRequest,
        "The receipt file is not there." {};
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
        "AI assistants may not use {tool} yet. Turn it on in Settings → AI assistants to allow it."
        { tool: "activate_fonts" };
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
        "{family} is not in the {catalog} list." { family: "Inter", catalog: "google" };
    DuplicateSetNotACopy = "duplicateSet.notACopy", InvalidRequest,
        "{path} is not a copy of {set}." { path: "D:\\Fonts\\Inter-Regular.ttf", set: "3f2a9c" };
    CleanupPlanChoiceNotAConflict = "cleanupPlan.choiceNotAConflict", InvalidRequest,
        "A choice names a value that is not a conflict of this plan." {};
    CleanupSessionNotAFile = "cleanupSession.notAFile", InvalidRequest,
        "{path} is not a file of this session." { path: "D:\\Fonts\\Inter-Regular.ttf" };
    CleanupSessionNotHidden = "cleanupSession.notHidden", InvalidRequest,
        "{path} is not a hidden copy." { path: "D:\\Fonts\\Inter-Regular.ttf" };
    // --- E59.3 A: fm-core: the index, search, collections, rules, tags, sets, sources, duplicates and cleanup ---

    // --- E59.3 B: fm-core: export, web export, subsets, previews, the Studio, specimens and print, receipts, documents ---

    // --- E59.3 C: fm-core: catalogs and installs, updates, the scanner, the endpoint, logging, startup ---

    // --- E59.3 D: the CLI, the client, the endpoint, the MCP server and the shell ---

}

#[cfg(test)]
mod tests;
