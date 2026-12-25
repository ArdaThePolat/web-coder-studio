#!/bin/bash
# serve.sh [Q8_0|Q4_K_M]: the studio in a plain browser, without the Mac app (macOS or Linux).
# llama-server serves the interface and the model from one address. Ctrl-C stops both.
#   PORT=8788   MODEL=<path to another .gguf>
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
QUANT="${1:-Q8_0}"; PORT="${PORT:-8788}"
command -v llama-server >/dev/null || { echo "llama-server is missing. Install llama.cpp (macOS: brew install llama.cpp)." >&2; exit 1; }
MODEL="${MODEL:-$HOME/.cache/web-coder-studio/models/ccore-web-coder-$QUANT.gguf}"
[[ -f "$MODEL" ]] || "$ROOT/scripts/download-model.sh" "$QUANT"
FLAGS=(); while read -r line; do [[ -z "$line" || "$line" == \#* || "$line" == --no-ui ]] || FLAGS+=($line); done < "$ROOT/app/server-flags.txt"
echo "Open http://localhost:$PORT once the model has loaded"
# only pages from this same address may talk to the model
exec llama-server -m "$MODEL" --alias web-coder-studio --host 127.0.0.1 --port "$PORT" --path "$ROOT/web" --cors-origins localhost --no-slots "${FLAGS[@]}"
