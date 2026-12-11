# Settings

Press `Ctrl+,` (`Cmd+,` on a Mac) to open the settings. You can also open them in
these places:

- The **File** menu: choose **Settings…**. On a Mac, it is in the **Font Fu** menu.
- The tray menu: choose **Settings…**.
- The status bar at the bottom of the window: click **Settings**.

There you can choose the theme, the size of the rows, and how activation works.

![Settings, Appearance: four themes, the choice of light or dark, the interface size and the language of the app](img/settings-appearance.webp "Settings › Appearance.")

![The same settings page in the dark theme](img/settings-appearance-dark.webp "The same page in dark.")

## Interface size

To make the app larger, open Settings → Appearance and choose an **Interface size**:
**Default**, **Large** (125%) or **Extra large** (150%). The change applies at once.
Everything in the app grows except the fonts you look at: previews, specimens and
glyphs keep the size you set for them.

## Connect other programs

While Font Fu runs, other programs on your computer (the `fm` command, plugins for
design apps) can use it through a local address. Open Settings → Local API to see the
address and the token. Each program needs the token. Click **Show** to see it and
**Copy** to copy it. Keep the token secret: a program that has it can do everything
Font Fu can do. If you think someone else has it, click **Regenerate**. The old
token stops working at once.

Only programs on this computer can connect. Web pages in your browser cannot.

Plugins keep working when you close the window, because Font Fu keeps running in the
tray. This also applies when Font Fu starts at login. When you quit Font Fu,
plugins tell you that it is not running. If closing the window quits Font Fu (the
tray setting is off, or your desktop has no tray), keep the window open while you use
plugins. Settings → About → Platform notes tells you when this applies.

## AI assistants

AI assistants such as Claude Code can use Font Fu through the Model Context Protocol
(MCP). This is off until you turn it on under Settings → AI assistants. Read
[AI assistants](mcp.md) for the steps and for what an assistant may do.

## Updates

Settings → About has **Check for updates** and the choice of automatic updates. Read
[Updates](updates.md).
