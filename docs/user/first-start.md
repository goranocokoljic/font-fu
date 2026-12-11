# The first start

The first time you open Font Fu, it asks three short questions before it shows your
library: where your fonts are, whether you want the online catalogs, and how you want to
hear about updates. It takes a minute or two.

You can leave any question for later. **Skip for now** closes the setup, and it does not
ask again. Everything it asks is also in the app afterwards.

## Before you answer

Font Fu does not copy, move or rename your font files. It reads the folders you choose
and keeps a list of the fonts in them. The fonts that are installed in your system are
in the list from the start; you do not have to add them.

The setup has a size control marked **A**. If the text is small for you, use it to make
the interface larger: **Default**, **Large** (125%) or **Extra large** (150%). The fonts
you look at keep their own size.

## 1. Where are your fonts?

![The setup's first step before a folder is added: an empty box with the Add folder button, and an empty library on the right](img/first-start-folders-empty.webp "The first step. The right side fills as Font Fu reads your folders.")

1. Select **Add folder…** and choose a folder that holds fonts. Folders inside it are
   read too.
2. Do it again for each place you keep fonts in: **Add another folder…**. You can add as
   many as you like.
3. Font Fu starts to read each folder at once. The folder's row shows how many fonts it
   has found. The right side of the window shows the families found so far.
4. To take a folder out again, select **×** on its row. The files stay on your disk.

![The first step with three folders: two are read and show 12 fonts each, the third shows a progress bar; the right side lists the first families found](img/first-start-folders.webp "Each folder shows how many fonts were found. The third folder is still being read.")

You do not have to wait until a folder is read. Select **Continue**; Font Fu goes on
reading while you answer the next question, and while you work afterwards.

If Font Fu cannot add a folder, its row says **Not added** and gives the reason.

## 2. Use the online catalogs?

Font Fu can show the free fonts of Google Fonts and of Fontshare beside your own, and
install a family with one click. The setup has a switch for each. Both are off.

When you turn a catalog on, Font Fu connects to it at once to get its list of fonts.
While both are off, Font Fu does not contact either.

Adobe Fonts is not in the list: Font Fu cannot download from it.

If you leave both off, select **Continue**. If you turn a catalog on later, the first
**Install** asks where its fonts go.

![The catalogs step with the Google Fonts switch on, the question where downloaded fonts go, and on the right the folder an install lands in](img/first-start-catalogs.webp "With a catalog on, the setup asks where its fonts go.")

### Where should downloaded fonts go?

If you turn a catalog on, the setup asks where an install puts the files:

- **Inside my font folder** uses a folder you added in the first step. If you added more
  than one, choose it in the list.
- **Another folder** proposes `Documents/Font Fu Fonts`. Select **Choose…** for a
  different one.

The right side shows where an install lands. Each catalog gets its own folder and each
family its own folder inside it, for example `Google Fonts/Inter`.

Two things the setup tells you when they apply:

- Font Fu does not put downloads into a system font folder.
- If the folder is in a cloud sync folder (Dropbox, OneDrive, iCloud Drive and others),
  everyone who shares that folder gets the files. The setup links to each catalog's
  license, which says whether you may share its fonts.

After the setup, **Install** in a catalog is one click, with no question.

## 3. Keep Font Fu up to date?

The last question is one switch: **Check for updates automatically**. It is off until you
turn it on.

![The updates step with the switch Check for updates automatically, and on the right what a check does](img/first-start-updates.webp "The right side says what a check sends: nothing about you or your fonts.")

With it on, Font Fu asks its release server for the newest version when it starts, and
once a day while it runs. The request carries nothing about you or your fonts. When
there is a new version, Font Fu tells you quietly and you decide; nothing is installed
by itself.

With it off, Font Fu looks for a new version only when you select **Check for updates**
under **Settings › About**.

A copy that something else keeps up to date, such as the Flatpak or the `.msi` install,
does not show this question.

Select **Finish**.

## After the setup

You are in your library. If a folder is still being read, its fonts appear as they are
found.

| To change | Go to |
|-----------|-------|
| Your font folders | **Sources** in the sidebar, or **Settings › Sources** |
| The catalogs and their folder | **Settings › Online catalogs** |
| Updates | **Settings › About** |
| The size of the interface | **Settings › Appearance** |

To see the setup again, go to **Settings › Advanced** and select **Run setup again**.

## Next

[Getting started](getting-started.md) shows how to find a font, look at it and use it in
other apps.
