#!/usr/bin/env sh
set -eu
APP_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$APP_DIR"
DATA_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/maxer"
mkdir -p "$DATA_DIR"
export MAXER_DATA_DIR="$DATA_DIR"
export MAXER_BROWSER_DRIVER=playwright
export PLAYWRIGHT_BROWSERS_PATH="$APP_DIR/runtime/browsers"
export HOST=127.0.0.1
export PORT=4173
export ORIGIN=http://127.0.0.1:4173
(
  sleep 2
  if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$ORIGIN" >/dev/null 2>&1 || true
  elif command -v open >/dev/null 2>&1; then
    open "$ORIGIN" >/dev/null 2>&1 || true
  fi
) &
echo "Starting Maxer at $ORIGIN"
echo "Your data is stored in $DATA_DIR"
echo "Keep this terminal window open while you use Maxer. Press Ctrl+C to stop."
exec "$APP_DIR/runtime/node" "$APP_DIR/scripts/desktop.mjs"
