#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN_SRC="$ROOT_DIR/bin/reels-studio.mjs"
BIN_DIR="${HOME}/.local/bin"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js >= 20 is required." >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Error: Node.js >= 20 is required (found v$(node -v))." >&2
  exit 1
fi

chmod +x "$BIN_SRC"
mkdir -p "$BIN_DIR"
ln -sf "$BIN_SRC" "$BIN_DIR/reels-studio"
ln -sf "$BIN_SRC" "$BIN_DIR/reels"

echo "Installed CLI symlinks: $BIN_DIR/reels-studio and $BIN_DIR/reels"
"$BIN_DIR/reels" agent bind --target all
"$BIN_DIR/reels" skills install --target all
"$BIN_DIR/reels" doctor --json

case ":${PATH}:" in
  *":${BIN_DIR}:"*) ;;
  *)
    echo ""
    echo "Note: Add $BIN_DIR to your PATH (e.g. export PATH=\"\$HOME/.local/bin:\$PATH\")."
    ;;
esac
