import tempfile
import unittest
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from app.backtest import review as review_mod
from app.backtest import service
from app.backtest.backtester import BacktestConfig, ExitRule, validate_config
from app.backtest.conditions import ConditionGroup, normalize_condition
from app.market_data.data_provider import MarketDataStore
from app.market_data.instruments import get_instrument
from tests.helpers import build_1m_dataset

REAL = MarketDataStore()  # the project's stored historical data


def ema_cfg(symbol, timeframe, start, end, **kw):
    long_entry = ConditionGroup([normalize_condition({"type": "ema_cross", "mode": "cross_above", "params": {"fast": 9, "slow": 21}})], "AND")
    exit_ = ConditionGroup([normalize_condition({"type": "ema_cross", "mode": "cross_below", "params": {"fast": 9, "slow": 21}})], "AND")
    base = dict(symbol=symbol, timeframe=timeframe, start_ts=start, end_ts=end, initial_capital=100_000.0,
                sizing_mode="PERCENT_EQUITY", sizing_value=10.0, leverage=2.0, commission_pct=0.02, slippage_bps=1.0,
                direction="LONG", long_entry=long_entry, short_entry=ConditionGroup(), exit=exit_,
                stop_loss=ExitRule("percent", 2.0), take_profit=ExitRule("percent", 4.0))
    base.update(kw)
    return BacktestConfig(**base)


def recent_window(symbol, timeframe, days=45):
    lo, hi = REAL.get_timeframe_bounds(symbol, timeframe)
    return max(lo, hi - days * 86400), hi


class TestInstrumentsAndTimeframes(unittest.TestCase):
    """Runs the full pipeline on real stored data across instruments and timeframes."""

    MATRIX = [
        ("XAU/USD", "15m"), ("XAU/USD", "1h"), ("XAU/USD", "4h"),
        ("EUR/USD", "15m"), ("EUR/USD", "1h"),
        ("USD/JPY", "1h"), ("XAG/USD", "1m"), ("USOIL", "15m"),
    ]

    def test_pipeline_runs_and_is_internally_consistent(self):
        for symbol, tf in self.MATRIX:
            with self.subTest(symbol=symbol, timeframe=tf):
                start, end = recent_window(symbol, tf)
                candles, _ = service.load_closed_candles(REAL, symbol, tf, start, end, warmup_bars=60)
                self.assertGreater(len(candles), 100)
                self.assertTrue(all(c["time"] <= end for c in candles))
                cfg = validate_config(ema_cfg(symbol, tf, start, end))
                res = service.run_for_user(REAL, "matrix-user", cfg)
                m = res["metrics"]
                self.assertEqual(res["symbol"], get_instrument(symbol).symbol)
                self.assertEqual(res["timeframe"], tf)
                total = sum(t["net_pnl"] for t in res["trades"])
                self.assertAlmostEqual(m["net_profit"], round(total, 2), delta=0.05)
                self.assertEqual(m["total_trades"], len(res["trades"]))
                for t in res["trades"]:
                    self.assertGreaterEqual(t["entry_timestamp"], start)
                    self.assertLessEqual(t["exit_timestamp"], end)
                    self.assertLessEqual(t["entry_timestamp"], t["exit_timestamp"])
                    self.assertGreater(t["entry_price"], 0)
                    self.assertGreaterEqual(t["fees"], 0)
                self.assertGreaterEqual(m["max_drawdown_pct"], 0)
                self.assertLessEqual(m["max_drawdown_pct"], 100)

    def test_higher_timeframe_gives_fewer_trades_than_lower(self):
        start, end = recent_window("EUR/USD", "15m", days=60)
        fast = service.run_for_user(REAL, "tf-user", validate_config(ema_cfg("EUR/USD", "15m", start, end)))
        slow = service.run_for_user(REAL, "tf-user", validate_config(ema_cfg("EUR/USD", "4h", start, end)))
        self.assertGreater(fast["bars"]["tradable"], slow["bars"]["tradable"])
        self.assertGreaterEqual(fast["metrics"]["total_trades"], slow["metrics"]["total_trades"])


class TestDataErrors(unittest.TestCase):
    def test_range_outside_stored_history_is_rejected_with_bounds(self):
        lo, hi = REAL.get_timeframe_bounds("XAU/USD", "1h")
        with self.assertRaisesRegex(ValueError, "history covers"):
            service.load_closed_candles(REAL, "XAU/USD", "1h", lo - 10 * 86400, hi, warmup_bars=10)

    def test_missing_instrument_data_is_reported(self):
        with tempfile.TemporaryDirectory() as tmp:
            empty = MarketDataStore(data_dir=Path(tmp))
            with self.assertRaisesRegex(ValueError, "No historical data is loaded"):
                service.load_closed_candles(empty, "XAU/USD", "1h", 0, 10**9, warmup_bars=10)

    def test_timeframe_finer_than_stored_resolution_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            store = MarketDataStore(data_dir=Path(tmp))
            # 15-minute resolution only: a 1m backtest would need bars that do not exist.
            df = build_1m_dataset(1_700_000_000, 400).iloc[::15].reset_index(drop=True)
            df["time"] = 1_700_000_000 + df.index * 900
            store.import_dataframe("XAU/USD", df, provider="unit_test")
            lo, hi = store.get_timeframe_bounds("XAU/USD", "1m")
            with self.assertRaisesRegex(ValueError, "not available"):
                service.load_closed_candles(store, "XAU/USD", "1m", lo, hi, warmup_bars=10)

    def test_developing_candle_is_never_used(self):
        start, end = recent_window("XAU/USD", "1h", days=10)
        mid = end - 1800  # half-way through the last hour
        candles, _ = service.load_closed_candles(REAL, "XAU/USD", "1h", start, mid, warmup_bars=10)
        self.assertTrue(all(c["time"] + 3600 <= mid + 1 or c["time"] <= mid - 3600 for c in candles))
        self.assertLess(candles[-1]["time"], mid - 1800)


class TestTradeReview(unittest.TestCase):
    def setUp(self):
        start, end = recent_window("XAU/USD", "1h", days=60)
        self.result = service.run_for_user(REAL, "review-user", validate_config(ema_cfg("XAU/USD", "1h", start, end)))
        self.assertGreater(len(self.result["trades"]), 0)

    def test_review_starts_on_entry_and_hides_future_candles(self):
        payload = review_mod.open_review(REAL, "review-user", self.result, 0)
        trade = self.result["trades"][0]
        state = payload["state"]
        self.assertEqual(payload["trade"]["entry_ts"], int(trade["entry_timestamp"]))
        self.assertLessEqual(state["clock"]["current_ts"], trade["entry_timestamp"])
        self.assertTrue(all(c["time"] <= state["clock"]["current_ts"] for c in state["candles"]))

    def test_stepping_reveals_one_more_bar_at_a_time_and_never_beyond_the_clock(self):
        review_mod.open_review(REAL, "review-user", self.result, 0)
        before = review_mod.review_payload("review-user")["state"]["clock"]["current_ts"]
        for _ in range(3):
            payload = review_mod.step("review-user", "forward")
            clock = payload["state"]["clock"]["current_ts"]
            self.assertGreater(clock, before)
            self.assertTrue(all(c["time"] <= clock for c in payload["state"]["candles"]))
            before = clock
        back = review_mod.step("review-user", "backward")["state"]["clock"]["current_ts"]
        self.assertLess(back, before)

    def test_outcome_markers_match_the_backtest_record(self):
        payload = review_mod.open_review(REAL, "review-user", self.result, 0)
        t = self.result["trades"][0]
        m = payload["trade"]
        self.assertEqual(m["exit_ts"], int(t["exit_timestamp"]))
        self.assertAlmostEqual(m["net_pnl"], t["net_pnl"], places=2)
        self.assertEqual(m["closing_reason"], t["closing_reason"])
        self.assertEqual(m["stop_loss"], t["initial_stop_loss"])

    def test_invalid_trade_index_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "out of range"):
            review_mod.open_review(REAL, "review-user", self.result, 10_000)

    def test_review_does_not_touch_the_live_paper_account(self):
        from app.api.dependencies import get_engine
        live = get_engine("review-isolation-user")
        before = (live.trading.account.current_balance, len(live.trading.trades))
        review_mod.open_review(REAL, "review-isolation-user", self.result, 0)
        review_mod.step("review-isolation-user", "forward")
        self.assertEqual((live.trading.account.current_balance, len(live.trading.trades)), before)
        review_mod.close_review("review-isolation-user")


if __name__ == "__main__":
    unittest.main()
