# 0034 — The Flatpak: made from the release build, with the host's files; the size limits

Status: Accepted (2026-12-07, E18.1)

## Context

Linux users get an AppImage since E9.3. E18.1 adds a Flatpak with the id
`app.fontfu.desktop` (ADR 0033) and a size limit of 50 MB per installer.

A Flatpak runs in a sandbox. By default it sees no user files, its `XDG_*` variables
name its own folders under `~/.var/app/app.fontfu.desktop/`, and its runtime folder is
not the host's. Font Fu is an index over folders the user chose, anywhere (rule 2). It
activates a font with a link in `~/.local/share/fonts/fontfu` that points at the file
where it is (ADR 0008), it deletes to the desktop's trash, and `fm`, the MCP shim and
the plugins reach it through a socket in the runtime folder (ADR 0016).

The AppImage of version 1.0.0 was 171 MB. 67 MB of that was a mistake: `tauri build`
rebuilt the stdio shim (`fm-mcp-stdio`) without a profile, so every installer carried
its debug build. With the release shim the AppImage is 104 MB, because it carries
WebKitGTK and GTK. The other installers take the web view from the system and are 15 to
23 MB.

## Decision

**The Flatpak is made from the release build.** `node scripts/release/build.mjs deb`
writes the `.deb` of the build the AppImage came from, and
`packaging/flatpak/app.fontfu.desktop.yml` unpacks it into `/app`, with the `fm`
command-line tool, on the `org.gnome.Platform` runtime (GTK 3 and WebKitGTK 4.1). This
is the way of Tauri's Flatpak guide. `scripts/release/flatpak.sh` runs flatpak-builder,
writes one `.flatpak` file, installs it, and checks inside the sandbox that `fm version`
answers and that the app finds every library it links. The nightly and the release
workflow attach the file. Flathub asks for a build from source inside flatpak-builder;
that is a second manifest (below, E36.7), and the release file stays this one.

**What the sandbox may reach**, and why:

| Permission | Why |
|------------|-----|
| `--filesystem=host` | The user's font folders under their real paths: the path is the identity of a font (ADR 0008), and a link in the host's fonts folder must point at a path host apps can open. A file chosen through the portal has a path only the sandbox knows. Also the host's fonts folder and trash. |
| `--filesystem=xdg-run/fontfu:create` | The socket folder, so `fm`, the MCP shim and the plugins on the host connect. |
| `--share=network` | The online catalogs, only after the user turns one on (rule 7). |
| `--talk-name=org.kde.StatusNotifierWatcher`, `--filesystem=xdg-run/tray-icon:create` | The tray icon (ADR 0010). |
| `--socket=wayland`, `--socket=fallback-x11`, `--share=ipc`, `--device=dri` | The window. |

No session bus and no system bus. The single-instance name
`app.fontfu.desktop.SingleInstance` is under the app id, which a Flatpak may own.

**Inside a Flatpak the fonts folder and the trash are the host's.** The four app folders
(config, data, cache, logs) follow the sandbox's `XDG_*` variables, as for every Flatpak.
The links and the trash do not: `fm_platform::linux::paths::host_data_home` gives
`$HOST_XDG_DATA_HOME` (Flatpak sets it when the host has `XDG_DATA_HOME`) or
`~/.local/share`, and the activator, the list of the OS's font folders and the trash use
it. So an activated font is seen by host apps, and a deleted file is in the trash the
desktop shows. The Flatpak is known by `FLATPAK_ID`.

**The build from source for Flathub (E36.7).** `packaging/flatpak/flathub/` is laid out
as Flathub's repository of the app, so the submission (E36.4) sends it as it is.
`app.fontfu.desktop.yml` there has the same app id, runtime, command and permissions as
the release manifest; `scripts/release/flatpak-source.test.mjs` compares them. It builds
the source of a release tag with no network in the build:

- flatpak-builder downloads every source first, each with its checksum. The lists are
  under `sources/`: the crates of `Cargo.lock` (flatpak-cargo-generator), the packages of
  `pnpm-lock.yaml` and the pnpm store they fill (flatpak-node-generator), the Rust of
  `rust-toolchain.toml` and the pnpm of `packageManager` as archives (pnpm as its native
  program, `@pnpm/exe.linux-*`: the `pnpm` package downloads that program on first use), and cargo-about
  with its crates. The SDK's Rust extension is not used: it is older than the
  workspace's `rust-version`. Node comes from the SDK extension `node24`.
- Build-only modules install Rust and cargo-about under `/app/rust` and are cleaned up;
  the app module runs the release build of `docs/building.md` (fm-cli, the stdio shim,
  `tauri build --bundles deb`, all `--offline`; cargo-about too, with
  `CARGO_NET_OFFLINE`) and installs the `.deb` as the release manifest does. The
  AppImage is not built: its bundler downloads tools.
- The `flathub` workflow builds the manifest from the checkout (`flatpak-builder
  --download-only`, then `--disable-download --sandbox`, so no build step can reach the
  network or ask for it), runs `appstreamcli validate` and Flathub's linter
  (`flatpak-builder-lint` on the metainfo, the manifest and the built repository), and
  starts `fm version` inside the sandbox with every linked library found
  (`scripts/release/flatpak-source.sh --checkout`). The exceptions the linter needs are
  in `linter-exceptions.json`, each with its reason in the folder's README; the app id
  ending in `.desktop` (ADR 0033) is one Flathub must grant.

**A maintainer refreshes the source lists** after a change to `Cargo.lock`,
`pnpm-lock.yaml`, `rust-toolchain.toml` or `packageManager`:
`node scripts/release/flatpak-sources.mjs write` (Linux, macOS or WSL; the generators run
in a Python environment under the user's cache folder, pinned to one commit of
flatpak-builder-tools, and are no part of the app), then commit `sources/`.
`sources/inputs.json` records what the lists were made from, and
`pnpm test:scripts` fails while it differs from the lockfiles. The workspace's own crates
are left out of that record, so a version bump does not need new lists. For a release,
`write --tag vX.Y.Z` points the manifest at the tag and its commit.

**Start at login and in-app updates stay hidden** in a Flatpak (ADR 0011, ADR 0012).

**Size limits.** `node scripts/release/build.mjs sizes --dir <dir>` fails the nightly and
the release when a file is over 50 MB. An AppImage has its own limit of 150 MB: it
cannot meet 50 MB while it carries the web view, and the limit still catches a file that
grew by mistake, as the debug shim did. The Flatpak (23 MB) is the small Linux download.

**The installers carry the release shim.** `beforeBuildCommand` runs
`pnpm sidecar:release`; it does not rely on `TAURI_ENV_DEBUG`, which the hook did not
see on CI.

## Consequences

- A second Linux file per release: `font-fu_<version>_linux_x64.flatpak`. It names
  Flathub as the place of its runtime, so `flatpak install <file>` fetches the runtime.
- `--filesystem=host` is a wide permission. It is the honest one for a font manager that
  works on the user's own folders; Flathub reviews it at submission (E36.4).
- Every change to the lockfiles needs new source lists in the same pull request, written
  on Linux, macOS or WSL.
- Flathub's linter rejects an app id that ends in `.desktop`; the build here passes with
  an exception, and the submission (E36.4) must ask Flathub for it.
- The host's `/usr` is at `/run/host/usr` inside the sandbox. A font the user adds from
  `/usr/share/fonts` through that path cannot be activated for host apps (the link
  would point at a path the host does not have). Those fonts are active already.
- Another Flatpak app sees `~/.local/share/fonts` only when it has that permission, and
  the target of a link only when it can read the target's folder. This is the limit
  ADR 0008 names for sandboxed apps.
- Not proved by CI: a window on a real desktop, a source added, previews, and a session
  activation seen by a host app. The pull request of E18.1 records that manual check.
- When the runtime version in the manifest is no longer supported, Flathub removes
  nothing, but `flatpak` warns. The version is one line of the manifest.
