from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from ...schemas.phase3 import AlertCreateReq, AlertReadReq, AlertUpdateReq
from ...price_alerts.service import AlertError, AlertNotFoundError, DuplicateAlertError, monitoring_for
from ..dependencies import alert_service, get_engine, resolve_uid

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


def _session_for(eng, symbol: str, timeframe: str) -> Dict[str, Any]:
    if eng.clock is None:
        return {"has_session": False, "is_live": False, "has_data": False}
    got = eng.visible_candles(symbol, timeframe)
    return {"has_session": True, "is_live": bool(eng.is_live), "has_data": bool(got and got[0])}


def _with_monitoring(eng, alert: Dict[str, Any]) -> Dict[str, Any]:
    return {**alert, "monitoring": monitoring_for(alert, _session_for(eng, alert["symbol"], alert["timeframe"]))}


def _timeline(eng) -> Optional[int]:
    return int(eng.clock.current_ts) if eng.clock is not None else None


def _provider(eng):
    return eng.visible_candles


def _fail(exc: Exception):
    if isinstance(exc, AlertNotFoundError):
        raise HTTPException(status_code=404, detail=str(exc))
    if isinstance(exc, DuplicateAlertError):
        raise HTTPException(status_code=409, detail=str(exc))
    if isinstance(exc, AlertError):
        raise HTTPException(status_code=400, detail=str(exc))
    raise exc


@router.get("")
def list_alerts(uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    alerts = [_with_monitoring(eng, a) for a in alert_service.list_alerts(uid)]
    return {"alerts": alerts, "unread": alert_service.events(uid, limit=1)["unread"]}


@router.post("")
def create_alert(req: AlertCreateReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    try:
        alert = alert_service.create(
            uid,
            name=req.name,
            symbol=req.symbol,
            timeframe=req.timeframe,
            condition=req.condition,
            cooldown_sec=req.cooldown_sec,
            repeat_alert=req.repeat_alert,
            expires_in_hours=req.expires_in_hours,
            timeline_ts=_timeline(eng),
            provider=_provider(eng),
        )
    except (AlertError, DuplicateAlertError) as exc:
        _fail(exc)
    return _with_monitoring(eng, alert)


@router.patch("/{alert_id}")
def update_alert(alert_id: str, req: AlertUpdateReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    try:
        alert = alert_service.update(
            uid,
            alert_id,
            name=req.name,
            symbol=req.symbol,
            timeframe=req.timeframe,
            condition=req.condition,
            cooldown_sec=req.cooldown_sec,
            repeat_alert=req.repeat_alert,
            expires_in_hours=req.expires_in_hours,
            clear_expiry=req.clear_expiry,
            timeline_ts=_timeline(eng),
            provider=_provider(eng),
        )
    except (AlertError, DuplicateAlertError, AlertNotFoundError) as exc:
        _fail(exc)
    return _with_monitoring(eng, alert)


@router.post("/{alert_id}/pause")
def pause_alert(alert_id: str, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    try:
        return _with_monitoring(eng, alert_service.set_paused(uid, alert_id, True, provider=_provider(eng)))
    except (AlertError, AlertNotFoundError) as exc:
        _fail(exc)


@router.post("/{alert_id}/resume")
def resume_alert(alert_id: str, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    try:
        return _with_monitoring(eng, alert_service.set_paused(uid, alert_id, False, provider=_provider(eng)))
    except (AlertError, AlertNotFoundError) as exc:
        _fail(exc)


@router.delete("/{alert_id}")
def delete_alert(alert_id: str, uid: str = Depends(resolve_uid)):
    try:
        alert_service.delete(uid, alert_id)
    except AlertNotFoundError as exc:
        _fail(exc)
    return {"deleted": alert_id}


@router.get("/events/list")
def list_events(limit: int = Query(100, ge=1, le=500), unread_only: bool = Query(False), uid: str = Depends(resolve_uid)):
    return alert_service.events(uid, limit=limit, unread_only=unread_only)


@router.post("/events/read")
def mark_events_read(req: AlertReadReq, uid: str = Depends(resolve_uid)):
    return {"marked": alert_service.mark_read(uid, req.event_ids)}


@router.post("/evaluate")
def evaluate_alerts(uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    if eng.clock is None:
        return {"events": [], "reason": "Start Bar Replay or the live chart to evaluate alerts."}
    return {"events": alert_service.evaluate(uid, _provider(eng))}
