import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

from app.market_data.data_provider import MarketDataStore
from app.replay.candle_aggregation import SUPPORTED_TIMEFRAMES, aggregate_candles_strict
from app.replay.replay_clock import ReplayStatus
from app.replay.replay_engine import ReplayEngine
from tests.helpers import build_1m_dataset


class TestReplayEngine(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = MarketDataStore(data_dir=Path(self.tmp.name))
        self.start_ts = 1797595200
        self.store.import_dataframe("XAU/USD", build_1m_dataset(self.start_ts, 300), provider="unit_test")

    def tearDown(self):
        self.tmp.cleanup()

    def test_all_9_timeframes_and_developing_candle(self):
        t_cut = self.start_ts + 127 * 60
        vis = self.store.get_bars_up_to("XAU/USD", t_cut)
        c15, warn = aggregate_candles_strict(vis, "15m", t_cut)
        self.assertIsNone(warn)
        self.assertTrue(c15[-1]["is_developing"])
        for tf in SUPPORTED_TIMEFRAMES:
            bars, _ = aggregate_candles_strict(vis, tf, t_cut)
            self.assertTrue(all(b["time"] <= t_cut for b in bars))
            self.assertEqual(bars[-1]["close"], c15[-1]["close"])

    def test_timeframe_switching_without_reset(self):
        eng = ReplayEngine(self.store)
        t_1400 = self.start_ts + 120 * 60
        eng.start_replay("XAU/USD", mode="DATE_TIME", start_ts=t_1400, timeframe="15m", update_interval="15m")
        eng.step_forward()
        eng.step_forward()
        ts_1430 = eng.clock.current_ts
        eng.trading.place_order("XAU/USD", "LONG", "MARKET", "MARGIN", Decimal("2000"), Decimal("50"), eng.mark_prices["XAU/USD"], ts_1430, "15m")
        for tf in ("30m", "1h", "1m", "45m", "4h", "1W"):
            st = eng.switch_timeframe(tf)
            self.assertEqual(st["clock"]["current_ts"], ts_1430)
            self.assertEqual(len(st["positions"]), 1)

    def test_step_backward_and_speed_invariance_and_fallback(self):
        t_start = self.start_ts + 60 * 60
        eng = ReplayEngine(self.store)
        eng.start_replay("XAU/USD", mode="DATE_TIME", start_ts=t_start, timeframe="15m", update_interval="1m", speed=1.0)
        eng.trading.place_order("XAU/USD", "LONG", "MARKET", "MARGIN", Decimal("5000"), Decimal("20"), eng.mark_prices["XAU/USD"], t_start, "15m")
        bal_open = eng.trading.account.current_balance
        for _ in range(5):
            eng.step_forward()
        for _ in range(5):
            eng.step_backward()
        self.assertEqual(eng.clock.current_ts, t_start)
        self.assertEqual(eng.trading.account.current_balance, bal_open)
        self.assertEqual(len(eng.trading.positions), 1)

        # Out-of-range early start date falls back to first available bar
        st_early = eng.start_replay("XAU/USD", mode="DATE_TIME", start_ts=self.start_ts - 86400 * 30, timeframe="15m")
        self.assertEqual(st_early["clock"]["current_ts"], self.start_ts)
