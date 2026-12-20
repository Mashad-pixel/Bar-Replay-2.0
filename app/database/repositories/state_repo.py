import json
from typing import Optional
from ...core import config
from ..connection import adapt_sql, cutoff_param, db_transaction


class StateRepository:
    """Autosaved per-user paper-trading workspace (account, positions, orders, trades, replay cursor)."""

    def save_user_state(self, user_id: str, blob: dict) -> None:
        with db_transaction() as cur:
            cur.execute(
                adapt_sql(
                    """
                    INSERT INTO user_state (user_id, state_json, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = CURRENT_TIMESTAMP
                    """
                ),
                (user_id, json.dumps(blob)),
            )

    def load_user_state(self, user_id: str) -> Optional[dict]:
        with db_transaction() as cur:
            cur.execute(
                adapt_sql("SELECT state_json FROM user_state WHERE user_id = ? AND updated_at >= ?"),
                (user_id, cutoff_param(config.RETENTION_DAYS)),
            )
            row = cur.fetchone()
            return json.loads(row["state_json"]) if row else None

    def purge_stale_state(self) -> None:
        """Only removes workspaces untouched for longer than the retention window (never less than 10 days)."""
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM user_state WHERE updated_at < ?"), (cutoff_param(config.RETENTION_DAYS),))
