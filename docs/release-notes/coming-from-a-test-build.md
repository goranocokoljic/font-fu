# Coming from a test build

Text for the release notes of version 1.0. It is for the people who used a test build
of Font Fu (version 0.x) before 1.0.

Font Fu 1.0 has its own name on your computer: `app.fontfu.desktop`. The test builds
used the name "FontManager". Font Fu 1.0 does not read, move or delete anything that a
test build left. It starts with an empty library. The decision is in
[ADR 0033](../adr/0033-the-apps-identity.md) (4 Dec 2026).

## Before you install Font Fu 1.0

Do these steps in the test build, in this order:

1. **Deactivate every font.** Font Fu 1.0 does not know the fonts that the test build
   activated, so it cannot deactivate them.
2. **Remove the Adobe plugins** in the test build: Settings → Adobe apps → Remove. The plugins of
   Font Fu 1.0 have new ids, so the old plugins stay if you do not remove them.
3. **Export the collections** that you want to keep, so that you know which fonts were
   in them. Font Fu 1.0 starts without collections.
4. **Turn off Start at login**, then **uninstall** the test build.

Then install Font Fu 1.0 and add your font folders again. Your font files are not
changed: Font Fu indexes them where they are.

If you use an AI assistant with Font Fu, copy the connection again in Settings → AI
assistants. The server is now called `font-fu`; remove the old `font-manager` entry.

## After you install: what you can remove by hand

Font Fu 1.0 does not use these folders and entries. They only take space. Remove them
when you are sure that you do not need the test build again.

### Windows

- The folder `%APPDATA%\FontManager` (settings).
- The folder `%LOCALAPPDATA%\FontManager` (index, cache, logs).
- The folder `%LOCALAPPDATA%\org.fontmanager.app` (the window's web data).
- The registry key `HKEY_CURRENT_USER\Software\FontManager` (the list of fonts that the
  test build activated). Remove it only after step 1: a font that is still active
  stays registered.
- The value `org.fontmanager.app` under
  `HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run`, if it is there
  (start at login).

### macOS

- The folder `~/Library/Application Support/org.fontmanager.app` (settings and index).
- The folder `~/Library/Caches/org.fontmanager.app` (cache).
- The folder `~/Library/Logs/org.fontmanager.app` (logs).
- The file `~/Library/LaunchAgents/org.fontmanager.app.autostart.plist`, if it is there
  (start at login).
- The folder `~/Library/WebKit/org.fontmanager.app`, if it is there (the window's web data).

### Linux

- The folders `~/.config/font-manager`, `~/.local/share/font-manager`,
  `~/.cache/font-manager` and `~/.local/state/font-manager` (or the same names under
  your `XDG_*` folders).
- The folder `~/.local/share/fonts/font-manager`, if it is there. It holds links to the
  fonts that the test build activated: removing it deactivates them. Then run
  `fc-cache -f`.
- The file `~/.config/autostart/org.fontmanager.app.desktop`, if it is there (start
  at login).
