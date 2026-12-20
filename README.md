# ReplayDesk (Bar-Replay 2.0)

Historical Bar Replay & Leveraged Paper Trading Simulator (FastAPI + React/TypeScript Canvas Charting — zero TradingView dependency).

## Quick Start (Single Server — Backend + Built React UI)

```powershell
pip install -r requirements.txt
python run_backend.py
```

Then open **http://127.0.0.1:8000** in your browser.
- API docs: **http://127.0.0.1:8000/docs**

## Frontend Development Mode (Hot Reload)

Run two terminals:

**Terminal 1 (Backend on port 8000):**
```powershell
python run_backend.py
```

**Terminal 2 (Vite Dev Server on port 5173):**
```powershell
cd frontend
npm install
npm run dev
```

Then open **http://localhost:5173** (proxies `/api` to `http://127.0.0.1:8000`).

To rebuild the production UI served by `python run_backend.py`:
```powershell
cd frontend
npm run build
```

## Run Tests

```powershell
python -m pytest -v
```

## Download 3-Year 1-Minute Historical Data (Optional)

```powershell
scripts\download_dukascopy.bat
python scripts\process_historical_data.py
```
