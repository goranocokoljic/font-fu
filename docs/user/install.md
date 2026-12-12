# Install Font Fu

Font Fu runs on Windows, macOS and Linux. It is free, and the download is the whole
app: there is no account to make and nothing to unlock later.

Get the installer from [fontfu.app](https://fontfu.app). The page offers the file for
the computer you are on. [All downloads](https://fontfu.app/downloads/) lists every
file of the newest version.

## What you need

| System | You need |
|--------|----------|
| Windows | Windows 10 (version 21H2 or newer) or Windows 11, 64-bit |
| macOS | macOS 11 (Big Sur) or newer, on a Mac with Apple silicon (M1 or newer). There is no version for Intel Macs |
| Linux | A 64-bit (x86) desktop. The AppImage needs Ubuntu 24.04, Fedora 40, Debian 13 or newer. The Flatpak runs on every distribution that has Flatpak |

## Windows

1. Open the `.exe` file you downloaded.
2. Follow the steps of the installer. It installs Font Fu for your user account, so it
   does not ask for an administrator password.
3. Start Font Fu from the last page of the installer, or from the Start menu.

The installer is signed. If Windows asks whether you want to run it, the publisher it
shows is the maker of Font Fu.

Font Fu draws its window with Microsoft Edge WebView2. Windows 11 and current versions of
Windows 10 already have it. If your computer does not, the installer gets it.

### The .msi file

[All downloads](https://fontfu.app/downloads/) also has an `.msi` file. It is for people
who set up computers for others: it installs Font Fu for every user of the computer, in
`Program Files`, and needs an administrator. A copy installed this way does not update
itself. Install the newer `.msi` to update it.

## macOS

1. Open the `.dmg` file you downloaded.
2. Drag **Font Fu** onto the **Applications** folder in the window that opens.
3. Open Font Fu from the Applications folder or from Launchpad.
4. The first time, macOS says that Font Fu was downloaded from the internet and asks if
   you want to open it. Select **Open**.

You can then eject the Font Fu disk image and delete the `.dmg` file.

## Linux

Font Fu comes as an AppImage and as a Flatpak. Take the AppImage unless you prefer
Flatpak: the AppImage updates itself.

### AppImage

An AppImage is one file that holds the whole app. Put it where you want to keep it, for
example in a folder `Applications` in your home folder. Then make it a program and
start it:

```sh
chmod +x FontFu-linux-x86_64.AppImage
./FontFu-linux-x86_64.AppImage
```

In most file managers you can do the same with the mouse: open the file's properties,
allow it to run as a program, then double-click it.

Font Fu updates this file in place. Keep it in a folder where you may change files.

### Flatpak

[All downloads](https://fontfu.app/downloads/) has a `.flatpak` file. Install and start
it:

```sh
flatpak install --user ./font-fu_<version>_linux_x86_64.flatpak
flatpak run app.fontfu.desktop
```

A Flatpak copy does not update itself. To update it, install the `.flatpak` file of the
newer version the same way.

## Check your download

Every file on [All downloads](https://fontfu.app/downloads/) has its SHA-256 under its
name. To be sure that your file arrived whole and unchanged, let your computer calculate
the same number and compare the two.

| System | Command |
|--------|---------|
| Windows | `certutil -hashfile <file> SHA256` |
| macOS | `shasum -a 256 <file>` |
| Linux | `sha256sum <file>` |

## Updates

The copies that update themselves are the Windows `.exe` install, the macOS app and the
Linux AppImage. Font Fu looks for a new version only when you ask it to, or when you
turn on the automatic check. It installs nothing without asking.
[Updates](updates.md) explains the choices.

## Remove Font Fu

| System | How |
|--------|-----|
| Windows | **Settings › Apps › Installed apps**, find Font Fu, select **Uninstall** |
| macOS | Drag **Font Fu** from the Applications folder to the Trash |
| Linux, AppImage | Delete the AppImage file |
| Linux, Flatpak | `flatpak uninstall app.fontfu.desktop` |

Removing the app never touches your font files. They stay in the folders where they
were.

## Next

Open Font Fu. The first time, it asks three short questions:
[The first start](first-start.md).
