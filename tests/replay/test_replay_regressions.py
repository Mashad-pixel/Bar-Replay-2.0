import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

from app.market_data.data_provider import MarketDataStore
from app.replay.replay_engine import ReplayEngine
from tests.helpers import build_1m_dataset


class TestReplayJumpsAndTrading(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = MarketDataStore(data_dir=Path(self.tmp.name))
        self.start_ts = 1797595200
        self.store.import_dataframe("XAU/USD", build_1m_dataset(self.start_ts, 300), provider="unit_test")
        self.eng = ReplayEngine(self.store, initial_capital=Decimal("100000"))

    def tearDown(self):
        self.tmp.cleanup()

    def _start(self, ts, reset=False, interval="SAME_AS_TF", tf="1m"):
        return self.eng.start_replay(
            symbol="XAU/USD", mode="SELECT_BAR", start_ts=ts, timeframe=tf,
            update_interval=interval, reset_account=reset,
        )

    def _market(self, direction="LONG", sl=None, tp=None):
        mark = self.eng.mark_prices["XAU/USD"]
        return self.eng.trading.place_order(
            symbol="XAU/USD", direction=direction, order_type="MARKET", sizing_mode="MARGIN",
            size_value=Decimal("1000"), leverage=Decimal("10"), mark_price=mark,
            replay_ts=self.eng.clock.current_ts, timeframe=self.eng.clock.chart_timeframe,
            stop_loss=Decimal(str(sl)) if sl is not None else None,
            take_profit=Decimal(str(tp)) if tp is not None else None,
            mark_prices=self.eng.mark_prices,
        )

    # --- jumping to another bar -------------------------------------------------

    def test_jump_clears_open_positions_and_pending_orders(self):
        self._start(self.start_ts + 120 * 60, reset=True)
        self._market("LONG")
        self.eng.trading.place_order(
            symbol="XAU/USD", direction="LONG", order_type="LIMIT", sizing_mode="MARGIN",
            size_value=Decimal("1000"), leverage=Decimal("10"),
            mark_price=self.eng.mark_prices["XAU/USD"], replay_ts=self.eng.clock.current_ts,
            timeframe="1m", trigger_price=Decimal("3600"), mark_prices=self.eng.mark_prices,
        )
        self.assertEqual(len(self.eng.trading.positions), 1)
        self.assertEqual(len(self.eng.trading.pending_orders), 1)

        payload = self._start(self.start_ts + 30 * 60)  # jump back to an earlier bar
        self.assertEqual(self.eng.trading.positions, [])
        self.assertEqual(self.eng.trading.pending_orders, [])
        self.assertIn("notice", payload)

    def test_no_trade_can_exit_before_it_was_entered(self):
        self._start(self.start_ts + 200 * 60, reset=True)
        px = float(self.eng.mark_prices["XAU/USD"])
        self._market("LONG", sl=px - 0.3)  # prices rise in this dataset, so earlier bars touch this stop
        self._start(self.start_ts + 20 * 60)  # jump back before the entry
        for _ in range(60):
            self.eng.step_forward()
        for t in self.eng.trading.trades:
            self.assertGreaterEqual(t.exit_timestamp, t.entry_timestamp)

    def test_balance_equals_initial_plus_surviving_trades(self):
        self._start(self.start_ts + 10 * 60, reset=True)
        # Trade 1: open and close at a later bar, so it survives a jump to a point after it closes.
        self._market("LONG")
        for _ in range(5):
            self.eng.step_forward()
        pos = self.eng.trading.positions[0].position_id
        self.eng.trading.close_position(
            pos, exit_mark_price=self.eng.mark_prices["XAU/USD"], replay_ts=self.eng.clock.current_ts,
            session_id=self.eng.clock.session_id, update_interval=self.eng.clock.replay_update_interval,
        )
        # Trade 2: opened and left open, then the cursor jumps back.
        self._market("SHORT")
        self._start(self.start_ts + 60 * 60)  # after trade 1 closed, before trade 2 would be closed

        kept = self.eng.trading.trades
        self.assertEqual(len(kept), 1)
        expected = self.eng.trading.account.initial_capital + sum(Decimal(str(t.net_pnl)) for t in kept)
        self.assertEqual(self.eng.trading.account.current_balance, expected)

    def test_same_bar_restart_keeps_open_positions(self):
        self._start(self.start_ts + 90 * 60, reset=True)
        self._market("LONG")
        self._start(self.start_ts + 90 * 60)  # same symbol and bar, e.g. a window change
        self.assertEqual(len(self.eng.trading.positions), 1)

    def test_select_bar_requires_a_bar(self):
        with self.assertRaises(ValueError):
            self.eng.start_replay(symbol="XAU/USD", mode="SELECT_BAR", start_ts=None, timeframe="1m")

    # --- protective levels -------------------------------------------------------

    def test_long_stop_above_entry_is_rejected(self):
        self._start(self.start_ts + 60 * 60, reset=True)
        px = float(self.eng.mark_prices["XAU/USD"])
        with self.assertRaises(ValueError):
            self._market("LONG", sl=px + 5)

    def test_short_take_profit_above_entry_is_rejected(self):
        self._start(self.start_ts + 60 * 60, reset=True)
        px = float(self.eng.mark_prices["XAU/USD"])
        with self.assertRaises(ValueError):
            self._market("SHORT", tp=px + 5)

    def test_valid_bracket_is_accepted(self):
        self._start(self.start_ts + 60 * 60, reset=True)
        px = float(self.eng.mark_prices["XAU/USD"])
        self._market("LONG", sl=px - 5, tp=px + 5)
        self.assertEqual(len(self.eng.trading.positions), 1)

    # --- delta playback ----------------------------------------------------------

    def test_delta_step_carries_every_candle_since_previous_step(self):
        # 4h steps on a 15m chart move 16 candles at once, more than the 12-candle delta tail
        st = self._start(self.start_ts + 5 * 60, reset=True, interval="4h", tf="15m")
        merged = st["candles"]
        for _ in range(2):
            step = self.eng.step_forward(delta_only=True)
            delta = step["candles_delta"]
            first = delta[0]["time"]
            cut = len(merged)
            while cut > 0 and merged[cut - 1]["time"] >= first:
                cut -= 1
            merged = merged[:cut] + delta
            full = self.eng.get_state_payload()["candles"]
            self.assertEqual([c["time"] for c in merged], [c["time"] for c in full])


class TestTenCandleBarReplay(unittest.TestCase):
    """The exact scenario from the brief: 10 candles, tap the 5th, candles 1-5 stay and 6-10 disappear."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = MarketDataStore(data_dir=Path(self.tmp.name))
        self.start_ts = 1797595200
        self.store.import_dataframe("XAU/USD", build_1m_dataset(self.start_ts, 10), provider="unit_test")
        self.eng = ReplayEngine(self.store, initial_capital=Decimal("100000"))

    def tearDown(self):
        self.tmp.cleanup()

    def _full_times(self):
        return [int(t) for t in self.store.load_bars("XAU/USD")["time"].tolist()]

    def test_tapping_the_fifth_candle_keeps_first_five_and_hides_the_rest(self):
        full = self._full_times()
        self.assertEqual(len(full), 10)
        tapped = full[4]  # 5th candle
        st = self.eng.start_replay(symbol="XAU/USD", mode="SELECT_BAR", start_ts=tapped, timeframe="1m", reset_account=True)
        shown = [c["time"] for c in st["candles"]]
        self.assertEqual(shown, full[:5])          # candles 1-5 unchanged, nothing after the tap
        self.assertEqual(st["clock"]["current_ts"], tapped)
        self.assertEqual(len(self.store.load_bars("XAU/USD")), 10)  # underlying data is not deleted

    def test_trading_works_from_the_tapped_candle(self):
        full = self._full_times()
        st = self.eng.start_replay(symbol="XAU/USD", mode="SELECT_BAR", start_ts=full[4], timeframe="1m", reset_account=True)
        px = st["current_price"]
        buy = self.eng.trading.place_order(
            symbol="XAU/USD", direction="LONG", order_type="MARKET", sizing_mode="MARGIN",
            size_value=Decimal("1000"), leverage=Decimal("10"), mark_price=Decimal(str(px)),
            replay_ts=self.eng.clock.current_ts, timeframe="1m", mark_prices=self.eng.mark_prices,
        )
        self.assertEqual(buy["kind"], "POSITION")
        self.eng.step_forward()  # candle 6 becomes visible
        self.assertEqual(len(self.eng.get_state_payload()["candles"]), 6)
        sell = self.eng.trading.close_position(
            buy["position"]["position_id"], exit_mark_price=self.eng.mark_prices["XAU/USD"],
            replay_ts=self.eng.clock.current_ts, session_id=self.eng.clock.session_id,
            update_interval=self.eng.clock.replay_update_interval,
        )
        self.assertEqual(len(self.eng.trading.trades), 1)
        self.assertGreaterEqual(sell.exit_timestamp, sell.entry_timestamp)


if __name__ == "__main__":
    unittest.main()
