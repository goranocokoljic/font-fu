# fixtures/duplicates

The cases of the duplicate rules (ADR 0027). The core, the Rust mock and the TypeScript
mock run the same files.

| File | What |
|------|------|
| `set-cases.json` | libraries and the duplicate sets they give (E56.1); `drawing` on a face is a hint, and equal hints draw alike (E65.3); `characters` are those the face maps, and `answer` is what the keeper policy keeps and removes (E65.4) |
| `pair-cases.json` | folders that hold the same fonts (E56.6) |
| `version-cases.json` | strings that are a version and strings that are not (E65.2) |
| `mock-library.json` | the copies both mocks add to the sample library, and the sets both list |
| `design-cases.json` | pairs of fonts labelled `oneFont` or `twoFonts` (E65.3); the thresholds of `fm_core::duplicate_sets::drawing` come from them |
| `fonts/` | the other half of pairs in `design-cases.json` |

`fixtures/fonts` holds 200 fonts by a fixed rule and almost never two files of one font, so
the other half of such a pair is here. The files are unchanged files of the reference
library, OFL-1.1 only, each folder with the licence of its family; `fonts/manifest.tsv` lists
them with their origin and `scripts/reference-library/fixtures.test.mjs` checks them. Use
`fixtures/fonts` for every other test.

How the halves were picked, for every font of `fixtures/fonts` with another file of its
PostScript name in the reference library:

- another version, up to 100 KB;
- a variable font and its static default, up to 60 KB, and Exo Italic, whose variable font
  has another default than the static font of its name;
- the other outline format, up to 30 KB;
- for a regular and its italic: the other one of the two, and the two variable fonts of
  Merriweather Sans, which carry one PostScript name.
