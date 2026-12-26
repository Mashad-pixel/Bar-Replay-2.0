import json
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from ...schemas.requests import LiveStartReq, ReplayStartReq, SyncChartsReq
from ...indicators.custom_signal import CUSTOM_SIGNAL_NAME, CustomSignalError, validate_signal_config
from ...price_alerts.runtime import evaluate_for_user
from ..dependencies import alert_service, get_engine, resolve_uid

router = APIRouter(prefix="/api/replay", tags=["replay"])


def _fast_json(payload: Any) -> Response:
    """Bypasses FastAPI's slow recursive jsonable_encoder for 70k-185k candle arrays (~30x faster)."""
    return Response(content=json.dumps(payload, separators=(",", ":")), media_type="application/json")


@router.post("/start")
def start_replay(req: ReplayStartReq, uid: str = Depends(resolve_uid)):
    try:
        return _fast_json(
            get_engine(uid).start_replay(
                symbol=req.symbol, mode=req.mode, start_ts=req.start_ts, range_window=req.range_window,
                range_start_ts=req.range_start_ts, range_end_ts=req.range_end_ts, timeframe=req.timeframe,
                update_interval=req.update_interval, speed=req.speed, reset_account=req.reset_account,
            )
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/state")
def get_replay_state(uid: str = Depends(resolve_uid)):
    return _fast_json(get_engine(uid).get_state_payload())


@router.get("/history")
def get_replay_history(before: int = Query(...), limit: int = Query(5000, ge=100, le=20000), uid: str = Depends(resolve_uid)):
    return _fast_json(get_engine(uid).get_history_chunk(before, limit))


@router.post("/play")
def play_replay(delta: bool = Query(False), uid: str = Depends(resolve_uid)):
    try:
        return _fast_json(get_engine(uid).play(delta_only=delta))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/pause")
def pause_replay(delta: bool = Query(False), uid: str = Depends(resolve_uid)):
    try:
        return _fast_json(get_engine(uid).pause(delta_only=delta))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/step-forward")
def step_forward(delta: bool = Query(False), uid: str = Depends(resolve_uid)):
    try:
        eng = get_engine(uid)
        payload = eng.step_forward(delta_only=delta)
        payload["alert_events"] = evaluate_for_user(alert_service, uid, eng)
        return _fast_json(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/step-backward")
def step_backward(uid: str = Depends(resolve_uid)):
    try:
        return _fast_json(get_engine(uid).step_backward())
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/restart")
def restart_replay(uid: str = Depends(resolve_uid)):
    try:
        return _fast_json(get_engine(uid).restart())
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/timeframe")
def switch_timeframe(timeframe: str = Query(...), uid: str = Depends(resolve_uid)):
    try:
        return _fast_json(get_engine(uid).switch_timeframe(timeframe))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/update-interval")
def set_update_interval(interval: str = Query(...), delta: bool = Query(False), uid: str = Depends(resolve_uid)):
    try:
        return _fast_json(get_engine(uid).set_update_interval(interval, delta_only=delta))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/speed")
def set_speed(speed: float = Query(..., gt=0, le=200), delta: bool = Query(False), uid: str = Depends(resolve_uid)):
    return _fast_json(get_engine(uid).set_speed(speed, delta_only=delta))


@router.post("/indicators")
def set_indicators(configs: List[Dict[str, Any]], uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    cleaned = []
    for cfg in configs:
        if str(cfg.get("name", "")).strip().upper() == CUSTOM_SIGNAL_NAME:
            try:
                normalized = validate_signal_config((cfg.get("params") or {}).get("config"))
            except CustomSignalError as exc:
                raise HTTPException(status_code=400, detail=f"Custom indicator rejected: {exc}")
            cfg = {**cfg, "name": CUSTOM_SIGNAL_NAME, "params": {"config": normalized, "label": normalized["name"]}}
        cleaned.append(cfg)
    eng.active_indicators = cleaned
    return _fast_json(eng.get_state_payload())


@router.post("/multi-chart")
def configure_multi_chart(req: SyncChartsReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    eng.sync_mode = req.sync_mode
    eng.sync_charts = req.charts
    return _fast_json({"sync_mode": eng.sync_mode, "panels": eng.get_multi_chart_state()})


@router.post("/live/start")
def start_live_chart(req: LiveStartReq, uid: str = Depends(resolve_uid)):
    try:
        return _fast_json(
            get_engine(uid).start_live(
                symbol=req.symbol,
                timeframe=req.timeframe,
                reset_account=req.reset_account,
            )
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/live/poll")
def poll_live_chart(delta: bool = Query(True), uid: str = Depends(resolve_uid)):
    try:
        eng = get_engine(uid)
        payload = eng.poll_live(delta_only=delta)
        payload["alert_events"] = evaluate_for_user(alert_service, uid, eng)
        return _fast_json(payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
