# 0035 — Windows code signing: a phone code per release, inside the build, by thumbprint

Status: Accepted (2026-12-15, E64.3)

## Context

Windows warns about unsigned installers (SmartScreen, "Unknown publisher"). The project
owner has a Certum Open Source code signing certificate. It is a cloud certificate: the
private key stays in Certum's cloud (SimplySign), and a session is opened with a 6-digit
code from the SimplySign app on the owner's phone. SimplySign Desktop then shows the
certificate in the Windows certificate store, and `signtool` signs with it like with a
local certificate.

The epic (E64) decided that nothing that can sign alone is stored in GitHub. The
certificate's name contains 'ć', which a workflow file, a shell or a code page can
mangle.

The in-app updater (ADR 0012) installs a Windows update only when the installer matches
its `.sig`, a minisign signature that Tauri makes over the finished installer file.

The owner tried the way below on a GitHub Windows runner before this story
(issue #844, 15 Dec 2026, a scratch repository, run 49652584742): it signed two files
with one code, mounted the certificate 8 seconds after the code arrived, and signed a
file in about 1 second.

## Decision

**A phone code per release.** The release workflow's installer jobs run in the GitHub
environment `release`, which needs the owner's approval. The Windows job installs
SimplySign Desktop 9.4.5.95 (hash and Asseco signature checked), opens its login window
and waits up to 10 minutes for a code. The owner runs `scripts/release/give-code.ps1`;
it writes the code to the environment variable `SIMPLYSIGN_CODE_<run id>_<attempt>`, the
"mailbox". The job reads it, deletes it, types the login and the code into the login
window and waits until the certificate is in `Cert:\CurrentUser\My`. One code covers the
whole build.

The environment holds `SIMPLYSIGN_LOGIN` (secret: the e-mail address), `MAILBOX_TOKEN`
(secret: a fine-grained token with Environments read and write on this repository only)
and `CERTUM_THUMBPRINT` (variable). None of them can sign: there is no password, TOTP seed
or token of Certum. The job's own `GITHUB_TOKEN` cannot read environment variables
(HTTP 403 in the trial), so the mailbox needs its own token (the owner's decision of
15 Dec 2026).

**Signing inside the build.** `scripts/release/windows-sign.mjs config` writes a Tauri
config with `bundle.windows.signCommand` = `node <absolute path>/windows-sign.mjs sign %1`,
and `build.mjs installer --sign-config <file>` adds it to `tauri build`. Tauri calls it for
`fm-app.exe`, the `fm-mcp-stdio` sidecar, the NSIS plugins and uninstaller, the NSIS
installer and the `.msi`, and writes the updater artifact and its `.sig` after it signed
the installer. `fm.exe` is in no installer; the job signs it with the same command after
the build. The path is absolute because Tauri runs the command from its own folder and
from inside makensis for the uninstaller.

**Signing after the build is not possible with the updater.** Authenticode writes the
signature into the file. An installer signed after `tauri build` is not the file the
`.sig` was made over, so every user's updater would refuse it. Re-signing the `.sig`
after Authenticode would need the updater key a second time outside Tauri and a second
pass over every file. Signing inside the build keeps one order: Authenticode first, then
the updater signature over the result. `update-manifest.mjs manifest` checks every `.sig`
against the file that is uploaded, with the public key of `tauri.conf.json`, and stops
the release when one does not match.

**The certificate is picked by thumbprint.** `signtool sign /sha1 $CERTUM_THUMBPRINT
/fd SHA256 /tr http://time.certum.pl /td SHA256`, never `/n <name>`. The thumbprint is the
environment variable `CERTUM_THUMBPRINT`; no thumbprint and no name is in the
repository. A renewed certificate means a new value of that variable and nothing else.
A missing or malformed value fails the job before the build, naming the variable.

**The check.** `windows-sign.mjs verify` runs `signtool verify /pa /all` on every signed
file and reads each signature with `Get-AuthenticodeSignature`: valid, the thumbprint of
`CERTUM_THUMBPRINT`, with a timestamp. The files are `fm.exe`, the sidecar, the NSIS
installer, the `.msi`, and `fm-app.exe` and `fm-mcp-stdio.exe` as each installer carries
them: the `.msi` unpacked with `msiexec /a`, the NSIS installer with 7-Zip (on the
runner). Tauri signs a copy of `fm-app.exe` per installer and leaves
`target/release/fm-app.exe` unsigned (seen in a local signed build), so that file says
nothing. One file that fails fails the release. The signer's name goes into the release
notes.

**A wrong or late code fails that job only.** The matrix has `fail-fast: false`, so macOS
and Linux finish. The release and publish jobs need every installer job, so the draft
release of E64.2 stays a draft. "Re-run failed jobs" builds Windows again, alone.

**The login script is a copy.** `scripts/release/simplysign-ci.ps1` is
`scripts/SimplySign-Ci.ps1` of kkolodziejczak/gh-release-signing (MIT) at commit
6875951716b5b61c365b74ca14560e1bb5a7f203, with its licence notice. The copy changes only
the names (the environment `release` instead of `code-signing`; `SIMPLYSIGN_LOGIN` and
`CERTUM_THUMBPRINT`) and its cleanup, which deletes this run's mailboxes only. A copy is
read in review and cannot change under us; a checkout at the pinned commit would still
need the environment name patched at run time. The project's reusable workflow and its
`gh` extension are not used: the workflow signs after the build and names its author's
certificate.

## Alternatives not taken

- **The TOTP seed as a secret** (jay0lee/certum-cloud-code-sign, TIANLI0/codesign): it
  can sign without the owner. Against the epic's decision.
- **Le-Syl21/ssign** (signs over HTTPS without SimplySign Desktop or signtool): no native
  `.msi` signing yet, and the story names signtool. A possible fallback for `.exe` only.
- **Signing on the owner's PC after the build**: breaks the updater's `.sig` (above). It
  stays the fallback if SimplySign on the runner stops working, together with making the
  updater artifacts on that PC.
- **Separate environments per system** so that macOS and Linux do not wait for the
  approval: the secrets must reach only the Windows job, and an environment name that is
  empty for some matrix legs is not documented behaviour. One approval covers the run.

## Consequences

- Every release needs the owner at their PC with the phone, for about a minute, right
  after the approval. Nightly builds stay unsigned.
- The SimplySign session must last through the Windows build (about 30 minutes); it did
  not end during the trial, which was shorter. A session that ends mid-build fails the
  job (signtool fails), and a re-run with a new code repeats it.
- The login types into a window on the runner's desktop; it depends on the runner image
  and SimplySign Desktop 9.4.5.95. A new version of either is a change to test on a tag.
- An installer that changes after Tauri's `.sig` is caught by the release job, not by
  users.
