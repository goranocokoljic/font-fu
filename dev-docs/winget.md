# Submitting a release to winget

Font Fu is in the Windows Package Manager as `GoranOcokoljic.FontFu`
(`winget install GoranOcokoljic.FontFu`). Its manifests live in
[`microsoft/winget-pkgs`](https://github.com/microsoft/winget-pkgs), not here.

**Nothing submits a release automatically.** No workflow of this repository opens a
pull request on `microsoft/winget-pkgs`. A maintainer does it by hand, once per
release, with the steps below.

## What the script writes

`scripts/release/winget.mjs` writes the three manifests of one release:

| File | What it holds |
|------|---------------|
| `GoranOcokoljic.FontFu.yaml` | the version manifest |
| `GoranOcokoljic.FontFu.installer.yaml` | the two installers, their URL and SHA256 |
| `GoranOcokoljic.FontFu.locale.en-US.yaml` | name, publisher, descriptions, licence |

- The installers are the versioned files of the release:
  `font-fu_<version>_windows_x64.exe` (NSIS, installs for the current user) and
  `font-fu_<version>_windows_x64.msi` (WiX, installs for the machine).
  Never the fixed home-page names: their file changes with the next release.
- The SHA256 of each installer comes from the release's `SHA256SUMS`.
- The name, publisher and descriptions come from
  `apps/desktop/src-tauri/tauri.conf.json`.
- It writes them into the folder layout of `winget-pkgs`:
  `manifests/g/GoranOcokoljic/FontFu/<version>/`.

CI checks the script on every full run: the Windows job writes the manifests of a
sample `SHA256SUMS` (`scripts/release/testdata/SHA256SUMS`) and runs
`winget validate` on them.

## Steps, for each release

Do this after the release workflow has published the release (it is public, not a
draft) and the Windows installers are signed.

1. Write the manifests. The script downloads the release's `SHA256SUMS`:

   ```
   node scripts/release/winget.mjs write --tag v1.2.3 --repo goranocokoljic/font-fu --out winget-out
   ```

   It prints the folder it wrote. It fails for a tag that is not `vX.Y.Z` and for a
   release whose `SHA256SUMS` does not list both Windows installers.

2. Validate them on Windows:

   ```
   winget validate --manifest winget-out/manifests/g/GoranOcokoljic/FontFu/1.2.3
   ```

3. Optional: install from the manifests in a Windows Sandbox or a test machine.
   This downloads the installer and checks its SHA256:

   ```
   winget settings --enable LocalManifestFiles
   winget install --manifest winget-out/manifests/g/GoranOcokoljic/FontFu/1.2.3
   ```

4. Submit. Fork `microsoft/winget-pkgs` once. For each release:

   ```
   gh repo sync <you>/winget-pkgs
   git clone https://github.com/<you>/winget-pkgs
   cd winget-pkgs
   git checkout -b GoranOcokoljic.FontFu-1.2.3
   cp -r ../winget-out/manifests/g/GoranOcokoljic/FontFu/1.2.3 manifests/g/GoranOcokoljic/FontFu/
   git add manifests/g/GoranOcokoljic/FontFu/1.2.3
   git commit -m "New version: GoranOcokoljic.FontFu version 1.2.3"
   git push -u origin HEAD
   gh pr create --repo microsoft/winget-pkgs --fill
   ```

   The pull request template of `winget-pkgs` asks for a check list; fill it in.
   Its bots validate the manifests, install the package in a sandbox and scan it.
   A moderator merges it. This takes from hours to some days.

5. The first submission is a new package: the moderators look at it more closely.
   Later versions only add a folder next to the earlier ones.

## When a bot reports a problem

- **Hash mismatch:** the installer on the release is not the file the manifests
  name. Do not edit the hash by hand. Write the manifests again from the release.
- **Installer type or scope:** change `INSTALLERS` in `scripts/release/winget.mjs`,
  run `node --test scripts/release/winget.test.mjs`, and open a PR here first.
- **Validation:** run step 2 again with the `winget` of the bot's version.
