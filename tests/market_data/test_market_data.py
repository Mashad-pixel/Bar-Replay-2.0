import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
import pandas as pd

from app.market_data.data_validator import datetime_series_to_unix_seconds, parse_csv_bytes, validate_and_clean_ohlcv
from app.market_data.data_provider import MarketDataStore
from app.market_data.live_sync import compute_t_minus_1_3y_window


class TestMarketData(unittest.TestCase):
    def test_validation_duplicates_ohlc_gaps_and_timezone(self):
        csv_text = (
            "time,open,high,low,close,volume\n"
            "2026-12-18 12:00:00,3650,3655,3648,3652,120\n"
            "2026-12-18 12:00:00,3650,3656,3648,3653,130\n"
            "2026-12-18 12:01:00,3653,3650,3655,3652,100\n"
            "2026-12-18 18:00:00,3660,3665,3658,3662,150\n"
        ).encode("utf-8")
        raw_df = parse_csv_bytes(csv_text, source_timezone="America/New_York")
        clean, report = validate_and_clean_ohlcv(raw_df, provider="test_csv")
        self.assertEqual(report.raw_rows, 4)
        self.assertEqual(report.valid_rows, 2)
        self.assertEqual(report.duplicates_removed, 1)
        self.assertEqual(report.invalid_ohlc_removed, 1)
        self.assertEqual(report.missing_gaps_count, 1)
        self.assertEqual(int(clean["time"].iloc[0]), 1797613200)

    def test_pandas3_timestamp_resolutions(self):
        expected = 1797613200
        for unit in ("s", "ms", "us", "ns"):
            s = pd.Series([pd.Timestamp("2026-12-18 17:00:00", tz="UTC")]).astype(f"datetime64[{unit}, UTC]")
            self.assertEqual(int(datetime_series_to_unix_seconds(s).iloc[0]), expected)

    def test_t_minus_1_window_and_bundled_csvs(self):
        import shutil
        ref = datetime(2026, 12, 19, 14, 0, 0, tzinfo=timezone.utc)
        s_dt, e_dt = compute_t_minus_1_3y_window(reference_utc=ref, years=3)
        self.assertEqual(e_dt.strftime("%Y-%m-%d"), "2026-12-18")
        self.assertEqual(s_dt.strftime("%Y-%m-%d"), "2023-12-19")
        data_dir = Path(__file__).resolve().parent.parent.parent / "data"
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            for f in data_dir.glob("SAMPLE_*.csv"):
                shutil.copy2(f, tmp_dir / f.name)
            st = MarketDataStore(data_dir=tmp_dir)
            self.assertAlmostEqual(float(st.load_bars("XAU/USD")["close"].iloc[-1]), 3657.40, places=2)
            self.assertAlmostEqual(float(st.load_bars("XAG/USD")["close"].iloc[-1]), 42.899, places=3)
            self.assertAlmostEqual(float(st.load_bars("USOIL")["close"].iloc[-1]), 81.05, places=2)
