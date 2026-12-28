#!/usr/bin/env bash
# Builds the from-source Flatpak of Font Fu (E36.7, ADR 0034) as Flathub would, lints it
# with Flathub's linter, and starts it far enough to prove that it runs.
#
#   scripts/release/flatpak-source.sh [--checkout]
#
# --checkout builds the commit of this checkout instead of the release tag the manifest
# names (CI on a pull request). Needs the `flatpak`, `flatpak-builder` and `appstream` packages. The
# sources are downloaded first (`--download-only`); the build then runs with
# `--disable-download` and `--sandbox`, so no build step can reach the network or ask
# for it. Then: `appstreamcli validate` and flatpak-builder-lint on the metainfo, the
# manifest and the built repository (the exceptions are in
# packaging/flatpak/flathub/linter-exceptions.json, each with its reason), the app
# installed from the repository, `fm version` answering inside the sandbox, and every
# library the app links found in the runtime (the proof of scripts/release/flatpak.sh).
# Nothing is published: the build stays in a temporary folder.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
dir="$root/packaging/flatpak/flathub"
manifest="$dir/app.fontfu.desktop.yml"
metainfo="$root/apps/desktop/src-tauri/linux/app.fontfu.desktop.metainfo.xml"
exceptions="$dir/linter-exceptions.json"
id=app.fontfu.desktop
flathub=https://dl.flathub.org/repo/flathub.flatpakrepo

node "$root/scripts/release/flatpak-sources.mjs" check

work=$(mktemp -d)
build_manifest="$manifest"
if [ "${1:-}" = "--checkout" ]; then
  # The same manifest with the app's git source replaced by the commit of this checkout.
  # Both stay in the manifest's folder: sources/ resolves from there, and flatpak-builder
  # --sandbox refuses a source folder outside it. Changes that are not committed are not
  # in the build.
  build_manifest="$dir/.checkout.app.fontfu.desktop.yml"
  checkout_src="$dir/.checkout-src"
  trap 'rm -rf "$build_manifest" "$checkout_src"' EXIT
  rm -rf "$checkout_src"
  mkdir "$checkout_src"
  git -C "$root" archive HEAD | tar -x -C "$checkout_src"
  node "$root/scripts/release/flatpak-sources.mjs" checkout-manifest "$build_manifest"
fi

version=$(sed -n "s/^runtime-version: *'\(.*\)'/\1/p" "$manifest")
flatpak remote-add --user --if-not-exists flathub "$flathub"
flatpak install --user -y --noninteractive flathub \
  "org.gnome.Platform//$version" "org.gnome.Sdk//$version" org.flatpak.Builder
lint() {
  flatpak run --command=flatpak-builder-lint --filesystem="$root" --filesystem="$work" org.flatpak.Builder \
    --exceptions --user-exceptions "$exceptions" "$@"
}

# The metainfo as the Flatpak ships it: the manifest adds the launchable, which names the
# desktop file under the app id (the .deb and the AppImage name theirs otherwise).
shipped="$work/$id.metainfo.xml"
sed "s|</component>|  <launchable type=\"desktop-id\">$id.desktop</launchable>\n</component>|" \
  "$metainfo" > "$shipped"
appstreamcli validate --no-net --explain "$metainfo"
# Flathub's validation of the shipped metainfo, with the linter's own appstreamcli and
# without the network, as Flathub's build pipeline checks it (the repo check below
# does the same). `flatpak-builder-lint appstream` would also fetch every URL, and
# https://fontfu.app does not resolve yet: the submission (E36.4) needs the site up.
flatpak run --command=appstreamcli --filesystem="$work" org.flatpak.Builder \
  validate --no-net --explain "$shipped"
lint manifest "$manifest"

common=(--user --force-clean --install-deps-from=flathub --state-dir="$work/state")
flatpak-builder "${common[@]}" --download-only "$work/build" "$build_manifest"
flatpak-builder "${common[@]}" --disable-download --sandbox --repo="$work/repo" \
  "$work/build" "$build_manifest"
lint repo "$work/repo"

flatpak build-bundle "$work/repo" "$work/app.flatpak" "$id" --runtime-repo="$flathub"
flatpak install --user -y --noninteractive --reinstall --bundle "$work/app.flatpak"
flatpak run --command=fm "$id" version
missing=$(flatpak run --command=sh "$id" -c 'ldd /app/bin/fm-app' | grep 'not found' || true)
if [ -n "$missing" ]; then
  echo "flatpak-source: the runtime lacks libraries the app links:" >&2
  echo "$missing" >&2
  exit 1
fi
echo "flatpak-source: built from source with no network, linted, and runs"
