#!/bin/bash

# Download Stitch screen asset with proper handling of Google Cloud Storage URLs
# Usage: ./download-stitch-asset.sh "https://storage.googleapis.com/..." "output-path.png"

set -e

if [ $# -ne 2 ]; then
  echo "Usage: $0 <download_url> <output_path>"
  echo "Example: $0 'https://storage.googleapis.com/stitch/screenshot.png' 'assets/screen.png'"
  exit 1
fi

DOWNLOAD_URL="$1"
OUTPUT_PATH="$2"

case "$DOWNLOAD_URL" in
  https://*) ;;
  *)
    echo "✗ Error: Download URL must use https://"
    exit 1
    ;;
esac

IS_STITCH_DOWNLOAD=0
CURL_EXTRA=(-L)
case "$DOWNLOAD_URL" in
  https://stitch.googleapis.com/v1/*:download | \
  https://stitch.googleapis.com/v1/*:download\?* | \
  https://staging-stitch.sandbox.googleapis.com/v1/*:download | \
  https://staging-stitch.sandbox.googleapis.com/v1/*:download\?*)
    IS_STITCH_DOWNLOAD=1
    if [ -z "${STITCH_API_KEY:-}" ]; then
      echo "✗ Error: Stitch DownloadFile URLs require authentication. Use the Stitch MCP download_file tool, or set STITCH_API_KEY."
      exit 1
    fi
    case "$STITCH_API_KEY" in
      *$'\n'*|*$'\r'*|*'"'*|*'\'*)
        echo "✗ Error: STITCH_API_KEY contains invalid control, quote, or backslash characters."
        exit 1
        ;;
    esac
    # Do not follow redirects and pass X-Goog-Api-Key via stdin (-K -) so the key never appears in process argv.
    CURL_EXTRA=(-K -)
    ;;
esac

# Create directory if it doesn't exist
OUTPUT_DIR=$(dirname "$OUTPUT_PATH")
mkdir -p "$OUTPUT_DIR"

echo "Downloading from: $DOWNLOAD_URL"
echo "Saving to: $OUTPUT_PATH"

TMP_OUTPUT=$(mktemp "${OUTPUT_DIR}/.stitch-dl.XXXXXX")
cleanup_tmp() {
  rm -f "$TMP_OUTPUT"
}
trap cleanup_tmp EXIT

# -f fails on HTTP errors so an error response is not saved as the asset
run_curl_download() {
  if [ "$IS_STITCH_DOWNLOAD" -eq 1 ]; then
    printf 'header = "X-Goog-Api-Key: %s"\n' "$STITCH_API_KEY" | \
      curl -f --proto '=https' --proto-redir '=https' "${CURL_EXTRA[@]}" -o "$TMP_OUTPUT" -- "$DOWNLOAD_URL"
  else
    curl -f --proto '=https' --proto-redir '=https' "${CURL_EXTRA[@]}" -o "$TMP_OUTPUT" -- "$DOWNLOAD_URL"
  fi
}

if run_curl_download; then
  if [ "$IS_STITCH_DOWNLOAD" -eq 1 ]; then
    if command -v node >/dev/null 2>&1; then
      if ! node -e '
const fs = require("fs");
const p = process.argv[1];
const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
if (typeof parsed.dataString !== "string") {
  throw new Error("Missing dataString in Stitch DownloadFile response");
}
if (parsed.imageMetadata) {
  fs.writeFileSync(p, Buffer.from(parsed.dataString, "base64"));
} else {
  fs.writeFileSync(p, parsed.dataString, "utf8");
}
' "$TMP_OUTPUT"; then
        echo "✗ Failed to unwrap Stitch DownloadFile JSON payload"
        exit 1
      fi
    elif command -v python3 >/dev/null 2>&1; then
      if ! python3 -c '
import base64, json, sys
p = sys.argv[1]
with open(p, "r", encoding="utf-8") as f:
    parsed = json.load(f)
ds = parsed.get("dataString")
if not isinstance(ds, str):
    raise ValueError("Missing dataString in Stitch DownloadFile response")
if parsed.get("imageMetadata"):
    with open(p, "wb") as f:
        f.write(base64.b64decode(ds))
else:
    with open(p, "w", encoding="utf-8") as f:
        f.write(ds)
' "$TMP_OUTPUT"; then
        echo "✗ Failed to unwrap Stitch DownloadFile JSON payload"
        exit 1
      fi
    else
      echo "✗ node or python3 is required to unwrap Stitch DownloadFile JSON"
      exit 1
    fi
  fi

  mv -f "$TMP_OUTPUT" "$OUTPUT_PATH"
  trap - EXIT

  echo "✓ Successfully downloaded to $OUTPUT_PATH"

  # Display file size for verification
  if command -v stat &> /dev/null; then
    FILE_SIZE=$(stat -f%z "$OUTPUT_PATH" 2>/dev/null || stat -c%s "$OUTPUT_PATH" 2>/dev/null)
    echo "  File size: $FILE_SIZE bytes"
  fi
else
  echo "✗ Download failed"
  exit 1
fi
