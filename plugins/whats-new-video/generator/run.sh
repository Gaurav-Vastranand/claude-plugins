#!/usr/bin/env bash
# Make one What's New video:  run.sh <story-folder> [--dry] [--listen]
# The first run sets up the tools once (a Python environment, the Hindi voice, a browser):
# about 3 GB under ~/.cache/vastranand/whats-new-video. Every preference comes from
# whats-new-video-generator.json next to this file.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOME_DIR="${WHATS_NEW_VIDEO_HOME:-$HOME/.cache/vastranand/whats-new-video}"
VENV="$HOME_DIR/venv"
STAMP="$HOME_DIR/ready-$(sha256sum "$HERE/requirements.txt" | cut -c1-12)"
if [ ! -x "$VENV/bin/python" ] || [ ! -f "$STAMP" ]; then
  echo "Setting up the video tools (once; this downloads about 3 GB)..." >&2
  mkdir -p "$HOME_DIR"
  if command -v uv >/dev/null 2>&1; then
    [ -x "$VENV/bin/python" ] || uv venv --python 3.12 "$VENV" >&2
    uv pip install --python "$VENV/bin/python" --extra-index-url https://download.pytorch.org/whl/cpu -r "$HERE/requirements.txt" >&2
  else
    [ -x "$VENV/bin/python" ] || python3 -m venv "$VENV"
    "$VENV/bin/python" -m pip install --quiet --extra-index-url https://download.pytorch.org/whl/cpu -r "$HERE/requirements.txt" >&2
  fi
  "$VENV/bin/python" -m playwright install chromium >&2
  touch "$STAMP"
fi
exec "$VENV/bin/python" -W ignore "$HERE/make.py" "$@"
