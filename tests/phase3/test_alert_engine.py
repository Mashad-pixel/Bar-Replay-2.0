import unittest

import numpy as np

from app.indicators.indicator_engine import compute_indicator
from app.price_alerts.conditions import ConditionError, condition_fires, validate_condition
from app.price_alerts.engine import evaluate_alert
from tests.phase3.helpers import candles_from_closes

T0 = 1_700_000_000
STEP = 900


def bar(i, o, h, l, c):
    return {"time": T0 + i * STEP, "open": float(o), "high": float(h), "low": float(l), "close": float(c), "volume": 100.0}


def alert(cond, **extra):
    base = {
        "id": "ALT-T", "name": "t", "symbol": "XAU/USD", "timeframe": "15m", "condition": validate_condition(cond),
        "expires_at": None, "cooldown_sec": 0, "reference_price": None, "last_fired_at": None, "repeat_alert": True,
    }
    base.update(extra)
    return base


def run(a, candles, eval_through, fired=None, now=0, mode="REPLAY"):
    return evaluate_alert(a, candles, mode, eval_through, set() if fired is None else fired, now)


class TestConditionValidation(unittest.TestCase):
    def test_accepts_each_supported_type(self):
        samples = [
            {"type": "PRICE_CROSS_ABOVE", "level": 3500},
            {"type": "PRICE_CROSS_BELOW", "level": 3500},
            {"type": "PRICE_REACH", "level": 3500},
            {"type": "PCT_MOVE", "percent": 1.5, "direction": "UP"},
            {"type": "RSI_CROSS", "period": 14, "level": 70, "direction": "ABOVE"},
            {"type": "EMA_CROSS", "fast": 9, "slow": 21, "direction": "ABOVE"},
            {"type": "SMA_CROSS", "fast": 20, "slow": 50, "direction": "BELOW"},
            {"type": "MACD_CROSS", "fast": 12, "slow": 26, "signal": 9, "direction": "ABOVE"},
            {"type": "BOLLINGER_BREAK", "period": 20, "std": 2, "band": "LOWER"},
        ]
        for s in samples:
            with self.subTest(s["type"]):
                validate_condition(s)

    def test_rejects_bad_input(self):
        bad = [
            {"type": "PRICE_CROSS_ABOVE"},
            {"type": "PRICE_CROSS_ABOVE", "level": -1},
            {"type": "PRICE_REACH", "level": float("inf")},
            {"type": "PCT_MOVE", "percent": 0, "direction": "UP"},
            {"type": "PCT_MOVE", "percent": 5, "direction": "SIDEWAYS"},
            {"type": "RSI_CROSS", "period": 14, "level": 120, "direction": "ABOVE"},
            {"type": "EMA_CROSS", "fast": 21, "slow": 9, "direction": "ABOVE"},
            {"type": "MACD_CROSS", "fast": 26, "slow": 12, "signal": 9, "direction": "ABOVE"},
            {"type": "BOLLINGER_BREAK", "period": 20, "std": 9, "band": "UPPER"},
            {"type": "DROP_TABLE"},
            "not an object",
        ]
        for raw in bad:
            with self.subTest(raw):
                with self.assertRaises(ConditionError):
                    validate_condition(raw)


class TestConditionDetection(unittest.TestCase):
    def test_price_cross_above_fires_on_the_crossing_bar_only(self):
        c = candles_from_closes([9, 11, 12, 9, 11])
        fires = condition_fires(validate_condition({"type": "PRICE_CROSS_ABOVE", "level": 10}), c)
        self.assertEqual(list(fires), [False, True, False, False, True])

    def test_price_cross_below(self):
        c = candles_from_closes([11, 9, 8, 12])
        fires = condition_fires(validate_condition({"type": "PRICE_CROSS_BELOW", "level": 10}), c)
        self.assertEqual(list(fires), [False, True, False, False])

    def test_price_reach_is_edge_triggered_on_first_touch(self):
        c = [bar(0, 5, 5.5, 4.5, 5), bar(1, 5, 10.2, 4.8, 10), bar(2, 10, 10.5, 9.5, 10),
             bar(3, 5, 5.5, 4.5, 5), bar(4, 5, 10.5, 4.5, 10)]
        fires = condition_fires(validate_condition({"type": "PRICE_REACH", "level": 10}), c)
        self.assertEqual(list(fires), [False, True, False, False, True])

    def test_pct_move_uses_reference_price(self):
        c = candles_from_closes([100, 101, 106, 104])
        cond = validate_condition({"type": "PCT_MOVE", "percent": 5, "direction": "UP"})
        self.assertEqual(list(condition_fires(cond, c, reference_price=100.0)), [False, False, True, False])
        self.assertFalse(condition_fires(cond, c, reference_price=None).any())

    def test_pct_move_down_and_any(self):
        c = candles_from_closes([100, 94, 96])
        down = validate_condition({"type": "PCT_MOVE", "percent": 5, "direction": "DOWN"})
        any_ = validate_condition({"type": "PCT_MOVE", "percent": 5, "direction": "ANY"})
        self.assertEqual(list(condition_fires(down, c, 100.0)), [False, True, False])
        self.assertEqual(list(condition_fires(any_, c, 100.0)), [False, True, False])

    def test_indicator_conditions_match_manual_crossings_of_the_same_series(self):
        closes = [100 + 6 * np.sin(i / 3.5) for i in range(150)]
        c = candles_from_closes(closes)

        def manual(a, b, direction):
            out = []
            for i in range(1, len(c)):
                vals = (a[i - 1], b[i - 1], a[i], b[i])
                if any(v is None for v in vals):
                    out.append(False)
                elif direction == "ABOVE":
                    out.append(vals[0] <= vals[1] and vals[2] > vals[3])
                else:
                    out.append(vals[0] >= vals[1] and vals[2] < vals[3])
            return [False] + out

        def series(name, params, key):
            return [p["value"] for p in compute_indicator(c, name, params, True)["series"][key]]

        ema_f, ema_s = series("EMA", {"period": 5}, "ema"), series("EMA", {"period": 13}, "ema")
        got = condition_fires(validate_condition({"type": "EMA_CROSS", "fast": 5, "slow": 13, "direction": "BELOW"}), c)
        self.assertEqual(list(got), manual(ema_f, ema_s, "BELOW"))
        self.assertTrue(got.any())

        rsi = series("RSI", {"period": 14}, "rsi")
        got = condition_fires(validate_condition({"type": "RSI_CROSS", "period": 14, "level": 60, "direction": "ABOVE"}), c)
        self.assertEqual(list(got), manual(rsi, [60.0] * len(c), "ABOVE"))

        macd = series("MACD", {"fast": 12, "slow": 26, "signal": 9}, "macd")
        sig = series("MACD", {"fast": 12, "slow": 26, "signal": 9}, "signal")
        got = condition_fires(validate_condition({"type": "MACD_CROSS", "fast": 12, "slow": 26, "signal": 9, "direction": "ABOVE"}), c)
        self.assertEqual(list(got), manual(macd, sig, "ABOVE"))

        upper = series("BOLLINGER", {"period": 20, "std": 2.0}, "upper")
        got = condition_fires(validate_condition({"type": "BOLLINGER_BREAK", "period": 20, "std": 2, "band": "UPPER"}), c)
        self.assertEqual(list(got), manual([x["close"] for x in c], upper, "ABOVE"))


class TestEngineBehaviour(unittest.TestCase):
    cross = {"type": "PRICE_CROSS_ABOVE", "level": 10}

    def test_first_evaluation_is_a_baseline_and_never_reports_history(self):
        a = alert(self.cross)
        out = run(a, candles_from_closes([9, 11]), eval_through=None)
        self.assertEqual(out.events, [])
        self.assertEqual(out.eval_through, T0 + STEP)

    def test_new_crossing_fires_once_and_not_while_price_stays_above(self):
        a = alert(self.cross)
        base = run(a, candles_from_closes([9]), None)
        first = run(a, candles_from_closes([9, 11, 12, 13]), base.eval_through)
        self.assertEqual([e["bar_time"] for e in first.events], [T0 + STEP])
        self.assertEqual(first.events[0]["mode"], "REPLAY")
        second = run(a, candles_from_closes([9, 11, 12, 13, 14]), first.eval_through)
        self.assertEqual(second.events, [])

    def test_cooldown_suppresses_a_second_crossing_inside_the_window(self):
        closes = [9, 11, 9, 11]
        within = run(alert(self.cross, cooldown_sec=3600), candles_from_closes(closes), T0)
        self.assertEqual(len(within.events), 1)
        self.assertEqual(within.events[0]["bar_time"], T0 + STEP)
        outside = run(alert(self.cross, cooldown_sec=1000), candles_from_closes(closes), T0)
        self.assertEqual([e["bar_time"] for e in outside.events], [T0 + STEP, T0 + 3 * STEP])

    def test_crossing_inside_cooldown_is_consumed_not_deferred(self):
        # Bars: crossings at index 1, 3 (inside the cooldown, suppressed), 5 (suppressed) and 7 (after it).
        a = alert(self.cross, cooldown_sec=5000)
        out1 = run(a, candles_from_closes([9, 11, 9, 11]), T0)
        self.assertEqual([e["bar_time"] for e in out1.events], [T0 + STEP])
        a["last_fired_at"] = out1.last_fired_at
        out2 = run(a, candles_from_closes([9, 11, 9, 11, 9, 11, 9, 11, 9]), out1.eval_through)
        # Bar 5 was suppressed and must never reappear later; only the fresh crossing at bar 7 fires.
        self.assertEqual([e["bar_time"] for e in out2.events], [T0 + 7 * STEP])

    def test_cooldown_boundary_is_inclusive(self):
        a = alert(self.cross, cooldown_sec=3600)
        a["last_fired_at"] = T0 + STEP
        out = run(a, candles_from_closes([9, 11, 9, 11, 9, 11]), eval_through=T0 + 3 * STEP)
        # Crossing at bar 5 is exactly 3600s after the last fire, so it is allowed.
        self.assertEqual([e["bar_time"] for e in out.events], [T0 + 5 * STEP])

    def test_expiry_stops_events_at_and_after_the_expiry_bar(self):
        expires = T0 + 2 * STEP
        a = alert(self.cross, expires_at=expires)
        out = run(a, candles_from_closes([9, 11, 9, 11]), T0)
        self.assertEqual([e["bar_time"] for e in out.events], [T0 + STEP])
        self.assertTrue(out.expired)

    def test_non_repeating_alert_stops_after_its_first_event(self):
        a = alert(self.cross, repeat_alert=False)
        out = run(a, candles_from_closes([9, 11, 9, 11]), T0)
        self.assertEqual(len(out.events), 1)
        self.assertTrue(out.stopped)

    def test_rewinding_the_cursor_never_fires(self):
        a = alert(self.cross)
        out = run(a, candles_from_closes([9, 11]), eval_through=T0 + 5 * STEP)
        self.assertEqual(out.events, [])
        self.assertEqual(out.eval_through, T0 + STEP)

    def test_bars_already_notified_are_not_notified_again(self):
        a = alert(self.cross)
        out = run(a, candles_from_closes([9, 11]), eval_through=T0, fired={T0 + STEP})
        self.assertEqual(out.events, [])

    def test_no_candles_changes_nothing(self):
        out = run(alert(self.cross), [], eval_through=T0)
        self.assertEqual(out.events, [])
        self.assertEqual(out.eval_through, T0)

    def test_percent_reference_is_kept_across_evaluations(self):
        a = alert({"type": "PCT_MOVE", "percent": 5, "direction": "UP"}, reference_price=100.0)
        out = run(a, candles_from_closes([100, 101, 106]), eval_through=T0)
        self.assertEqual(out.reference_price, 100.0)
        self.assertEqual(len(out.events), 1)


if __name__ == "__main__":
    unittest.main()
