import unittest

import numpy as np

from app.backtest.conditions import (
    CONDITION_CATALOG,
    ConditionGroup,
    evaluate_condition,
    evaluate_group,
    max_lookback_bars,
    normalize_condition,
)


def random_candles(n=420, seed=3, start=1_700_000_000, step=3600):
    rng = np.random.default_rng(seed)
    closes = 100.0 * np.cumprod(1.0 + rng.normal(0.0, 0.01, n))
    candles = []
    prev = closes[0]
    for i, c in enumerate(closes):
        o = prev
        candles.append({"time": start + i * step, "open": o, "high": max(o, c) + 0.2, "low": min(o, c) - 0.2,
                        "close": float(c), "volume": 1.0})
        prev = c
    return candles


CAUSAL_CASES = [
    {"type": "ema_cross", "mode": "cross_above", "params": {"fast": 9, "slow": 21}},
    {"type": "sma_cross", "mode": "above", "params": {"fast": 10, "slow": 30}},
    {"type": "macd_cross", "mode": "cross_below", "params": {"fast": 12, "slow": 26, "signal": 9}},
    {"type": "rsi", "mode": "below", "params": {"period": 14, "level": 35}},
    {"type": "rsi", "mode": "cross_above", "params": {"period": 14, "level": 65}},
    {"type": "bollinger", "mode": "close_below_lower", "params": {"period": 20, "std": 2}},
    {"type": "bollinger", "mode": "cross_below_upper", "params": {"period": 20, "std": 2}},
    {"type": "price_level", "mode": "cross_above", "params": {"level": 101.0}},
]


class TestCausality(unittest.TestCase):
    """A signal at bar i must not change when later bars are removed (no look-ahead)."""

    def test_every_condition_is_unchanged_by_future_bars(self):
        candles = random_candles()
        closes = np.array([c["close"] for c in candles])
        for raw in CAUSAL_CASES:
            cond = normalize_condition(raw)
            full = evaluate_condition(candles, cond, closes)
            for k in (120, 250, 333, 400):
                prefix = evaluate_condition(candles[:k], cond, closes[:k])
                self.assertTrue(
                    np.array_equal(full[:k], prefix),
                    f"{cond['type']}/{cond['mode']} changed when future bars were removed at {k}",
                )

    def test_signals_fire_at_least_once_on_random_walk(self):
        candles = random_candles()
        for raw in CAUSAL_CASES:
            cond = normalize_condition(raw)
            self.assertGreater(int(evaluate_condition(candles, cond).sum()), 0, f"{cond['type']}/{cond['mode']} never fires")


class TestCrossSemantics(unittest.TestCase):
    def test_price_level_cross_above_fires_only_on_the_crossing_bar(self):
        closes = [99, 100, 101, 102, 100, 101.5]
        candles = [{"time": i * 3600, "open": c, "high": c, "low": c, "close": c} for i, c in enumerate(closes)]
        cond = normalize_condition({"type": "price_level", "mode": "cross_above", "params": {"level": 100.5}})
        fired = evaluate_condition(candles, cond).tolist()
        self.assertEqual(fired, [False, False, True, False, False, True])

    def test_state_mode_fires_on_every_bar_above_level(self):
        closes = [99, 101, 102]
        candles = [{"time": i * 3600, "open": c, "high": c, "low": c, "close": c} for i, c in enumerate(closes)]
        cond = normalize_condition({"type": "price_level", "mode": "above", "params": {"level": 100}})
        self.assertEqual(evaluate_condition(candles, cond).tolist(), [False, True, True])


class TestLogic(unittest.TestCase):
    def setUp(self):
        self.candles = random_candles()
        self.a = normalize_condition({"type": "price_level", "mode": "above", "params": {"level": 100}})
        self.b = normalize_condition({"type": "price_level", "mode": "below", "params": {"level": 104}})
        self.ra = evaluate_condition(self.candles, self.a)
        self.rb = evaluate_condition(self.candles, self.b)

    def test_and_requires_every_condition(self):
        g = ConditionGroup([self.a, self.b], "AND")
        self.assertTrue(np.array_equal(evaluate_group(self.candles, g), self.ra & self.rb))

    def test_or_requires_any_condition(self):
        g = ConditionGroup([self.a, self.b], "OR")
        self.assertTrue(np.array_equal(evaluate_group(self.candles, g), self.ra | self.rb))

    def test_empty_group_never_fires(self):
        self.assertFalse(evaluate_group(self.candles, ConditionGroup([], "AND")).any())


class TestValidation(unittest.TestCase):
    def test_unknown_type_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unknown condition type"):
            normalize_condition({"type": "magic"})

    def test_invalid_mode_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "not valid"):
            normalize_condition({"type": "rsi", "mode": "close_below_lower", "params": {}})

    def test_fast_equal_slow_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "must differ"):
            normalize_condition({"type": "ema_cross", "params": {"fast": 10, "slow": 10}})

    def test_out_of_range_and_non_integer_parameters_are_rejected(self):
        with self.assertRaisesRegex(ValueError, "between"):
            normalize_condition({"type": "rsi", "params": {"level": 150}})
        with self.assertRaisesRegex(ValueError, "whole number"):
            normalize_condition({"type": "ema_cross", "params": {"fast": 9.5, "slow": 21}})
        with self.assertRaisesRegex(ValueError, "number"):
            normalize_condition({"type": "price_level", "params": {"level": "abc"}})

    def test_defaults_are_filled_and_catalogue_is_complete(self):
        cond = normalize_condition({"type": "macd_cross"})
        self.assertEqual(cond["params"], {"fast": 12, "slow": 26, "signal": 9})
        self.assertEqual(cond["mode"], CONDITION_CATALOG["macd_cross"]["default_mode"])
        for key, cat in CONDITION_CATALOG.items():
            normalize_condition({"type": key})  # every catalogued type validates with its defaults

    def test_max_lookback_has_a_floor(self):
        self.assertGreaterEqual(max_lookback_bars([normalize_condition({"type": "price_level"})]), 30)


if __name__ == "__main__":
    unittest.main()
