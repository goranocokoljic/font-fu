# Online catalogs

You can get a free family from Google Fonts or Fontshare. Turn the catalog on
first, under **Online catalogs** in the sidebar.

![The Google Fonts catalog in the list: four families with a preview line each and an install button at the right of each row](img/catalog-google.webp "A catalog in the list. The button at the right of a row installs the family.")

## Preview a catalog in your language

The catalogs have the same preview row as your library. To see the families in
another language, choose it in the **Language** menu of the preview row. Each
family then shows the pangram of that language. Google Fonts and Fontshare use
the same choice. Your library keeps its own choice.

A letter that a family does not have shows as a box, as in your library. The
row also tells you how many glyphs are missing.

## Install a family

**Install** downloads a family and activates it in one step. Your design apps can
use it at once.

1. Open the catalog and find the family.
2. Select **Install** next to the family.
3. The first time, Font Fu asks where installed fonts go. It proposes the
   folder **Font Fu Fonts** in your Documents folder.
   - Select **Use this folder**. Font Fu makes the folder.
   - Or select **Choose…** and select another folder.

Font Fu remembers the folder. It is the one folder that Font Fu puts
fonts into without asking each time. It is never a system font folder. Later,
**Install** starts at once.

### Where installed fonts are

Each catalog has its own folder inside the folder for installed fonts:
**Google Fonts** and **Fontshare**. Each family goes into a folder with its
name, inside the folder of its catalog. For example:

- `Documents/Font Fu Fonts/Google Fonts/Alegreya`
- `Documents/Font Fu Fonts/Fontshare/Satoshi`

These folder names are always in English, in every language of the app. A
family with the same name in both catalogs gets two folders.

A family that you installed before Font Fu used these folders stays where it
is, for example `Documents/Font Fu Fonts/Alegreya`. Font Fu still knows it is
installed. It does not move or rename the files.

A line above the list tells you what happens: downloading, adding to the
library, then the result, for example "Installed Alegreya: 6 styles active".
Font Fu adds the folder to your library if it is not there yet. It
activates the styles in the mode that you set under **Settings** → **Activation**.

If the family is already in your library, Font Fu downloads nothing. It
activates the styles that are there, and the line tells you so.

To change the folder, open **Settings** → **Online catalogs** and select
**Change…** next to **Folder for installed fonts**.

## Download the fonts a document needs

Font Fu can install a family for you when a design app opens a document
that needs a font your library does not have. Turn it on in **Settings** →
**Online catalogs**: turn on **Download fonts a document needs**. The switch
works only when the folder for installed fonts is chosen and at least one catalog
is on. Under the folder, Settings shows where each catalog that is on installs
a family.

Font Fu downloads only from the catalogs you turned on. It looks for the
family only in the font lists it already has; refresh a catalog to get its
newest list. The family goes into the folder of its catalog in the folder for
installed fonts, the same as **Install**. See [Fonts a document needs](activation.md#fonts-a-document-needs).

## Download a family into a folder you choose

**Download…** is the manual way. It puts the files into a folder that you
select each time, and it does not activate them.

1. Open the catalog and find the family.
2. Select **Download…** next to the family.
3. Under **Download into**, select one of your folders. Downloads go only into a
   folder you added, never into the system fonts.
4. If the family has a variable font, select **Variable font** or **One file per
   style**.
5. Select **Download**.

Font Fu puts the files into a new folder with the name of the family, inside
the folder you selected. Then it reads the folder again, and the family shows in
your library. A file that is already there stays as it is. Font Fu never
replaces it. If the download fails, Font Fu writes no file.

Font Fu remembers where each downloaded family came from: the catalog, the
version and the date. It also remembers each file by its contents, so it still
knows the file after you move it to another folder of your library.

## Check for updates

Font Fu never checks for updates on its own. To check, open a catalog and
select **Check for updates**. Font Fu gets the lists of the catalogs that
you downloaded from again, and compares each downloaded family with its catalog.
**Refresh** compares them too.

- A family with a newer version shows **Update available**, in the catalog and
  in your library.
- A family that the catalog no longer has is shown as **No longer in the
  catalog**. Your files stay as they are.

## Update a family

A family with **Update available** has an **Update** button next to the mark, in
the catalog, in your library and on the family's page. When several families
have an update, **Update all** is next to the line that counts them.

1. Select **Update**. Font Fu shows which files go to the trash and which files
   stay where they are, and asks once.
2. Select **Update** again. Font Fu downloads the new files and checks that each
   one is a font. If this fails, nothing changes.
3. Font Fu moves the old files to the trash and puts the new files in their
   place. You can get the old files back from the trash.

Font Fu moves only the files that it downloaded and that did not change since.
A file that you put in the folder, a file that changed, and a file that you
moved to another folder stay where they are. Font Fu tells you their names.

Active styles are turned off before the files move and on again from the new
files, in the same mode as before. Tags, ratings, collections and the Quick
Collection stay with the styles. When the new version no longer has a style,
Font Fu tells you its name.

On the command line, `fm catalogs update <family>` updates one family and
`fm catalogs update --all` updates every family with an update.
