# 0018 — Adobe hosts: UXP for InDesign and Photoshop, CEP for Illustrator

Status: Accepted (2026-10-29, E30.0); "Distribution" added 2026-12-02 (E30.3)

> The app's names in this ADR (identifier, folders, keys, pipe, plugin ids) follow
> [ADR 0033](0033-the-apps-identity.md) since 2026-12-04 (E62.2).

## Context

E29 and E30 make the design apps tell Font Fu which fonts a document
needs, so the app activates them (E29.2) and offers to deactivate them when
the document closes. The plugins were written against Adobe's documentation
and tested against mocks. E30.0 is the spike that runs them in the real
apps and records what the documentation did not say. Verified on Windows 11
with Photoshop 2025 (26.4.1) and Illustrator 2025 (29.7.1); InDesign was not
at hand, so its half of the UXP plugin stays verified by the mocks only
(see Consequences).

## Decision

**One plugin runtime per app.**

| App | Runtime | Why |
|-----|---------|-----|
| InDesign 18.5+ | UXP (`plugins/adobe-uxp/`) | UXP `indesign` module has the document events and `document.fonts`. |
| Photoshop 24.1+ | UXP (`plugins/adobe-uxp/`) | UXP `photoshop` module has the `open`/`select`/`close` notifications and the text layers' fonts. |
| Illustrator 27+ | CEP (`plugins/adobe-cep-illustrator/`) | Illustrator has UXP inside (Adobe's own `com.adobe.ccx.start` names host `AI`), but no UXP API a third party can ship against. CEP is what it loads. |

**Events per app, as they really fire.**

| App | Document opened | Fonts still missing later | Document closed |
|-----|-----------------|---------------------------|-----------------|
| InDesign (UXP) | `afterOpen` (twice: document, then its layout window; the second is ignored) | `afterActivate` | `beforeClose` |
| Photoshop (UXP) | `action.addNotificationListener` `open` | `select` | `close` |
| Illustrator (CEP) | none: the extension compares the open documents after `documentAfterActivate`/`documentAfterDeactivate` and every 2 s | the same comparison | the same comparison |

Photoshop's `open` fires with the document's text layers readable, so the
fonts go to `fonts_needed` at once and the app activates them before the
user looks for them: no plugin message is shown then (by design, E29.2); the
panel lists only the fonts the app could not match.

**What a missing font looks like to a script.** InDesign names it
(`document.fonts`, a `status` other than installed). Photoshop names it (`characterStyle.font`
is the PostScript name whether installed or not; "missing" is "not in
`app.fonts`"). Illustrator hides it: a text run's `textFont` is an object
whose every property throws UKFG (1430996551, "unknown font"). The only place
Illustrator still names such a font is the saved document's XMP metadata
(`xmpTPg:Fonts`: `stFnt:fontName`, `fontFamily`, `fontFace`), which it
writes on every save. The CEP extension reads the runs it can and appends the
XMP list (`fmXmpFonts` in `jsx/host.jsx`); an unsaved Illustrator document
with a missing font reports nothing for that font, and this is accepted.

**Transports.**

| Runtime | Transport | Facts |
|---------|-----------|-------|
| UXP | local API (ADR 0015) over `fetch`, to `http://localhost:<port>` | A UXP `fetch` carries no `Origin`, so the endpoint takes it. The manifest names `http://localhost` and nothing else; the plugin rewrites the `127.0.0.1` address from `endpoint.json` to `localhost` (`uxpUrl`), which the endpoint accepts as its Host. |
| CEP | IPC pipe or socket (ADR 0016) first; local API second | A CEP page is `file://`, so its `fetch` carries an `Origin` header and the endpoint refuses it (403) by design; the pipe needs no token and is the transport that works. The HTTP fallback stays for a host without Node, where it will not work either; it is kept only so the client code is one. |

**Why `localhost`, from Photoshop's own runtime** (the permissions module
in `dynamic-torqnative.dll`, Photoshop 26.4). Before any matching, every
`network.domains` entry goes through `parse-domain` with `localhost` as the
one custom top-level domain, and an entry it returns `null` for is dropped
from the list. `127.0.0.1` has no top-level domain, so every
`http://127.0.0.1…` entry, with or without a port, is dropped: "Permission
denied to the url … Manifest entry not found" even when the entry is
there. `localhost` survives. The matcher then compares scheme (when the
entry has one), host (with `*.` and `.*` wildcards) and port, and **an
entry without a port matches any port**. So `http://localhost` alone
allows `http://localhost:<port>` for whatever port the OS gave the app,
and the port stays as ADR 0015 chose it. "All" network access was
refused: it declares a plugin that talks to the whole internet, which
Adobe's review flags and rule 7 forbids in spirit. A fixed port list was
tried first and reverted: it bought nothing once the rule was known.

**Manifests.** Photoshop 2025 refuses a third-party manifest whose `host` is
an array: "Expected the host attribute to be an object for the 3P Plugin".
Adobe's documentation allows the array, and Adobe's own plugins use it; third
parties get one host per manifest. The source `plugins/adobe-uxp/manifest.json`
keeps both hosts (its schema and tests check it), and the build emits one
folder per host, `dist/photoshop/` and `dist/indesign/`, each with `host` as
one object, its own id and its own name (`manifests.ts`): the ids Adobe's
Developer Distribution portal gave, `8d1a4073` (Photoshop) and `50f93fdc`
(InDesign), and the names "Font Fu for Photoshop" and "Font Fu for InDesign"
(see "Distribution"). The panel's label stays "Font Fu". Both share `index.html` and
`index.js`; the UXP `uxp.host.name` picks the adapter at run time as before.

**Loading a plugin for development.** Adobe's UXP Developer Tool and both
`uxp-devtools-cli` packages connect to Photoshop 26.4 but it rejects every
`plugin load` ("Plugin rejected … due to invalid object", Adobe's own sample
included); the `.ccx` route needs the Creative Cloud desktop app (UPIA). The
way that works is the folder Photoshop scans when developer mode is on:

1. As an administrator, write `{"developer": true}` to
   `C:\Program Files\Common Files\Adobe\UXP\Developer\settings.json`
   (macOS: `/Library/Application Support/Adobe/UXP/Developer/settings.json`).
2. Copy `dist/photoshop/` to
   `%APPDATA%\Adobe\UXP\Plugins\External\8d1a4073_<version>\`
   (macOS: `~/Library/Application Support/Adobe/UXP/Plugins/External/`),
   folder name `<id>_<version>`; InDesign's is `50f93fdc_<version>`.
3. Start Photoshop. Plugins → Font Fu. The log that names the scanned
   folders and the manifest errors is
   `%APPDATA%\Adobe\Adobe Photoshop 2025\Logs\UXPLogs_*.log`.

The Illustrator extension loads from `%APPDATA%\Adobe\CEP\extensions\` with
`PlayerDebugMode` 1 (CSXS 11 and 12 for Illustrator 2025), as its README
says; a `.debug` file next to its manifest opens Chrome DevTools on the page.

**UI.** UXP draws a `<dialog>` without colors, so the plugin's `index.html`
sets them (dark on dark otherwise). The panel's look is a design task,
parked, not part of this spike.

## Distribution (E30.3)

**Direct, by the app and by download.** Font Fu installs its plugins itself:
Settings → Adobe apps lists Photoshop, InDesign and Illustrator, whether
each is on this computer, whether Font Fu's plugin is installed and in which
version, with Install, Update and Remove. The plugin files come inside the
Windows and macOS installers (`<resources>/plugins/`), so an install needs no
network (rule 7), and every nightly and release attaches them, listed in
`SHA256SUMS`:

| File | What it is |
|------|------------|
| `font-fu-photoshop_<version>.ccx` | `dist/photoshop/` zipped, `manifest.json` at its root |
| `font-fu-indesign_<version>.ccx` | `dist/indesign/` zipped |
| `font-fu-illustrator_<version>.zxp` | the CEP `dist/`, signed with `ZXPSignCmd` |

The version in every manifest is the app's (the Cargo workspace version);
`scripts/plugins/pack.mjs` stamps it, packs, signs, and opens each package
again to check its id, version and host. `.github/workflows/adobe-plugins.yml`
runs it for the nightly and the release, and on a pull request that touches
the plugins. The user page is `docs/user/adobe-plugins.md`.

**Why not the Marketplace now.** The plugin is no good without the app; a
listing would only advertise it, and Adobe's review would gate every release.
The two portal listings stay drafts. A listing can come later with the same
ids.

**The ids.** Photoshop `8d1a4073`, InDesign `50f93fdc`, from Adobe's
Developer Distribution portal (a free Adobe ID, 2 Dec 2026). A `.ccx` must
carry the id the portal gave. Illustrator's CEP extension keeps
`app.fontfu.illustrator`: CEP has no portal id. Each plugin has its own
name ("Font Fu for Photoshop", "… for InDesign", "… for Illustrator")
because the installer agent removes a plugin by its name.

**The installer.** The install goes through Adobe's Unified Plugin Installer
Agent (`/install`, `/remove`, `/list all` on Windows; `--install`,
`--remove`, `--list all` on macOS), which comes with the Creative Cloud
desktop app 5.7 or later. Font Fu looks for it where Adobe's pages put it
(under both Common Files folders on Windows; under
`/Library/Application Support/Adobe` and the user's Library on macOS) and
never assumes it. Without it, Settings says the Creative Cloud app is needed
and shows the packed file in its folder instead. The agent runs as the user,
never elevated (rule 4): Windows refuses to start a program that needs
elevation from one that has none (error 740), and an agent that asks for an
administrator stops the install with its own message. A machine where a
per-user install asks for one is a stop for a human (#189).

**What Font Fu may remove.** `adobe-plugins.json` in the data folder lists
the plugins Font Fu installed. Remove acts only on those, as `deactivate`
acts only on fonts the app registered (rule 3). A plugin installed another
way, or loaded by hand from the developer folders above, is shown and left
alone.

**The certificate.** The `.zxp` is signed with a self-signed certificate
(O=Font Fu, CN=Font Fu, RSA 3072, valid to 29 Nov 2036; SHA-256
`10:84:78:DF:…:A2:17:FD`), kept in the repository secrets
`ZXP_CERT_P12_BASE64` and `ZXP_CERT_PASSWORD`, with a copy the owner keeps
outside the repository. A timestamp makes a signature outlive its
certificate; the release requires one, the nightly warns without one. When
the certificate runs out, a new self-signed one goes into the secrets; an
installed extension with a timestamped signature keeps working, and the next
release is signed with the new one. One macOS runner signs: there is no
Linux `ZXPSignCmd`, and on Windows its `-tsa` and `-verify` fail (the owner's
notes on #189). The extension has no symbolic links, which is what Adobe's
KnownIssue2024 says breaks a ZXP signed on the other OS. `ZXPSignCmd` is
downloaded from Adobe's CEP-Resources repository at a pinned commit and
checked against a pinned SHA-256: it carries no code signature.

**Illustrator without the Creative Cloud app: the signed extension loads.**
Found out on 2 Dec 2026 on the owner's PC (Windows 11, Illustrator 2025, no
Creative Cloud desktop app) with `scripts/plugins/probe-cep-signed.ps1`: the
signed and timestamped `font-fu-illustrator_0.1.0.zxp` of this story's CI
run, unpacked into the user's `CEP/extensions` folder with `PlayerDebugMode`
0 for CSXS 11 and 12, started its `CEPHtmlEngine` process ("loaded=True").
So Illustrator needs no Creative Cloud app: an installer can unpack the
package itself. It is one run on one machine; macOS is not tried, and the
check stays on #358's list for that. In this story Illustrator still
installs through the agent like the other two; unpacking without the agent
is a later change behind the same seam.

**Linux.** Adobe makes none of the three apps for Linux. Settings says so and
nothing else differs; the Linux installers carry no plugin files (rule 5: the
difference lives here and in `fm-platform`'s `linux/adobe.rs`).

**What a test cannot show** (#358): on a machine with the Creative Cloud app
and developer mode off, install from Font Fu, see the panel in the three
apps, and remove it.

## Consequences

- E30.x stories build on real behaviour: the events table above is the
  contract the host adapters implement, and `fmXmpFonts` is the only source
  of a missing Illustrator font.
- A UXP release ships two plugins (Photoshop, InDesign) from one source,
  each with its own portal id; no Marketplace listing for now
  ("Distribution").
- The endpoint must keep accepting `localhost:<port>` as its Host (ADR
  0015 does); the UXP plugin has no other way in.
- InDesign is verified only by the mocks until someone with InDesign runs
  `dist/indesign/` the same way; that check is part of the InDesign plugin
  story (#358), with the sideload folder above.
- Illustrator stays on CEP until a released Illustrator has a third-party
  UXP API with document events, text fonts and a dialog (the CEP README
  says what "ready" means); the UKFG/XMP workaround goes away with it.
- The Adobe devtools CLI is not a dependency and no script depends on it.
