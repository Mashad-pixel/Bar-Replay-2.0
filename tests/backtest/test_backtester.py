import unittest
from decimal import Decimal

from app.backtest.backtester import BacktestConfig, ExitRule, run_backtest, validate_config
from app.backtest.conditions import ConditionGroup, normalize_condition
from app.market_data.instruments import get_instrument

START = 1_700_000_000
HOUR = 3600
HALF_SPREAD = get_instrument('XAU/USD').spread_assumption  # market fills pay half the spread
HALF = float(Decimal(HALF_SPREAD) / 2)


def bars(spec):
    """spec: list of (open, high, low, close). Times are consecutive hours from START."""
    return [
        {"time": START + i * HOUR, "open": o, "high": h, "low": l, "close": c, "volume": 1.0}
        for i, (o, h, l, c) in enumerate(spec)
    ]


def level_cross_long(level):
    return ConditionGroup([normalize_condition({"type": "price_level", "mode": "cross_above", "params": {"level": level}})], "AND")


def level_cross_short(level):
    return ConditionGroup([normalize_condition({"type": "price_level", "mode": "cross_below", "params": {"level": level}})], "AND")


def cfg_for(candles, **kw):
    base = dict(
        symbol="XAU/USD", timeframe="1h", start_ts=candles[0]["time"], end_ts=candles[-1]["time"],
        initial_capital=100_000.0, sizing_mode="FIXED_MARGIN", sizing_value=10_000.0, leverage=1.0,
        commission_pct=0.0, slippage_bps=0.0, direction="LONG",
        long_entry=level_cross_long(100.0), short_entry=ConditionGroup(), exit=ConditionGroup(),
        stop_loss=ExitRule(), take_profit=ExitRule(),
    )
    base.update(kw)
    return BacktestConfig(**base)


class TestTiming(unittest.TestCase):
    def test_signal_on_bar_k_fills_at_open_of_bar_k_plus_one(self):
        # Bar 2 closes above 100 (signal). Bar 3 opens at 105 and must be the fill reference.
        candles = bars([
            (99, 99.5, 98.5, 99),
            (99, 100.5, 98.8, 99.5),
            (99.5, 101.5, 99.2, 101),   # signal: close crosses above 100
            (105, 106, 104, 105.5),     # fill here, at open 105
            (105.5, 107, 105, 106),
        ])
        res = run_backtest(cfg_for(candles), candles)
        self.assertEqual(len(res["trades"]), 1)
        trade = res["trades"][0]
        self.assertEqual(trade["entry_timestamp"], candles[3]["time"])
        self.assertAlmostEqual(trade["entry_price"], 105.0 + HALF, delta=0.011)  # open + half spread

    def test_open_position_closes_at_final_close(self):
        candles = bars([(99, 99.5, 98.5, 99), (99, 101, 98.8, 100.5), (100.5, 102, 100, 101), (101, 103, 100.5, 102.5)])
        res = run_backtest(cfg_for(candles), candles)
        self.assertEqual(res["trades"][0]["closing_reason"], "END_OF_BACKTEST")
        self.assertAlmostEqual(res["trades"][0]["exit_price"], 102.5 - HALF, delta=0.011)  # close - half spread

    def test_no_order_is_placed_before_the_start_date(self):
        candles = bars([(99, 99.5, 98.5, 99), (99, 101, 98.8, 101), (101, 102, 100.5, 101.5), (101.5, 103, 101, 102), (102, 104, 101, 103)])
        cfg = cfg_for(candles, start_ts=candles[2]["time"])
        res = run_backtest(cfg, candles)
        self.assertEqual(res["bars"]["warmup"], 2)
        for t in res["trades"]:
            self.assertGreaterEqual(t["entry_timestamp"], candles[2]["time"])
        # The crossing on bar 1 happened during warmup, so nothing trades there.
        self.assertEqual(len(res["trades"]), 0)

    def test_short_signal_opens_a_short(self):
        candles = bars([(101, 101.5, 100.5, 101), (101, 101.2, 98.5, 99), (99, 99.5, 97, 98), (98, 99, 97.5, 98.5)])
        cfg = cfg_for(candles, direction="SHORT", long_entry=ConditionGroup(), short_entry=level_cross_short(100.0))
        res = run_backtest(cfg, candles)
        self.assertEqual(res["trades"][0]["direction"], "SHORT")
        self.assertEqual(res["trades"][0]["entry_timestamp"], candles[2]["time"])


class TestExecution(unittest.TestCase):
    def test_commission_is_charged_on_entry_and_exit_notional(self):
        candles = bars([(99, 99.5, 98.5, 99), (99, 101, 98.8, 101), (101, 102, 100.5, 101.5), (101.5, 103, 101, 102), (102, 104, 101, 103)])
        cfg = cfg_for(candles, commission_pct=0.02, sizing_mode="FIXED_NOTIONAL", sizing_value=10_000.0)
        res = run_backtest(cfg, candles)
        t = res["trades"][0]
        rate = 0.02 / 100
        # The engine charges the opening fee on notional and the closing fee on margin * leverage (1x here).
        expected_open = round(10_000.0 * rate, 2)
        self.assertAlmostEqual(t["opening_fees"], expected_open, delta=0.02)
        self.assertAlmostEqual(t["closing_fees"], round(10_000.0 * rate, 2), delta=0.03)
        self.assertAlmostEqual(t["fees"], t["opening_fees"] + t["closing_fees"], places=2)

    def test_slippage_worsens_the_entry_price(self):
        candles = bars([(99, 99.5, 98.5, 99), (99, 101, 98.8, 101), (101, 102, 100.5, 101.5), (101.5, 103, 101, 102)])
        clean = run_backtest(cfg_for(candles, slippage_bps=0.0), candles)["trades"][0]
        slipped = run_backtest(cfg_for(candles, slippage_bps=50.0), candles)["trades"][0]
        self.assertGreater(slipped["entry_price"], clean["entry_price"])
        self.assertGreater(slipped["slippage_cost"], 0.0)

    def test_stop_hit_without_gap_fills_near_the_stop(self):
        candles = bars([
            (99, 99.5, 98.5, 99), (99, 101, 98.8, 101),
            (101, 101.5, 100.5, 101),          # entry at 101
            (101, 101.2, 96.5, 97),            # low pierces the 98 stop, open is above it
        ])
        cfg = cfg_for(candles, stop_loss=ExitRule("percent", 3.0))  # stop at 101 * 0.97 = 97.97... from open 101
        t = run_backtest(cfg, candles)["trades"][0]
        self.assertEqual(t["closing_reason"], "STOP_LOSS")
        stop = t["initial_stop_loss"]
        self.assertAlmostEqual(t["exit_price"], stop - HALF, delta=0.011)  # stop - half spread

    def test_gapped_stop_fills_at_the_open_not_the_stop(self):
        candles = bars([
            (99, 99.5, 98.5, 99), (99, 101, 98.8, 101),
            (101, 101.5, 100.5, 101),          # entry at open 101 for bar 3
            (95, 95.5, 94, 94.5),              # gap down: opens far below the stop
            (94.5, 95, 94, 94.5),
        ])
        cfg = cfg_for(candles, stop_loss=ExitRule("percent", 2.0))
        t = run_backtest(cfg, candles)["trades"][0]
        self.assertEqual(t["closing_reason"], "STOP_LOSS")
        self.assertAlmostEqual(t["exit_price"], 95.0 - HALF, delta=0.011)  # the open - half spread, worse than the stop
        self.assertLess(t["exit_price"], t["initial_stop_loss"])

    def test_take_profit_fills_at_the_level(self):
        candles = bars([
            (99, 99.5, 98.5, 99), (99, 101, 98.8, 101),
            (101, 101.5, 100.5, 101),
            (101, 106, 100.8, 105),            # high reaches the 104 target
        ])
        cfg = cfg_for(candles, take_profit=ExitRule("percent", 3.0))
        t = run_backtest(cfg, candles)["trades"][0]
        self.assertEqual(t["closing_reason"], "TAKE_PROFIT")
        self.assertAlmostEqual(t["exit_price"], t["take_profit"], places=6)

    def test_net_profit_equals_sum_of_trade_pnl(self):
        candles = bars([
            (99, 99.5, 98.5, 99), (99, 101, 98.8, 101), (101, 101.5, 99, 99.5), (99.5, 100.5, 98, 99),
            (99, 101.5, 98.5, 101), (101, 102, 100.5, 101.5), (101.5, 103, 101, 102.5), (102.5, 103, 102, 102.8),
        ])
        cfg = cfg_for(candles, commission_pct=0.02, slippage_bps=2.0, stop_loss=ExitRule("percent", 2.0), take_profit=ExitRule("percent", 3.0))
        res = run_backtest(cfg, candles)
        total = sum(t["net_pnl"] for t in res["trades"])
        self.assertAlmostEqual(res["metrics"]["net_profit"], round(total, 2), delta=0.02)
        self.assertGreaterEqual(res["metrics"]["total_trades"], 2)

    def test_reversal_closes_opposite_side_then_opens(self):
        candles = bars([
            (99, 99.5, 98.5, 99), (99, 101, 98.8, 101),       # long signal on bar 1
            (101, 101.5, 100.5, 101), (101, 101.2, 98.5, 99),  # short signal on bar 3 (price_level below 100)
            (99, 99.5, 97, 98), (98, 98.5, 97.5, 98.2),
        ])
        cfg = cfg_for(candles, direction="BOTH", long_entry=level_cross_long(100.0), short_entry=level_cross_short(100.0))
        res = run_backtest(cfg, candles)
        directions = [t["direction"] for t in res["trades"]]
        self.assertEqual(directions[:2], ["LONG", "SHORT"])
        self.assertEqual(res["trades"][0]["closing_reason"], "SIGNAL_EXIT")

    def test_insufficient_margin_is_rejected_not_silently_resized(self):
        candles = bars([(99, 99.5, 98.5, 99), (99, 101, 98.8, 101), (101, 102, 100.5, 101.5), (101.5, 103, 101, 102)])
        cfg = cfg_for(candles, sizing_mode="FIXED_MARGIN", sizing_value=5_000_000.0)
        res = run_backtest(cfg, candles)
        self.assertEqual(res["trades"], [])
        self.assertEqual(res["metrics"]["rejected_orders"], 1)
        self.assertIn("Insufficient available margin", res["rejected_orders"][0]["reason"])

    def test_conflicting_entry_signals_place_no_order(self):
        candles = bars([(99, 99.5, 98.5, 99), (99, 101, 98.8, 101), (101, 101.2, 100.2, 100.5), (100.5, 101, 100.5, 100.8)])
        both = dict(direction="BOTH", long_entry=ConditionGroup([normalize_condition({"type": "price_level", "mode": "above", "params": {"level": 100}})], "AND"),
                    short_entry=ConditionGroup([normalize_condition({"type": "price_level", "mode": "above", "params": {"level": 99}})], "AND"))
        res = run_backtest(cfg_for(candles, **both), candles)
        self.assertEqual(res["trades"], [])
        self.assertTrue(any("same bar" in r["reason"] for r in res["rejected_orders"]))

    def test_drawdown_is_mark_to_market(self):
        candles = bars([(99, 99.5, 98.5, 99), (99, 101, 98.8, 101), (101, 101.5, 100.5, 101), (101, 101.5, 90, 91), (91, 92, 90, 91.5)])
        res = run_backtest(cfg_for(candles), candles)
        self.assertGreater(res["metrics"]["max_drawdown_usd"], 0)
        self.assertTrue(all(p["drawdown_pct"] >= 0 for p in res["drawdown_curve"]))


class TestValidation(unittest.TestCase):
    def base(self, **kw):
        candles = bars([(99, 99.5, 98.5, 99), (99, 101, 98.8, 101), (101, 102, 100.5, 101.5)])
        return cfg_for(candles, **kw)

    def test_rejects_bad_settings_with_clear_messages(self):
        cases = [
            (dict(timeframe="3m"), "Unsupported timeframe"),
            (dict(symbol="NOPE/XXX"), "Unsupported instrument"),
            (dict(end_ts=0), "Start date must be before end date"),
            (dict(initial_capital=0), "Starting capital"),
            (dict(sizing_mode="YOLO"), "Sizing mode"),
            (dict(sizing_mode="PERCENT_EQUITY", sizing_value=150), "exceed 100%"),
            (dict(leverage=500), "Leverage"),
            (dict(commission_pct=5), "Commission"),
            (dict(slippage_bps=500), "Slippage"),
            (dict(direction="SIDEWAYS"), "Direction"),
            (dict(direction="LONG", long_entry=ConditionGroup()), "at least one long entry"),
            (dict(direction="SHORT", short_entry=ConditionGroup()), "at least one short entry"),
            (dict(stop_loss=ExitRule("percent", 150)), "Stop-loss percent"),
            (dict(take_profit=ExitRule("points", -1)), "Take-profit distance"),
        ]
        for overrides, msg in cases:
            cfg = self.base(**overrides)
            with self.assertRaisesRegex(ValueError, msg, msg=str(overrides)):
                validate_config(cfg)

    def test_valid_config_passes(self):
        cfg = validate_config(self.base())
        self.assertEqual(cfg.symbol, "XAU/USD")


class TestPrefixStability(unittest.TestCase):
    """Trades that closed before a data cut must be identical when the future is removed."""

    def test_truncating_the_future_does_not_change_earlier_trades(self):
        import numpy as np
        rng = np.random.default_rng(11)
        closes = 100 * np.cumprod(1 + rng.normal(0, 0.012, 260))
        candles = []
        prev = closes[0]
        for i, c in enumerate(closes):
            o = prev
            candles.append({"time": START + i * HOUR, "open": o, "high": max(o, c) + 0.6, "low": min(o, c) - 0.6, "close": float(c), "volume": 1.0})
            prev = c
        cond_long = ConditionGroup([normalize_condition({"type": "ema_cross", "mode": "cross_above", "params": {"fast": 5, "slow": 13}})], "AND")
        cond_exit = ConditionGroup([normalize_condition({"type": "ema_cross", "mode": "cross_below", "params": {"fast": 5, "slow": 13}})], "AND")
        cfg = cfg_for(candles, long_entry=cond_long, exit=cond_exit, sizing_mode="PERCENT_EQUITY", sizing_value=20,
                      leverage=3, commission_pct=0.02, slippage_bps=2, stop_loss=ExitRule("percent", 2.5), take_profit=ExitRule("percent", 4))
        full = run_backtest(cfg, candles)
        cut = 180
        truncated_cfg = cfg_for(candles[:cut], long_entry=cond_long, exit=cond_exit, sizing_mode="PERCENT_EQUITY", sizing_value=20,
                                leverage=3, commission_pct=0.02, slippage_bps=2, stop_loss=ExitRule("percent", 2.5), take_profit=ExitRule("percent", 4))
        partial = run_backtest(truncated_cfg, candles[:cut])
        boundary = candles[cut - 1]["time"]
        early_full = [t for t in full["trades"] if t["exit_timestamp"] < boundary]
        early_partial = [t for t in partial["trades"] if t["exit_timestamp"] < boundary]
        self.assertGreater(len(early_full), 0)
        self.assertEqual(len(early_full), len(early_partial))
        for a, b in zip(early_full, early_partial):
            self.assertEqual(a["entry_timestamp"], b["entry_timestamp"])
            self.assertEqual(a["exit_timestamp"], b["exit_timestamp"])
            self.assertAlmostEqual(a["entry_price"], b["entry_price"], places=6)
            self.assertAlmostEqual(a["exit_price"], b["exit_price"], places=6)
            self.assertAlmostEqual(a["net_pnl"], b["net_pnl"], places=2)


if __name__ == "__main__":
    unittest.main()
