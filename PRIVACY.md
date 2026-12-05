# Font Fu privacy policy

Last changed: 4 December 2026

Font Fu is a font manager that runs on your computer. This page says what it
does with your data. The short answer: Font Fu collects no data about you.

## What Font Fu does not do

- **No account.** You do not sign up or sign in. Font Fu does not know who you are.
- **No usage statistics.** Font Fu does not count what you do and does not send
  it anywhere.
- **No crash reports leave your computer.** When Font Fu crashes, it writes a
  crash log to a file on your computer, and nothing more. The log stays there.
  You may read it, send it to us yourself if you want help, or delete it.
- **No advertising, no tracking, no data sold or shared.**

## Where your data stays

The font index, your settings, your collections and the logs stay in Font Fu's
own folders on your computer:

| Folder | Windows | macOS | Linux |
|--------|---------|-------|-------|
| Settings | `%APPDATA%\FontFu` | `~/Library/Application Support/app.fontfu.desktop` | `~/.config/fontfu` |
| Index and data | `%LOCALAPPDATA%\FontFu\data` | `~/Library/Application Support/app.fontfu.desktop` | `~/.local/share/fontfu` |
| Cache | `%LOCALAPPDATA%\FontFu\cache` | `~/Library/Caches/app.fontfu.desktop` | `~/.cache/fontfu` |
| Logs and crash logs | `%LOCALAPPDATA%\FontFu\logs` | `~/Library/Logs/app.fontfu.desktop` | `~/.local/state/fontfu/logs` |

On Linux, the `XDG_*_HOME` variables move these folders when you set them.
A crash log is a file named `crash-<time>.log` in the logs folder. Font Fu keeps
the newest ten. You may delete any of these files at any time.

Your font files stay where you keep them. Font Fu reads them in place. It does
not upload them.

## When Font Fu uses the internet

Font Fu connects to the internet only in the cases below. Each one starts with
something you do, or with a setting you turned on. Nothing else connects.

| What | What starts it | Which server |
|------|----------------|--------------|
| Check for updates | You click **Check for updates**, or you turned on **Check automatically** in Settings → About (off until you turn it on) | `github.com` (the Font Fu releases) |
| Download an update | You choose to install an update, or you turned on **Install updates when I quit** | `github.com` and the GitHub servers that hold the release files |
| Google Fonts catalog | You turn the catalog on, refresh it, look at its fonts, or download or install a font from it | `fonts.google.com` (the list of fonts) and `fonts.gstatic.com` (the font files) |
| Fontshare catalog | You turn the catalog on, refresh it, look at its fonts, or download or install a font from it | `api.fontshare.com` (the list of fonts) and `cdn.fontshare.com` (the font files) |
| A link you open | You click a link in Font Fu, such as "Open Adobe Fonts", a catalog's home page or licence page, the release notes, the translations folder, this policy, or in Settings → About the website, the source code, "Report a problem" or a library's project page | The link's site opens in your web browser: `fontfu.app`, `github.com`, `www.fontshare.com`, `fonts.google.com`, `fonts.adobe.com`, or the project page of the library |

The catalogs are off until you turn them on. When a catalog is off, Font Fu does
not contact it.

When Font Fu connects to one of these servers, the server sees your computer's
IP address, as with any website. Font Fu sends no name, no account and no
information about your fonts. What these servers do is set by their own
privacy policies:

- GitHub: <https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement>
- Google Fonts: <https://developers.google.com/fonts/faq/privacy> and <https://policies.google.com/privacy>
- Fontshare (Indian Type Foundry): we found no privacy policy on its site
  (December 2026). About Fontshare: <https://www.fontshare.com/about>
- Adobe Fonts: <https://www.adobe.com/privacy/policy.html>

## Programs on your computer that talk to Font Fu

The local endpoint, the MCP server for AI assistants and the plugins for
Photoshop, InDesign, Illustrator and Sketch talk to Font Fu on this computer
only. They use an address that other computers cannot reach (`127.0.0.1`) or
a local pipe or socket, so nothing they exchange leaves your computer.
The MCP server is off until you turn it on in Settings → AI assistants.

An AI assistant that you connect to Font Fu is a different program. What it
sends to its own company is set by that company's privacy policy, not by this one.

## The telemetry setting

Older versions of the settings file may hold a `telemetry` key. Font Fu reads
the file without errors and keeps the key as it is, but nothing uses it to send
data. Font Fu has no code that sends usage statistics or crash reports. If this
changes, this policy changes first, and you will have to turn it on yourself.

## Questions and changes

Ask a question in the issue tracker:
<https://github.com/goranocokoljic/font-manager/issues>. There is no e-mail
address.

When this policy changes, the change is in the history of this file
(<https://github.com/goranocokoljic/font-manager/commits/main/PRIVACY.md>) and
in the release notes of the version that brings it.
