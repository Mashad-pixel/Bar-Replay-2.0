import json
import tempfile
import unittest
from decimal import Decimal
from pathlib import Path

from app.api import dependencies as deps
from app.core import config
from app.database.connection import adapt_sql, db_transaction
from app.database.repository import Repository
from app.replay.replay_clock import ReplayStatus


class TestUserDataRetention(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.prev_db = config.DB_PATH
        config.DB_PATH = Path(self.tmp.name) / "retention.db"
        self.repo = Repository()
        self.uid = "USR-RETENTION-TEST"
        deps._engines.pop(self.uid, None)
        deps._last_saved.pop(self.uid, None)

    def tearDown(self):
        deps._engines.pop(self.uid, None)
        deps._last_saved.pop(self.uid, None)
        config.DB_PATH = self.prev_db
        self.tmp.cleanup()

    def _age(self, table: str, key_col: str, key: str, col: str, days: int):
        with db_transaction() as cur:
            cur.execute(
                adapt_sql(f"UPDATE {table} SET {col} = datetime('now', ?) WHERE {key_col} = ?"),
                (f"-{days} days", key),
            )

    def test_retention_floor_is_at_least_10_days(self):
        self.assertGreaterEqual(config.RETENTION_DAYS, 10)
        self.assertGreaterEqual(config.MIN_RETENTION_DAYS, 10)

    def test_account_positions_and_cursor_survive_a_server_restart(self):
        eng = deps.get_engine(self.uid)
        eng.start_replay("XAU/USD", mode="LATEST", timeframe="15m", reset_account=True)
        eng.trading.place_order(
            "XAU/USD", "LONG", "MARKET", "LOTS", Decimal("0.5"), Decimal("100"),
            eng.mark_prices["XAU/USD"], eng.clock.current_ts, "15m",
        )
        eng.clock.status = ReplayStatus.PLAYING
        cursor = eng.clock.current_ts
        balance = eng.trading.account.current_balance
        self.assertTrue(deps.persist_user(self.uid))
        self.assertFalse(deps.persist_user(self.uid), "unchanged state must not be rewritten")

        # Simulate a full restart: the in-memory engine is gone, only the database remains.
        deps._engines.pop(self.uid)
        deps._last_saved.pop(self.uid)
        restored = deps.get_engine(self.uid)
        self.assertEqual(len(restored.trading.positions), 1)
        self.assertEqual(restored.trading.positions[0].direction, "LONG")
        self.assertEqual(restored.trading.account.current_balance, balance)
        self.assertEqual(restored.clock.current_ts, cursor)
        self.assertEqual(restored.clock.symbol, "XAU/USD")
        self.assertEqual(restored.clock.status, ReplayStatus.PAUSED)
        self.assertEqual(len(restored.get_state_payload()["positions"]), 1)

    def test_live_workspace_restores_account_but_not_a_stale_cursor(self):
        eng = deps.get_engine(self.uid)
        eng.start_replay("XAU/USD", mode="LATEST", timeframe="15m", reset_account=True)
        eng.trading.place_order(
            "XAU/USD", "SHORT", "MARKET", "UNITS", Decimal("10"), Decimal("50"),
            eng.mark_prices["XAU/USD"], eng.clock.current_ts, "15m",
        )
        eng.is_live = True
        deps.persist_user(self.uid)
        deps._engines.pop(self.uid)
        deps._last_saved.pop(self.uid)
        restored = deps.get_engine(self.uid)
        self.assertEqual(len(restored.trading.positions), 1)
        self.assertIsNone(restored.clock)
        self.assertFalse(restored.is_live)

    def test_data_younger_than_retention_is_kept_and_older_is_dropped(self):
        blob = {"trading": {}, "clock": None}
        self.repo.save_user_state(self.uid, blob)
        self._age("user_state", "user_id", self.uid, "updated_at", 9)
        self.assertIsNotNone(self.repo.load_user_state(self.uid), "9-day-old data must still be available")
        self._age("user_state", "user_id", self.uid, "updated_at", config.RETENTION_DAYS + 1)
        self.assertIsNone(self.repo.load_user_state(self.uid))
        self.repo.purge_stale_state()
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT COUNT(*) AS n FROM user_state WHERE user_id = ?"), (self.uid,))
            self.assertEqual(cur.fetchone()["n"], 0)

    def test_login_stays_valid_for_at_least_10_days(self):
        user = self.repo.register_user("retention_user", "StrongPass123!")
        self._age("auth_sessions", "token", user["token"], "created_at", 11)
        self.assertEqual(self.repo.resolve_user(user["token"], require_auth=True), user["user_id"])
        self._age("auth_sessions", "token", user["token"], "created_at", config.RETENTION_DAYS + 1)
        self.assertIsNone(self.repo.resolve_user(user["token"], require_auth=True))
        self.repo.purge_expired_tokens()

    def test_saved_sessions_drawings_and_notes_are_never_auto_deleted(self):
        self.repo.save_drawing(self.uid, "DRW-KEEP", "XAU/USD", "hline", {"p1": {"time": 1, "price": 2}})
        self.repo.save_note(self.uid, {"instrument": "XAU/USD", "observations": "keep me"})
        self.repo.save_session(self.uid, "RPL-KEEP", "kept", "XAU/USD", 100, {"clock": {}})
        self.repo.purge_expired_tokens()
        self.repo.purge_stale_state()
        self.assertEqual(len(self.repo.list_drawings(self.uid, "XAU/USD")), 1)
        self.assertEqual(len(self.repo.list_notes(self.uid)), 1)
        self.assertEqual(len(self.repo.list_sessions(self.uid)), 1)
