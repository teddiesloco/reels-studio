#!/usr/bin/env bash
# Reels Studio v4.0 (MIT) — 1-Click macOS Launcher
# Nhấp đúp file này để mở thẳng Reels Studio Workbench trên trình duyệt mặc định.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

echo "=========================================="
echo "  Reels Studio v4.0 (MIT · Local-First)   "
echo "=========================================="

if ! command -v node >/dev/null 2>&1; then
  echo "[LỖI] Máy chưa cài Node.js >= 20."
  echo "Khắc phục 1 bước: brew install node"
  read -r -p "Nhấn Enter để đóng..."
  exit 1
fi

NODE_MAJOR="$(node -p "parseInt(process.versions.node.split('.')[0], 10)")"
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  echo "[LỖI] Cần Node.js >= 20 (hiện tại: $(node -v))."
  echo "Khắc phục 1 bước: brew install node"
  read -r -p "Nhấn Enter để đóng..."
  exit 1
fi

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "[CẢNH BÁO] Chưa tìm thấy FFmpeg trên PATH. Bạn vẫn mở được giao diện, nhưng cần cài FFmpeg để render:"
  echo "  brew install ffmpeg"
fi

PROJECT_DIR="${1:-}"
if [ -z "$PROJECT_DIR" ]; then
  if [ -d "$SCRIPT_DIR/work" ]; then
    PROJECT_DIR="$SCRIPT_DIR/work"
  elif [ -d "$SCRIPT_DIR/demo-out/v21-auto-edit" ]; then
    PROJECT_DIR="$SCRIPT_DIR/demo-out/v21-auto-edit"
  else
    PROJECT_DIR="$SCRIPT_DIR/work"
    mkdir -p "$PROJECT_DIR"
  fi
else
  mkdir -p "$PROJECT_DIR"
fi

PORT="${REELS_STUDIO_PORT:-7717}"
TOKEN="${REELS_STUDIO_TOKEN:-$(node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))")}"
export REELS_STUDIO_TOKEN="$TOKEN"

STUDIO_URL="http://127.0.0.1:${PORT}/?token=${TOKEN}"
echo "Thư mục dự án: $PROJECT_DIR"
echo "Đang khởi động Reels Studio tại: http://127.0.0.1:${PORT}"

(
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    if curl -s -o /dev/null "http://127.0.0.1:${PORT}/api/state" 2>/dev/null; then
      break
    fi
    sleep 0.3
  done
  open "$STUDIO_URL" >/dev/null 2>&1 || true
) &

exec node "$SCRIPT_DIR/bin/reels-studio.mjs" studio --project "$PROJECT_DIR" --port "$PORT"
