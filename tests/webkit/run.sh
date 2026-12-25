#!/bin/bash
# run.sh: pinch and slide in WebKit, with the app's own window code. macOS only; a window opens behind
# the others for about 15 seconds. Runs with both kinds of scroll bars, since they change the layout.
#   PAGE=<html file>   try another page than tests/fixture.html
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
{ sed '/^let app = NSApplication.shared/,$d' app/main.swift |
    sed -E "s|^let devWeb = .*|let devWeb: URL? = URL(fileURLWithPath: \"$PWD/web\")|; s|^    let support = .*|    let support = URL(fileURLWithPath: CommandLine.arguments[1])|"
  cat tests/webkit/main.swift; } > "$T/main.swift"
cp app/Engine.swift app/Export.swift app/Zoom.swift "$T/"
swiftc -o "$T/studio" "$T"/*.swift
mkdir -p "$T/support/projects"
PAGE="${PAGE:-tests/fixture.html}" node -e 'const fs=require("fs");fs.writeFileSync(process.argv[1],JSON.stringify({id:"test-page",title:"Test",created:1,updated:1,messages:[],versions:[{id:"v",html:fs.readFileSync(process.env.PAGE,"utf8"),label:"x",at:1}],current:0,data:{}}))' "$T/support/projects/test-page.json"
rc=0; pids=()
for bars in Always WhenScrolling; do "$T/studio" "$T/support" -AppleShowScrollBars $bars > "$T/$bars.txt" 2>&1 & pids+=($!); done
for p in "${pids[@]}"; do wait "$p" || rc=1; done
for bars in Always WhenScrolling; do echo "scroll bars: $bars"; grep -E "^(ok|FAIL)|passed|failed" "$T/$bars.txt" || { cat "$T/$bars.txt"; rc=1; }; done
exit $rc
