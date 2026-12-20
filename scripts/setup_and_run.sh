#!/usr/bin/env bash
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi
source .venv/bin/activate
pip install -r requirements.txt
python -m unittest discover -s tests -v
python "$ROOT_DIR/scripts/process_historical_data.py" --root "$ROOT_DIR"

if [ -f "$ROOT_DIR/frontend/package.json" ]; then
  cd "$ROOT_DIR/frontend"
  npm install
  npm run build
fi
cd "$ROOT_DIR"
echo "[ReplayDesk] Starting backend + built React UI on http://127.0.0.1:8000 ..."
python run_backend.py
