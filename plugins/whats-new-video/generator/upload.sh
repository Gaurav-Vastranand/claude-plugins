#!/usr/bin/env bash
# Tell Core about a What's New video (the Task tracker's personal token; the token is never printed).
#   upload.sh send <story-folder>        upload out/<ref>.mp4 and its poster: the entry waits, nobody sees it yet
#   upload.sh prs  <ref> <PR link>...    name the PR(s) it belongs to (a panel video goes live once they are on main)
#   upload.sh live <ref>                 show it to people now (never needed for an app video whose feature needs an app update)
#   upload.sh off  <ref>                 withdraw it
#   upload.sh list [screen key]          what is already made
set -euo pipefail
API="${VASTRA_TT_API:-https://api.vastranand.com/v1/tech-tasks}/whats-new"
T="${VASTRA_TT_TOKEN:-$(cat ~/.config/vastranand/tt_token 2>/dev/null || true)}"
[ -n "$T" ] || { echo "No Task tracker token (see the Tech tasks section of ~/.claude/CLAUDE.md: Token first)." >&2; exit 2; }
call() { curl -sS -m 300 -H "Authorization: Bearer $T" "$@"; echo; }
cmd="${1:-}"; shift || true
case "$cmd" in
  send)
    out="$(cd "$1" && pwd)/out"; entry="$out/entry.json"
    [ -f "$entry" ] || { echo "No out/entry.json: make the video first (run.sh)." >&2; exit 2; }
    args=()
    while IFS= read -r line; do args+=(--form-string "$line"); done < <(python3 - "$entry" <<'PY'
import json, sys
e = json.load(open(sys.argv[1], encoding="utf-8"))
for k in ("ref", "platform", "title", "summary", "duration_seconds"):
    print(f"{k}={str(e[k]).replace(chr(10), ' ')}")
for s in e["screens"]:
    print(f"screens={s}")
if e["platform"] == "app":
    print(f"needs_app_update={str(e.get('needs_app_update', True)).lower()}")
PY
)
    ref="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["ref"])' "$entry")"
    # What is said, so Vastranand Academy finds the video by it.
    [ ! -f "$out/$ref.srt" ] || args+=(-F "captions=@$out/$ref.srt;type=text/plain")
    call -X POST "$API" "${args[@]}" -F "video=@$out/$ref.mp4;type=video/mp4" -F "poster=@$out/$ref.jpg;type=image/jpeg" ;;
  prs)
    ref="$1"; shift
    body="$(python3 -c 'import json,sys;print(json.dumps({"pr_urls": sys.argv[1:]}))' "$@")"
    call -X POST "$API/$ref/prs" -H "Content-Type: application/json" --data "$body" ;;
  live|off)
    call -X POST "$API/$1/$cmd" ;;
  list)
    if [ -n "${1:-}" ]; then call -G "$API" --data-urlencode "screen=$1"; else call "$API"; fi ;;
  *)
    sed -n '2,7p' "$0" >&2; exit 2 ;;
esac
