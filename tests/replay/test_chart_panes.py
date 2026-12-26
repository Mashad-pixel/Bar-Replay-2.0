import tempfile
import unittest
from pathlib import Path

from app.market_data.data_provider import MarketDataStore
from app.replay.candle_aggregation import SUPPORTED_TIMEFRAMES, bucket_start_ts
from app.replay.chart_panes import FAR_FUTURE_TS, build_pane, build_panes, effective_cutoff
from app.replay.replay_engine import ReplayEngine
from tests.helpers import build_1m_dataset

START = 1797595200


def _ind(name="SMA", period=5):
    return {"id": f"IND-{name}", "name": name, "params": {"period": period}, "visible": True}


class _PaneBase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = MarketDataStore(data_dir=Path(self.tmp.name))
        self.store.import_dataframe("XAU/USD", build_1m_dataset(START, 300, 3650.0), provider="unit_test")
        self.store.import_dataframe("EUR/USD", build_1m_dataset(START, 300, 1.10), provider="unit_test")
        self.eng = ReplayEngine(self.store)
        self.eng.start_replay(symbol="XAU/USD", mode="DATE_TIME", start_ts=START + 120 * 60, timeframe="1m", range_window="6M", reset_account=True)

    def tearDown(self):
        self.tmp.cleanup()

    def pane(self, **kw):
        base = dict(pane_id="p", symbol="XAU/USD", timeframe="1m", indicators=[], replay_sync=True, cursor_ts=None)
        base.update(kw)
        return build_pane(self.eng, **base)

    @property
    def frontier(self):
        return int(self.eng.clock.current_ts)


class TestCursorRules(_PaneBase):
    def test_effective_cutoff_follows_clock_or_caps_own_cursor(self):
        f = self.frontier
        self.assertEqual(effective_cutoff(self.eng, True, f - 600), f)            # synced: follows the clock
        self.assertEqual(effective_cutoff(self.eng, False, None), f)               # no cursor: frontier
        self.assertEqual(effective_cutoff(self.eng, False, f - 600), f - 600)      # own cursor in the past
        self.assertEqual(effective_cutoff(self.eng, False, f + 9999), f)           # never past the clock

    def test_no_pane_ever_shows_bars_after_the_replay_clock(self):
        f = self.frontier
        for kwargs in (dict(replay_sync=True), dict(replay_sync=False, cursor_ts=f + 86400), dict(replay_sync=False, cursor_ts=None)):
            for tf in ("1m", "5m", "15m", "1h", "1W"):
                with self.subTest(tf=tf, **kwargs):
                    p = self.pane(timeframe=tf, indicators=[_ind()], **kwargs)
                    self.assertEqual(p["status"], "ok")
                    self.assertTrue(all(c["time"] <= f for c in p["candles"]))
                    self.assertTrue(p["replay_ts"] <= f)

    def test_unsynced_pane_keeps_its_position_while_the_clock_moves(self):
        earlier = START + 60 * 60
        before = self.pane(replay_sync=False, cursor_ts=earlier)
        self.eng.step_forward()
        self.eng.step_forward()
        after = self.pane(replay_sync=False, cursor_ts=earlier)
        self.assertEqual([c["time"] for c in before["candles"]], [c["time"] for c in after["candles"]])
        self.assertLessEqual(after["replay_ts"], earlier)

    def test_synced_pane_follows_the_clock(self):
        before = self.pane(replay_sync=True)
        self.eng.step_forward()
        self.eng.step_forward()
        after = self.pane(replay_sync=True)
        self.assertGreater(after["candles"][-1]["time"], before["candles"][-1]["time"])
        self.assertEqual(after["candles"][-1]["time"], self.frontier)


class TestAggregationAndIndicators(_PaneBase):
    def test_timeframe_buckets_are_aligned_and_developing_bar_is_last(self):
        p = self.pane(timeframe="15m")
        self.assertTrue(all(c["time"] % SUPPORTED_TIMEFRAMES["15m"] == 0 for c in p["candles"]))
        self.assertTrue(p["candles"][-1]["is_developing"])  # cursor sits inside a 15m bucket
        self.assertEqual(p["candles"][-1]["time"], bucket_start_ts(self.frontier, "15m"))

    def test_indicators_are_computed_from_the_pane_own_candles(self):
        p = self.pane(timeframe="5m", indicators=[_ind("SMA", 5)])
        series = p["indicators"][0]["series"]
        values = [pt["value"] for pt in next(iter(series.values()))]
        self.assertIsNone(values[0])          # no value before the first full window
        self.assertIsNotNone(values[-1])
        self.assertEqual(p["indicators"][0]["name"], "SMA")

    def test_float_params_from_the_api_are_normalized(self):
        p = self.pane(timeframe="5m", indicators=[{"id": "x", "name": "SMA", "params": {"period": 5.0}, "visible": True}])
        self.assertEqual(p["status"], "ok")


class TestDeltaAndPaging(_PaneBase):
    def test_delta_tail_matches_a_full_reload_at_the_new_cursor(self):
        t1 = START + 150 * 60
        self.eng.clock.current_ts = t1  # direct cursor move keeps the test independent of step size
        full_before = self.pane(timeframe="5m", indicators=[_ind()], replay_sync=True)
        last_seen = full_before["candles"][-1]["time"]
        self.eng.clock.current_ts = t1 + 45 * 60
        delta = self.pane(timeframe="5m", indicators=[_ind()], replay_sync=True, since_ts=last_seen)
        full_after = self.pane(timeframe="5m", indicators=[_ind()], replay_sync=True)
        self.assertTrue(delta["is_delta"])
        by_time = {c["time"]: c for c in full_after["candles"]}
        for c in delta["candles_delta"]:
            self.assertEqual(c, by_time[c["time"]])
        # The merged view (kept candles + delta tail) equals the full reload.
        kept = [c for c in full_before["candles"] if c["time"] < delta["candles_delta"][0]["time"]]
        self.assertEqual(kept + delta["candles_delta"], full_after["candles"])
        # Indicator tail equals the full indicator values for the same times.
        full_vals = {pt["time"]: pt["value"] for pt in full_after["indicators"][0]["series"]["value"]} if "value" in full_after["indicators"][0]["series"] else None
        if full_vals is not None:
            for pt in delta["indicators_delta"][0]["series"]["value"]:
                self.assertEqual(pt["value"], full_vals[pt["time"]])

    def test_cursor_moving_backwards_forces_a_full_reload(self):
        self.eng.clock.current_ts = START + 150 * 60
        seen = self.pane(timeframe="5m", indicators=[])["candles"][-1]["time"]
        self.eng.clock.current_ts = START + 60 * 60
        p = self.pane(timeframe="5m", indicators=[], since_ts=seen)
        self.assertFalse(p["is_delta"])
        self.assertTrue(all(c["time"] <= START + 60 * 60 for c in p["candles"]))

    def test_older_history_chunk_is_strictly_older_and_contiguous(self):
        full = self.pane(timeframe="5m", indicators=[], limit=20)  # newest 20 bars, older history still exists
        first = full["candles"][0]["time"]
        self.assertTrue(full["has_older"])
        chunk = self.pane(timeframe="5m", indicators=[], before_ts=first, limit=20)
        self.assertTrue(chunk["prepend"])
        self.assertTrue(chunk["candles"])
        self.assertTrue(all(c["time"] < first for c in chunk["candles"]))
        self.assertEqual(chunk["candles"][-1]["time"], first - SUPPORTED_TIMEFRAMES["5m"])

    def test_limit_caps_the_number_of_candles(self):
        p = self.pane(timeframe="1m", indicators=[], limit=40)
        self.assertEqual(len(p["candles"]), 40)
        self.assertTrue(p["has_older"])


class TestNoDataAndBatch(_PaneBase):
    def test_symbol_without_history_reports_no_data_with_available_range(self):
        p = build_pane(self.eng, pane_id="p", symbol="USD/CHF", timeframe="15m", indicators=[], replay_sync=True)
        self.assertEqual(p["status"], "no_data")
        self.assertEqual(p["candles"], [])
        self.assertIn("Available history", p["message"])

    def test_batch_isolates_bad_panes(self):
        result = build_panes(self.eng, [
            dict(id="good", symbol="XAU/USD", timeframe="15m", indicators=[], replay_sync=True),
            dict(id="bad", symbol="NOT/REAL", timeframe="15m", indicators=[], replay_sync=True),
            dict(id="also-good", symbol="EUR/USD", timeframe="1h", indicators=[_ind()], replay_sync=True),
        ])
        status = {p["id"]: p["status"] for p in result["panes"]}
        self.assertEqual(status, {"good": "ok", "bad": "error", "also-good": "ok"})
        self.assertEqual(result["mode"], "HISTORICAL_REPLAY")
        self.assertEqual(result["frontier_ts"], self.frontier)

    def test_far_future_sentinel_is_not_used_during_replay(self):
        self.assertLess(self.frontier, FAR_FUTURE_TS)
        p = self.pane(replay_sync=False, cursor_ts=None)
        self.assertLessEqual(p["candles"][-1]["time"], self.frontier)


if __name__ == "__main__":
    unittest.main()
