# Plugins for Adobe apps

Font Fu has a plugin for Photoshop, InDesign and Illustrator. When you open a document,
the plugin tells Font Fu which fonts the document needs. Font Fu then activates the fonts
that are in your library, and the plugin shows the fonts that are missing.

The plugins work only with the Font Fu app. If Font Fu is not running, a plugin says
so and gives the link to get the app.

Adobe makes Photoshop, InDesign and Illustrator for Windows and macOS only. On Linux,
Settings shows no plugins.

## Install a plugin from Font Fu

The plugins come with Font Fu. Installing one needs no internet connection.

1. Open Settings → **Adobe apps**. Font Fu shows Photoshop, InDesign and Illustrator,
   and for each one whether it is on this computer and whether its plugin is installed.
2. Click **Install** next to the app.
3. Restart the Adobe app. In Photoshop and InDesign, open the panel with
   **Plugins → Font Fu**. The Illustrator plugin has no panel; it works in the background.

Font Fu installs the plugin with Adobe's installer, which comes with the Creative Cloud
desktop app 5.7 or later. Font Fu installs the plugin for you only. It never asks for an
administrator.

An app that is not on this computer has no button.

## Without the Creative Cloud app

If the Creative Cloud desktop app is not installed, Font Fu cannot install a plugin. It
says so and shows a **Show file** button. Click it to open the folder with the plugin
file:

- `font-fu-photoshop_<version>.ccx` for Photoshop
- `font-fu-indesign_<version>.ccx` for InDesign
- `font-fu-illustrator_<version>.zxp` for Illustrator

Install the Creative Cloud desktop app, then click **Install** in Settings, or
double-click a `.ccx` file. The same files are on every release page, with their
checksums in `SHA256SUMS`.

## Update a plugin

Each version of Font Fu comes with plugins of the same version. When a plugin that Font Fu
installed is older than the app, Settings shows **Update**. Click it, then restart the Adobe
app.

## Remove a plugin

Click **Remove** next to the app in Settings → Adobe apps, then restart the Adobe app.

Font Fu removes only a plugin that it installed itself. A plugin that you installed in
another way, or that a developer loaded by hand, shows in Settings without a button.
Font Fu does not change it. Remove it the way you installed it.
