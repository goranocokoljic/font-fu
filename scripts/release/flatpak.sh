#!/usr/bin/env bash
# Builds the Flatpak of Font Fu (E18.1, ADR 0034) as one file.
#
#   scripts/release/flatpak.sh <out.flatpak>
#
# Before it: `node scripts/release/build.mjs deb` (the .deb under target/release/bundle/deb
# and target/release/fm) and the `flatpak`, `flatpak-builder` and `elfutils` packages. It installs the
# runtime the manifest names from Flathub for this user, builds
# packaging/flatpak/app.fontfu.desktop.yml with flatpak-builder, writes the bundle, then
# installs it and checks inside the sandbox that `fm version` answers and that the app
# finds every library it links.
set -euo pipefail

out=${1:?usage: flatpak.sh <out.flatpak>}
root=$(cd "$(dirname "$0")/../.." && pwd)
dir="$root/packaging/flatpak"
manifest="$dir/app.fontfu.desktop.yml"
id=app.fontfu.desktop
flathub=https://dl.flathub.org/repo/flathub.flatpakrepo

shopt -s nullglob
debs=("$root"/target/release/bundle/deb/*.deb)
if [ "${#debs[@]}" -ne 1 ]; then
  echo "flatpak: expected one .deb in target/release/bundle/deb, found ${#debs[@]}" >&2
  exit 1
fi
cp "${debs[0]}" "$dir/font-fu.deb"
cp "$root/target/release/fm" "$dir/fm"

version=$(sed -n "s/^runtime-version: *'\(.*\)'/\1/p" "$manifest")
[ -n "$version" ] || { echo "flatpak: no runtime-version in $manifest" >&2; exit 1; }

flatpak remote-add --user --if-not-exists flathub "$flathub"
flatpak install --user -y --noninteractive flathub \
  "org.gnome.Platform//$version" "org.gnome.Sdk//$version"

work=$(mktemp -d)
flatpak-builder --force-clean --user --disable-cache --state-dir="$work/state" \
  --repo="$work/repo" "$work/build" "$manifest"
mkdir -p "$(dirname "$out")"
flatpak build-bundle "$work/repo" "$out" "$id" --runtime-repo="$flathub"

flatpak install --user -y --noninteractive --bundle "$out"
flatpak run --command=fm "$id" version
missing=$(flatpak run --command=sh "$id" -c 'ldd /app/bin/fm-app' | grep 'not found' || true)
if [ -n "$missing" ]; then
  echo "flatpak: the runtime lacks libraries the app links:" >&2
  echo "$missing" >&2
  exit 1
fi
ls -l "$out"
