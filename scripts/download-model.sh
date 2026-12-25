#!/bin/bash
# download-model.sh [Q8_0|Q4_K_M] [<dir>]: fetch CCORE Web Coder 4B from Hugging Face.
#
# Splits the file into 64 MB pieces and fetches 16 at a time, because one connection can be many
# times slower than several. Stop it whenever you like: a second run carries on with the pieces that
# are missing. The finished file is checked against the SHA-256 Hugging Face publishes for it.
# Prints "<bytes done> <bytes total>" lines while it runs; the app reads them for its progress bar.
#
#   URL=<file url>     download another GGUF instead (it keeps its own file name)
set -uo pipefail
QUANT="${1:-Q8_0}"
DIR="${2:-$HOME/.cache/web-coder-studio/models}"
URL="${URL:-https://huggingface.co/ccore/CCORE-Web-Coder-4B/resolve/main/ccore-web-coder-$QUANT.gguf}"
CHUNK_MB=64; JOBS="${JOBS:-16}"
OUT="$DIR/$(basename "$URL")"; PARTS="$OUT.parts"
die() { echo "error: $*" >&2; exit 1; }

[[ -f "$OUT" ]] && { echo "ready $OUT"; exit 0; }
mkdir -p "$PARTS" || die "cannot write to $DIR"

# one download at a time: the app and a terminal would write over each other's pieces
if other="$(cat "$PARTS/pid" 2>/dev/null)" && kill -0 "$other" 2>/dev/null; then die "this model is already being downloaded (process $other)"; fi
echo $$ > "$PARTS/pid"

# size and checksum, from the headers Hugging Face sends before it redirects to its file store
head="$(curl -sfI --max-time 30 "$URL" | tr -d '\r')" || die "cannot reach Hugging Face. Check the connection and try again."
SIZE="$(awk 'tolower($1)=="x-linked-size:"{print $2}' <<<"$head")"
SHA="$(awk 'tolower($1)=="x-linked-etag:"{gsub(/"/,"",$2); print $2}' <<<"$head")"
[[ "$SIZE" =~ ^[0-9]+$ && ${#SHA} == 64 ]] || die "Hugging Face did not describe the file: $URL"

# pieces of an older upload do not mix with this one
[[ "$(cat "$PARTS/sha" 2>/dev/null)" == "$SHA" ]] || { rm -rf "$PARTS"; mkdir -p "$PARTS"; echo "$SHA" > "$PARTS/sha"; echo $$ > "$PARTS/pid"; }
CHUNK=$((CHUNK_MB * 1048576)); N=$(((SIZE + CHUNK - 1) / CHUNK))

free="$(df -k "$DIR" | awk 'NR==2{print $4 * 1024}')"
have=$(($(find "$PARTS" -name '*.ok' | wc -l) * CHUNK))
((free > SIZE - have + 1073741824)) || die "not enough disk space: $(((SIZE - have) / 1000000000 + 1)) GB plus 1 GB to spare is needed"

bytes() { stat -c %s "$1" 2>/dev/null || stat -f %z "$1" 2>/dev/null || echo 0; }     # Linux, then macOS
fetch() {   # one piece: download it, put it in its place in the file, note that it is done
  local i="$1" from to want had now idle=0
  [[ -f "$PARTS/$i.ok" ]] && return 0
  from=$((i * CHUNK)); to=$((from + CHUNK - 1)); ((to >= SIZE)) && to=$((SIZE - 1)); want=$((to - from + 1))
  [[ -f "$PARTS/$i" ]] || : > "$PARTS/$i"
  now=$(bytes "$PARTS/$i"); ((now > want)) && { : > "$PARTS/$i"; now=0; }
  # a connection that crawls or drops is opened again and carries on inside the piece; only eight
  # tries in a row that bring nothing at all end it
  while ((now < want)); do
    had=$now
    curl -sfL --connect-timeout 15 --speed-limit 50000 --speed-time 15 -r "$((from + now))-$to" "$URL" >> "$PARTS/$i"
    now=$(bytes "$PARTS/$i")
    if ((now > had)); then idle=0; else ((++idle >= 8)) && return 1; sleep $idle; fi
  done
  ((now == want)) || { rm -f "$PARTS/$i"; return 1; }
  dd if="$PARTS/$i" of="$PARTS/file" bs=1048576 seek=$((i * CHUNK_MB)) conv=notrunc 2>/dev/null || return 1
  : > "$PARTS/$i.ok"; rm -f "$PARTS/$i"
}
export -f fetch bytes; export PARTS CHUNK CHUNK_MB SIZE URL

progress() {
  while :; do
    ok=$(find "$PARTS" -name '*.ok' | wc -l)
    part=$(find "$PARTS" -name '[0-9]*' ! -name '*.ok' -size +0 -exec ls -l {} + 2>/dev/null | awk '{s+=$5} END{print s+0}')
    n=$((ok * CHUNK + part)); [[ -f "$PARTS/$((N - 1)).ok" ]] && n=$((n - N * CHUNK + SIZE))      # the last piece is shorter
    echo "$n $SIZE"; sleep 1
  done
}
progress & PROG=$!
# everything below this script, parents first: a stopped piece must not be started again by its loop
below() { local c; for c in $(pgrep -P "$1"); do echo "$c"; below "$c"; done; }
trap 'kill $(below $$) 2>/dev/null; exit 130' INT TERM
seq 0 $((N - 1)) | xargs -P "$JOBS" -I{} bash -c 'fetch {}' & wait $!; rc=$?
kill $PROG 2>/dev/null; wait $PROG 2>/dev/null
((rc == 0)) || die "some pieces did not arrive. Run it again: it carries on where it stopped."

echo "checking"
got="$( (command -v shasum >/dev/null && shasum -a 256 "$PARTS/file" || sha256sum "$PARTS/file") | cut -d' ' -f1)"
[[ "$got" == "$SHA" ]] || { rm -rf "$PARTS"; die "the file did not match its checksum and was removed. Run it again."; }
mv "$PARTS/file" "$OUT" && rm -rf "$PARTS" && echo "ready $OUT"
