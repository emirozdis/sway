#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $(uname -s) == Darwin && $(uname -m) == arm64 ]] || {
  echo "Build on an Apple silicon Mac." >&2
  exit 1
}
version=$(node -p 'require("./package.json").version')
mkdir -p release
stage=$(mktemp -d "$PWD/release/stage.XXXXXX")
trap 'rm -rf "$stage"' EXIT
bundle="$stage/Sway.app/Contents"
resources="$bundle/Resources"
app="$resources/app"
electron=node_modules/electron/dist
ditto --noextattr --noqtn "$electron/Electron.app" "$stage/Sway.app"
rm "$resources/default_app.asar"
mv "$bundle/MacOS/Electron" "$bundle/MacOS/Sway"
plist="$bundle/Info.plist"
plutil -remove ElectronAsarIntegrity "$plist"
for key in CFBundleName CFBundleDisplayName CFBundleExecutable; do
  plutil -replace "$key" -string Sway "$plist"
done
plutil -replace CFBundleIdentifier -string com.emirozdis.sway "$plist"
plutil -replace LSApplicationCategoryType -string public.app-category.music "$plist"
plutil -replace CFBundleVersion -string "$version" "$plist"
plutil -replace CFBundleShortVersionString -string "$version" "$plist"

icons="$stage/Sway.iconset"
mkdir "$icons"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" docs/images/icon.png --out "$icons/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size*2))" "$((size*2))" docs/images/icon.png --out "$icons/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$resources/Sway.icns"
plutil -replace CFBundleIconFile -string Sway.icns "$plist"

mkdir -p "$app"/{src,native,dist,scripts}
cp package.json *.cjs *.mjs *.py "$app/"
cp src/*.mjs "$app/src/"
cp native/*.node native/*.dylib native/LICENSE.txt "$app/native/"
cp native/signalsmith-linear/LICENSE.txt "$app/native/linear-license.txt"
cp dist/index.html "$app/dist/"
cp scripts/{setup-analysis.sh,allin1.patch,All-In-One-LICENSE} "$app/scripts/"
cp "$electron"/LICENSE* "$resources/"
sed -n '/^This is free and unencumbered software/,$p' native/miniaudio.h > "$resources/miniaudio-license.txt"
# Only the main process needs external modules. Vite bundles the renderer.
node scripts/copy-modules.mjs "$app"
(
  cd "$app"
  node -e 'require("./native/engine.node"); require("./music-api.mjs")'
)
codesign --force --deep --sign - "$stage/Sway.app"
codesign --verify --deep --strict "$stage/Sway.app"
archive="$PWD/release/Sway-$version-mac-arm64.zip"
ditto -c -k --sequesterRsrc --keepParent "$stage/Sway.app" "$stage/Sway.zip"
unzip -tq "$stage/Sway.zip"
mv "$stage/Sway.zip" "$archive"
ditto "$stage/Sway.app" release/Sway.app
shasum -a 256 "$archive"
