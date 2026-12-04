# 0010 — The tray per OS

Status: Accepted (2026-10-20)

## Context

Session activations end when the app quits (ADR 0008). Users close the window
long before they are done with the fonts, so story E17.1 keeps the app running
in the tray when the window closes. Every OS offers a different kind of tray
item, and one Linux desktop in common use (plain GNOME) offers none.

## Decision

`fm-platform` has one trait, `Tray`, with one implementation per OS under
`src/{windows,macos,linux}/tray.rs`. It answers what differs per OS; the desktop
shell builds the item and its menu with Tauri's tray API from those answers.

| | Windows | macOS | Linux |
|-|---------|-------|-------|
| Item | notification-area icon | menu-bar item | StatusNotifier item (AppIndicator) |
| Icon | app icon | app icon as a template image (follows the bar) | app icon |
| Left click | opens the window; menu on right click | opens the menu | opens the menu |
| Available | always | always | only when a StatusNotifier host runs |

- **Linux availability.** The app asks the session bus for
  `org.kde.StatusNotifierWatcher.IsStatusNotifierHostRegistered` with `gdbus`
  (GLib, which the GTK stack Tauri uses on Linux needs anyway). No host, no bus,
  no `gdbus`, or a tray toolkit that fails (the AppIndicator library missing)
  → no tray item, closing the window quits as before, and Settings → About →
  Platform notes says so.
- **The menu.** Open Font Fu; the active-font count, updated from
  `Event::ActivationChanged` (never polled); Deactivate session fonts (permanent
  ones stay); Quit Font Fu. Native menus, so the OS gives keyboard access.
- **Closing.** "Keep running in the tray when the window is closed" (Settings →
  Activation, on by default) and an available tray hide the main window; any
  other case closes it and the app quits.
- **Quitting** from the tray, the app menu, or a close without a tray all end
  in the same exit handler, which runs `ActivationManager::shutdown`: session
  fonts are deregistered, permanent ones stay (ADR 0008).
- The menu labels, the count line, what closing does and the platform notes
  are `fm-core` (`lifecycle`); the shell only wires them.
- Tauri's tray code lives in the shell, not in `fm-platform`: the CLI and the
  MCP server link `fm-platform` and must not link the windowing toolkit.

## Consequences

- With the default setting, closing the window no longer ends session
  activations; Quit does.
- Linux desktops without a StatusNotifier host keep the old behaviour, and the
  user is told why.
- The per-OS integration test (`apps/desktop/src-tauri/tests/tray_lifecycle.rs`)
  proves on each runner that a second process still sees a session font after
  the close handler, and not after Quit, while a permanent one stays.

## One copy at a time (E62.5, 2026-12-04)

A second launch of Font Fu does not stay. The app uses Tauri's own
`tauri-plugin-single-instance`, registered before every other plugin. The
app's own state (folders, settings, log, index, activation start-up, tray)
is made in a plugin after it (`setup_with` in the shell), so a second launch
hands its arguments and working folder to the running copy and exits before
it opens the index or touches activation. The running copy takes them in one
function, `single_instance::on_second_launch`; it applies the rule of a first
launch (`lifecycle::launch_window`): a start at login stays in the tray, every
other launch brings the main window to the front (restored when minimised,
shown when hidden to the tray, then focused; the raise steps of E27.9). A
setup or a dialog that is open stays as it is: the window only comes to the
front. Nothing opens a file from there yet.

| | Windows | macOS | Linux |
|-|---------|-------|-------|
| Lock | a named mutex and a hidden message window, in the logon session | the socket `/tmp/org_fontmanager_app_u<uid>_si.sock` (the identifier with `_`, then the user id) | the name `<identifier>.SingleInstance` on the session bus |
| Per user | yes: each logon session has its own names | yes: the lock name has the user's id (`fm_platform::single_instance`); the plugin's own name would be shared by every user | yes: each user has a session bus |
| A second launch from the Dock or Finder | — | never starts: LaunchServices reopens the running copy | — |
| A second launch from a terminal, a shortcut or the menu | hands over, exits | hands over, exits | hands over, exits |
| Coming to the front | the second launch grants the running copy the right to take the foreground (`AllowSetForegroundWindow`) | the app activates itself | X11: the window manager decides; Wayland: the compositor refuses focus to an app that was not just used, the window asks for attention instead (the taskbar entry is marked) |
| No lock possible | — | — | no session bus: every launch runs on its own (the plugin's fallback) |

- The `fm` command and the MCP stdio shim are not launches of the app: the CLI
  and `fm-mcp` link no Tauri, and the app's executable started with
  `--mcp-stdio` runs the shim before it builds the app.
- An update's restart: "install now" on macOS and Linux calls
  `AppHandle::restart`, which releases the lock (`cleanup_before_exit`)
  before it starts the new copy; on Windows the installer starts the new copy
  after the old process has exited, which frees the mutex. "Install when I
  quit" starts no new copy. The quit's own steps run while the lock is held.
- `apps/desktop/src-tauri/tests/single_instance.rs` proves it on each runner
  with real processes: a second launch exits with success and never makes the
  app's state, the first copy shows, restores and focuses its window (focus is
  asserted on Windows and macOS; the Linux runner has no window manager), its
  arguments and working folder arrive; a restart and a quit let the next copy
  run; the shim and `fm` never reach the running copy.
