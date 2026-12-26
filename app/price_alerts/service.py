"""Alert management: create, edit, pause, resume, delete, and on-demand evaluation.

There is no background thread. Alerts are evaluated only when the caller asks for it:
on each replay step and each live poll for the user, or on an explicit evaluate request.
`monitoring_for` reports honestly when an alert is not being evaluated at all.

Timeline rule: expiry is measured on the alert's own timeline. For a replay that is the
replay cursor, for a live chart it is the wall clock. The caller passes `timeline_ts`.
"""
import json
import threading
import time
import uuid
from typing import Any, Callable, Dict, List, Optional, Tuple

from ..market_data.instruments import get_instrument
from ..replay.candle_aggregation import SUPPORTED_TIMEFRAMES
from .conditions import ConditionError, validate_condition
from .engine import evaluate_alert

MAX_ALERTS_PER_USER = 100
MAX_NAME_LENGTH = 80
MAX_COOLDOWN_SEC = 7 * 24 * 3600
MAX_EXPIRY_HOURS = 24 * 365
ACTIVE_STATUSES = ("ACTIVE", "PAUSED")

# Provider returns (closed candles, mode) for a symbol and timeframe at the current replay or live
# cursor, or None when there is no session or no data.
CandleProvider = Callable[[str, str], Optional[Tuple[List[Dict[str, Any]], str]]]


class AlertError(ValueError):
    """User-facing validation or state error. Routes return it as HTTP 400."""


class DuplicateAlertError(AlertError):
    """An active or paused alert with the same instrument, timeframe and condition already exists."""


class AlertNotFoundError(LookupError):
    pass


def _dup_key(symbol: str, timeframe: str, condition: Dict[str, Any]) -> Tuple[str, str, str]:
    return symbol, timeframe, json.dumps(condition, sort_keys=True)


def _clean_name(name: Any) -> str:
    value = str(name or "").strip()
    if not 1 <= len(value) <= MAX_NAME_LENGTH:
        raise AlertError(f"Alert name must be 1 to {MAX_NAME_LENGTH} characters")
    return value


def _clean_instrument(symbol: Any) -> str:
    try:
        return get_instrument(str(symbol)).symbol
    except Exception as exc:  # the instrument registry raises for unknown symbols
        raise AlertError(f"Unknown instrument '{symbol}'") from exc


def _clean_timeframe(timeframe: Any) -> str:
    tf = str(timeframe or "").strip()
    if tf not in SUPPORTED_TIMEFRAMES:
        raise AlertError(f"Unsupported timeframe '{tf}'")
    return tf


def _clean_cooldown(value: Any) -> int:
    try:
        cooldown = int(value or 0)
    except (TypeError, ValueError) as exc:
        raise AlertError("Cooldown must be a whole number of seconds") from exc
    if not 0 <= cooldown <= MAX_COOLDOWN_SEC:
        raise AlertError("Cooldown must be between 0 seconds and 7 days")
    return cooldown


def _expiry_at(base_ts: int, hours: Any) -> Optional[int]:
    if hours is None:
        return None
    try:
        h = float(hours)
    except (TypeError, ValueError) as exc:
        raise AlertError("Expiry must be a number of hours") from exc
    if not 0 < h <= MAX_EXPIRY_HOURS:
        raise AlertError("Expiry must be between 0 and 8760 hours")
    return int(base_ts) + int(h * 3600)


def monitoring_for(alert: Dict[str, Any], session: Dict[str, Any]) -> Dict[str, str]:
    """What the user is told about whether this alert is being evaluated right now.

    `session` = {"has_session": bool, "is_live": bool, "has_data": bool}
    """
    status = alert["status"]
    if status == "PAUSED":
        return {"state": "PAUSED", "label": "Paused", "detail": "Not evaluated until resumed."}
    if status == "EXPIRED":
        return {"state": "EXPIRED", "label": "Expired", "detail": "Reached its expiry time."}
    if status == "TRIGGERED":
        return {"state": "TRIGGERED", "label": "Triggered", "detail": "Fired once and is no longer evaluated. Edit it to re-arm."}
    if not session.get("has_session"):
        return {
            "state": "NOT_MONITORED",
            "label": "Not monitored",
            "detail": "No replay or live chart is running. Alerts are not checked in the background.",
        }
    if not session.get("has_data"):
        return {"state": "NO_DATA", "label": "No data", "detail": "No bars are available for this instrument and timeframe."}
    if session.get("is_live"):
        return {
            "state": "LIVE",
            "label": "Live",
            "detail": "Checked against live market data while the live chart is open in this browser.",
        }
    return {
        "state": "REPLAY",
        "label": "Replay only",
        "detail": "Checked only as the replay cursor advances. Not monitored against live data.",
    }


class AlertService:
    def __init__(self, repo, clock: Callable[[], float] = time.time):
        self.repo = repo
        self._clock = clock
        self._lock = threading.RLock()
        self._alerts: Dict[str, Dict[str, Dict[str, Any]]] = {}
        # alert_id -> {"eval_through": last closed bar time evaluated, "fired": bar times already notified}
        self._runtime: Dict[str, Dict[str, Any]] = {}

    def _now(self) -> int:
        return int(self._clock())

    def _load(self, uid: str) -> Dict[str, Dict[str, Any]]:
        if uid not in self._alerts:
            self._alerts[uid] = {a["id"]: a for a in self.repo.list_alerts(uid)}
        return self._alerts[uid]

    def _rt(self, alert_id: str) -> Dict[str, Any]:
        return self._runtime.setdefault(alert_id, {"eval_through": None, "fired": None})

    def _set_baseline(self, alert: Dict[str, Any], provider: Optional[CandleProvider], reset_reference: bool) -> None:
        """Marks the latest closed bar as already seen, so bars that exist now can never fire the alert.

        Mutates the in-memory alert and runtime only. Callers persist the alert.
        """
        rt = self._rt(alert["id"])
        got = provider(alert["symbol"], alert["timeframe"]) if provider else None
        if not got or not got[0]:
            rt["eval_through"] = None
            return
        candles = got[0]
        rt["eval_through"] = int(candles[-1]["time"])
        if reset_reference or alert.get("reference_price") is None:
            alert["reference_price"] = float(candles[-1]["close"])

    def list_alerts(self, uid: str) -> List[Dict[str, Any]]:
        with self._lock:
            return sorted(self._load(uid).values(), key=lambda a: (a["created_at"], a["id"]))

    def get(self, uid: str, alert_id: str) -> Dict[str, Any]:
        with self._lock:
            alert = self._load(uid).get(alert_id)
            if alert is None:
                raise AlertNotFoundError("Alert not found")
            return alert

    def _ensure_unique(self, alerts: Dict[str, Dict[str, Any]], symbol: str, timeframe: str, condition: Dict[str, Any], skip_id: Optional[str] = None) -> None:
        key = _dup_key(symbol, timeframe, condition)
        for other in alerts.values():
            if other["id"] == skip_id or other["status"] not in ACTIVE_STATUSES:
                continue
            if _dup_key(other["symbol"], other["timeframe"], other["condition"]) == key:
                raise DuplicateAlertError("An active or paused alert with this instrument, timeframe and condition already exists")

    def create(
        self,
        uid: str,
        *,
        name: Any,
        symbol: Any,
        timeframe: Any,
        condition: Any,
        cooldown_sec: Any = 0,
        repeat_alert: bool = True,
        expires_in_hours: Any = None,
        timeline_ts: Optional[int] = None,
        provider: Optional[CandleProvider] = None,
    ) -> Dict[str, Any]:
        try:
            cond = validate_condition(condition)
        except ConditionError as exc:
            raise AlertError(str(exc)) from exc
        clean_symbol, clean_tf = _clean_instrument(symbol), _clean_timeframe(timeframe)
        now = self._now()
        base = int(timeline_ts) if timeline_ts is not None else now
        with self._lock:
            alerts = self._load(uid)
            if len(alerts) >= MAX_ALERTS_PER_USER:
                raise AlertError(f"You can keep up to {MAX_ALERTS_PER_USER} alerts")
            self._ensure_unique(alerts, clean_symbol, clean_tf, cond)
            alert = {
                "id": f"ALT-{uuid.uuid4().hex[:8].upper()}",
                "name": _clean_name(name),
                "symbol": clean_symbol,
                "timeframe": clean_tf,
                "condition": cond,
                "status": "ACTIVE",
                "expires_at": _expiry_at(base, expires_in_hours),
                "cooldown_sec": _clean_cooldown(cooldown_sec),
                "repeat_alert": bool(repeat_alert),
                "reference_price": None,
                "last_fired_at": None,
                "fired_count": 0,
                "created_at": now,
                "updated_at": now,
            }
            self._set_baseline(alert, provider, reset_reference=True)
            self._runtime[alert["id"]] = {"eval_through": self._rt(alert["id"])["eval_through"], "fired": set()}
            self.repo.save_alert(uid, alert)
            alerts[alert["id"]] = alert
            return alert

    def update(
        self,
        uid: str,
        alert_id: str,
        *,
        name: Any = None,
        symbol: Any = None,
        timeframe: Any = None,
        condition: Any = None,
        cooldown_sec: Any = None,
        repeat_alert: Optional[bool] = None,
        expires_in_hours: Any = None,
        clear_expiry: bool = False,
        timeline_ts: Optional[int] = None,
        provider: Optional[CandleProvider] = None,
    ) -> Dict[str, Any]:
        now = self._now()
        base = int(timeline_ts) if timeline_ts is not None else now
        with self._lock:
            alert = self.get(uid, alert_id)
            alerts = self._load(uid)
            new_symbol = _clean_instrument(symbol) if symbol is not None else alert["symbol"]
            new_tf = _clean_timeframe(timeframe) if timeframe is not None else alert["timeframe"]
            new_cond = alert["condition"]
            if condition is not None:
                try:
                    new_cond = validate_condition(condition)
                except ConditionError as exc:
                    raise AlertError(str(exc)) from exc
            rebase = (new_symbol, new_tf, new_cond) != (alert["symbol"], alert["timeframe"], alert["condition"])
            if rebase:
                self._ensure_unique(alerts, new_symbol, new_tf, new_cond, skip_id=alert_id)
            if name is not None:
                alert["name"] = _clean_name(name)
            alert["symbol"], alert["timeframe"], alert["condition"] = new_symbol, new_tf, new_cond
            if cooldown_sec is not None:
                alert["cooldown_sec"] = _clean_cooldown(cooldown_sec)
            if repeat_alert is not None:
                alert["repeat_alert"] = bool(repeat_alert)
            if clear_expiry:
                alert["expires_at"] = None
            elif expires_in_hours is not None:
                alert["expires_at"] = _expiry_at(base, expires_in_hours)
            if alert["status"] in ("TRIGGERED", "EXPIRED"):
                alert["status"] = "ACTIVE"
            if alert["status"] == "ACTIVE" and alert["expires_at"] is not None and alert["expires_at"] <= base:
                alert["status"] = "EXPIRED"
            if rebase:
                rt = self._rt(alert_id)
                rt["eval_through"] = None
                self._set_baseline(alert, provider, reset_reference=True)
            alert["updated_at"] = now
            self.repo.save_alert(uid, alert)
            return alert

    def set_paused(self, uid: str, alert_id: str, paused: bool, provider: Optional[CandleProvider] = None) -> Dict[str, Any]:
        with self._lock:
            alert = self.get(uid, alert_id)
            if paused:
                if alert["status"] != "ACTIVE":
                    raise AlertError(f"Only an active alert can be paused (this one is {alert['status'].lower()})")
                alert["status"] = "PAUSED"
            else:
                if alert["status"] != "PAUSED":
                    raise AlertError(f"Only a paused alert can be resumed (this one is {alert['status'].lower()})")
                alert["status"] = "ACTIVE"
                # Bars that closed while paused are never reported on resume.
                self._rt(alert_id)["eval_through"] = None
                self._set_baseline(alert, provider, reset_reference=False)
            alert["updated_at"] = self._now()
            self.repo.save_alert(uid, alert)
            return alert

    def delete(self, uid: str, alert_id: str) -> None:
        with self._lock:
            self.get(uid, alert_id)
            self.repo.delete_alert(uid, alert_id)
            self._load(uid).pop(alert_id, None)
            self._runtime.pop(alert_id, None)

    def evaluate(self, uid: str, provider: CandleProvider) -> List[Dict[str, Any]]:
        """Checks every active alert against the latest closed bars. Returns only newly stored events."""
        now = self._now()
        new_events: List[Dict[str, Any]] = []
        with self._lock:
            alerts = self._load(uid)
            active = [a for a in alerts.values() if a["status"] == "ACTIVE"]
            if not active:
                return []
            cache: Dict[Tuple[str, str], Optional[Tuple[List[Dict[str, Any]], str]]] = {}
            for alert in sorted(active, key=lambda a: (a["created_at"], a["id"])):
                key = (alert["symbol"], alert["timeframe"])
                if key not in cache:
                    cache[key] = provider(*key)
                got = cache[key]
                if not got:
                    continue
                candles, mode = got
                rt = self._rt(alert["id"])
                if rt["fired"] is None:
                    rt["fired"] = self.repo.fired_bar_times(uid, alert["id"])
                outcome = evaluate_alert(alert, candles, mode, rt["eval_through"], rt["fired"], now)
                rt["eval_through"] = outcome.eval_through
                changed = False
                for ev in outcome.events:
                    ev["event_id"] = f"EVT-{uuid.uuid4().hex[:10].upper()}"
                    if self.repo.insert_event(uid, ev):
                        new_events.append(ev)
                        alert["fired_count"] += 1
                        changed = True
                if outcome.last_fired_at != alert.get("last_fired_at"):
                    alert["last_fired_at"] = outcome.last_fired_at
                    changed = True
                if outcome.reference_price is not None and outcome.reference_price != alert.get("reference_price"):
                    alert["reference_price"] = outcome.reference_price
                    changed = True
                if outcome.stopped:
                    alert["status"] = "TRIGGERED"
                    changed = True
                elif outcome.expired:
                    alert["status"] = "EXPIRED"
                    changed = True
                if changed:
                    alert["updated_at"] = now
                    self.repo.save_alert(uid, alert)
        return new_events

    def events(self, uid: str, limit: int = 100, unread_only: bool = False) -> Dict[str, Any]:
        return {
            "events": self.repo.list_events(uid, limit=limit, unread_only=unread_only),
            "unread": self.repo.count_unread_events(uid),
        }

    def mark_read(self, uid: str, event_ids: Optional[List[str]] = None) -> int:
        return self.repo.mark_events_read(uid, self._now(), event_ids)
