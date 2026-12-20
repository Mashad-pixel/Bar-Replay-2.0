import json
from typing import List, Optional
from ..connection import adapt_sql, db_transaction


class SessionRepository:
    def save_session(self, user_id: str, session_id: str, name: str, symbol: str, current_ts: int, state_blob: dict):
        with db_transaction() as cur:
            cur.execute(
                adapt_sql(
                    """
                    INSERT INTO replay_sessions (session_id, user_id, name, symbol, current_ts, state_json, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT(session_id) DO UPDATE SET
                        name = excluded.name, symbol = excluded.symbol, current_ts = excluded.current_ts,
                        state_json = excluded.state_json, updated_at = CURRENT_TIMESTAMP
                    """
                ),
                (session_id, user_id, name, symbol, int(current_ts), json.dumps(state_blob)),
            )

    def list_sessions(self, user_id: str) -> List[dict]:
        with db_transaction() as cur:
            cur.execute(
                adapt_sql("SELECT session_id, name, symbol, current_ts, updated_at FROM replay_sessions WHERE user_id = ? ORDER BY updated_at DESC"),
                (user_id,),
            )
            return [dict(r) for r in cur.fetchall()]

    def load_session(self, user_id: str, session_id: str) -> Optional[dict]:
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT * FROM replay_sessions WHERE user_id = ? AND session_id = ?"), (user_id, session_id))
            row = cur.fetchone()
            if not row:
                return None
            return {
                "session_id": row["session_id"], "name": row["name"], "symbol": row["symbol"],
                "current_ts": row["current_ts"], "state": json.loads(row["state_json"]),
            }

    def delete_session(self, user_id: str, session_id: str):
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM replay_sessions WHERE user_id = ? AND session_id = ?"), (user_id, session_id))
