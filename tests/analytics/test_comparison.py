import math
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import pandas as pd
from fastapi.testclient import TestClient

from app.analytics.comparison import (
    MIN_CORRELATION_OVERLAP, compare_series, correlation_matrix, decimate_indices,
    instrument_stats, normalized_performance, relative_movement,
)
from app.api import dependencies as deps
from app.core import config
from app.database.repository import Repository
from app.main import app
from app.market_data.data_provider import MarketDataStore
from tests.helpers import build_1m_dataset


def _series(values, start=1_000_000, step=3600):
    idx = pd.Index([start + i * step for i in range(len(values))], dtype="int64")
    return pd.Series(values, index=idx, dtype="float64")


class TestInstrumentStats(unittest.TestCase):
    def test_return_and_drawdown_on_known_series(self):
        s = instrument_stats(_series([100.0, 120.0, 90.0, 100.0]))
        self.assertAlmostEqual(s["return_pct"], 0.0)                 # 100 -> 100
        self.assertAlmostEqual(s["max_drawdown_pct"], -25.0)         # peak 120 -> trough 90
        self.assertAlmostEqual(s["best_bar_pct"], 20.0)              # 100 -> 120
        self.assertAlmostEqual(s["worst_bar_pct"], -25.0)            # 120 -> 90

    def test_simple_return(self):
        self.assertAlmostEqual(instrument_stats(_series([50.0, 55.0]))["return_pct"], 10.0)

    def test_annualized_vol_matches_formula(self):
        values = [100.0, 101.0, 99.0, 102.0, 100.0]
        s = instrument_stats(_series(values, step=3600))
        rets = [values[i] / values[i - 1] - 1 for i in range(1, len(values))]
        mean = sum(rets) / len(rets)
        sd = math.sqrt(sum((r - mean) ** 2 for r in rets) / (len(rets) - 1))
        span_days = (4 * 3600) / 86400
        bars_per_day = 4 / span_days
        expected = sd * math.sqrt(bars_per_day * 365) * 100
        self.assertAlmostEqual(s["annualized_vol_pct"], expected, places=3)

    def test_constant_series_has_zero_volatility_and_no_drawdown(self):
        s = instrument_stats(_series([50.0] * 10))
        self.assertAlmostEqual(s["annualized_vol_pct"], 0.0)
        self.assertAlmostEqual(s["max_drawdown_pct"], 0.0)

    def test_empty_series_returns_nulls(self):
        s = instrument_stats(pd.Series([], dtype="float64"))
        self.assertEqual(s["bars"], 0)
        self.assertIsNone(s["return_pct"])


class TestNormalizationAndRelative(unittest.TestCase):
    def test_normalized_starts_at_100_on_common_start(self):
        a = _series([100.0, 110.0, 99.0])
        b = _series([2.0, 2.2, 2.4])
        result = compare_series({"A": a, "B": b})
        self.assertEqual(result["normalized"]["series"]["A"][0], 100.0)
        self.assertEqual(result["normalized"]["series"]["B"][0], 100.0)
        self.assertAlmostEqual(result["normalized"]["series"]["A"][1], 110.0)
        self.assertAlmostEqual(result["normalized"]["series"]["B"][2], 120.0)

    def test_common_period_is_the_inner_join_of_timestamps(self):
        a = _series([1.0, 2.0, 3.0, 4.0], start=0)            # times 0,3600,7200,10800
        b = _series([5.0, 6.0, 7.0], start=3600)             # times 3600,7200,10800
        aligned = pd.concat([a.rename("A"), b.rename("B")], axis=1, join="inner").dropna()
        self.assertEqual(list(aligned.index), [3600, 7200, 10800])
        result = compare_series({"A": a, "B": b})
        self.assertEqual(result["common"]["bars"], 3)
        self.assertEqual(result["normalized"]["times"], [3600, 7200, 10800])

    def test_relative_is_flat_when_instruments_move_together(self):
        base = _series([10.0, 12.0, 9.0, 15.0])
        other = base * 3.7                                  # proportional, different scale
        rel = relative_movement(pd.concat([base.rename("X"), other.rename("Y")], axis=1).dropna(), "X")
        ratio_series = list(rel["Y / X"])
        self.assertTrue(all(abs(v - 100.0) < 1e-9 for v in ratio_series))

    def test_relative_moves_when_one_outperforms(self):
        base = _series([10.0, 10.0, 10.0])
        other = _series([10.0, 11.0, 12.0])
        rel = relative_movement(pd.concat([base.rename("X"), other.rename("Y")], axis=1).dropna(), "X")
        self.assertAlmostEqual(rel["Y / X"].iloc[-1], 120.0)

    def test_normalized_performance_dataframe(self):
        aligned = pd.DataFrame({"A": [2.0, 4.0], "B": [10.0, 5.0]}, index=[1, 2])
        norm = normalized_performance(aligned)
        self.assertEqual(list(norm["A"]), [100.0, 200.0])
        self.assertEqual(list(norm["B"]), [100.0, 50.0])


class TestCorrelation(unittest.TestCase):
    def test_identical_and_inverse_series(self):
        base = [100 + 3 * math.sin(i / 3) + i * 0.1 for i in range(80)]
        up = _series(base)
        down = _series([200 - v for v in base])            # mirror image: returns are negatively related
        matrix, overlap = correlation_matrix({"A": up, "B": up * 2.0})
        self.assertAlmostEqual(matrix["A"]["B"], 1.0, places=4)
        self.assertEqual(overlap["A"]["B"], 79)
        matrix2, _ = correlation_matrix({"A": up, "C": down})
        self.assertLess(matrix2["A"]["C"], -0.5)

    def test_insufficient_overlap_is_null_not_zero(self):
        a = _series([1.0 + i * 0.01 for i in range(MIN_CORRELATION_OVERLAP - 5)])
        b = _series([2.0 + i * 0.02 for i in range(MIN_CORRELATION_OVERLAP - 5)])
        matrix, overlap = correlation_matrix({"A": a, "B": b})
        self.assertIsNone(matrix["A"]["B"])
        self.assertLess(overlap["A"]["B"], MIN_CORRELATION_OVERLAP)

    def test_partial_overlap_uses_only_shared_bars(self):
        a = _series([100.0 + i for i in range(60)], start=0)
        b = _series([50.0 + 2 * i for i in range(60)], start=30 * 3600)   # shares 30 bars
        matrix, overlap = correlation_matrix({"A": a, "B": b})
        self.assertEqual(overlap["A"]["B"], 29)           # 30 shared closes give 29 returns
        self.assertIsNone(matrix["A"]["B"] if overlap["A"]["B"] < MIN_CORRELATION_OVERLAP else None)

    def test_flat_series_has_no_correlation(self):
        flat = _series([5.0] * 50)
        moving = _series([1.0 + i for i in range(50)])
        matrix, _ = correlation_matrix({"F": flat, "M": moving})
        self.assertIsNone(matrix["F"]["M"])


class TestDecimation(unittest.TestCase):
    def test_keeps_first_and_last_and_caps_length(self):
        idx = decimate_indices(10_000, 1500)
        self.assertLessEqual(len(idx), 1500)
        self.assertEqual(idx[0], 0)
        self.assertEqual(idx[-1], 9_999)

    def test_short_series_untouched(self):
        self.assertEqual(list(decimate_indices(5, 1500)), [0, 1, 2, 3, 4])


class TestCompareEndpoint(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.prev_db = config.DB_PATH
        config.DB_PATH = Path(self.tmp.name) / "compare.db"
        self.repo = Repository()
        self.user = self.repo.register_user("compare_user", "StrongPass123!")
        self.h = {"x-auth-token": self.user["token"]}
        self.store = MarketDataStore(data_dir=Path(self.tmp.name))
        self.start = 1797595200
        self.store.import_dataframe("XAU/USD", build_1m_dataset(self.start, 600, 3650.0), provider="unit_test")
        self.store.import_dataframe("EUR/USD", build_1m_dataset(self.start, 600, 1.10), provider="unit_test")
        self.prev_store = deps.store
        deps.store = self.store
        deps._engines.pop(self.user["user_id"], None)
        self.client = TestClient(app)

    def tearDown(self):
        deps.store = self.prev_store
        deps._engines.pop(self.user["user_id"], None)
        config.DB_PATH = self.prev_db
        self.tmp.cleanup()

    def test_comparison_returns_common_period_and_stats(self):
        res = self.client.post(
            "/api/compare",
            json={"symbols": ["XAU/USD", "EUR/USD"], "timeframe": "1m", "window": "CUSTOM",
                  "start_ts": self.start, "end_ts": self.start + 500 * 60},
            headers=self.h,
        )
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertEqual(body["status"], "ok")
        self.assertEqual([i["symbol"] for i in body["instruments"]], ["XAU/USD", "EUR/USD"])
        self.assertEqual(body["common"]["bars"], 501)
        self.assertEqual(body["normalized"]["series"]["XAU/USD"][0], 100.0)
        self.assertEqual(body["relative"]["base"], "XAU/USD")
        self.assertIn("EUR/USD / XAU/USD", body["relative"]["series"])
        self.assertIsNotNone(body["correlation"]["matrix"]["XAU/USD"]["EUR/USD"])

    def test_comparison_never_reads_past_the_replay_cursor(self):
        cursor = self.start + 200 * 60
        eng = deps.get_engine(self.user["user_id"])
        eng.start_replay(symbol="XAU/USD", mode="DATE_TIME", start_ts=cursor, timeframe="1m", range_window="6M", reset_account=True)
        res = self.client.post("/api/compare", json={"symbols": ["XAU/USD", "EUR/USD"], "timeframe": "1m", "window": "1Y"}, headers=self.h).json()
        self.assertEqual(res["replay_cursor_ts"], int(eng.clock.current_ts))
        self.assertLessEqual(res["end_ts"], int(eng.clock.current_ts))
        self.assertTrue(all(t <= int(eng.clock.current_ts) for t in res["normalized"]["times"]))

    def test_unknown_instrument_is_excluded_and_too_few_is_rejected(self):
        res = self.client.post("/api/compare", json={"symbols": ["XAU/USD", "NOT/REAL"], "timeframe": "1m", "window": "1M"}, headers=self.h)
        self.assertEqual(res.status_code, 422)
        res2 = self.client.post("/api/compare", json={"symbols": ["XAU/USD", "EUR/USD", "NOT/REAL"], "timeframe": "1m", "window": "CUSTOM", "start_ts": self.start}, headers=self.h)
        self.assertEqual(res2.status_code, 200, res2.text)
        self.assertTrue(any(e["symbol"] == "NOT/REAL" for e in res2.json()["excluded"]))

    def test_invalid_period_is_rejected(self):
        res = self.client.post("/api/compare", json={"symbols": ["XAU/USD", "EUR/USD"], "timeframe": "1m", "window": "CUSTOM", "start_ts": 10, "end_ts": 5}, headers=self.h)
        self.assertEqual(res.status_code, 422)

    def test_chart_panes_endpoint_end_to_end(self):
        body = {"limit": 200, "panes": [
            {"id": "pane-1", "symbol": "XAU/USD", "timeframe": "5m", "indicators": [{"name": "SMA", "params": {"period": 10}, "visible": True}], "replay_sync": True},
            {"id": "pane-2", "symbol": "EUR/USD", "timeframe": "15m", "indicators": [], "replay_sync": False, "cursor_ts": self.start + 100 * 60},
        ]}
        res = self.client.post("/api/charts/panes", json=body, headers=self.h)
        self.assertEqual(res.status_code, 200, res.text)
        panes = {p["id"]: p for p in res.json()["panes"]}
        self.assertEqual(panes["pane-1"]["status"], "ok")
        self.assertEqual(panes["pane-2"]["status"], "ok")
        self.assertLessEqual(panes["pane-2"]["replay_ts"], self.start + 100 * 60)
        self.assertEqual(panes["pane-1"]["indicators"][0]["name"], "SMA")


if __name__ == "__main__":
    unittest.main()
