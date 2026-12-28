# fixtures/webview

A font the core reads and draws and the text engine of a webview refuses (E65.5).

`agdasima/agdasima-no-os2.ttf` is Agdasima Regular (OFL-1.1, no Reserved Font Name) from
`fixtures/fonts/derived/agdasima/agdasima.ttc` without its `OS/2` table. The data of every
other table is unchanged. `node scripts/reference-library/webview-fixture.mjs` builds it.

Fonts from the early 1990s often have no `OS/2` table: it came with Windows, after the
first TrueType fonts. Tried on 28 Dec 2026 with Playwright's browsers, for this face with
one thing changed at a time:

| Change | Chromium | Firefox | WebKit | fm-core |
|--------|----------|---------|--------|---------|
| none | loads | loads | loads | draws |
| no `OS/2` | refuses | refuses | loads | draws |
| no `name` | refuses | refuses | loads | draws |
| no `post` | refuses | refuses | loads | draws |
| tables not at 4-byte boundaries | refuses | refuses | loads | draws |
| no `gasp`, `prep` | loads | loads | loads | draws |

(Playwright's WebKit build on Windows; the WebKit of macOS was not tried.)

Chromium's console says why: "OTS parsing error: OS/2: missing required table". The page
cannot read that. `FontFace.load()` rejects with "NetworkError: A network error occurred.",
word for word what it says for a file the app does not serve (404). So the app's log line
asks the serving side again and names the tables the file has.
