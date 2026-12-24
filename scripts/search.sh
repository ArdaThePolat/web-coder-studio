#!/bin/bash
# search.sh [stop]: your own web search for the Web switch, free and without a key.
# Runs SearXNG (https://docs.searxng.org) in Docker, reachable from this computer only.
# Then enter http://localhost:8888 in the app: Settings, Web search address.   PORT=8888
set -euo pipefail
NAME=web-coder-studio-search; PORT="${PORT:-8888}"; DIR="$HOME/.cache/web-coder-studio/searxng"
command -v docker >/dev/null || { echo "This needs Docker (Docker Desktop, OrbStack or colima)." >&2; exit 1; }
docker rm -f "$NAME" >/dev/null 2>&1 || true
[[ "${1:-}" == stop ]] && { echo "stopped"; exit 0; }
mkdir -p "$DIR"
# the app reads JSON, which SearXNG has switched off by default
[[ -f "$DIR/settings.yml" ]] || cat > "$DIR/settings.yml" <<YML
use_default_settings: true
server:
  secret_key: "$(openssl rand -hex 24)"
  limiter: false
search:
  formats: [html, json]
YML
docker run -d --name "$NAME" -p "127.0.0.1:$PORT:8080" -v "$DIR:/etc/searxng" searxng/searxng:latest >/dev/null
for _ in $(seq 60); do curl -sf -o /dev/null "http://localhost:$PORT/healthz" && { echo "ready: http://localhost:$PORT"; exit 0; }; sleep 1; done
echo "SearXNG did not start. See: docker logs $NAME" >&2; exit 1
