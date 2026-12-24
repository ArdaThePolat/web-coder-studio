#!/bin/bash
# build-app.sh [--dev] [<install-dir>]: build "Web Coder Studio.app" and install it (~/Applications).
#
# --dev builds "Web Coder Studio Dev.app" to try changes next to the installed app. It has its own
# bundle id, settings and pages, an orange stripe on its icon, and it reads the interface straight
# from this checkout's web/ folder: edit a file there and press ⌥⌘R in the app, no rebuild needed.
# Only the Swift files need another build. Both apps share the downloaded model.
#
# Needs the Xcode command-line tools. The app is signed ad-hoc and meant for this Mac.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DEV=0; ARGS=()
for a in "$@"; do if [[ "$a" == "--dev" ]]; then DEV=1; else ARGS+=("$a"); fi; done
DEST="${ARGS[0]:-$HOME/Applications}"
if [[ $DEV == 1 ]]; then NAME="Web Coder Studio Dev"; ID="local.web-coder-studio.dev"; else NAME="Web Coder Studio"; ID="local.web-coder-studio"; fi
VERSION="$(git -C "$ROOT" describe --tags --abbrev=0 --match 'v[0-9]*' 2>/dev/null || echo v0.1.0)"; VERSION="${VERSION#v}"
xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
BUILD="$(mktemp -d)"; trap 'rm -rf "$BUILD"' EXIT
C="$BUILD/$NAME.app/Contents"; mkdir -p "$C/MacOS" "$C/Resources" "$BUILD/AppIcon.iconset"

swiftc -O -o "$C/MacOS/WebCoderStudio" "$ROOT"/app/*.swift -framework Cocoa -framework WebKit &
COMPILE=$!
swift "$ROOT/scripts/make-icon.swift" "$BUILD/icon.png" "$([[ $DEV == 1 ]] && echo dev || echo app)"
for s in 16 32 128 256 512; do
  sips -z $s $s "$BUILD/icon.png" --out "$BUILD/AppIcon.iconset/icon_${s}x${s}.png" >/dev/null
  sips -z $((s * 2)) $((s * 2)) "$BUILD/icon.png" --out "$BUILD/AppIcon.iconset/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$BUILD/AppIcon.iconset" -o "$C/Resources/AppIcon.icns"
wait $COMPILE

cp "$ROOT/app/server-flags.txt" "$ROOT/scripts/download-model.sh" "$C/Resources/"
cp -R "$ROOT/web" "$C/Resources/web"
cat > "$C/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleDisplayName</key><string>$NAME</string>
  <key>CFBundleIdentifier</key><string>$ID</string>
  <key>CFBundleExecutable</key><string>WebCoderStudio</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$(xml "$VERSION")</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
$([[ $DEV == 1 ]] && echo "  <key>StudioWeb</key><string>$(xml "$ROOT/web")</string>")
</dict></plist>
PLIST
codesign --force --sign - "$BUILD/$NAME.app" 2>/dev/null
mkdir -p "$DEST"; rm -rf "${DEST:?}/$NAME.app"; mv "$BUILD/$NAME.app" "$DEST/"
echo "Built: $DEST/$NAME.app"
