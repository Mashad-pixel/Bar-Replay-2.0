#!/usr/bin/env bash
set -euo pipefail

FROM_DATE="${1:-2023-12-19}"
TO_DATE="${2:-2026-12-19}"
PRICE_TYPE="${3:-bid}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CACHE_DIR="$ROOT_DIR/data/.dukascopy-cache"
mkdir -p "$ROOT_DIR/data/metadata" "$CACHE_DIR"

echo "[ReplayDesk] Sequential Dukascopy 1m Downloader (8 GB RAM safe, resumable cache)"
echo "Window: $FROM_DATE -> $TO_DATE | Price type: $PRICE_TYPE"
echo "NOTE: USD/INR is NOT downloaded here; it requires a separately verified provider."

download_one() {
  local category="$1"
  local folder="$2"
  local dukas_id="$3"
  local out_dir="$ROOT_DIR/data/raw/$category/$folder"
  mkdir -p "$out_dir"
  echo ""
  echo ">>> Downloading $folder ($dukas_id) sequentially..."
  npx --yes dukascopy-node     -i "$dukas_id"     -from "$FROM_DATE"     -to "$TO_DATE"     -t m1     -p "$PRICE_TYPE"     -f csv     -v     -r 3     -bp 1000     -fr     -ch     -chpath "$CACHE_DIR"     -dir "$out_dir" || {
    echo "[WARN] Download failed or incomplete for $folder ($dukas_id). Re-run to resume from cache."
  }
}

download_one "forex"       "EURUSD" "eurusd"
download_one "forex"       "GBPUSD" "gbpusd"
download_one "forex"       "USDJPY" "usdjpy"
download_one "forex"       "AUDUSD" "audusd"
download_one "forex"       "USDCHF" "usdchf"
download_one "forex"       "NZDUSD" "nzdusd"
download_one "metals"      "XAUUSD" "xauusd"
download_one "metals"      "XAGUSD" "xagusd"
download_one "commodities" "USOIL"  "lightcmdusd"

echo ""
echo "[SKIPPED] USD/INR requires a separately verified historical data provider."
echo "Next step: python3 scripts/process_historical_data.py"
