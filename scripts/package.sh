#!/usr/bin/env bash
# Builds dist/SightReadingTrainer-<version>.zip, ready to unzip into the
# MuseScore plugins folder.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
src="$root/src/SightReadingTrainer"
version="$(sed -n '/x-release-please-start-version/{n;s/.*version: *"\([0-9][0-9.]*\)".*/\1/p;}' "$src/SightReadingTrainer.qml")"
if [[ -z "$version" ]]; then
  echo "could not read version from SightReadingTrainer.qml" >&2
  exit 1
fi

dist="$root/dist"
rm -rf "$dist"
mkdir -p "$dist"
out="$dist/SightReadingTrainer-$version.zip"

(cd "$root/src" && zip -qr "$out" SightReadingTrainer -x '*.DS_Store')
cp "$root/LICENSE" "$dist/LICENSE"
(cd "$dist" && zip -q "$out" LICENSE && rm LICENSE)

echo "$out"
