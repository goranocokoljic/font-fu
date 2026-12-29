# 0027 — Duplicates

Status: Accepted (2026-11-20, E56.1; amended 2026-11-20, E56.2, E56.3, E56.4, E56.5; 2026-11-21, E56.6, E56.7, E56.13; 2026-12-27, E65.2; 2026-12-28, E65.5, E65.3, E65.4, E65.10; 2026-12-29, E65.6)

## Context

Duplicate detection (E8.1) knows two cases: the same file at two paths
(`exact`), and the same PostScript name with the same version in files that
differ (`near`). A collection that grew over twenty years mostly holds a third
case: two or more versions of one font. E8.1 does not find them, because a
near group needs the same version. E56 builds a Duplicates module for cleaning
up such a collection, and every story of it starts from one listing of
duplicate sets. This record fixes what a duplicate set is.

The decisions below were made by Goran on 20 Nov 2026.

## Decision

**Three levels of sameness.** A duplicate set has one level:

- `identical` — files with the same hash at different paths;
- `sameVersion` — one PostScript name and one version in files that differ;
  the set also says whether its copies differ in format (`formatsDiffer`);
- `otherVersion` — one PostScript name in files whose versions differ.

**Two versions of one font are a duplicate set.** They hold the same font for
the user: one PostScript name means one font to the OS, so only one can be
active at a time, and documents name the font, not the version. Leaving the
older version in the library is a choice the user should make once, with both
copies in view, not a state the library hides. So a name set holds every file
with that PostScript name, as long as at least two files differ, and its level
is `sameVersion` when every copy has the same version and `otherVersion`
otherwise.

**A name set may hold more than one font (E65.3, 28 Dec 2026).** One name is
one font to the OS, which can have only one of the files active, but it is no
proof of one font: old conversions and free fonts reuse names. So a name set
stays every file with the name, with the id and the level it had, and it also
says which of its copies draw alike (`groups`, below). What the user already
decided on a set still applies, because its key does not change.

**A file is listed once per font it duplicates.** An identical set whose fonts
all sit in name sets that hold all its files is not listed again; those name
sets show the copies as `identicalWith` each other (a set of three versions of
which two are the same file shows those two as identical inside it). A
collection file (`.ttc`) is one copy in each set it takes part in, for the
face that set is about, and names the other sets (`otherSets`), so that a plan
never trashes it for one set while another set keeps it.

**Versions are compared as the keeper rule compares them**: trimmed, digit runs
as numbers, other text without case (`Version 1.000` is `version 1.0`). A copy
without a version is its own value: two copies without one are the same
version, and a copy without one is never called older or newer than another.
The set ranks no copy; which copy to keep is the keeper policy (E56.4).

**A string that is not a version counts as no version (E65.2; Goran,
27 Dec 2026).** Name ID 5 holds what the tool that wrote the font put there,
and old converters put a note: "Converted from C:\FONTS\SAMPLE.TF1 by
ALLTYPE". Compared as text, such a note is older or newer than a real version
by its letters, so the policy sent files to the trash because of a
converter's path. A note must not decide, because it says nothing about the
age of the font. A string is a version when, trimmed, it starts with a
number, or with "version", "ver", "v" or "otf" (any case, then an optional
`.` or `:` and spaces) and a number; "release" may stand between the word and
the number ("Version Release 0.2.3", the one form the reference library has
beyond the first draft of the rule). A string that starts with a date
(`4/28/93`, `1997-05-12`) is not one. The rule is
`fm_api::library::readable_version`, used by the core and the Rust mock; the
TypeScript mock has a copy, and `fixtures/duplicates/version-cases.json` runs
against all three. A string that is not a version is still returned as it is
(`version`), the copy says so (`versionReadable`), and the CLI and MCP print
"no readable version" before it.

**What counts.** Only the files the library shows: not gone, source not
paused, read (hashed). Files in the system font folders are listed, because
they are copies the user has, and are marked `system`; they can never be
chosen for removal (rule 4): "Keep this one" skips such a copy.

**A listing with a scope and pages.** `list_duplicate_sets` takes the whole
library, one source, or one folder with its subfolders. A set is listed when
one of its copies is in the scope, with all its copies, each marked `inScope`:
the user cleans up a folder, but decides with every copy in view. It pages, so
the UI never holds every set. It is built at the first call, kept, and never
built at start, so cold start does not change (E65.10, below; until then it
was computed on each call). The E8.1 `list_duplicates` groups and their
types (`DuplicateGroup`, `DuplicateCopy`, `KeepCopyRequest`) do not change.

**Budget.** `scripts/bench.sh` measures one page of `list_duplicate_sets` over
the reference library with its first folder copied beside it
(`duplicate_sets`). On 20 Nov 2026 on Windows (the reference library's
`fontshare` folder copied: 17,069 files, 1,208 sets) the p95 was 229–244 ms,
nearly all of it reading the files and faces from the index. The budget is
**500 ms** on every OS: twice the measured number, for slower CI machines, and
under the half second in which a user opening the module still reads it as
immediate. Since E65.10 this is the budget of the first page after a change;
a following page has its own, below.

**The sets are built once and kept (E65.10; Goran, 28 Dec 2026).** Until now
every call built the sets of the whole library, and so did the overview, the
plan of one set and the summary, each holding the one lock of the index, so
the font files and the sample texts waited behind them. Now the first call
builds and `fm_core::duplicate_sets::kept` keeps, in memory only: the files
and faces read from the index, the sets of the library, and, once a filter or
an order needs them, the recommendation of every set. A page is cut from
these; the facts of its copies, and the characters the character guard
weighs (E65.4), are read from the index for each page, as before. The overview, `plan_cleanup`, the draft's plan, the keeper preview,
the summary and a decision take the same sets; the folder pairs take the same
files.

- *One list for every scope.* The sets of the library are kept, and the sets
  of a source or a folder are cut from them. The queue of a folder and the
  plan of one of its sets, which needs the whole library, would otherwise
  put each other out.
- *What drops it.* The files, and with them the sets, are dropped by any
  write to the index that is not known to leave them alone, by this process or
  another: a scan or the watcher changed files, a cleanup was applied or
  undone, a set was answered or its answer taken back, a copy was hidden or
  shown, a source was paused, resumed, added or removed. This errs on the side
  of building again (activating a font drops them too). The recommendations
  are weighed again, over the same sets, when the keeper policy or the
  languages I work in changed, and, when the policy weighs facts, when a
  rating, a tag or a note changed. The characters change only with a file,
  which drops the sets.
- *What does not.* The draft of the plan is applied when the page is cut, so
  adding a set to the plan drops nothing.
- *The lock.* The index is locked to read, and free while the sets are built
  and the policy is applied. Requests that need the sets during a build wait
  for that build and do not start their own. What a request read can be
  older than its answer by the time of a build; `apply_cleanup` checks every
  file again, as it always did.

The bench measures two pages (28 Dec 2026, Windows, the same library and
folder, 1,208 sets, a p95 of 20 rounds, three runs): the **first page** after
a change took 320–325 ms (`duplicate_sets`, its budget stays 500 ms), and a
**following page** 32–36 ms (`duplicate_sets_next`), nearly all of it the
facts of its copies. Before, every page took 104–121 ms while the index had
kept the files. The budget of a following page is **100 ms** on every OS:
three times the measured number, for slower CI machines, and still the time
in which a list under the hand reads as immediate. What is kept is 13 MB
for this library with every recommendation, of the 350 MB the app may hold.
These numbers are from before the fingerprints (E65.3) and the character guard
(E65.4). With both, one run on the same day gave 362 ms, 61 ms and 19 MB.

The first page is slower than the number it replaces because it now reads the
files again each time, which the old bench did once. That read was made
cheaper in the same story: the system folders are prepared once and not for
every file (`fm_platform::paths::FolderSet`), and a face's version is taken
from its JSON in one parse, not two. On one busy machine, old and new in turn,
the median first page went from 331-570 ms to 252-333 ms.

**What differs between two copies (E56.2).** Each copy of a listed set
carries the facts a decision needs (`facts`): the file's time, the glyph
count, the axes and features, the activation and the documents that asked
for it, the user's favorite, rating, notes, tags, collections and sets, and
its language coverage from the index (presets covered in full, presets with
`locl`). They are read for the copies of the returned page only, so the
listing budget stays the one above. `compare_copies` takes two faces and
reads both files on demand: languages gained and lost, glyphs added and
removed (a glyph is known by the character it maps, else by its glyph name,
because glyph ids change between versions), features and axes added and
removed, and the vertical metrics, units per em and advance widths compared
per em; a change in the metrics or the widths says text may reflow. When
every table holds the same data (the outlines compared glyph by glyph when a
WOFF2 stores `glyf` differently; `head` without its checksum and transform
flag; `DSIG` and `loca` left out) only the container differs, and the answer
says so. A file that cannot be read is `Health::Broken` for its side and the
comparison names that side; it is never an error.

**The comparison names each side's languages (E56.13).** So the UI shows
what each copy covers of the user's languages without computing it, each side
of `compare_copies` also carries the presets its file covers in full
(`languages`) and those it has `locl` forms for (`locl`), read from the file
like the rest of the comparison (empty for a side that could not be read);
the differences name the presets only one side has `locl` for (`loclGained`,
`loclLost`), and each glyph change carries the character of each glyph it
names (`codePoints`, `None` for a glyph known by name), so the UI draws it in
the copy that has it. All are new `serde(default)` fields; no type changes.
The mocks read the sample faces' characters and the copies' hints (other
metrics, no `locl`, an unreadable file), because they have no font files.

**Comparison budget.** `scripts/bench.sh` times `compare_copies` on the two
copies of a set in the bench index that hold the most bytes, other versions
first (`copy_comparison`). On 20 Nov 2026 on Windows that was Google Sans
Italic, the variable font against its static instance (7.1 MB together): the
p95 was 39 ms, the first, cold call 648 ms. The budget is **150 ms** on every
OS: almost four times the measured number, because the time grows with the
files and CI disks are slower, and under the fifth of a second in which
opening two copies side by side still reads as immediate. The first call is
not budgeted, as with every other measurement.

**The languages you work in (E56.3).** The settings hold `myLanguages`:
ids of `list_languages` presets, in the user's order, none by default. They
are stored in `config.json` and set through `update_settings`, which refuses
an id without a preset and keeps a repeated id once. An id the file names but
this version has no preset for (a newer version's file, a removed preset, a
hand edit) is dropped on read: that read answers it in `droppedLanguages` and
saves the list without it, so it is reported once; `droppedLanguages` is never
stored. Every rule and guard of this epic that names "my languages" goes
through `fm_core::my_languages::apply`: with the list empty it does nothing,
and its answer carries `MyLanguagesStatus::NotSet`, so the UI can offer to
set them.

**The keeper policy (E56.4).** Which copy of a set to keep is answered by
the keeper policy, stored in `config.json` as `Settings::keeper_policy` and
set through `update_settings`: an ordered list of rules. A copy that wins a
rule wins the set; a tie goes to the next rule; the last rule is always the
path A to Z (`KeeperPolicy::normalized` moves it there), so the answer never
depends on chance. The rules: covers more of my languages; has `locl` forms
for more of my languages; newest version (as the versions above are
compared; it says nothing between two copies when one has no readable
version, see below); format, in an order the user
sets (default OpenType CFF, TrueType, WOFF2, WOFF, Type 1; a format not in
the order ranks after every one in it); variable over static; most glyphs;
in a folder the user prefers (an ordered list of absolute folders); in the
library folder; carries the user's metadata (favorite, rating, tags, notes,
collections, sets: more kinds wins); active or asked for by a document;
path. A rule or format a newer version wrote is dropped on read, so the file
still reads. **The default policy** is: covers my languages, newest
version, format, the library folder, path. With no language set it is the
E8.1 keeper rule with the format added: `DuplicateGroup::choose_keeper`
ranks the format by the file's extension, because `DuplicateCopy` has no
format and its type does not change; so the format rule ranks every copy by
its extension too (an `.otf` with TrueType outlines ranks as OpenType CFF),
and the two always agree.

**The newest version decides only between two versions (E65.2).** When one of
two copies has no readable version, the rule is a tie and the next rule
decides (before E65.2 no version ranked last). Such a tie gives no order by
itself: 1.0 can come before a note by the path, the note before 2.0 by the
path, and 2.0 is newer than 1.0. So the copies with a readable version and
those without are each ordered, and the best of what is left of the two comes
next (`fm_api::library::rank_copies`). The keeper is then never the older of
two versions, and the answer does not depend on the order of the files. When
the keeper has no readable version, an older version is removed for the newer
version it lost to, and its reason names that copy. A set in which every copy
has a readable version, or none has, is ranked as before.

**The language guard is not a rule.** A rule can be moved down or taken out;
the guard cannot, because losing the only copy of a language the user works
in is the one mistake a cleanup must not make, whatever the user ranked
first. After the rules chose the keeper, the guard keeps, one at a time, the
copy that covers the most of my languages (in full) that no kept copy covers
yet, the rules' order breaking a tie, until every language some copy of the
set covers is kept. So a copy that is the only one covering one of my
languages is never recommended for removal. A set in which no copy covers
everything the others cover is answered "keep both" (`KeepBoth`), each kept
copy with the languages it alone has. With no language set the guard does
nothing (`my_languages::apply`) and says so.

**What the policy never does.** It never applies to a copy in a system font
folder: such a copy is not ranked and is always kept (rule 4); a set of
system copies only is `AllSystem`. It never recommends removing the last
copy of a font: the keeper is always kept, and while the copies to
remove hold a font that no file outside them holds (two identical
collections are the only files with one of their fonts), the first of them
the rules rank is kept too.

**Every recommendation carries its reason as data**: the rule that decided,
the values it compared, the other copy, and one sentence ("Kept: covers
Serbian (Cyrillic), the other copy does not."), so the UI, the CLI and MCP
say the same thing. A set's `recommendation` holds the keeper, every kept
copy with why, and every copy to remove with the rule it lost by.
`preview_keeper_policy` tries a policy over a scope without saving it: how
many sets get a keeper, how many are "keep both", and how many
recommendations change against the saved policy.

**The existing requests follow the policy from this version on** (Goran,
20 Nov 2026). `list_duplicates`, `list_problems` and `fm doctor` take their
keeper from the saved policy and the guard, so the Problems view, the CLI
and the module never recommend different copies of one set. No type
changes: the keeper is still first and marked `keep`; a copy the guard
protects, a system copy and a last copy are marked `keep` too and are no
Problems entry. The policy reads the copies' facts from the index only
when a language is set or a rule weighs a fact, so the default costs one
read of the files. The mocks have no index: their sets carry no
recommendation and `list_duplicates` uses `choose_keeper`.

**The kept copy takes over the metadata (E56.5).** Favorite, rating,
notes, tags, collections and sets are stored per face, so before this
version they stayed on the copy that went to the trash. Now, before a copy
leaves the library, each face of the kept copy takes over what the user put
on the face of that copy with the same PostScript name (so a `.ttc` and
loose files match face by face; a face without a match keeps its data on
its copy, and it comes back with undo). Tags, manual collections and sets
are joined; favorite is on when any copy has it; rating, the face's own
license with its seats (one value) and notes keep the kept copy's value
when it has one and take the other's when it has none. Where two copies
hold different values nothing is guessed: the merge plan
(`DuplicateResolver::merge_plan`) lists each as a conflict with both
values, the kept copy's value is the default (the first leaving copy's
when the kept copy has none), and the user can take the other one
(`keep_copy_with`). The other copy's value is never dropped: it stays on
that copy, which undo brings back. The family's notes and declared license
are stored by family name, so both copies already share them.

**The merge runs for every resolution, `keep_copy` included** (Goran,
20 Nov 2026). What `keep_copy` does changes; no type changes: it takes the
default of every conflict. The plan with its choices reaches the API with
the cleanup plan (E56.7), and hiding a copy (E56.8) uses the same merge.
Only copies that actually moved give their metadata. The merge, the gone
flags and the undo log are one transaction (`resolution_merge`, schema
V27, holds each value before and after): when no copy moves, or the log
cannot be written (the moved copies are then put back), the kept copy's
metadata is as it was. Undo takes the merge back once every copy is back,
and only where the kept face still holds what the merge wrote: what the
user changed after the cleanup stays. The writes go through the sidecar
triggers and the faces of both copies are marked, so the sidecars of both
sources are written through the E7.3 path and another machine that syncs
the folder merges the result instead of meeting a conflict. The mocks do
not merge yet: the merge reaches the API with the cleanup plan (E56.7),
and the mocks follow it there.

**Folders that hold the same fonts (E56.6).** `list_folder_pairs` lists
pairs of folders whose font files have copies in each other, at the three
levels above. A side is a folder with its subfolders; when one folder holds
the other, each side leaves the other out. For each side the pair says how
many font files it holds, how many of them have a copy on the other side at
each level (a file counts once, at its best level), how many have none
(`onlyHere`), and the sizes; `list_folder_pair_files` names the files, with
`onlyHere` what treating the folders as the same would lose. A side is
**contained** when every font file has an identical copy on the other side.
A pair is first found between the folders that directly hold two copies of
one file or one font; a contained pair then climbs to the parents while
both parents have the same name below them, stay inside the sources, are
not one inside the other, and are still contained. So a copied tree is
reported once, at its top, and a pair that lies inside a reported contained
pair is not listed again. **The threshold is five shared files**
(`FOLDER_PAIR_MIN_SHARED`, the larger of both sides' counts; a request can
lower or raise it): fewer copies are scattered duplicates, which the sets
already show, not two folders that are the same. Pairs are ordered by
`frees`: the bytes of the identical copies of the smaller side (fewer bytes,
then fewer files), because the identical copies are what a pair plan
removes. Byte counts are `u32` and saturate, as every size of the API does.
Files that are not fonts are counted from the folder listings of the
returned page only (`otherFiles`: every file on disk less the font files
the library shows) and never touched; the mocks have no disk and count 0.

**A folder pair is a scope of the plan (E56.7).**
`fm_core::folder_pairs::plan::removals` answers "keep B's copies": it plans
A's files that have an identical copy in B and nothing else. Copies of the
same version or another version are planned only when the user asks for
them, and then each font of the file goes through the keeper policy and the
language guard against B's copies of it: the file is planned only when the
policy removes it for every font it holds, else it stays with the keeper
the rules chose. A file in a system font folder always stays. A source's
folder, the library folder and a system font folder (or a folder inside
one) can be the kept side and never the removed side as a whole
(`protected` on the side; the plan refuses it). The plan request with its
answer type is E56.7's; this story gives it the selection.

**A cleanup is one session (E56.7).** `plan_cleanup` plans the sets of a
scope (the library, a source, a folder, a folder pair, or a list of set
ids) and answers, per file, `trash`, `hide` or `stays`, each with one
sentence; it touches nothing. Each set follows the saved policy and the
guard, unless the user picked its keeper (`keepers`); then the guard still
keeps the only copy of one of my languages, and a file that holds a font
no file outside the removed copies holds is kept too. What a plan never
does is named (`StayReason`): a copy the app activated (rule 3), the only
copy of one of my languages, a set answered "keep both", a system copy
(rule 4), a file another set keeps (every set a planned file takes part in
is decided, so a collection file never leaves for one font while another
set keeps it), a file that is not there any more, and, for a folder or
source scope, a copy outside it (the user cleans up a folder; a copy
outside it can be the keeper, never removed). An active copy of an
**identical** set is offered to hand its activation to the kept copy
(`move_activations`): the app deactivates the one and activates the other
in the same mode, both its own registrations, and when the kept copy
cannot be activated the leaving copy is activated again and stays. At
every other level an active copy stays: another version is another font
to the documents that use it. Undo does not move the activation back; the
kept copy is the same file.

**A plan is data.** `CleanupPlan` (format `version` 1) carries the files
with their hash, the metadata conflicts of E56.5 per set, and the bytes
the trashed files free; it can be saved as JSON and applied later.
`apply_cleanup` checks every file again when its turn comes: still a
library file on disk, not a system copy, its set's kept copy still there,
not active unless the plan moves its activation, and the **plan's hash**
(blake3 of the bytes): a file that changed is skipped and reported.
Hiding (`removeAs: hide`) is applied as E56.8 says below.

**Applying.** `apply_cleanup` returns a job at once and runs on its own
thread; progress is `Event::CleanupProgress` (one new variant: `done` of
`total`, the session, and the last event `finished`, `cancelled` when
`cancel_cleanup` stopped it). Cancel stops between two files; the session
holds what was done. Files go to the OS trash through `fm_platform::Trash`
(ADR 0009). The session is written first; then the sets are done in
order. Each set's moves, gone flags and merge are one transaction as soon
as the set is done, so a quit or a crash in the middle leaves at most the
files of one set without a log, as "Keep this one" does. Every **100
files** (`BATCH`, whole sets) the sidecars are written once and one
`Event::LibraryChanged` is sent, not one per file. A set whose log cannot
be written is put back from the trash before the error is reported. A
session left `running` by a crash reads as cancelled. Just before a file
goes to the trash, its activation is read again, and the move happens
under the same index lock, so a copy activated while the apply runs stays
(rule 3).

**Sessions extend the resolution log** (schema V28): `resolution` gains
`name`, `kind` (`keepCopy`, `cleanup`) and `state`; `resolution_move`
gains the set, the kept copy and the size; `resolution_merge` gains the
set. A "Keep this one" action is a session of one set named "Keep
<file>", so `list_cleanup_sessions` is one history, and an index from an
earlier version lists its actions there. `list_resolutions` and its
`Resolution` type do not change and list "Keep this one" actions only.
`undo_cleanup_session` puts back a whole session or the files named, as
ADR 0009 says (never over a file at the old path; an emptied trash is
`failed` on that file's row, and calling again retries); a set's merge is
taken back once every moved copy of it is back.

**Apply budget.** `crates/fm-core/src/api/tests/cleanup.rs` applies a plan
of a thousand reference-library files (each copied beside itself) with a
folder trash. On 21 Nov 2026 on Windows that took 2.1 s in release and
2.4 s in debug, most of it reading each file again for its hash. The
budget is **5 s** for the core's own work: twice the measured number, for
slower CI disks. The OS trash's own time per file comes on top and is not
budgeted, because it is the OS's (the Recycle Bin's `IFileOperation`, the
Finder's trash) and cannot be made faster here.

The mocks plan as the core does without an index or a disk: the E8.1
keeper rule (`choose_keeper`) and no language guard. The Rust mock has no
metadata conflicts and applies at once. The TypeScript mock (E56.15) has
rating and notes conflicts (`?mockConflict=1`) and, with
`?mockCleanupStep=<ms>`, applies one file per step, so the browser tests
see the progress events and can cancel between files.

**The draft as one plan (E56.15).** The draft holds a choice per copy,
which one `PlanCleanupRequest` cannot carry. `fm_api::cleanup_draft::plan_draft`
turns it into one `CleanupPlan`, in one place for fm-core and both mocks:
the decided sets are planned with the first copy the user kept as keeper,
then the copies the user kept stay (`keeper`), hidden copies get `hide`,
each folder pair adds only the files not yet planned, and a file that is
the keeper of another leaving row stays (`keptByOtherSet`). "Keep both" and
"not duplicates" become `plan.answers`; the apply records them with the
moves, and what was planned leaves the draft (`plan.draft`). The ways into
the module (the sidebar row, the "N copies" marks, the scan notice) read
`duplicate_summary`: the fonts with copies, and per family the most copies
of one font.

**Two outcomes that touch no file (E56.8).** *Hide* takes a copy out of
the library and leaves its file where it is. *These are not duplicates* and
*keep both* answer a set, so it is not listed again.

- A hidden copy is a row in `hidden_copy` (schema V29): its path, the
  blake3 hash of its bytes, when, and the session that hid it. While the
  row is there, SQLite triggers hold `font_file.gone = 1` for that path and
  hash, so no scan, rebuild or watcher event shows the copy again, and every
  query that already reads `gone = 0` leaves it out. Another file at the
  path (another hash) drops the row and is listed as a new file.
- A hide is a session move with `hidden` set: the session counts it in
  `hidden`, not in `trashed`, and its file row has `removedAs: hide`. The
  merge of E56.5 is done as for the trash. Undo of the session, or
  `show_hidden_copies` for one path, shows the copy and takes the merge
  back as undo does. An active copy is not hidden (rule 3); a file that
  changed since the plan is skipped.
- An answer is a row in `duplicate_decision`: the set id and the sorted
  hashes of its copies, **one per copy, repeats kept**. The key is
  `<set>|<hashes>`. A set whose key is answered is left out of
  `list_duplicate_sets`, the keeper preview, the cleanup plan and the E8.1
  groups. A new copy, even an identical one, changes the key, so the set
  is listed again and the answer reads `outdated`. In a folder-pair plan,
  an answered set's copies stay with the reason of the answer.
  `take_back_duplicate_decision` lists the set again.
- Both travel in the sidecar (format **5**): `duplicates.hidden` (file,
  hash) and `duplicates.decisions` (set, answer, hashes). They merge as
  sets, three ways like the other sidecar fields; a hidden entry for a path
  that now holds another hash is dropped. A fresh index of the folder
  reads both back. The license block keeps its own format (4).
- The mocks keep both lists in memory and answer the same way; the case
  file has cases with answered sets.

**The copies of a set are compared by their drawing (E65.3).** The index holds
a fingerprint of every face with Latin letters (`face_fingerprint`, E23.1).
The listing reads it with the files and faces and opens no font file. Two
copies draw alike when all three hold (`fm_core::duplicate_sets::drawing`):

| Measure | Threshold |
|---------|-----------|
| letter shapes: the correlation `fm_core::similar` uses | 0.999 or more |
| x-height over cap height, as measured | differs by 0.010 or less |
| mean advance over the x-height, as measured | differs by 2.5 % or less |

*Where the numbers come from.* `fixtures/duplicates/design-cases.json` labels
57 pairs of real fonts: 31 pairs of one font (two versions, OTF and TTF, a
variable font and its static default) and 26 pairs of two fonts (two families
of one classification, a regular and its italic; the closest such pairs of the
corpus). No pair of two fonts is judged alike; the closest correlates 0.9985
(Nunito ExtraLight and its italic). 30 of the 31 pairs of one font are (97 %),
and they correlate 0.9996 or more. The one that is not is Exo Italic: the
variable font of that name has its thin weight as default, the static font is
the regular weight, so they do draw differently. In the reference library
5,510 of the 5,696 pairs of files with one PostScript name draw alike
(96.7 %); most of the others are Literata 3.021 against 3.103 and variable
fonts whose default is another weight or optical size than the static font of
their name. The library also holds the case this rule is for: the variable
fonts of Merriweather Sans and of its italic carry one name (0.974).

*The thresholds lean to "not alike".* A wrong "not alike" costs a
recommendation; a wrong "alike" can cost a font. At 0.998 the library would
have 98.8 % of its pairs alike, and no labelled pair of two families would be
wrong, but Nunito ExtraLight would be its own italic.

*What the thresholds do not see.* The correlation says where the ink is, not
how much of it. Neighbouring weights of one design with equal widths can
therefore draw alike: 294 of the 1,035 Regular and Medium pairs in the library
do, and 16 of the 1,200 Regular and Bold pairs. A few italics are close to
their regular as well (8 of 498; among them Noto Serif Tamil, whose italic has
the same Latin letters). This matters only when two such files carry one
PostScript name. The stroke width is in the index, should a real case ask for
a fourth measure.

*Groups.* The copies of a set form groups of copies that draw alike; each copy
is in exactly one, the largest group first, then by path. Drawing alike is not
transitive, so a group takes a copy only when it draws alike with **every**
copy in it: a chain of small differences never joins two fonts. The files are
taken by path, so the groups do not depend on the order they were read in.
Copies of one file (`identicalWith`) are never compared and are always in one
group.

*Copies without a fingerprint.* When exactly one of two copies has one they do
not draw alike: one has Latin letters to draw and the other has not. When
neither has (a symbol or non-Latin face, or a face indexed before fingerprints
were taken) they are not compared: they stay in one group, as they were one set
before, and the set says so (`drawingNotCompared`). Comparing them by the
glyphs both have (ADR 0023) is left for later.

The mocks have no fingerprints: each sample face has a drawing hint, and equal
hints draw alike.

*Cost.* On 28 Dec 2026 on Windows, over the reference library with one folder
copied beside it (17,069 files, 1,208 sets), `scripts/bench.sh` gave a p95 of
162 and 167 ms for a page before the comparison and 182 and 352 ms with it; the
machine was busy in the last run. Ten runs of each version in turn: the fastest
p95 was 140 ms before and 139 ms with it, and the fastest first call, which
reads the files, the faces and now the fingerprints, 420 ms and 441 ms. The
500 ms budget of a page does not change.

**The keeper policy runs inside one font (E65.4).** Two copies that draw
differently are two fonts, whatever their name says, so neither is an extra
copy of the other. The rules, the guards and the system copies are therefore
applied once per group of copies that draw alike, and no copy is recommended
for removal because of a copy of another group. A set of more than one group
is answered `SeveralFonts`: `keep` lists the keeper of each group in the order
of the groups, then the other kept copies, and `remove` only copies whose own
group keeps another. The only copy of its group is kept with "Kept: it draws
differently from the other copies of this name." (`KeptBecause::Drawing`). The
last-copy rule looks at the whole set, because a collection file can be the
last holder of a font whatever its group is.

*The character guard is not a rule.* The language guard protects only the
languages the user set. A copy can also be the only one with a script, a
currency sign or a ligature the user never listed, and nobody sees that loss
until a document shows it. A rule (`mostGlyphs`) can be moved down or taken
out, and it only orders copies: it still removes the smaller copy when that one
has what the larger one lacks. So the guard stands beside the language guard,
runs after it and has no setting: while a copy has more characters that no kept
copy of its group has than the allowance, the copy with the most of them is
kept, the rules' order breaking a tie. It says how many and names the first ten
(`charactersOnlyHere`; "Kept: it has 64 characters the kept copy does not
have."). A copy the language guard kept is not reported a second time, because
its characters are then held by a kept copy. A set in which no one copy has
everything is answered `KeepBoth`, as for languages. The characters come from
the coverage in the index, never from the files; a face without a stored
coverage has none to lose.

*What does not count.* Controls, spaces, the soft hyphen, zero-width characters
and variation selectors draw nothing, and in the private use areas a code point
does not say what is drawn, so a difference there is no loss a user can see.

*The allowance is 3 characters.* Without one, almost every newer version would
be a "loss", because converters and builds add or drop a few. In
`design-cases.json` the 31 labelled pairs of one font show two kinds of
difference and nothing between them: conversions (OTF and TTF, a variable font
and its static default) lose none, nine directions between versions lose 1 to 3
characters (the ff, ffi and ffl ligature characters; the IJ and L-dot
compatibility characters; a combining stroke), and the next losses are 15,
48 and 134, which are letters. Three is the largest of the small ones. In the
reference library, over the 11,392 directions of the 5,696 pairs of files with
one name, 91 % are within it (9,582 have none); the first difference above it
is 4 (99 times; Literata's ligatures), then 5 (20; Roboto, with the capital
sharp s) and 6 (21; Khand, with the rupee and lira signs). A test keeps the
fixture numbers and another reads the library when it is there. Too low an
allowance keeps a file too many, too high a one can cost a letter, so when in
doubt it stays low.

*Every answer follows.* `list_duplicates`, `list_problems` and `fm doctor` use
the same policy: a copy kept for its drawing or its characters is marked `keep`
and is no Problems entry. The cleanup plan names a keeper per group, and a
keeper the user picks decides its own group only; the draft plan names one per
group too. In a plan such a kept copy has the reason `lastCopy`: it is the last
copy of what it draws. A folder pair weighs a file only against the copies of
its own font on the kept side, leaves the others and counts them with the files
that stay. `preview_keeper_policy` counts the sets of several fonts on their
own (`severalFonts`). The overview has a row for them (`severalFonts`), and
such a set is counted there and not under its level, so the four rows add up to
`fonts`; for that every planned set is counted, also one whose files all belong
to other sets. `RecommendationFilter::SeveralFonts` lists them. All fields are
new `serde(default)` fields; none is removed or renamed.

*Cost.* A page of the listing reads the characters of its own sets only. On
28 Dec 2026 on Windows, with the library of E65.3 (1,208 sets), three runs gave
a p95 of 165, 169 and 220 ms; the 500 ms budget does not change.

*The mocks* have the same groups, guard, allowance and sentences for their
plans, and the cases with an `answer` in `set-cases.json` run against all
three. They still carry no recommendation, and never answer "keep both".

*In the module (E65.6)* the copies of such a set stand in the API's groups and are
numbered across them; a number key changes the copy's own group only. Because the overview
counts the set on its own row, `DuplicateSetFilter::one_font` leaves such sets out of a
level's list, so a level lists what its row counts. The count at the foot of a set is a
plan's: `PlanDraftRequest::draft` plans the choices in view without saving them, because
the plan keeps the last copy of a font whatever was chosen. The browser mock can be given ready
recommendations (`MockOptions.recommendations`); it still computes none.

**A specimen is the copy's own drawing, or says it is not (E65.5).** The user
decides on the specimens, so the module never draws one in the interface's
typeface. A face the webview does not load is drawn by the core
(`render_preview`), with a note; a face the core cannot draw either says so.
Webviews sanitize fonts and refuse what the core reads: a TrueType file
without an `OS/2` table, for example (`fixtures/webview/README.md`). They give
one error for that and for a file the app did not serve, so the shell writes
which of the two it was to the log, without the file's path. The same three
states hold wherever a specimen is drawn (E65.7): the lists, the wall's live
text, the family page, Compare, the Pairing Studio and Similar. The images are
kept by one store (`stores/coreImages.ts`) and are one line, cut to the height
of the text they stand for.

**Out of scope.** Fonts that only look alike (another name, another foundry,
the same design): that is similarity (E23, ADR 0023), not duplication. The
comparison by drawing (E65.3) only ever divides the files of one name; it never
puts files of different names into one set. Files
that are not read, and fonts without a PostScript name, are found only as
identical files.

## Consequences

- One rule in `fm-core` (`duplicate_sets`), with copies in `fm_api::mock` and
  the TypeScript mock (fm-api cannot use fm-core); the case file
  `fixtures/duplicates/set-cases.json` runs against all three, and
  `fixtures/duplicates/mock-library.json` proves both mocks list the same sets
  for the same library.
- A set has a stable id (`identical:<hash>`, `name:<PostScript name>`) the
  later stories (plans, "these are not duplicates") can refer to.
- The folder-pair rule has the same three copies (`fm_core::folder_pairs`,
  `fm_api::mock`, the TypeScript mock); `fixtures/duplicates/pair-cases.json`
  runs against all three.
- The first page after a change reads the whole index; the pages after it read
  only the facts and the characters of their copies (E65.10).
