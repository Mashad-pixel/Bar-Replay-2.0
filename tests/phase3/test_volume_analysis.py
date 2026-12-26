import unittest

import numpy as np

from app.analytics.volume_analysis import analyze_volume, relative_volume, volume_profile
from tests.phase3.helpers import utc


def bar(t, o, h, l, c, v):
    return {"time": t, "open": float(o), "high": float(h), "low": float(l), "close": float(c), "volume": v}


class TestVolumeProfile(unittest.TestCase):
    def setUp(self):
        # Hand-computed example. Edges at 100, 101, 102, 103, 104 (4 rows).
        #   A: 100-101, vol 10  -> bin0 +10
        #   B: 102-103, vol 50  -> bin2 +50
        #   C: zero range at 102, vol 30 -> bin2 +30
        #   D: 100-104, vol 40 spread evenly -> +10 to each bin
        # Totals: bin0 20, bin1 10, bin2 90, bin3 10; total 130; POC = bin2 (mid 102.5).
        # Value area target 91: start 90, expand to bin3 (tie with bin1 goes up) -> 100 >= 91.
        # VAL = 102, VAH = 104.
        self.candles = [
            bar(1, 100, 101, 100, 100.5, 10),
            bar(2, 102, 103, 102, 102.5, 50),
            bar(3, 102, 102, 102, 102, 30),
            bar(4, 100, 104, 100, 102, 40),
        ]
        self.volumes = np.array([c["volume"] for c in self.candles], dtype=float)

    def test_poc_value_area_and_totals(self):
        p = volume_profile(self.candles, self.volumes, rows=4, value_area=0.70)
        self.assertAlmostEqual(p["total_volume"], 130.0)
        self.assertAlmostEqual(p["poc"], 102.5)
        self.assertAlmostEqual(p["poc_volume"], 90.0)
        self.assertAlmostEqual(p["vah"], 104.0)
        self.assertAlmostEqual(p["val"], 102.0)
        self.assertAlmostEqual(p["value_area_volume_pct"], 100 / 130 * 100)

    def test_bins_and_value_area_membership(self):
        p = volume_profile(self.candles, self.volumes, rows=4, value_area=0.70)
        vols = [b["volume"] for b in p["bins"]]
        self.assertEqual(vols, [20.0, 10.0, 90.0, 10.0])
        self.assertEqual([b["in_value_area"] for b in p["bins"]], [False, False, True, True])

    def test_value_area_volume_always_covers_target(self):
        rng = np.random.default_rng(7)
        candles = []
        for i in range(200):
            base = 100 + rng.normal(0, 3)
            candles.append(bar(i, base, base + abs(rng.normal(0, 1)), base - abs(rng.normal(0, 1)), base, float(rng.integers(1, 500))))
        vols = np.array([c["volume"] for c in candles])
        p = volume_profile(candles, vols, rows=24, value_area=0.70)
        in_va = sum(b["volume"] for b in p["bins"] if b["in_value_area"])
        self.assertGreaterEqual(in_va, 0.70 * p["total_volume"] - 1e-6)
        self.assertLessEqual(p["val"], p["poc"])
        self.assertGreaterEqual(p["vah"], p["poc"])


class TestRelativeVolumeAndSpikes(unittest.TestCase):
    def test_relative_volume_uses_only_prior_bars(self):
        vols = np.array([10.0] * 20 + [40.0])
        rvol = relative_volume(vols, window=20)
        self.assertTrue(np.isnan(rvol[0]))
        self.assertAlmostEqual(rvol[20], 4.0)

    def test_spike_is_reported_with_direction(self):
        candles = [bar(i * 900, 10, 11, 9, 10.5, 10.0) for i in range(20)]
        candles.append(bar(20 * 900, 10, 12, 9, 11, 40.0))
        res = analyze_volume(candles, volume_type="tick_volume", rvol_window=20, spike_multiplier=2.0)
        self.assertEqual(res["status"], "OK")
        self.assertEqual(len(res["spikes"]), 1)
        self.assertEqual(res["spikes"][0]["direction"], "UP")
        self.assertAlmostEqual(res["relative_volume"]["last"], 4.0)


class TestAnalyzeVolume(unittest.TestCase):
    def test_all_zero_volume_is_unavailable_and_nothing_is_estimated(self):
        candles = [bar(i * 900, 10, 11, 9, 10, 0.0) for i in range(10)]
        res = analyze_volume(candles, volume_type="tick_volume")
        self.assertEqual(res["status"], "UNAVAILABLE")
        self.assertIsNone(res["profile"])
        self.assertIsNone(res["bull_bear"])
        self.assertIn("No volume has been estimated", res["message"])

    def test_missing_volume_field_is_unavailable(self):
        candles = [bar(i * 900, 10, 11, 9, 10, None) for i in range(10)]
        self.assertEqual(analyze_volume(candles)["status"], "UNAVAILABLE")

    def test_empty_range_is_unavailable(self):
        res = analyze_volume([])
        self.assertEqual(res["status"], "UNAVAILABLE")
        self.assertEqual(res["bars"], 0)

    def test_volume_type_is_labelled_as_tick_volume(self):
        candles = [bar(i * 900, 10, 11, 9, 10, 50.0) for i in range(5)]
        res = analyze_volume(candles, volume_type="tick_volume")
        self.assertIn("Tick volume", res["volume_label"])
        self.assertIn("not exchange-reported traded volume", res["volume_label"])

    def test_bull_bear_split_by_candle_direction_excludes_flat_bars(self):
        candles = [
            bar(0, 10, 11, 9, 11, 30.0),   # up 30
            bar(900, 11, 12, 10, 10, 10.0),  # down 10
            bar(1800, 10, 11, 9, 10, 99.0),  # flat, excluded
        ]
        bb = analyze_volume(candles)["bull_bear"]
        self.assertEqual(bb["bullish_volume"], 30.0)
        self.assertEqual(bb["bearish_volume"], 10.0)
        self.assertAlmostEqual(bb["bullish_share_pct"], 75.0)

    def test_sessions_are_utc_days(self):
        candles = [
            bar(utc(2026, 1, 5, 23, 45), 10, 11, 9, 10, 100.0),
            bar(utc(2026, 1, 6, 0, 0), 10, 11, 9, 10, 200.0),
            bar(utc(2026, 1, 6, 0, 15), 10, 11, 9, 10, 300.0),
        ]
        sessions = analyze_volume(candles)["sessions"]
        self.assertEqual([(s["date"], s["volume"], s["bars"]) for s in sessions],
                         [("2026-01-05", 100.0, 1), ("2026-01-06", 500.0, 2)])

    def test_missing_volume_bars_are_counted_but_not_invented(self):
        candles = [bar(0, 10, 11, 9, 10, 50.0), bar(900, 10, 11, 9, 10, None), bar(1800, 10, 11, 9, 10, 0.0)]
        res = analyze_volume(candles)
        self.assertEqual(res["bars"], 3)
        self.assertEqual(res["bars_with_volume"], 1)
        self.assertEqual(res["profile"]["total_volume"], 50.0)


if __name__ == "__main__":
    unittest.main()
