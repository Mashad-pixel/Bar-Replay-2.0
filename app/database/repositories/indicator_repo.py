import json
from typing import Any, Dict, List
from ..connection import adapt_sql, db_transaction


def _indicator_from_row(row) -> Dict[str, Any]:
    r = dict(row)
    return {
        "id": r["indicator_id"],
        "name": r["name"],
        "config": json.loads(r["config_json"]),
        "created_at": int(r["created_at_ts"]),
        "updated_at": int(r["updated_at_ts"]),
    }


class CustomIndicatorRepository:
    """Saved custom signal configurations. Every query is scoped to user_id."""

    def save_custom_indicator(self, user_id: str, record: Dict[str, Any]) -> None:
        with db_transaction() as cur:
            cur.execute(
                adapt_sql(
                    """
                    INSERT INTO custom_indicators (indicator_id, user_id, name, config_json, created_at_ts, updated_at_ts)
                    VALUES (?, ?, ?, ?, ?, ?)
                    ON CONFLICT(indicator_id) DO UPDATE SET
                        name = excluded.name, config_json = excluded.config_json, updated_at_ts = excluded.updated_at_ts
                    """
                ),
                (
                    record["id"], user_id, record["name"], json.dumps(record["config"], sort_keys=True),
                    int(record["created_at"]), int(record["updated_at"]),
                ),
            )

    def list_custom_indicators(self, user_id: str) -> List[Dict[str, Any]]:
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT * FROM custom_indicators WHERE user_id = ? ORDER BY created_at_ts, indicator_id"), (user_id,))
            return [_indicator_from_row(r) for r in cur.fetchall()]

    def get_custom_indicator(self, user_id: str, indicator_id: str):
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT * FROM custom_indicators WHERE user_id = ? AND indicator_id = ?"), (user_id, indicator_id))
            row = cur.fetchone()
            return _indicator_from_row(row) if row else None

    def delete_custom_indicator(self, user_id: str, indicator_id: str) -> bool:
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM custom_indicators WHERE user_id = ? AND indicator_id = ?"), (user_id, indicator_id))
            return cur.rowcount > 0
