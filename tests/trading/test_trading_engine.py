import unittest
from decimal import Decimal
from fastapi.testclient import TestClient
from app.main import app
from app.trading.trading_engine import PaperTradingEngine


class TestTradingEngine(unittest.TestCase):
    def test_orders_brackets_reversal_and_liquidation(self):
        eng = PaperTradingEngine(initial_capital=Decimal("100000"), slippage_bps=Decimal("0"))
        mp = {"XAU/USD": Decimal("3650.00")}
        res = eng.place_order("XAU/USD", "LONG", "MARKET", "MARGIN", Decimal("5000"), Decimal("20"), Decimal("3650.00"), 1000, "15m", stop_loss=Decimal("3600"), take_profit=Decimal("3750"))
        pid = res["position"]["position_id"]
        eng.modify_position(pid, breakeven=True)
        self.assertEqual(eng.positions[0].stop_loss, eng.positions[0].entry_price)
        rev = eng.reverse_position(pid, Decimal("3680.00"), 1300, mark_prices=mp)
        self.assertEqual(rev["closed_trade"]["closing_reason"], "REVERSAL")
        self.assertEqual(eng.positions[0].direction, "SHORT")

        eng_liq = PaperTradingEngine(initial_capital=Decimal("10000"), slippage_bps=Decimal("0"))
        eng_liq.place_order("XAU/USD", "LONG", "MARKET", "MARGIN", Decimal("5000"), Decimal("100"), Decimal("3650"), 3000, "15m")
        closed = eng_liq.evaluate_bar("XAU/USD", {"time": 3060, "open": 3650, "high": 3652, "low": 3550, "close": 3560}, {"XAU/USD": Decimal("3560")})
        self.assertEqual(len(closed), 1)
        self.assertEqual(closed[0].closing_reason, "SIMULATED_LIQUIDATION")

    def test_same_direction_orders_merge_and_preserve_exact_ledger(self):
        eng = PaperTradingEngine(initial_capital=Decimal("100000"))
        # Order 1: $200 margin @ 100x LONG at 3720
        r1 = eng.place_order(
            "XAU/USD", "LONG", "MARKET", "MARGIN", Decimal("200"), Decimal("100"),
            Decimal("3720.00"), 1000, "15m", margin_mode="ISOLATED", mark_prices={"XAU/USD": Decimal("3720.00")},
        )
        self.assertEqual(len(eng.positions), 1)
        p1 = r1["position"]
        self.assertEqual(p1["margin_used"], 200.0)
        self.assertEqual(p1["opening_fee"], 4.0)
        u1 = eng.positions[0].base_units
        e1 = eng.positions[0].entry_price

        # Order 2: second $200 margin @ 100x LONG at 3740 -> must merge into the existing position
        r2 = eng.place_order(
            "XAU/USD", "LONG", "MARKET", "MARGIN", Decimal("200"), Decimal("100"),
            Decimal("3740.00"), 1900, "15m", margin_mode="ISOLATED", mark_prices={"XAU/USD": Decimal("3740.00")},
        )
        self.assertEqual(len(eng.positions), 1)
        p2 = r2["position"]
        self.assertEqual(p2["position_id"], p1["position_id"])
        self.assertEqual(p2["margin_used"], 400.0)
        self.assertEqual(p2["opening_fee"], 8.0)
        self.assertEqual(p2["leverage"], 100.0)
        self.assertGreater(eng.positions[0].base_units, u1)
        self.assertGreater(eng.positions[0].entry_price, e1)

        # Partial close 50% then close remaining 100% -> balance must equal initial + sum(net_pnl)
        eng.close_position(p2["position_id"], Decimal("3750.00"), 2800, close_fraction=Decimal("0.5"))
        self.assertEqual(len(eng.positions), 1)
        self.assertEqual(float(eng.positions[0].margin_used), 200.0)
        eng.close_position(p2["position_id"], Decimal("3760.00"), 3700, close_fraction=Decimal("1"))
        self.assertEqual(len(eng.positions), 0)
        expected_bal = eng.account.initial_capital + sum(Decimal(str(t.net_pnl)) for t in eng.trades)
        self.assertEqual(eng.account.current_balance, expected_bal)

    def test_cross_margin_unreachable_liquidation_is_none(self):
        eng = PaperTradingEngine(initial_capital=Decimal("100000"))
        # $200 @ 100x = $20,000 notional on $100,000 cross account -> LONG cannot liquidate above 0
        res = eng.place_order(
            "XAU/USD", "LONG", "MARKET", "MARGIN", Decimal("200"), Decimal("100"),
            Decimal("3720.00"), 1000, "15m", margin_mode="CROSS",
        )
        self.assertIsNone(res["position"]["liquidation_price"])
        self.assertEqual(res["position"]["liquidation_label"], "NOT_REACHABLE")

        # Larger cross exposure ($30,000 @ 10x = $300,000 notional on $100,000 balance) HAS a reachable liquidation price
        eng2 = PaperTradingEngine(initial_capital=Decimal("100000"))
        res2 = eng2.place_order(
            "XAU/USD", "LONG", "MARKET", "MARGIN", Decimal("30000"), Decimal("10"),
            Decimal("3720.00"), 1000, "15m", margin_mode="CROSS",
        )
        self.assertIsNotNone(res2["position"]["liquidation_price"])
        self.assertGreater(res2["position"]["liquidation_price"], 0)

    def test_order_preview_endpoint_matches_actual_execution(self):
        client = TestClient(app)
        client.post("/api/replay/start", json={"symbol": "XAU/USD", "timeframe": "15m", "reset_account": True})

        # 1. LOTS mode preview must use contract_size (0.1 lots = 10 oz ~ $37,000 notional) and not mutate account
        payload_lots = {
            "symbol": "XAU/USD",
            "direction": "LONG",
            "order_type": "MARKET",
            "sizing_mode": "LOTS",
            "size_value": 0.1,
            "leverage": 100,
            "margin_mode": "ISOLATED",
        }
        prev = client.post("/api/orders/preview", json=payload_lots)
        self.assertEqual(prev.status_code, 200, prev.text)
        pdata = prev.json()
        self.assertAlmostEqual(pdata["base_units"], 10.0, places=4)
        self.assertAlmostEqual(pdata["lots"], 0.1, places=4)
        self.assertGreater(pdata["notional_usd"], 15000)
        self.assertFalse(pdata["merges_existing"])
        self.assertLess(pdata["available_margin_after"], pdata["available_margin_before"])

        # Verify preview did not open a position
        st_before = client.get("/api/replay/state").json()
        self.assertEqual(len(st_before["positions"]), 0)

        # Place actual order and verify exact match with preview
        placed = client.post("/api/orders", json=payload_lots).json()
        pos = placed["position"]
        self.assertAlmostEqual(pos["entry_price"], pdata["fill_price"], places=5)
        self.assertAlmostEqual(pos["margin_used"], pdata["margin_usd"], places=2)
        self.assertAlmostEqual(pos["opening_fee"], pdata["opening_fee"], places=2)
        self.assertAlmostEqual(pos["liquidation_price"], pdata["liquidation_price"], places=2)
        self.assertAlmostEqual(placed["state"]["analytics"]["account"]["available_margin"], pdata["available_margin_after"], places=2)

        # 2. Second same-direction, same-leverage, same-margin-mode preview reports merges_existing=True and exact combined lots
        prev2 = client.post("/api/orders/preview", json=payload_lots).json()
        self.assertTrue(prev2["merges_existing"])
        self.assertAlmostEqual(prev2["resulting_lots"], 0.2, places=4)

        # 3. Different leverage (e.g. 50x vs 100x) does NOT merge into the 100x position
        prev_diff_lev = client.post("/api/orders/preview", json={**payload_lots, "leverage": 50}).json()
        self.assertFalse(prev_diff_lev["merges_existing"])

        # 4. Leverage 0 or negative is strictly rejected (never silently substituted with 100x)
        bad_lev = client.post("/api/orders/preview", json={**payload_lots, "leverage": 0})
        self.assertGreaterEqual(bad_lev.status_code, 400)
