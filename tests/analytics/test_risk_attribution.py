import tempfile
import unittest
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

from app.analytics.risk_attribution import (
    Z_95,
    compute_risk_attribution,
    position_exposures,
    position_notional_usd,
)
from app.main import app
from app.market_data.data_provider import MarketDataStore
from app.replay.candle_aggregation import aggregate_candles_strict
from app.replay.replay_engine import ReplayEngine
from tests.helpers import build_1m_dataset


def _series(values, start=1_700_000_000, step=900):
    idx = [start + i * step for i in range(len(values))]
    return pd.Series(values, index=idx, dtype="float64")


def _random_walk(seed, n=300, start=100.0, vol=0.01):
    rng = np.random.default_rng(seed)
    rets = rng.normal(0.0, vol, n)
    return start * np.cumprod(1.0 + rets)


class TestRiskAttributionMath(unittest.TestCase):
    def test_single_position_volatility_matches_sample_std_of_returns(self):
        prices = _random_walk(1)
        s = _series(prices)
        res = compute_risk_attribution({"A": 10_000.0}, {"A": s}, lookback=500)
        rets = pd.Series(prices).pct_change().dropna().to_numpy()
        expected_sigma = 10_000.0 * float(np.std(rets, ddof=1))
        self.assertEqual(res["status"], "ok")
        self.assertAlmostEqual(res["portfolio"]["volatility_usd"], expected_sigma, places=1)
        self.assertAlmostEqual(res["portfolio"]["var_95_usd"], round(Z_95 * expected_sigma, 2), places=1)
        self.assertEqual(res["positions"][0]["risk_contribution_pct"], 100.0)
        self.assertEqual(res["portfolio"]["diversification_ratio"], 1.0)

    def test_euler_contributions_sum_exactly_to_portfolio_volatility(self):
        base = _random_walk(2)
        closes = {
            "A": _series(base),
            "B": _series(base * (1.0 + 0.2 * _random_walk(3, start=1.0, vol=0.005))),
            "C": _series(_random_walk(4, start=50.0)),
        }
        exposures = {"A": 5_000.0, "B": -3_000.0, "C": 2_000.0}
        res = compute_risk_attribution(exposures, closes, lookback=500)
        self.assertEqual(res["status"], "ok")
        total_components = sum(p["risk_contribution_usd"] for p in res["positions"])
        self.assertAlmostEqual(total_components, res["portfolio"]["volatility_usd"], delta=0.05)
        total_pct = sum(p["risk_contribution_pct"] for p in res["positions"])
        self.assertAlmostEqual(total_pct, 100.0, delta=0.05)

    def test_perfect_hedge_has_no_volatility(self):
        prices = _random_walk(5)
        closes = {"A": _series(prices), "B": _series(prices)}
        res = compute_risk_attribution({"A": 1_000.0, "B": -1_000.0}, closes, lookback=500)
        self.assertEqual(res["status"], "ok")
        self.assertLess(res["portfolio"]["volatility_usd"], 1e-3)
        self.assertLess(res["portfolio"]["var_95_usd"], 1e-2)

    def test_independent_assets_diversify(self):
        closes = {"A": _series(_random_walk(6)), "B": _series(_random_walk(7))}
        res = compute_risk_attribution({"A": 10_000.0, "B": 10_000.0}, closes, lookback=500)
        self.assertEqual(res["status"], "ok")
        self.assertGreater(res["portfolio"]["diversification_ratio"], 1.2)
        self.assertLess(res["portfolio"]["volatility_usd"], sum(p["standalone_volatility_usd"] for p in res["positions"]))
        self.assertLess(abs(res["correlation"]["A"]["B"]), 0.3)
        self.assertEqual(res["correlation"]["A"]["A"], 1.0)

    def test_short_exposure_is_reported_with_direction_and_share(self):
        closes = {"A": _series(_random_walk(8)), "B": _series(_random_walk(9))}
        res = compute_risk_attribution({"A": 6_000.0, "B": -2_000.0}, closes, lookback=500)
        by_symbol = {p["symbol"]: p for p in res["positions"]}
        self.assertEqual(by_symbol["B"]["direction"], "SHORT")
        self.assertEqual(by_symbol["A"]["direction"], "LONG")
        self.assertAlmostEqual(by_symbol["A"]["share_of_gross_exposure_pct"], 75.0, places=2)
        self.assertEqual(res["portfolio"]["gross_exposure_usd"], 8_000.0)
        self.assertEqual(res["portfolio"]["net_exposure_usd"], 4_000.0)

    def test_equity_drives_var_percentage(self):
        closes = {"A": _series(_random_walk(10))}
        res = compute_risk_attribution({"A": 10_000.0}, closes, equity_usd=100_000.0, lookback=500)
        self.assertAlmostEqual(res["portfolio"]["var_95_pct_equity"], round(res["portfolio"]["var_95_usd"] / 1000.0, 3), places=3)

    def test_no_positions(self):
        res = compute_risk_attribution({"A": 0.0}, {}, lookback=100)
        self.assertEqual(res["status"], "no_positions")
        self.assertIsNone(res["portfolio"])

    def test_missing_history_is_reported_by_symbol(self):
        res = compute_risk_attribution({"A": 1_000.0, "B": 1_000.0}, {"A": _series(_random_walk(11))}, lookback=100)
        self.assertEqual(res["status"], "missing_history")
        self.assertEqual(res["missing_symbols"], ["B"])

    def test_insufficient_observations(self):
        closes = {"A": _series(_random_walk(12, n=10))}
        res = compute_risk_attribution({"A": 1_000.0}, closes, lookback=100)
        self.assertEqual(res["status"], "insufficient_data")
        self.assertEqual(res["observations"], 9)

    def test_lookback_limits_observations(self):
        closes = {"A": _series(_random_walk(13, n=400))}
        res = compute_risk_attribution({"A": 1_000.0}, closes, lookback=50)
        self.assertEqual(res["observations"], 50)


class TestExposureSizing(unittest.TestCase):
    def test_usd_quote_notional_is_units_times_price(self):
        self.assertAlmostEqual(position_notional_usd("XAU", "USD", 10.0, 3600.0), 36_000.0)

    def test_usd_base_notional_is_already_usd(self):
        self.assertAlmostEqual(position_notional_usd("USD", "JPY", 5_000.0, 150.0), 5_000.0)

    def test_non_usd_cross_is_rejected(self):
        with self.assertRaises(ValueError):
            position_notional_usd("EUR", "JPY", 1_000.0, 160.0)

    def test_same_symbol_positions_net_into_one_exposure(self):
        def pos(direction, units, price):
            return SimpleNamespace(symbol="XAU/USD", direction=direction, base_units=Decimal(str(units)), entry_price=Decimal(str(price)))
        exposures, warnings = position_exposures(
            [pos("LONG", 10, 3600), pos("SHORT", 4, 3600)],
            {"XAU/USD": Decimal("3600")},
        )
        self.assertEqual(warnings, [])
        self.assertAlmostEqual(exposures["XAU/USD"], 6 * 3600.0)


class TestCloseHistoryNoLookahead(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = MarketDataStore(data_dir=Path(self.tmp.name))
        self.start_ts = 1797595200
        self.store.import_dataframe("XAU/USD", build_1m_dataset(self.start_ts, 300), provider="unit_test")

    def tearDown(self):
        self.tmp.cleanup()

    def test_history_stops_at_replay_clock_and_matches_chart_candles(self):
        t_start = self.start_ts + 120 * 60
        eng = ReplayEngine(self.store)
        eng.start_replay("XAU/USD", mode="DATE_TIME", start_ts=t_start, timeframe="15m", update_interval="15m")
        for _ in range(3):
            eng.step_forward()
        now = eng.clock.current_ts

        hist = eng.get_close_history(["XAU/USD"], lookback=50)
        series = hist["XAU/USD"]
        self.assertLessEqual(int(series.index[-1]), now)
        self.assertLessEqual(len(series), 51)

        vis = self.store.get_bars_for_timeframe("XAU/USD", "15m", now)
        candles, _ = aggregate_candles_strict(vis, "15m", now, max_bars=51)
        self.assertEqual(float(series.iloc[-1]), float(candles[-1]["close"]))
        self.assertEqual([int(t) for t in series.index], [c["time"] for c in candles])

    def test_symbol_without_loaded_bars_is_omitted(self):
        eng = ReplayEngine(self.store)
        eng.start_replay("XAU/USD", mode="DATE_TIME", start_ts=self.start_ts + 120 * 60, timeframe="15m", update_interval="15m")
        # EUR/USD is a registered instrument but has no bars in this store.
        self.assertEqual(eng.get_close_history(["EUR/USD"], lookback=10), {})


class TestRiskAttributionRoute(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_rejects_lookback_outside_bounds(self):
        self.assertEqual(self.client.get("/api/risk/attribution?lookback=5").status_code, 422)
        self.assertEqual(self.client.get("/api/risk/attribution?lookback=999999").status_code, 422)

    def test_returns_structured_payload(self):
        res = self.client.get("/api/risk/attribution?lookback=100")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        self.assertIn(body["status"], {"ok", "no_replay", "no_positions", "missing_history", "insufficient_data"})
        self.assertIn("positions", body)
        self.assertIn("warnings", body)


if __name__ == "__main__":
    unittest.main()
