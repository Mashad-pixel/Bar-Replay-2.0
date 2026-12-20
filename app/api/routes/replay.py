from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, Query
from ...schemas.requests import ReplayStartReq, SyncChartsReq
from ..dependencies import get_engine, repo, resolve_uid

router = APIRouter(prefix="/api/replay", tags=["replay"])


@router.post("/start")
def start_replay(req: ReplayStartReq, uid: str = Depends(resolve_uid)):
    try:
        return get_engine(uid).start_replay(
            symbol=req.symbol, mode=req.mode, start_ts=req.start_ts, range_window=req.range_window,
            range_start_ts=req.range_start_ts, range_end_ts=req.range_end_ts, timeframe=req.timeframe,
            update_interval=req.update_interval, speed=req.speed, reset_account=req.reset_account,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/state")
def get_replay_state(uid: str = Depends(resolve_uid)):
    return get_engine(uid).get_state_payload()


@router.post("/play")
def play_replay(uid: str = Depends(resolve_uid)):
    return get_engine(uid).play()


@router.post("/pause")
def pause_replay(uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    state = eng.pause()
    if eng.clock:
        repo.save_session(uid, eng.clock.session_id, f"AutoSave {eng.clock.symbol}", eng.clock.symbol, eng.clock.current_ts, eng.export_session_blob())
    return state


@router.post("/step-forward")
def step_forward(uid: str = Depends(resolve_uid)):
    return get_engine(uid).step_forward()


@router.post("/step-backward")
def step_backward(uid: str = Depends(resolve_uid)):
    return get_engine(uid).step_backward()


@router.post("/restart")
def restart_replay(uid: str = Depends(resolve_uid)):
    return get_engine(uid).restart()


@router.post("/timeframe")
def switch_timeframe(timeframe: str = Query(...), uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    try:
        res = eng.switch_timeframe(timeframe)
        if eng.clock:
            repo.save_session(uid, eng.clock.session_id, f"AutoSave {eng.clock.symbol}", eng.clock.symbol, eng.clock.current_ts, eng.export_session_blob())
        return res
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/update-interval")
def set_update_interval(interval: str = Query(...), uid: str = Depends(resolve_uid)):
    try:
        return get_engine(uid).set_update_interval(interval)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/speed")
def set_speed(speed: float = Query(..., gt=0, le=200), uid: str = Depends(resolve_uid)):
    return get_engine(uid).set_speed(speed)


@router.post("/indicators")
def set_indicators(configs: List[Dict[str, Any]], uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    eng.active_indicators = configs
    return eng.get_state_payload()


@router.post("/multi-chart")
def configure_multi_chart(req: SyncChartsReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    eng.sync_mode = req.sync_mode
    eng.sync_charts = req.charts
    return {"sync_mode": eng.sync_mode, "panels": eng.get_multi_chart_state()}
