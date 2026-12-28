# Building Font Fu from source

This page tells you how to build the release installers yourself from a release tag, and
how to check that a download from the releases page is the one we built.

The commands on this page come from one script, `scripts/release/build.mjs`. The blocks
between `build.mjs` markers are generated from it; do not edit them by hand. After a
change to the script, run `node scripts/release/build.mjs write-doc`. The `reproducible`
workflow (`.github/workflows/reproducible.yml`) runs the same script on Windows, macOS and
Linux from a clean checkout, and fails when this page and the script disagree.

## Pinned toolchain

<!-- build.mjs:toolchain -->
- Rust 1.99.0 with rustfmt and clippy — `rust-toolchain.toml`; rustup installs it on the first `cargo` call
- Node.js >=22 — `engines.node` in `package.json` (CI uses Node 22)
- pnpm 12.11.2 — `packageManager` in `package.json`; `corepack enable` picks it up
- Tauri CLI 2.12.3 — `@tauri-apps/cli` in `apps/desktop/package.json`, installed by `pnpm install`
- cargo-about — `cargo install --locked cargo-about --features cli`; the installer build lists the libraries shipped in the app and their licences with it (`scripts/licenses/licenses.mjs`)
<!-- /build.mjs:toolchain -->

Rust dependencies are pinned by `Cargo.lock` (every cargo call uses `--locked`). Node
dependencies are pinned by `pnpm-lock.yaml` (`pnpm install --frozen-lockfile`). A build
fails instead of resolving a different version.

## System packages

<!-- build.mjs:packages -->
**windows**

- Visual Studio 2022 Build Tools with the "Desktop development with C++" workload (MSVC, Windows SDK)
- WebView2 Runtime (preinstalled on Windows 10 21H2+ and Windows 11)
- The .msi bundler downloads WiX 3 and the .exe bundler downloads NSIS on first use

**macos**

- Xcode Command Line Tools (`xcode-select --install`)

**linux**

- Debian 12 / Ubuntu 22.04 or newer (WebKitGTK 4.1)

```sh
sudo apt-get install -y --no-install-recommends build-essential pkg-config file patchelf libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libfontconfig1-dev fontconfig libssl-dev
```
<!-- /build.mjs:packages -->

`node scripts/release/build.mjs packages --os linux` prints the Linux list. CI installs
exactly that list.

## The stdio shim sidecar

The desktop bundle ships `fm-mcp-stdio`, the MCP stdio shim, as a Tauri sidecar
(`externalBin` in `apps/desktop/src-tauri/tauri.conf.json`). Tauri's build script fails
every build of the app crate (`cargo build`, `cargo clippy`, the tests) when the file is
missing, so `scripts/release/sidecar.mjs` builds it and copies it to
`apps/desktop/src-tauri/binaries/fm-mcp-stdio-<target-triple>` (`.exe` on Windows). Git
ignores that folder.

The script runs on its own wherever a build needs it:

- `pnpm lint` and the CI job (`ci.yml`, before Lint, on Windows, macOS and Linux);
- Tauri's `beforeDevCommand` and `beforeBuildCommand` (`pnpm tauri dev`, `pnpm tauri build`),
  in the profile and for the target triple Tauri builds;
- the release build below (`--release --locked`).

After a fresh checkout, `node scripts/release/sidecar.mjs` once is enough for a plain
`cargo build` or `cargo nextest run --workspace`.

## Build the installers from a tag

Check out the tag, then run the script for your OS:

```sh
git clone https://github.com/goranocokoljic/font-fu.git
cd font-manager
git checkout v1.0.0            # the release tag
node scripts/release/build.mjs installer --os linux   # or windows, macos
```

The installers are in `target/release/bundle/` and `fm-cli` is in `target/release/`. The
script runs these commands. `$PWD` is the checkout, `$CARGO_HOME` is your cargo home
(`~/.cargo` by default), and the epoch is the commit time of the tag:

<!-- build.mjs:commands -->
**windows** (.msi, .exe): `node scripts/release/build.mjs installer --os windows` runs

```sh
pnpm install --frozen-lockfile
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" cargo build --release --locked -p fm-cli
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" node scripts/release/sidecar.mjs --release --locked
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" pnpm --filter @fm/desktop exec tauri build --ci --bundles msi,nsis -- --locked
```

**macos** (.dmg): `node scripts/release/build.mjs installer --os macos` runs

```sh
pnpm install --frozen-lockfile
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" cargo build --release --locked -p fm-cli
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" node scripts/release/sidecar.mjs --release --locked
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" pnpm --filter @fm/desktop exec tauri build --ci --bundles dmg -- --locked
```

**linux** (.AppImage): `node scripts/release/build.mjs installer --os linux` runs

```sh
pnpm install --frozen-lockfile
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" cargo build --release --locked -p fm-cli
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" node scripts/release/sidecar.mjs --release --locked
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" APPIMAGE_EXTRACT_AND_RUN=1 NO_STRIP=true pnpm --filter @fm/desktop exec tauri build --ci --bundles appimage -- --locked
```

**fm-cli alone**: `node scripts/release/build.mjs cli` runs

```sh
SOURCE_DATE_EPOCH="$(git log -1 --format=%ct)" FM_COMMIT="$(git rev-parse --short=7 HEAD)" CARGO_INCREMENTAL=0 RUSTFLAGS="--remap-path-prefix=$PWD=/build --remap-path-prefix=$CARGO_HOME=/cargo" cargo build --release --locked -p fm-cli
```
<!-- /build.mjs:commands -->

The script passes `RUSTFLAGS` as `CARGO_ENCODED_RUSTFLAGS`, so a checkout path with
spaces works.

The release workflow (`.github/workflows/release.yml`) runs the same script with
`--updater`. That also writes the updater artifacts and signs them with the updater key
(the secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`; the
public half is in `tauri.conf.json`). Your own build does not need the key. A copy you
build yourself still checks for updates; a package manager that builds Font Fu sets
`FM_PACKAGED_BY=<its name>` at build time to turn that off (ADR 0012).

## Signed releases

A release from a tag is signed on Windows with the project owner's Certum code signing
certificate (E64.3, ADR 0035). Nightly builds and your own builds are not signed.

**What is signed.** Inside the Windows release build, Tauri signs every program and
installer through `bundle.windows.signCommand`, which calls
`scripts/release/windows-sign.mjs sign`: `fm-app.exe`, the `fm-mcp-stdio` sidecar, the
NSIS plugins and uninstaller, the NSIS installer (`-setup.exe`) and the `.msi`. The job
then signs `fm.exe` the same way. Every signature is SHA-256 with a timestamp from
`http://time.certum.pl`, so it stays valid after the certificate expires. The updater
artifact and its `.sig` are made after the signing, from the signed installer; the release
job checks each `.sig` against the file it uploads and stops when one does not match.

**By whom, and how.** The certificate lives in Certum's cloud (SimplySign), not in GitHub.
Nothing stored in GitHub can sign alone. Each release goes like this:

1. The owner pushes the tag and approves the `release` environment of the run.
2. The Windows job installs SimplySign Desktop, opens its login window and waits.
3. On their PC, the owner runs `pwsh scripts/release/give-code.ps1`. It beeps when the job
   waits, asks for the 6-digit code of the SimplySign app on the owner's phone, and puts
   it into a variable of the `release` environment that only this job attempt reads.
4. The job logs in with that code. One code covers the whole build.
5. `signtool verify /pa /all` checks every signed file, with the certificate's thumbprint
   and the timestamp: the installers, `fm.exe`, the sidecar, and the programs inside each
   installer (unpacked). One unsigned file fails the release. The release notes name the
   signer.

A wrong or late code (10 minutes) fails the Windows job only. macOS and Linux finish, and
the release stays a draft. Choose **Re-run failed jobs** in the run (or
`gh run rerun <run id> --failed`), approve, and run `give-code.ps1` again.

The `release` environment (Settings → Environments → release) holds:

| Name | Kind | What it is |
|------|------|------------|
| `CERTUM_THUMBPRINT` | variable | The SHA-1 thumbprint of the certificate: 40 hex digits, no spaces. The certificate is picked by it (`signtool /sha1`), never by its name. |
| `SIMPLYSIGN_LOGIN` | secret | The e-mail address the SimplySign app logs in with. It cannot sign without a code. |
| `MAILBOX_TOKEN` | secret | A fine-grained token with "Environments: read and write" on this repository only. It carries the code to the job. It cannot sign. |

When one is missing, the job fails before the build with a line that names it.

**Check a file.** Right-click the installer or `Font Fu.exe`, choose **Properties**, then
the **Digital Signatures** tab. The signer is the name in the release notes, and the
details say "This digital signature is OK". In PowerShell:
`Get-AuthenticodeSignature <file> | Format-List Status, SignerCertificate, TimeStamperCertificate`.

**When the certificate is renewed**, it gets a new thumbprint. Change the variable
`CERTUM_THUMBPRINT` of the `release` environment to the new one (the certificate's
**Details** tab in SimplySign Desktop or `certmgr.msc`, field **Thumbprint**). Nothing in
the repository changes. Files signed before stay valid: their timestamp proves they were
signed while the old certificate was valid.

## Signing the macOS build

The release workflow signs and notarises the macOS build when five repository secrets
exist (Settings → Secrets and variables → Actions). It needs all of them:

| Secret | What it is | Where it comes from |
|--------|------------|---------------------|
| `APPLE_CERTIFICATE` | The Developer ID Application certificate with its private key, as a base64 `.p12` | An Apple Developer Program membership. Make the certificate in Xcode (Settings → Accounts → Manage Certificates → + → Developer ID Application) or at developer.apple.com → Certificates. Export it from Keychain Access as a `.p12` with its private key, then `base64 -i cert.p12 \| pbcopy`. |
| `APPLE_CERTIFICATE_PASSWORD` | The password of that `.p12` | You choose it when you export the `.p12`. |
| `APPLE_TEAM_ID` | The ten-character Team ID | developer.apple.com → Account → Membership details. It is also in brackets at the end of the certificate's name. |
| `APPLE_ID` | The Apple Account e-mail that sends the build to notarisation | The Apple Account that is a member of the team. |
| `APPLE_PASSWORD` | An app-specific password of that Apple Account, not its own password | account.apple.com → Sign-In and Security → App-Specific Passwords. |

With the secrets, the macOS job (`scripts/release/macos-sign.mjs`):

1. puts the certificate into a keychain that only this job uses;
2. builds as above; Tauri signs `Font Fu.app` with the hardened runtime, notarises it and
   staples the ticket, then makes the updater artifact (`.app.tar.gz` and its `.sig`)
   from that signed app;
3. signs the `.dmg`, notarises it and staples the ticket;
4. checks the app, the app inside the updater artifact and the `.dmg` with `codesign`,
   `spctl --assess` and `xcrun stapler validate`. The job fails when one check fails.

Without the secrets, the macOS build has an ad-hoc signature only
(`bundle.macOS.signingIdentity` is `-` in `tauri.conf.json`), and the release notes say
that it is not signed or notarised. The ad-hoc signature seals the app, so macOS on Apple
silicon does not report a downloaded copy as damaged; Gatekeeper still blocks the first
start, because no developer is named. When only some of the secrets exist, the job shows
a warning that names the missing ones and builds without a certificate. Nothing in the
release fails because of Apple.

Your own build has the ad-hoc signature too. To sign it with a certificate, set the same
variables and `APPLE_SIGNING_IDENTITY` (the certificate's name,
`security find-identity -v -p codesigning` prints it) before `build.mjs installer --os macos`. Tauri then signs and notarises the
app; `node scripts/release/macos-sign.mjs dmg` does the same for the `.dmg`.

## The Flatpak

The Flatpak (`app.fontfu.desktop`, ADR 0034) is made from the Linux build above. It needs
the `flatpak`, `flatpak-builder` and `elfutils` packages and, the first time, a download of the GNOME runtime from Flathub:

```sh
node scripts/release/build.mjs installer --os linux
node scripts/release/build.mjs deb
scripts/release/flatpak.sh font-fu.flatpak
```

`build.mjs deb` writes the `.deb` that the manifest
`packaging/flatpak/app.fontfu.desktop.yml` unpacks. The script builds the manifest with
flatpak-builder, writes the one file, installs it for your user and starts `fm version`
inside the sandbox. Start the app with `flatpak run app.fontfu.desktop`; remove it with
`flatpak uninstall app.fontfu.desktop`.

To install a `.flatpak` file from a release: `flatpak install --user <file>`. Flatpak
fetches the runtime from Flathub.

### The Flatpak from source (Flathub)

Flathub builds an app from its source inside flatpak-builder, with no network in the
build. `packaging/flatpak/flathub/app.fontfu.desktop.yml` does that (ADR 0034): every
crate, npm package, Rust and pnpm come from the source lists in
`packaging/flatpak/flathub/sources/`. Build it from this checkout, lint it with Flathub's
linter and start `fm` inside the sandbox (needs `flatpak`, `flatpak-builder` and
`appstream`):

```sh
scripts/release/flatpak-source.sh --checkout
```

After a change to `Cargo.lock`, `pnpm-lock.yaml`, `rust-toolchain.toml` or
`packageManager`, write the source lists again and commit them; `pnpm test:scripts` fails
until you do. It runs the Flatpak builder tools in a Python environment under your cache
folder and needs the network, git, and uv or Python 3.11+. Run it on Linux or macOS; on
Windows, run it in WSL (on Windows the tools write `\` into the paths of the lists):

```sh
node scripts/release/flatpak-sources.mjs write
```

For a release, `write --tag v<version>` also points the manifest at the tag and its commit.

## The browser demo

The website shows Font Fu in a browser: the app's web build on the mock API, with a
showcase library of 36 families (`apps/desktop/src/api/mockDemo.ts`). Every release
carries it as `fontfu-demo.zip`:

```sh
pnpm --filter @fm/desktop build:demo          # writes apps/desktop/dist-demo/
node scripts/demo/package.mjs                 # writes fontfu-demo.zip
pnpm --filter @fm/desktop test:e2e:demo       # the smoke run, in Chromium, WebKit and Firefox
```

The build copies each demo font from `fixtures/fonts/` unchanged to `fmfont/<id>`, with
each family's licence under `licenses/` and one `licenses.json`. It fails when a family's
licence is not OFL, Apache or UFL, or when the demo claims a letter or an axis that the
file does not have. The build uses relative paths, so it works from any sub-path, such
as `/demo/`. It sends no request to another host and keeps nothing in the browser.

What a browser cannot do says so in one line: online catalogs, updates, the Local API,
MCP, the Adobe plugins, start at login and dragging files out. There is no first-run
setup. Activation is simulated.

The address can open the demo on a view: `?mode=grid` (or `list`, `table`,
`waterfall`), `?letters=ROag` (Match by letters with those letters typed) and
`?pangram=sr-Cyrl` (that language's pangram). A link only sets what a visitor could set
and hides nothing. For example: `/demo/?mode=grid&letters=ROag`.

`package.mjs` fails when a file is over 20 MB or the zip is over 40 MB.

## The docs and the licences for the website

Every release also carries two files for the website, under names without a version:

- `fontfu-docs.zip`: every page of `docs/user/` as a plain HTML fragment (no styles, no
  page frame), the pictures under `img/`, and `docs.json` with the groups and, for each
  page, its title, address (`/docs/<page>/`), place in the reading order, description
  and headings. The in-app Help is a separate build and does not change.
- `fontfu-licenses.json`: the libraries of the Windows, macOS and Linux builds, each
  once, with name, version, licence, licence text and project page.

```sh
node scripts/docs/build-site.mjs --web docs-web       # the docs for the website
node scripts/licenses/licenses.mjs merge --out fontfu-licenses.json <licenses.json>...
```

Both docs builds stop on a link to a page they do not have.

## Size limits

`node scripts/release/build.mjs sizes --dir <folder>` fails when a file in the folder is
over 50 MB. An AppImage may be 150 MB, because it carries the web view (ADR 0034). The
nightly and the release workflow run it on every file they attach.

## Download addresses that do not change

Every release has three installers a second time, under a name without a version. The
names are in `scripts/release/fixed-names.mjs`. GitHub answers these addresses with the
file of the newest release, so a link to them never has to change:

- Windows (the .exe installer):
  `https://github.com/goranocokoljic/font-fu/releases/latest/download/FontFu-windows-x64.exe`
- macOS: `https://github.com/goranocokoljic/font-fu/releases/latest/download/FontFu-macos.dmg`
- Linux (AppImage):
  `https://github.com/goranocokoljic/font-fu/releases/latest/download/FontFu-linux-x86_64.AppImage`

Each copy is the same file as the installer with the version in its name, and
`SHA256SUMS` lists both. The updater does not use these names: it reads `latest.json`
(ADR 0012).

The release workflow makes the release as a draft. Its last job makes the release public
and latest, after every other job has finished. So these addresses never answer with a
release that is still missing a file. A nightly is a pre-release, is never latest and
has no files with these names.

## The site follows every release

The website is built in its own repository, `font-fu-site`, from the files of the latest
release. When the release workflow has made a release public, its last step sends the
signal `release` with the tag to that repository (`scripts/release/tell-site.mjs`). The
site's workflow then builds the site again and deploys it. A nightly tells nobody.

The token is the secret `SITE_DISPATCH_TOKEN` of this repository. Make it on GitHub
under Settings → Developer settings → Fine-grained tokens:

- Repository access: only `font-fu-site`.
- Permissions: Contents, read and write. GitHub asks for this permission to send the
  signal; there is no smaller one. Give the token no other permission.
- An expiry date. Make a new token before that date.

Telling the site never fails the release. When the signal cannot be sent (no token, an
expired token, no network), the publish job shows a warning, and its summary says that
the site was not told. Then run the site's workflow by hand. It builds from the latest
release, so the result is the same:

```sh
gh workflow run deploy.yml --repo goranocokoljic/font-fu-site --ref main
```

Or open `https://github.com/goranocokoljic/font-fu-site/actions/workflows/deploy.yml`
and click **Run workflow**.

## What is reproducible, and what is not

**`fm-cli` on Linux is bit-for-bit reproducible.** Two builds of the same commit give the
same SHA256, also from two different folders. The `reproducible / fm-cli-linux` CI job
proves it on every run. Two settings make this possible:

- `SOURCE_DATE_EPOCH` is the commit time, so no build step writes the current time.
- `--remap-path-prefix` replaces the checkout folder and the cargo home in panic messages
  and debug info, so the folder you build in does not change the binary.

To check a release yourself, run `node scripts/release/build.mjs cli` on Linux at the
release tag. The last line is the SHA256 of `target/release/fm`. Compare it with the
`fm` binary inside the release.

**These outputs are not bit-for-bit reproducible, and why:**

- **Signed installers** (.msi, .exe, .dmg, the signed .app inside). A signature contains
  the signing time from a timestamp server and our private certificate. Nobody else can
  make the same bytes. Remove the signature, or compare the unsigned files inside.
- **Bundler timestamps and IDs.** The .msi database stores its creation time and a random
  package code. NSIS writes the build time into the .exe. A .dmg is a disk image whose
  file system records creation and change times. An AppImage packs a squashfs image with
  file times, and `linuxdeploy` copies shared libraries from the build machine, so a
  different distribution gives different bytes.
- **Windows and macOS binaries.** The MSVC linker writes a time stamp into each PE file,
  and macOS binaries carry an ad-hoc or Developer ID signature. CI checks reproducibility
  on Linux only.

The app code inside an installer is built by the same `cargo build --locked` with the same
settings as `fm-cli`. You can compare the binaries inside, not the installer files.

## Verify a download

Every release has a `SHA256SUMS` file. It has one line per file: the SHA256 hash, two
spaces, the file name. Download it into the folder that holds the installer.

**Linux**

```sh
sha256sum -c --ignore-missing SHA256SUMS
```

The line for your file must say `OK`. When the release has `SHA256SUMS.asc`, check the
signature of the checksum file with the project's public key (published with the first
signed release):

```sh
gpg --verify SHA256SUMS.asc SHA256SUMS
```

AppImages have no OS-level signature. The checksum file and its signature are what you
check.

**macOS**

```sh
shasum -a 256 -c --ignore-missing SHA256SUMS
```

Then check the signature and the notarization. Open the .dmg, then:

```sh
codesign --verify --deep --strict --verbose=2 "/Volumes/Font Fu/Font Fu.app"
spctl --assess --type execute --verbose "/Volumes/Font Fu/Font Fu.app"
xcrun stapler validate "/Volumes/Font Fu/Font Fu.app"
```

`spctl` must say `accepted` and `source=Notarized Developer ID`.

**Windows (PowerShell)**

```powershell
$file = 'font-fu_1.0.0_windows_x64.msi'
$hash = (Get-FileHash $file -Algorithm SHA256).Hash.ToLower()
Select-String -Path SHA256SUMS -SimpleMatch "$hash  $file"
```

The command must print the line for your file. No output means the file is not the one
we built. Then check the Authenticode signature:

```powershell
Get-AuthenticodeSignature $file | Format-List Status, SignerCertificate
```

`Status` must be `Valid`, and the signer must be the project.

**Nightly builds** are not signed (see the nightly workflow). Their `SHA256SUMS` lets
you check the download, but there is no signature to check. Signing comes with
epic E64 and is for releases only (see "Signed releases").
