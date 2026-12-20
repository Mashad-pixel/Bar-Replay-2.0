import shutil
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import process_historical_data as pipeline  # noqa: E402
from app.market_data.data_provider import MarketDataStore  # noqa: E402
from app.replay.replay_engine import ReplayEngine  # noqa: E402


class TestHistoricalDataPipeline(unittest.TestCase):
    def test_sequential_pipeline_validation_fallback_and_replay_integration(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(REPO_ROOT / "data" / "metadata", root / "data" / "metadata")
            raw_xau = root / "data" / "raw" / "metals" / "XAUUSD"
            raw_xau.mkdir(parents=True, exist_ok=True)

            lines = ["time,open,high,low,close,volume"]
            base_ts = 1797595200
            px = 3650.0
            for i in range(180):
                t = base_ts + i * 60
                o = px
                c = px + (0.40 if i % 2 == 0 else -0.25)
                h = max(o, c) + 0.35
                l = min(o, c) - 0.30
                lines.append(f"{t},{o},{h},{l},{c},50")
                px = c
            lines.append(f"{base_ts},3650,3651,3649,3650,50")
            lines.append(f"{base_ts + 999999},3650,3640,3660,3655,50")
            (raw_xau / "xauusd_m1.csv").write_text("\n".join(lines), encoding="utf-8")

            report = pipeline.run_pipeline(root, source_timezone="UTC", prefer_parquet=False)
            xau_rep = report["instruments"]["XAU/USD"]
            self.assertEqual(xau_rep["status"], "PROCESSED")
            self.assertEqual(xau_rep["valid_1m_bars"], 180)
            self.assertEqual(xau_rep["duplicate_records_removed"], 1)
            self.assertEqual(xau_rep["invalid_ohlc_removed"], 1)
            self.assertIn("15m", xau_rep["timeframes_generated"])
            self.assertIn("1h", xau_rep["timeframes_generated"])

            inr_rep = report["instruments"]["USD/INR"]
            self.assertEqual(inr_rep["status"], "NEEDS_SEPARATE_PROVIDER")

            self.assertTrue((root / "data" / "processed" / "1m" / "XAUUSD.csv").exists())
            self.assertTrue((root / "data" / "processed" / "15m" / "XAUUSD.csv").exists())

            store = MarketDataStore(data_dir=root / "backend" / "data")
            eng = ReplayEngine(store)
            state = eng.start_replay("XAU/USD", mode="FIRST_DAY", timeframe="15m")
            self.assertGreater(len(state["candles"]), 0)
            self.assertEqual(state["clock"]["symbol"], "XAU/USD")
