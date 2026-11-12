#!/usr/bin/env bash
set -euo pipefail
APP_DIR="$(cd -- "$(dirname -- "$0")" && pwd)"
cd "$APP_DIR"
DATA_DIR="$HOME/Library/Application Support/Maxer"
mkdir -p "$DATA_DIR"
export MAXER_DATA_DIR="$DATA_DIR"
export MAXER_BROWSER_DRIVER=playwright
export PLAYWRIGHT_BROWSERS_PATH="$APP_DIR/runtime/browsers"
export HOST=127.0.0.1
export PORT=4173
export ORIGIN=http://127.0.0.1:4173
(
  sleep 2
  open "$ORIGIN" >/dev/null 2>&1 || true
) &
echo "Starting Maxer at $ORIGIN"
echo "Your data is stored in $DATA_DIR"
echo "Keep this window open while using Maxer. Close it to stop the app."
exec "$APP_DIR/runtime/node" "$APP_DIR/scripts/desktop.mjs"
