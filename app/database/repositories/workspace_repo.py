import json
import secrets
from typing import List, Optional
from ..connection import adapt_sql, db_transaction


class WorkspaceRepository:
    def save_drawing(self, user_id: str, drawing_id: str, instrument: str, tool_type: str, payload: dict):
        with db_transaction() as cur:
            cur.execute(
                adapt_sql(
                    """
                    INSERT INTO chart_drawings (drawing_id, user_id, instrument, tool_type, payload_json, updated_at)
                    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                    ON CONFLICT(drawing_id) DO UPDATE SET payload_json = excluded.payload_json, updated_at = CURRENT_TIMESTAMP
                    """
                ),
                (drawing_id, user_id, instrument, tool_type, json.dumps(payload)),
            )

    def list_drawings(self, user_id: str, instrument: str) -> List[dict]:
        with db_transaction() as cur:
            cur.execute(
                adapt_sql("SELECT drawing_id, instrument, tool_type, payload_json FROM chart_drawings WHERE user_id = ? AND instrument = ?"),
                (user_id, instrument),
            )
            return [{"id": r["drawing_id"], "instrument": r["instrument"], "tool_type": r["tool_type"], **json.loads(r["payload_json"])} for r in cur.fetchall()]

    def replace_drawings_for_instrument(self, user_id: str, instrument: str, drawings: List[dict]):
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM chart_drawings WHERE user_id = ? AND instrument = ?"), (user_id, instrument))
            for d in drawings:
                cur.execute(
                    adapt_sql("INSERT INTO chart_drawings (drawing_id, user_id, instrument, tool_type, payload_json) VALUES (?, ?, ?, ?, ?)"),
                    (d["id"], user_id, instrument, d["tool_type"], json.dumps(d)),
                )

    def delete_drawing(self, user_id: str, drawing_id: str):
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM chart_drawings WHERE user_id = ? AND drawing_id = ?"), (user_id, drawing_id))

    def save_note(self, user_id: str, note: dict) -> dict:
        nid = note.get("note_id") or f"NOTE-{secrets.token_hex(4).upper()}"
        with db_transaction() as cur:
            cur.execute(
                adapt_sql(
                    """
                    INSERT INTO strategy_notes (
                        note_id, user_id, session_id, instrument, strategy_name, replay_ts,
                        trade_id, drawing_id, market_conditions, observations, mistakes, lessons
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(note_id) DO UPDATE SET
                        strategy_name = excluded.strategy_name, market_conditions = excluded.market_conditions,
                        observations = excluded.observations, mistakes = excluded.mistakes, lessons = excluded.lessons
                    """
                ),
                (
                    nid, user_id, note.get("session_id"), note.get("instrument", "XAU/USD"),
                    note.get("strategy_name", ""), note.get("replay_ts"),
                    note.get("trade_id"), note.get("drawing_id"),
                    note.get("market_conditions", ""), note.get("observations", ""),
                    note.get("mistakes", ""), note.get("lessons", ""),
                ),
            )
        return {**note, "note_id": nid}

    def list_notes(self, user_id: str, session_id: Optional[str] = None) -> List[dict]:
        with db_transaction() as cur:
            if session_id:
                cur.execute(adapt_sql("SELECT * FROM strategy_notes WHERE user_id = ? AND session_id = ? ORDER BY created_at DESC"), (user_id, session_id))
            else:
                cur.execute(adapt_sql("SELECT * FROM strategy_notes WHERE user_id = ? ORDER BY created_at DESC"), (user_id,))
            return [dict(r) for r in cur.fetchall()]
