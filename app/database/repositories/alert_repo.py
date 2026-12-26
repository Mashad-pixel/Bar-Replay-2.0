import json
from typing import Any, Dict, List, Optional, Set
from ..connection import adapt_sql, db_transaction


def _alert_from_row(row) -> Dict[str, Any]:
    r = dict(row)
    return {
        "id": r["alert_id"],
        "name": r["name"],
        "symbol": r["symbol"],
        "timeframe": r["timeframe"],
        "condition": json.loads(r["condition_json"]),
        "status": r["status"],
        "expires_at": r["expires_at"],
        "cooldown_sec": int(r["cooldown_sec"]),
        "repeat_alert": bool(int(r["repeat_alert"])),
        "reference_price": float(r["reference_price"]) if r["reference_price"] is not None else None,
        "last_fired_at": r["last_fired_at"],
        "fired_count": int(r["fired_count"]),
        "created_at": int(r["created_at_ts"]),
        "updated_at": int(r["updated_at_ts"]),
    }


class AlertRepository:
    """Persistence for price alerts and their notification events. Every query is scoped to user_id."""

    def save_alert(self, user_id: str, alert: Dict[str, Any]) -> None:
        ref = alert.get("reference_price")
        with db_transaction() as cur:
            cur.execute(
                adapt_sql(
                    """
                    INSERT INTO price_alerts (
                        alert_id, user_id, name, symbol, timeframe, condition_json, status, expires_at,
                        cooldown_sec, repeat_alert, reference_price, last_fired_at, fired_count,
                        created_at_ts, updated_at_ts
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(alert_id) DO UPDATE SET
                        name = excluded.name, symbol = excluded.symbol, timeframe = excluded.timeframe,
                        condition_json = excluded.condition_json, status = excluded.status,
                        expires_at = excluded.expires_at, cooldown_sec = excluded.cooldown_sec,
                        repeat_alert = excluded.repeat_alert, reference_price = excluded.reference_price,
                        last_fired_at = excluded.last_fired_at, fired_count = excluded.fired_count,
                        updated_at_ts = excluded.updated_at_ts
                    """
                ),
                (
                    alert["id"], user_id, alert["name"], alert["symbol"], alert["timeframe"],
                    json.dumps(alert["condition"], sort_keys=True), alert["status"], alert.get("expires_at"),
                    int(alert.get("cooldown_sec") or 0), 1 if alert.get("repeat_alert", True) else 0,
                    None if ref is None else repr(float(ref)), alert.get("last_fired_at"),
                    int(alert.get("fired_count") or 0), int(alert["created_at"]), int(alert["updated_at"]),
                ),
            )

    def list_alerts(self, user_id: str) -> List[Dict[str, Any]]:
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT * FROM price_alerts WHERE user_id = ? ORDER BY created_at_ts, alert_id"), (user_id,))
            return [_alert_from_row(r) for r in cur.fetchall()]

    def delete_alert(self, user_id: str, alert_id: str) -> bool:
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM price_alerts WHERE user_id = ? AND alert_id = ?"), (user_id, alert_id))
            return cur.rowcount > 0

    def insert_event(self, user_id: str, event: Dict[str, Any]) -> bool:
        """Stores a notification. Returns False when this alert already produced an event for that bar."""
        with db_transaction() as cur:
            cur.execute(
                adapt_sql(
                    """
                    INSERT INTO alert_events (event_id, alert_id, user_id, bar_time, mode, payload_json, created_at_ts)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(alert_id, bar_time) DO NOTHING
                    """
                ),
                (
                    event["event_id"], event["alert_id"], user_id, int(event["bar_time"]), event["mode"],
                    json.dumps(event, sort_keys=True), int(event["created_at"]),
                ),
            )
            return cur.rowcount > 0

    def fired_bar_times(self, user_id: str, alert_id: str) -> Set[int]:
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT bar_time FROM alert_events WHERE user_id = ? AND alert_id = ?"), (user_id, alert_id))
            return {int(r["bar_time"]) for r in cur.fetchall()}

    def list_events(self, user_id: str, limit: int = 100, unread_only: bool = False) -> List[Dict[str, Any]]:
        sql = "SELECT event_id, payload_json, read_at_ts FROM alert_events WHERE user_id = ?"
        if unread_only:
            sql += " AND read_at_ts IS NULL"
        sql += " ORDER BY created_at_ts DESC, bar_time DESC LIMIT ?"
        with db_transaction() as cur:
            cur.execute(adapt_sql(sql), (user_id, int(limit)))
            rows = cur.fetchall()
        out = []
        for r in rows:
            payload = json.loads(r["payload_json"])
            payload["event_id"] = r["event_id"]
            payload["read"] = r["read_at_ts"] is not None
            out.append(payload)
        return out

    def count_unread_events(self, user_id: str) -> int:
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT COUNT(*) AS n FROM alert_events WHERE user_id = ? AND read_at_ts IS NULL"), (user_id,))
            return int(cur.fetchone()["n"])

    def mark_events_read(self, user_id: str, now_ts: int, event_ids: Optional[List[str]] = None) -> int:
        with db_transaction() as cur:
            if event_ids:
                marks = ",".join("?" for _ in event_ids)
                cur.execute(
                    adapt_sql(f"UPDATE alert_events SET read_at_ts = ? WHERE user_id = ? AND read_at_ts IS NULL AND event_id IN ({marks})"),
                    (int(now_ts), user_id, *event_ids),
                )
            else:
                cur.execute(adapt_sql("UPDATE alert_events SET read_at_ts = ? WHERE user_id = ? AND read_at_ts IS NULL"), (int(now_ts), user_id))
            return cur.rowcount
