# Cleaning up duplicates

A collection that grew over many years often holds the same font more than once:
the same file in two folders, the same font as TTF and as WOFF2, or an old and a new
version of one font. Font Fu finds these copies and helps you keep one of each.

Font Fu never deletes a font file for good. A copy that leaves the library goes to the
trash of your computer, or it is hidden: the file stays where it is, and Font Fu does
not show it. You can undo every cleanup.

## The three levels

Font Fu puts the copies of one font in a **duplicate set**. Each set has one level:

| Level | What it means | In the CLI |
|-------|---------------|------------|
| Identical | The same file, byte for byte, in two or more places. | `identical` |
| Same version | One font with the same version, in files that are not the same. For example the TTF and the WOFF2 of one font. | `same-version` |
| Other version | One font in files with different versions. For example version 1.0 and version 2.1. | `other-version` |

"One font" means one PostScript name. Your computer can activate only one font with a
name at a time, and your documents ask for the name, not for the version.

## Which copy stays

Your languages are the languages you work in. You set them in **Settings › Languages**.
The same list puts your languages first in the filters and in the sample text menu.

The **keeper policy** chooses the copy to keep. You set it in the app, under the rules of
**Duplicates**. The default is:
the copy that covers more of your languages, then the newest version, then the format,
then the copy in the library folder, then the path from A to Z.

Some old fonts have a note of a converter in the place of the version, for example
"Converted from …". The copy then shows **No readable version**, and after it the text as
it is in the file. Font Fu does not use this text as a version. The next rule then chooses
the copy.

Some copies always stay:

- the only copy that covers one of your languages,
- one copy of each font, when copies with the same name draw differently,
- a copy with more than 3 characters that the kept copy does not have,
- a copy in a system font folder,
- a copy that the app activated,
- a file that another set keeps (a font collection file with several fonts).

Font Fu tells you why each copy stays or goes, in one sentence. The app, the CLI and
AI assistants show the same sentence.

## In the app

Open **Duplicates** from the **File** menu. On a Mac, the **File** menu is in the menu
bar at the top of the screen. You can also open it from the command palette (Ctrl+K,
⌘K on a Mac): type "Find duplicates". You see how many fonts have more than one copy and how much space
a cleanup frees. Work through the sets, or clean up two folders that hold the same
fonts. Then apply the plan. Undo it from the list of sessions.

Under **To decide**, the overview has a row for each kind of set that you have:

- **Another version**: one font in files with different versions.
- **Same version, another file**: one font with one version, in files that are not the same.
- **Same name, another font**: one name on fonts that draw differently. See
  [Two fonts with one name](#two-fonts-with-one-name).
- **Keep both**: no copy covers all your languages that the others cover, or no copy has
  all the characters of the others. Font Fu recommends no removal.

Select a row to see its sets.

![One set of three copies of Inter-Regular: the first copy is marked Keep, the other two go to the trash, and the bar at the bottom says 2 files to the Trash with the button Add to plan and go on](img/duplicates-set.webp "One set. The copy that stays is marked; the bar at the bottom adds the decision to the plan.")

Each copy shows your sample text in its own font. Some font files, often very old ones, do
not load in the text engine of your system. Font Fu then draws the sample itself and says
so under it: "Drawn by Font Fu: this system's text engine did not load the file." When Font
Fu cannot draw the file either, you see "This file cannot be drawn." and the reason.

### Two fonts with one name

Old conversions and free fonts sometimes use a name that another font has too. Font Fu
compares how the copies of a set draw. When they draw differently, the set is **Same name,
another font**, and its copies stand in groups:

- "These 6 copies draw alike": these files hold one font. One of them stays.
- "This copy draws differently": this file holds another font. It stays.

Each group has its own copy with the **Keep** mark. Font Fu never recommends that you remove
a copy because of a copy in another group. When you press a number to keep a copy, only the
copies in its group change.

Fonts without Latin letters, for example symbol fonts, cannot be compared in this way. The
set then says "These copies have no Latin letters to compare; they are listed by name." Look
at the samples before you decide.

### Characters that only one copy has

A copy can have characters that the kept copy does not have, for example Cyrillic letters or
a currency sign. When there are more than 3 of them, Font Fu keeps that copy too. The copy
says how many characters it has more, and shows the first ones in its own font.

## On the command line

| Command | What it does |
|---------|--------------|
| `fm duplicates list [--level <level>] [--folder <dir> \| --source <id>]` | List the duplicate sets. Each copy shows its face id, its version and its path. A copy whose version text is not a version shows `no readable version` and the text. The copy to keep and the copies to remove show the reason in one sentence. Repeat `--level` for more levels. |
| `fm duplicates folders [--min-shared 5]` | List pairs of folders that hold the same fonts, with the space that removing one side frees. |
| `fm duplicates compare <a> <b>` | Show what differs between two copies: languages, glyphs, features, axes and metrics. Give the face ids from `fm duplicates list`. |
| `fm duplicates plan [--out plan.json] [--force]` | Plan a cleanup. Shows each file with what happens to it and why, then a summary. Changes nothing. `--out` saves the plan. |
| `fm duplicates apply <plan.json> [--yes] [--name <name>]` | Apply a saved plan. |
| `fm duplicates sessions` | List the cleanups, newest first, with their ids. |
| `fm duplicates undo <session> [--path <file>]` | Put the files of a cleanup back. `--path` puts back only that file. |

Choose what a plan covers with one of these:

- nothing: the whole library,
- `--folder <dir>`: the sets with a copy in the folder; only the copies in the folder can leave,
- `--source <id>`: the same for one folder of your library,
- `--set <id>`: only this set (repeat it for more),
- `--keep-folder <dir> --remove-folder <dir>`: keep the copies of one folder and remove the
  same files from the other folder. Add `--other-levels` to also remove other copies of
  the same font, through the keeper policy.

Add `--hide` to hide the copies instead of moving them to the trash.

### Apply a plan

```
fm duplicates plan --out plan.json
fm duplicates apply plan.json
```

`fm duplicates apply` shows a summary first: the files that go to the trash, the files
that are hidden, the files that stay for a reason (with the reason), and the space that
is freed. Then it asks `Apply this plan? [y/N]`. Type `y` to apply it. Any other answer
changes nothing.

`--yes` applies the plan without the question. With `--json`, `fm` cannot ask, so add
`--yes`. There is no option that deletes a file for good.

Before each file leaves, Font Fu checks it again. A file that changed since the plan, or
that the app activated in the meantime, stays. The result shows it as `skipped`, and
`fm` then exits with code 4.

### Undo

```
fm duplicates sessions
fm duplicates undo <id>
```

Undo puts the files back from the trash, or shows the hidden copies again. If another
file is at the old path now, that file stays and the undo of that one file fails.

### Output for programs

With `--json`, every command prints the answer of the Font Fu API, unchanged. Read
[The `fm` command line](cli.md) for the exit codes.

## With an AI assistant

An AI assistant can list your duplicate sets, list folder pairs, compare two copies and
plan a cleanup. It cannot apply a cleanup. Its plan tells you where to apply it: in the
app, or with `fm duplicates apply`. Read [AI assistants](mcp.md).
