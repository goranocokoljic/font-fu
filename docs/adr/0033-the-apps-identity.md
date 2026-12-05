# 0033 — The app's identity: `app.fontfu.desktop` and the names that follow from it

Status: Accepted (2026-12-04, E62.2)

## Context

The app was renamed Font Fu on 2026-11-16, but only where users see the name. To the
operating systems it was still "FontManager": the bundle identifier
`org.fontmanager.app`, the app folders, the registry key of the activation ledger, the
pipe and the socket, the autostart entries, the plugin ids and the MCP server name.
From version 1.0 a change to any of these means migrating every user's files, so they
change once, before 1.0 (epic E62).

The owner bought the domain `fontfu.app` on 2026-12-04.

## Decision

**The identifier is `app.fontfu.desktop`.** It is the domain `fontfu.app` in reverse
DNS order, as Apple and Flatpak ask, followed by `desktop`, the desktop app. It does
not end in `.app`: Tauri warns about that on macOS, where `.app` is the bundle's file
extension. `tauri.conf.json` and `fm_platform::paths::BUNDLE_ID` hold the same value;
a test in `fm-platform/src/paths.rs` compares them. The plugins use the same prefix,
`app.fontfu.`, so every id of the product reads as one family.

Every name that follows from it:

| What | Windows | macOS | Linux |
|------|---------|-------|-------|
| App folders (ADR 0007) | `%APPDATA%\FontFu`, `%LOCALAPPDATA%\FontFu\{data,cache,logs}` (`APP_DIR`) | `~/Library/{Application Support,Caches,Logs}/app.fontfu.desktop` (`BUNDLE_ID`) | `$XDG_{CONFIG,DATA,CACHE}_HOME/fontfu`, `$XDG_STATE_HOME/fontfu/logs` (`XDG_DIR`) |
| Endpoint files (`endpoint.json`, ADR 0015) | in the data folder | in the data folder | in the data folder |
| IPC (ADR 0016) | pipe `\\.\pipe\app.fontfu.desktop-<user>` | `fm.sock` in the data folder | `$XDG_RUNTIME_DIR/fontfu/fm.sock`, else in the data folder |
| Activation (ADR 0008) | ledger `HKCU\Software\FontFu\Activation` | CoreText registers the file's own URL; the ledger is the index | links in `$XDG_DATA_HOME/fonts/fontfu/` (and `…/session/`), read by fontconfig |
| Start at login (ADR 0011) | value `app.fontfu.desktop` under `HKCU\…\CurrentVersion\Run` | `~/Library/LaunchAgents/app.fontfu.desktop.autostart.plist` | `$XDG_CONFIG_HOME/autostart/app.fontfu.desktop.desktop`, marked `X-FontFu-Autostart=true` |

Tauri names the webview's own data folder after the identifier too (on Windows
`%LOCALAPPDATA%\app.fontfu.desktop\EBWebView`); the app does not choose that folder.

Names that are the same on every system:

- **Plugins (ADR 0018):** UXP `app.fontfu.uxp`; CEP `app.fontfu.illustrator` and its
  hidden extension `app.fontfu.illustrator.watcher`; Sketch `app.fontfu.sketch` with
  the commands `app.fontfu.sketch.documents` and `app.fontfu.sketch.fontswitch`, the
  bundle `font-fu.sketchplugin` and its zip. The Adobe plugins ledger
  (`fm-core/src/adobe_plugins.rs`) knows only these ids.
- **MCP server name:** `font-fu` (`fm_api::settings::MCP_SERVER_NAME`): the name in the
  snippets for Claude Code and Claude Desktop and in `initialize`.
- **HTTP user agent** of catalog downloads: `FontFu/<version>`.

**Clean start (decided 2026-12-04).** There is no migration. The app does not read,
move or delete anything under the old names; a test (`fm-core` api tests,
`the_app_starts_empty_beside_an_old_font_manager_folder_and_leaves_it_alone`) starts
the core beside an old folder on each system and finds the folder untouched and the
library empty. The few testers deactivate their fonts, remove the Adobe plugins,
export their collections and uninstall the test build first; the release notes say so
(`docs/release-notes/coming-from-a-test-build.md`).

## Consequences

- Rule 3 holds across the change: a font a test build registered is not in Font Fu's
  ledger, so Font Fu never deregisters it. It stays registered until the old build
  deactivates it, or until the user removes it by hand as the release notes describe.
- A tester who skips the steps keeps a second set of folders, an old registry key and,
  possibly, an old autostart entry and old plugins. Nothing breaks; the old files only
  take space. The release notes list them per system.
- MCP clients set up with a test build have an entry named `font-manager` that no
  longer connects; the user copies the snippet again.
- The repository keeps its name `font-manager`; the harness's worktree folders follow
  the repository, not the app.
- The identifier must not change again after 1.0 without a migration ADR.

## Who made it, its licence and its version (E62.7, 5 Dec 2026)

- **Version 1.0.0.** The `[workspace.package]` version of `Cargo.toml` is the only place
  that says the app's version. The Adobe UXP and CEP manifests get it when they are
  built (`plugins/adobe-uxp/vite.config.ts`, `plugins/adobe-cep-illustrator/vite.config.ts`),
  as the Sketch plugin does; the source manifests carry none (UXP) or `0.0.0` (CEP).
- **One place for the facts.** The author (`authors`), the licence, the website
  (`homepage`) and the repository are `[workspace.package]` fields; `fm_api::about` reads
  them and `AppInfo::font_fu` fills `AppInfo` with them, the copyright line, the addresses
  of the release notes, of a new bug report (version, API version and system filled in,
  nothing else) and of the translators' guide, and the build's commit and date. The core,
  `MockApi`, `fm version --json` and the MCP server's `initialize` (title, description,
  website) all say the same. The commit and the date come from `FM_COMMIT` and
  `SOURCE_DATE_EPOCH` (the commit's time) at compile time, which
  `scripts/release/build.mjs` sets; the release build stays reproducible. A local build
  has neither.
- **The installers** say the publisher (Goran Ocokoljic), the copyright, the website,
  a short and a long description and the category (`tauri.conf.json` → `bundle`); Linux
  packages carry AppStream data (`src-tauri/linux/app.fontfu.desktop.metainfo.xml`).
- **The licences of the shipped libraries.** The installer build makes the list
  (`scripts/licenses/licenses.mjs`): the Rust crates the app links, from `cargo about`
  (a build tool, not a dependency; `about.toml` accepts deny.toml's licences), and the
  npm packages the frontend bundle imports, recorded by a vite plugin. Each has its name,
  version, licence, licence text and project page; a library without a text fails the
  build. `fm-app` embeds the list (`build.rs`, `[]` when the build made none) and the core
  serves it through `list_licenses` and `license_text`. The release and the nightly
  attach it per system as `font-fu_<version>_<os>_licenses.txt`.
