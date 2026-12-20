import unittest
from decimal import Decimal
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
