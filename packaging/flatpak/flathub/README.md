# The from-source Flatpak (Flathub)

`app.fontfu.desktop.yml` builds Font Fu from the source of a release tag inside
`flatpak-builder` with no network in the build, as Flathub does (E36.7, ADR 0034). This
folder is laid out as Flathub's repository of the app: the Flathub submission (E36.4)
sends it as it is. Nothing here is sent to Flathub by a build or a workflow.

- `sources/` — the generated source lists: crates, npm packages, Rust, pnpm, cargo-about.
  `node scripts/release/flatpak-sources.mjs write` writes them (Linux, macOS or WSL);
  `pnpm test:scripts` fails when they are older than `Cargo.lock` or `pnpm-lock.yaml`.
- `scripts/release/flatpak-source.sh --checkout` builds this checkout, lints it and starts
  `fm` inside the sandbox; the `flathub` workflow runs it.

## The metainfo

`apps/desktop/src-tauri/linux/app.fontfu.desktop.metainfo.xml` is shared with the .deb,
the .rpm and the AppImage. Flathub's linter needs a `<release>` for the version: each
release adds its entry with its date (a script test checks the version). The launchable
names the desktop file under the app id, which only the Flatpak has, so the manifests
add it; `flatpak-source.sh` lints the metainfo as the Flatpak ships it, without the
network as Flathub's build does. Before the submission (E36.4) the site
https://fontfu.app must answer: the homepage URL of the metainfo does not resolve yet,
and a check with the network (`flatpak-builder-lint appstream`) warns about it.

## Linter exceptions

`flatpak-builder-lint` runs with `linter-exceptions.json`. Each exception and its reason:

- `appid-ends-with-lowercase-desktop` — the app id `app.fontfu.desktop` is fixed by
  ADR 0033: settings, the activation records and the single-instance name are under it.
  Flathub must grant this exception at submission (E36.4), or the id changes there.
- `appid-url-not-reachable` — the linter checks that https://fontfu.app, the domain of
  the app id, answers. The domain does not resolve yet. Remove this exception once the
  site is online; the submission (E36.4) needs the site, and Flathub verifies the domain.
- `appstream-missing-screenshots`, `metainfo-missing-screenshots` — the metainfo names no
  screenshots yet: they need a stable public address, which the Flathub submission
  (E36.4) adds with the screenshots of the website.
- `appstream-screenshots-not-mirrored-in-ostree` — with no screenshots in the metainfo,
  the built repository has no mirror of them, which is what this check looks for. Remove
  this exception with the two above.
