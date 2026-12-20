import tempfile
import unittest
from decimal import Decimal
from pathlib import Path
from app.core import config
from app.database.repository import Repository
from app.trading.trading_engine import PaperTradingEngine


class TestAccountsAndAuth(unittest.TestCase):
    def test_capital_validation_and_ledger(self):
        with self.assertRaises(ValueError):
            PaperTradingEngine(initial_capital=Decimal("999"))
        eng = PaperTradingEngine(initial_capital=Decimal("100000"), slippage_bps=Decimal("0"))
        eng.account.record_ledger(500, "REALIZED_PNL", Decimal("-2500.00"), "TRD-1", "Test loss")
        an = eng.analytics({})
        self.assertEqual(an["account"]["initial_capital"], 100000.0)
        self.assertEqual(an["account"]["current_balance"], 97500.0)
        self.assertEqual(an["account"]["return_percentage"], -2.5)

    def test_strict_auth_isolation_and_revocation(self):
        prev_db = config.DB_PATH
        try:
            with tempfile.TemporaryDirectory() as tmp:
                config.DB_PATH = Path(tmp) / "auth.db"
                repo = Repository()
                self.assertIsNone(repo.resolve_user(None, require_auth=True))
                self.assertEqual(repo.resolve_user(None, require_auth=False), "default_local_user")
                u1 = repo.register_user("alice", "StrongPass123!")
                u2 = repo.register_user("bob", "StrongPass456!")
                self.assertEqual(repo.resolve_user(u1["token"], require_auth=True), u1["user_id"])
                repo.save_drawing(u1["user_id"], "DRW-1", "XAU/USD", "hline", {"p1": {"time": 100, "price": 3650}})
                self.assertEqual(repo.list_drawings(u2["user_id"], "XAU/USD"), [])
                repo.revoke_token(u1["token"])
                self.assertIsNone(repo.resolve_user(u1["token"], require_auth=True))
        finally:
            config.DB_PATH = prev_db
