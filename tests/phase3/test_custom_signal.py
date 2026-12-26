import math
import unittest

from app.indicators.custom_signal import CustomSignalError, compute_custom_signal, summarize_signal, validate_signal_config
from app.indicators.indicator_engine import compute_indicator
from tests.phase3.helpers import candles_from_closes


def _cfg(conditions, logic="AND", name="Test signal"):
    return {"name": name, "logic": logic, "conditions": conditions}


def _ema_cross_cfg(fast=3, slow=8):
    return _cfg([{
        "lhs": {"kind": "indicator", "indicator": "EMA", "params": {"period": fast}},
        "op": "crosses_above",
        "rhs": {"kind": "indicator", "indicator": "EMA", "params": {"period": slow}},
    }])


class TestValidation(unittest.TestCase):
    def test_valid_config_is_normalized_with_defaults(self):
        cfg = validate_signal_config(_cfg([{
            "lhs": {"kind": "indicator", "indicator": "rsi"},
            "op": "below",
            "rhs": {"kind": "value", "value": 30},
        }]))
        cond = cfg["conditions"][0]
        self.assertEqual(cond["lhs"]["indicator"], "RSI")
        self.assertEqual(cond["lhs"]["params"], {"period": 14})
        self.assertEqual(cond["lhs"]["output"], "rsi")
        self.assertEqual(cond["rhs"], {"kind": "value", "value": 30.0})

    def test_rejections(self):
        base_cond = {"lhs": {"kind": "price"}, "op": "above", "rhs": {"kind": "value", "value": 1}}
        bad = {
            "empty name": {"name": "", "conditions": [base_cond]},
            "too many conditions": {"name": "x", "conditions": [base_cond] * 7},
            "no conditions": {"name": "x", "conditions": []},
            "unknown logic": {"name": "x", "logic": "XOR", "conditions": [base_cond]},
            "constant on left": {"name": "x", "conditions": [{"lhs": {"kind": "value", "value": 1}, "op": "above", "rhs": {"kind": "price"}}]},
            "unknown indicator (code injection attempt)": {"name": "x", "conditions": [{"lhs": {"kind": "indicator", "indicator": "__import__('os')"}, "op": "above", "rhs": {"kind": "price"}}]},
            "unknown parameter": {"name": "x", "conditions": [{"lhs": {"kind": "indicator", "indicator": "RSI", "params": {"period": 14, "__class__": 1}}, "op": "above", "rhs": {"kind": "price"}}]},
            "MACD fast >= slow": {"name": "x", "conditions": [{"lhs": {"kind": "indicator", "indicator": "MACD", "params": {"fast": 26, "slow": 12}}, "op": "above", "rhs": {"kind": "price"}}]},
            "non-finite constant": {"name": "x", "conditions": [{"lhs": {"kind": "price"}, "op": "above", "rhs": {"kind": "value", "value": float("nan")}}]},
            "boolean as number": {"name": "x", "conditions": [{"lhs": {"kind": "price"}, "op": "above", "rhs": {"kind": "value", "value": True}}]},
            "unknown operator": {"name": "x", "conditions": [{"lhs": {"kind": "price"}, "op": "eval", "rhs": {"kind": "price"}}]},
            "period out of range": {"name": "x", "conditions": [{"lhs": {"kind": "indicator", "indicator": "EMA", "params": {"period": 0}}, "op": "above", "rhs": {"kind": "price"}}]},
            "fractional period": {"name": "x", "conditions": [{"lhs": {"kind": "indicator", "indicator": "EMA", "params": {"period": 10.5}}, "op": "above", "rhs": {"kind": "price"}}]},
            "unknown output": {"name": "x", "conditions": [{"lhs": {"kind": "indicator", "indicator": "EMA", "output": "upper"}, "op": "above", "rhs": {"kind": "price"}}]},
        }
        for label, raw in bad.items():
            with self.subTest(label):
                with self.assertRaises(CustomSignalError):
                    validate_signal_config(raw)


class TestEvaluation(unittest.TestCase):
    def test_price_above_level_matches_closes(self):
        closes = [9, 9.5, 10.5, 11, 9]
        candles = candles_from_closes(closes)
        cfg = _cfg([{"lhs": {"kind": "price"}, "op": "above", "rhs": {"kind": "value", "value": 10}}])
        out = compute_custom_signal(candles, {"config": cfg})
        values = [p["value"] for p in out["series"]["signal"]]
        self.assertEqual(values, [0.0, 0.0, 1.0, 1.0, 0.0])
        self.assertEqual(out["pane"], "oscillator")
        self.assertEqual(out["name"], "CUSTOM_SIGNAL")

    def test_ema_crossover_matches_manual_crossing_of_the_same_series(self):
        closes = [100 + 5 * math.sin(i / 4) for i in range(120)]
        candles = candles_from_closes(closes)
        cfg = validate_signal_config(_ema_cross_cfg(3, 8))
        out = compute_custom_signal(candles, {"config": cfg})
        fast = [p["value"] for p in compute_indicator(candles, "EMA", {"period": 3}, True)["series"]["ema"]]
        slow = [p["value"] for p in compute_indicator(candles, "EMA", {"period": 8}, True)["series"]["ema"]]
        expected_fires = [
            i for i in range(1, len(candles))
            if fast[i - 1] is not None and slow[i - 1] is not None and fast[i] is not None and slow[i] is not None
            and fast[i - 1] <= slow[i - 1] and fast[i] > slow[i]
        ]
        self.assertGreater(len(expected_fires), 0)
        summary = summarize_signal(cfg, candles)
        # A single crossover condition turns on exactly at its crossings, so counts must match exactly.
        self.assertEqual(summary["signal_count"], len(expected_fires))
        # Every fire of the crossover is a point where the combined rule turns on.
        values = [p["value"] for p in out["series"]["signal"]]
        for i in expected_fires:
            self.assertEqual(values[i], 1.0)

    def test_warmup_is_empty_not_zero(self):
        candles = candles_from_closes([float(i) for i in range(1, 40)])
        cfg = validate_signal_config(_cfg([{
            "lhs": {"kind": "indicator", "indicator": "SMA", "params": {"period": 20}},
            "op": "below",
            "rhs": {"kind": "price"},
        }]))
        values = [p["value"] for p in compute_custom_signal(candles, {"config": cfg})["series"]["signal"]]
        self.assertTrue(all(v is None for v in values[:19]))
        self.assertIsNotNone(values[19])

    def test_and_versus_or_logic(self):
        closes = [5, 15, 15, 5]
        candles = candles_from_closes(closes)
        above_10 = {"lhs": {"kind": "price"}, "op": "above", "rhs": {"kind": "value", "value": 10}}
        below_12 = {"lhs": {"kind": "price"}, "op": "below", "rhs": {"kind": "value", "value": 12}}
        and_vals = [p["value"] for p in compute_custom_signal(candles, {"config": _cfg([above_10, below_12], "AND")})["series"]["signal"]]
        or_vals = [p["value"] for p in compute_custom_signal(candles, {"config": _cfg([above_10, below_12], "OR")})["series"]["signal"]]
        self.assertEqual(and_vals, [0.0, 0.0, 0.0, 0.0])
        self.assertEqual(or_vals, [1.0, 1.0, 1.0, 1.0])

    def test_summary_counts_turn_on_events_only(self):
        closes = [1, 3, 3, 1, 3, 1]
        candles = candles_from_closes(closes)
        cfg = validate_signal_config(_cfg([{"lhs": {"kind": "price"}, "op": "above", "rhs": {"kind": "value", "value": 2}}]))
        summary = summarize_signal(cfg, candles)
        self.assertEqual(summary["signal_count"], 2)
        self.assertEqual(summary["current_state"], "NOT_HOLDING")
        self.assertEqual(summary["last_signal_time"], candles[4]["time"])

    def test_engine_dispatch_and_empty_input(self):
        cfg = validate_signal_config(_cfg([{"lhs": {"kind": "price"}, "op": "above", "rhs": {"kind": "value", "value": 0}}]))
        self.assertEqual(compute_indicator([], "CUSTOM_SIGNAL", {"config": cfg})["series"], {})
        res = compute_indicator(candles_from_closes([1.0, 2.0]), "CUSTOM_SIGNAL", {"config": cfg}, visible=True)
        self.assertEqual(res["name"], "CUSTOM_SIGNAL")

    def test_invalid_config_on_dispatch_is_rejected(self):
        with self.assertRaises(CustomSignalError):
            compute_indicator(candles_from_closes([1.0, 2.0]), "CUSTOM_SIGNAL", {"config": {"name": ""}})


if __name__ == "__main__":
    unittest.main()
