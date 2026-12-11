# Problems

The bottom row of the sidebar shows how many problems your library has.
Select it to open the **Problems** view. The view lists:

![The Problems view: two broken files, one sync conflict and one activation conflict, each with what is wrong and where the file is](img/sources-problems.webp "The Problems view.")

| Group | What it means |
|-------|---------------|
| **Duplicates** | The same font is in two or more files. The list names the copy to keep. |
| **Broken files** | The file is damaged or has no Unicode character map. |
| **Legacy formats** | Font Fu can read the font but cannot activate it, for example a Type 1 font. |
| **Sidecar conflicts** | Another computer changed the same rating, note or license to a different value. See [Shared libraries](shared-libraries.md#conflicts). |
| **Activation conflicts** | An active font has the same PostScript name as an installed font or another active font. |
| **Folders and index** | A source folder is missing, or the library index was damaged and replaced. |

Select a group at the top of the view, or in the sidebar, to see only that group.
Font Fu does not change any file when it lists a problem.

## Resolve duplicates

Under **Resolve duplicates**, each duplicate font shows all its copies. The copy
marked **Recommended** is chosen by your keeper policy. By default, it is the copy
that covers more of your languages, then the newest version, then the better
format (OpenType CFF, TrueType, WOFF2, WOFF, Type 1), then the copy in your
library folder.

Font Fu never recommends to remove a copy that is the only one that covers one of
your languages. It never recommends to remove a copy in a system font folder, or
the last copy of a font. Such a copy is not listed as a problem.

1. Select **Keep this one** next to the copy you want to keep.
2. Font Fu shows the copies that will move to the trash. Nothing has moved yet.
3. Select **Move to trash** to continue, or **Cancel** to stop.

The other copies go to the trash of your system: the Recycle Bin on Windows, the
Trash on macOS and Linux. Font Fu never deletes a file.

To undo, select **Undo** in the message at the bottom of the window. The message
stays for 10 seconds. After that, use **Undo** in the **History** list of the
Problems view. Undo puts every copy back where it was.

Some copies do not move:

- A copy that is active. Deactivate it first.
- A copy on a drive that has no trash, for example a network drive or a USB drive
  on Windows.

Undo does not replace a file that is now at the old path. Move that file away,
then select **Undo** again. If you emptied the trash, the copy cannot come back.
