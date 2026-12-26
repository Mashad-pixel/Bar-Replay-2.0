import unittest

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

from app.analytics.monte_carlo import run_monte_carlo, simulate_pnl_paths, summarize_paths
from app.analytics.risk_alerts import RiskLimits, build_alerts
from app.main import app


class TestMonteCarlo(unittest.TestCase):
    def test_max_drawdown_on_known_path(self):
        # cum = [10, -20, -15]; with the 0 start the peak is 10 and the worst trough is -20: drawdown 30.
        s = summarize_paths(np.array([[10.0, -30.0, 5.0]]))
        self.assertEqual(s["max_drawdown_usd"]["median"], 30.0)
        self.assertEqual(s["mean_terminal_pnl_usd"], -15.0)

    def test_same_seed_is_reproducible(self):
        hist = np.random.default_rng(0).normal(0, 50, 400)
        a = simulate_pnl_paths(hist, 40, 500, "bootstrap", seed=7)
        b = simulate_pnl_paths(hist, 40, 500, "bootstrap", seed=7)
        self.assertTrue(np.array_equal(a, b))

    def test_bootstrap_is_zero_drift(self):
        hist = np.random.default_rng(1).normal(100, 10, 500)  # strong positive drift in history
        sims = simulate_pnl_paths(hist, 200, 2000, "bootstrap", seed=3)
        self.assertLess(abs(sims.mean()), 1.0)

    def test_normal_model_matches_theoretical_terminal_spread(self):
        hist = np.random.default_rng(2).normal(0, 50, 800)
        sims = simulate_pnl_paths(hist, 60, 20000, "normal", seed=4)
        terminal = sims.sum(axis=1)
        expected_sd = float(hist.std(ddof=1)) * np.sqrt(60)
        self.assertAlmostEqual(terminal.std() / expected_sd, 1.0, delta=0.03)

    def test_probability_of_loss_beyond_threshold(self):
        # Every path loses exactly 1,000 in total: certain loss beyond 0.5% of a 100k account, not beyond 5%.
        sims = np.full((10, 4), -250.0)
        s = summarize_paths(sims, equity_usd=100_000.0, loss_threshold_pcts=(0.5, 5.0))
        self.assertEqual(s["probability_of_loss"], 1.0)
        self.assertEqual(s["probability_of_loss_beyond"]["0.5%"], 1.0)
        self.assertEqual(s["probability_of_loss_beyond"]["5%"], 0.0)

    def test_run_reports_inputs_and_zero_drift(self):
        out = run_monte_carlo(np.random.default_rng(5).normal(0, 20, 200), horizon=10, paths=100, seed=9, equity_usd=50_000)
        self.assertEqual(out["paths"], 100)
        self.assertEqual(out["horizon_bars"], 10)
        self.assertIn("zero", out["drift"])
        self.assertEqual(len(out["histogram"]["counts"]), 20)

    def test_rejects_bad_inputs(self):
        hist = np.arange(10.0)
        with self.assertRaises(ValueError):
            simulate_pnl_paths(hist, 0, 10)
        with self.assertRaises(ValueError):
            simulate_pnl_paths(hist, 10, 10, method="garch")
        with self.assertRaises(ValueError):
            simulate_pnl_paths(np.array([1.0]), 10, 10)


def _attribution(**overrides):
    base = {
        "status": "ok",
        "portfolio": {"gross_exposure_usd": 100_000.0, "volatility_usd": 100.0, "var_95_usd": 164.0,
                      "var_95_pct_equity": 0.5, "equity_usd": 50_000.0},
        "positions": [
            {"symbol": "A", "direction": "LONG", "share_of_gross_exposure_pct": 40.0, "risk_contribution_pct": 30.0},
            {"symbol": "B", "direction": "LONG", "share_of_gross_exposure_pct": 60.0, "risk_contribution_pct": 70.0},
        ],
        "correlation": {"A": {"A": 1.0, "B": 0.5}, "B": {"A": 0.5, "B": 1.0}},
        "missing_symbols": [],
    }
    base.update(overrides)
    return base


class TestRiskAlerts(unittest.TestCase):
    def test_quiet_book_has_no_alerts(self):
        res = build_alerts(_attribution(), {"risk": {"max_drawdown_pct": 2.0}}, RiskLimits())
        self.assertEqual(res["alerts"], [])
        self.assertEqual(res["counts"], {"critical": 0, "warning": 0, "info": 0})

    def test_warning_vs_critical_severity(self):
        # 65% exposure share vs 60% limit, and 95% risk share vs 70% limit: both are warnings (below 1.5x = 105).
        attr = _attribution()
        attr["positions"][1]["share_of_gross_exposure_pct"] = 65.0
        attr["positions"][1]["risk_contribution_pct"] = 95.0
        ids = {a["id"]: a["severity"] for a in build_alerts(attr, None, RiskLimits())["alerts"]}
        self.assertEqual(ids["exposure_concentration:B"], "warning")
        self.assertEqual(ids["risk_concentration:B"], "warning")
        attr["positions"][1]["risk_contribution_pct"] = 110.0  # > 1.5 * 70 = 105
        ids = {a["id"]: a["severity"] for a in build_alerts(attr, None, RiskLimits())["alerts"]}
        self.assertEqual(ids["risk_concentration:B"], "critical")

    def test_var_and_leverage_breaches_carry_evidence(self):
        attr = _attribution()
        attr["portfolio"]["var_95_pct_equity"] = 1.2
        attr["portfolio"]["gross_exposure_usd"] = 400_000.0  # 8x equity of 50k
        res = build_alerts(attr, None, RiskLimits())
        by_id = {a["id"]: a for a in res["alerts"]}
        self.assertEqual(by_id["var_limit"]["severity"], "warning")
        self.assertEqual(by_id["var_limit"]["value"], 1.2)
        self.assertEqual(by_id["gross_leverage"]["severity"], "critical")  # 8 > 1.5 * 5
        self.assertIn("8.00x", by_id["gross_leverage"]["detail"])

    def test_stacked_correlation_only_for_same_direction(self):
        attr = _attribution()
        attr["correlation"]["A"]["B"] = attr["correlation"]["B"]["A"] = 0.95
        ids = [a["id"] for a in build_alerts(attr, None, RiskLimits())["alerts"]]
        self.assertIn("stacked_exposure:A|B", ids)
        attr["positions"][1]["direction"] = "SHORT"  # now a hedge, not stacked risk
        ids = [a["id"] for a in build_alerts(attr, None, RiskLimits())["alerts"]]
        self.assertNotIn("stacked_exposure:A|B", ids)

    def test_realized_drawdown_alert(self):
        res = build_alerts(_attribution(), {"risk": {"max_drawdown_pct": 12.0}}, RiskLimits())
        self.assertIn("realized_drawdown", [a["id"] for a in res["alerts"]])

    def test_model_unavailable_is_info_not_silent(self):
        attr = {"status": "insufficient_data", "portfolio": None, "positions": [], "correlation": {}, "missing_symbols": []}
        res = build_alerts(attr, None, RiskLimits())
        self.assertEqual(res["alerts"][0]["id"], "risk_model_unavailable")
        self.assertEqual(res["alerts"][0]["severity"], "info")

    def test_empty_book_is_not_an_alert(self):
        res = build_alerts({"status": "no_positions", "portfolio": None, "positions": [], "correlation": {}}, None, RiskLimits())
        self.assertEqual(res["alerts"], [])

    def test_limit_overrides(self):
        lim = RiskLimits().overridden(max_var_pct_equity=0.1, max_gross_leverage=None)
        self.assertEqual(lim.max_var_pct_equity, 0.1)
        self.assertEqual(lim.max_gross_leverage, 5.0)


class TestRiskRoutes(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_alerts_route_shape_and_limit_validation(self):
        body = self.client.get("/api/risk/alerts?max_var_pct_equity=0.5").json()
        self.assertIn("alerts", body)
        self.assertEqual(body["limits"]["max_var_pct_equity"], 0.5)
        self.assertEqual(self.client.get("/api/risk/alerts?max_gross_leverage=-1").status_code, 422)

    def test_monte_carlo_route_validates_method_and_returns_result(self):
        self.assertEqual(self.client.get("/api/risk/monte-carlo?method=bogus").status_code, 422)
        body = self.client.get("/api/risk/monte-carlo?paths=200&horizon=15&method=normal&seed=5").json()
        self.assertIn(body["status"], {"ok", "no_replay", "no_positions", "missing_history", "insufficient_data"})
        if body["status"] == "ok":
            self.assertEqual(body["paths"], 200)
            self.assertEqual(body["method"], "normal")


if __name__ == "__main__":
    unittest.main()
