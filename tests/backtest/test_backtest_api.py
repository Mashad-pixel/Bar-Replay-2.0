import unittest

from fastapi.testclient import TestClient

from app.api.dependencies import store
from app.main import app


def payload(symbol="XAU/USD", timeframe="1h", **over):
    lo, hi = store.get_timeframe_bounds(symbol, timeframe)
    body = {
        "symbol": symbol, "timeframe": timeframe, "start_ts": max(lo, hi - 40 * 86400), "end_ts": hi,
        "initial_capital": 50_000, "sizing_mode": "PERCENT_EQUITY", "sizing_value": 10, "leverage": 2,
        "commission_pct": 0.02, "slippage_bps": 1, "direction": "LONG",
        "long_entry": {"logic": "AND", "conditions": [{"type": "ema_cross", "mode": "cross_above", "params": {"fast": 9, "slow": 21}}]},
        "exit": {"logic": "OR", "conditions": [{"type": "rsi", "mode": "above", "params": {"period": 14, "level": 75}}]},
        "stop_loss": {"kind": "percent", "value": 2}, "take_profit": {"kind": "percent", "value": 4},
    }
    body.update(over)
    return body


class TestBacktestApi(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_meta_lists_instruments_timeframes_and_conditions(self):
        body = self.client.get("/api/backtests/meta").json()
        symbols = [i["symbol"] for i in body["instruments"]]
        self.assertIn("XAU/USD", symbols)
        self.assertIn("1h", body["timeframes"])
        self.assertIn("ema_cross", body["conditions"])
        self.assertIn("rsi", body["conditions"])
        xau = next(i for i in body["instruments"] if i["symbol"] == "XAU/USD")
        self.assertIn("1h", xau["timeframes"])

    def test_run_list_get_and_delete_round_trip(self):
        res = self.client.post("/api/backtests/run", json=payload(name="API test"))
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        rid = body["id"]
        self.assertEqual(body["name"], "API test")
        self.assertIn("metrics", body)
        self.assertIn("equity_curve", body)
        self.assertIn("drawdown_curve", body)
        for key in ("net_profit", "total_return_pct", "win_rate_pct", "profit_factor", "max_drawdown_pct",
                    "average_winning_trade", "average_losing_trade", "risk_reward_ratio", "total_trades",
                    "average_trade_duration_sec"):
            self.assertIn(key, body["metrics"])
        listing = self.client.get("/api/backtests").json()
        self.assertIn(rid, [r["id"] for r in listing])
        self.assertEqual(self.client.get(f"/api/backtests/{rid}").json()["id"], rid)
        self.assertEqual(self.client.delete(f"/api/backtests/{rid}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/backtests/{rid}").status_code, 404)

    def test_invalid_configuration_returns_400_with_message(self):
        res = self.client.post("/api/backtests/run", json=payload(long_entry={"logic": "AND", "conditions": []}))
        self.assertEqual(res.status_code, 400)
        self.assertIn("at least one long entry", res.json()["detail"])
        res = self.client.post("/api/backtests/run", json=payload(long_entry={"logic": "AND", "conditions": [{"type": "rsi", "mode": "bogus", "params": {}}]}))
        self.assertEqual(res.status_code, 400)
        self.assertIn("not valid", res.json()["detail"])

    def test_schema_validation_rejects_out_of_range_inputs(self):
        self.assertEqual(self.client.post("/api/backtests/run", json=payload(leverage=500)).status_code, 422)
        self.assertEqual(self.client.post("/api/backtests/run", json=payload(initial_capital=-1)).status_code, 422)

    def test_out_of_range_dates_return_400(self):
        lo, _ = store.get_timeframe_bounds("XAU/USD", "1h")
        res = self.client.post("/api/backtests/run", json=payload(start_ts=lo - 86400 * 30))
        self.assertEqual(res.status_code, 400)
        self.assertIn("history covers", res.json()["detail"])

    def test_review_open_step_and_close_over_http(self):
        rid = self.client.post("/api/backtests/run", json=payload()).json()["id"]
        res = self.client.post("/api/backtests/review/open", json={"result_id": rid, "trade_index": 0})
        if res.status_code == 400 and "out of range" in res.json()["detail"]:
            self.skipTest("this window produced no trades")
        self.assertEqual(res.status_code, 200, res.text)
        state = res.json()["state"]
        clock = state["clock"]["current_ts"]
        self.assertTrue(all(c["time"] <= clock for c in state["candles"]))
        forward = self.client.post("/api/backtests/review/step?direction=forward").json()
        self.assertGreater(forward["state"]["clock"]["current_ts"], clock)
        self.assertEqual(self.client.get("/api/backtests/review/state").status_code, 200)
        self.assertEqual(self.client.post("/api/backtests/review/close").json(), {"closed": True})
        self.assertEqual(self.client.get("/api/backtests/review/state").status_code, 404)

    def test_review_of_unknown_result_is_404(self):
        res = self.client.post("/api/backtests/review/open", json={"result_id": "nope", "trade_index": 0})
        self.assertEqual(res.status_code, 404)


if __name__ == "__main__":
    unittest.main()
