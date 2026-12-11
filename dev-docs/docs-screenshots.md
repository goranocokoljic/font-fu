# Screenshots for the website's docs: the brief

The docs at fontfu.app/docs/ get pictures of the app. This page says what a picture
must be, how the pictures are made, and which ones to make first. Decided with the owner
on 11 Dec 2026.

## What was decided

- **Website only.** The Help pages inside the app stay text. A picture in a page of
  `docs/user/` shows on the website and is left out of the Help build, so the installers
  do not grow.
- **Made by a script, not by hand.** The app runs in a browser on the mock, and
  `apps/desktop/e2e/screens.spec.ts` already takes its picture in any state
  (`scripts/redesign/shots.mjs` drives it for the redesign loop). The docs get their own
  table of scenes, and one command makes every picture again after the interface changes.
- **By hand only what a browser cannot show:** the installer's windows, the tray menu,
  system dialogs. They are listed at the end and are the owner's to take.
- **No window frame.** The app runs on three systems and no frame is right for all of
  them: a picture is the app's content only. The website draws the rounded corners and
  the hairline around it.
- **One look.** The Paper (light) theme, interface size Default (100%), English. Dark
  only on the page about appearance.
- **No arrows, numbers or highlights drawn into a picture.** What to look at goes into the
  caption.

## Format

| | |
|---|---|
| Whole window | viewport 1440 × 900 CSS px at device scale 2, so the file is 2880 × 1800 |
| Detail | a crop of the same render: one element (by its locator) or a rectangle, with 16 CSS px of its surroundings |
| File | WebP, at most 150 KB for a detail and 300 KB for a whole window. See "Open question" |
| Name | `docs/user/img/<page>-<what>.webp`, lower case, words joined by `-`, for example `first-start-folders.webp` |
| Shown | at most 760 px wide on the website, so a whole window is shown at about half its CSS size: a scene must be readable at that size, or be a detail |

## In a page

A picture is a line of its own:

```
![The setup's first step with three folders added](img/first-start-folders.webp "Each folder shows how many fonts were found.")
```

- The text in the square brackets is the description for people who cannot see the
  picture. It is required and says what the picture shows, not "screenshot of".
- The text in quotes is the caption under the picture. It is optional.

What the two builds do with that line:

- `build-site.mjs` (the Help of the app) drops the line. Nothing of it reaches the app.
- `build-web.mjs` (the website) writes
  `<figure><img src="/docs/img/<file>" alt="…" width="…" height="…" loading="lazy"><figcaption>…</figcaption></figure>`,
  with the width and height read from the file (half the pixel size, because of scale 2),
  and copies `docs/user/img/` to `img/` of its output. The site repository's build serves
  that folder at `/docs/img/` (done on its side).
- `build-web.mjs` stops when a page names a picture that is not in `docs/user/img/`, when
  the description is empty, and when a file in `docs/user/img/` is used by no page.

## The work

1. `scripts/docs/markdown.mjs`: the picture line. The renderer takes an option that says
   whether pictures are rendered or dropped; the default (Help) drops them. Tests in
   `markdown.test.mjs`.
2. `scripts/docs/build-web.mjs`: render pictures, copy `img/`, the three checks above.
   Tests in `web.test.mjs`.
3. `scripts/docs/shots.mjs`: a table of scenes and a runner, in the manner of
   `scripts/redesign/shots.mjs`: it runs `e2e/screens.spec.ts` once per scene through the
   `FM_SCREENS_*` variables, at 1440 × 900 and scale 2, light theme, then crops and writes
   `docs/user/img/<name>.webp`. `node scripts/docs/shots.mjs` makes all of them;
   `node scripts/docs/shots.mjs first-start-folders` makes one.
4. Where `screens.spec.ts` cannot reach a state yet (the setup's steps, a crop to one
   element, scale 2), add the smallest new `FM_SCREENS_*` variable for it. The spec is a
   test file: adding a variable there is allowed. The mock (`src/api/mock.ts`) and the
   app's source are not changed for a picture; if a scene needs that, leave the scene out
   and say so.
5. Put the pictures of the first batch into their pages, each with a description and,
   where it helps, a caption.

Rules of the repository hold (CLAUDE.md): no new dependency without asking; frontend-only
changes take the short CI job.

## Open question for the owner: making WebP

Playwright writes PNG and JPEG, not WebP. Converting needs a tool, and a new package
needs the owner's yes. The choices:

- `sharp` as a dev dependency of the workspace root, used by `scripts/docs/shots.mjs`
  only (recommended);
- `cwebp` installed on the machine that makes the pictures, called by the script, which
  says so when it is missing;
- keep PNG (no new tool; files three to five times larger).

Ask before adding anything. Until the answer, write PNG and keep every other rule.

## The library in the pictures

The mock's `wall` library (60 families) was picked for tests, not for show: it has broken
files and odd names on purpose. The website's demo gets a curated library (E64.5). Until
that exists, take the pictures on `wall` and avoid the rows that look like test data;
when the curated library lands, run the script again. That is the point of the script.

## First batch

Scene names are also the file names. "Existing scene" names a scene of
`scripts/redesign/shots.mjs` whose settings can be copied.

| Scene | Page | What it shows | How to get there |
|---|---|---|---|
| `first-start-folders-empty` | first-start | The setup's first step before any folder is added | `?mockSetup=first` |
| `first-start-folders` | first-start | The same step with three folders, one still being read, families on the right | `?mockSetup=first`, then add folders (new variable, or the mock's sources option) |
| `first-start-catalogs` | first-start | The catalogs step with Google Fonts on and the download folder question | `?mockSetup=first`, step 2, one switch on |
| `first-start-updates` | first-start | The updates step | `?mockSetup=first`, step 3 |
| `tour-window` | getting-started | The whole window in List view: sidebar, toolbar, list, status bar | existing scene `list` |
| `tour-inspector` | getting-started | A font selected with the inspector open on Info | existing scene `inspector-info` |
| `find-filters` | getting-started | The filters open with a language and a class chosen | existing scene `filters` |
| `find-letters` | getting-started | Match by letters with `ROag` typed and a shape menu open | the Letters preset; needs a click on a letter |
| `views-grid` | getting-started | Grid view | existing scene `grid` |
| `views-table` | getting-started | Table view | existing scene `table` |
| `views-waterfall` | getting-started | Waterfall view | existing scene `waterfall` |
| `views-layout` | getting-started | Layout view with the Magazine preset | existing scene `layout` |
| `family-page` | getting-started | A family's page | existing scene `family` |
| `compare-overlay` | getting-started | Two fonts in Compare, Overlay mode | existing scene `compare-overlay` |
| `studio-magazine` | getting-started | Pairing Studio, Magazine context, roles rail visible | existing scene `studio` |
| `activation-list` | activation | The list with session, permanent and inactive fonts; detail of five rows | list view, crop to rows |
| `duplicates-set` | duplicates | One duplicate set with the keeper marked and the plan bar | the Duplicates module on the mock |
| `sources-problems` | sources | The Problems view | existing scene `problems` |
| `settings-appearance` | getting-started | Settings › Appearance with the interface size | existing scene `settings-appearance` |
| `settings-appearance-dark` | getting-started | The same in the dark theme | the same, dark theme |
| `catalog-google` | sources | The Google Fonts catalog with one family's Install button | existing scene `catalog` |

Twenty-one pictures. Pages that are still to be written (the split of Getting started
into a tour, finding fonts, views, layouts, Pairing Studio and collections) will move
these pictures with their text and add their own.

## Taken by hand (the owner)

Not part of the script. Same naming, same folder, PNG or WebP at the size the system
gives.

| Picture | Page |
|---|---|
| The Windows installer's first page | install |
| The macOS disk image window with the Applications folder | install |
| The tray menu on Windows and the menu bar item on macOS | activation |
| A design app's font menu with an activated font in it | activation |

## Done when

- `node scripts/docs/shots.mjs` writes every picture of the table, and the same command a
  second time changes no file when the interface did not change.
- `node scripts/docs/build-web.mjs --out <dir>` shows the pictures in their pages, and the
  Help build (`build-site.mjs`) has no trace of them.
- `node --test "scripts/docs/*.test.mjs"` passes, with tests for the picture line, the
  copy and the three checks.
- The sizes hold: no detail over 150 KB, no whole window over 300 KB (WebP), or the PR
  says what PNG costs instead.
