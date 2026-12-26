import time
import uuid
from fastapi import APIRouter, Depends, HTTPException
from ...indicators.custom_signal import CustomSignalError, summarize_signal, validate_signal_config
from ...schemas.phase3 import CustomIndicatorReq
from ..dependencies import get_engine, repo, resolve_uid

router = APIRouter(prefix="/api/custom-indicators", tags=["custom-indicators"])
MAX_SAVED_PER_USER = 50


def _validate(config):
    try:
        return validate_signal_config(config)
    except CustomSignalError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("")
def list_indicators(uid: str = Depends(resolve_uid)):
    return {"indicators": repo.list_custom_indicators(uid)}


@router.post("")
def create_indicator(req: CustomIndicatorReq, uid: str = Depends(resolve_uid)):
    if len(repo.list_custom_indicators(uid)) >= MAX_SAVED_PER_USER:
        raise HTTPException(status_code=400, detail=f"You can save up to {MAX_SAVED_PER_USER} custom indicators.")
    cfg = _validate(req.config)
    now = int(time.time())
    record = {"id": f"CIN-{uuid.uuid4().hex[:8].upper()}", "name": cfg["name"], "config": cfg, "created_at": now, "updated_at": now}
    repo.save_custom_indicator(uid, record)
    return record


@router.put("/{indicator_id}")
def update_indicator(indicator_id: str, req: CustomIndicatorReq, uid: str = Depends(resolve_uid)):
    existing = repo.get_custom_indicator(uid, indicator_id)
    if existing is None:
        raise HTTPException(status_code=404, detail="Custom indicator not found")
    cfg = _validate(req.config)
    record = {**existing, "name": cfg["name"], "config": cfg, "updated_at": int(time.time())}
    repo.save_custom_indicator(uid, record)
    return record


@router.delete("/{indicator_id}")
def delete_indicator(indicator_id: str, uid: str = Depends(resolve_uid)):
    if not repo.delete_custom_indicator(uid, indicator_id):
        raise HTTPException(status_code=404, detail="Custom indicator not found")
    return {"deleted": indicator_id}


@router.post("/preview")
def preview_indicator(req: CustomIndicatorReq, uid: str = Depends(resolve_uid)):
    """Runs the rule over the closed bars of the chart currently open in the replay or live session."""
    cfg = _validate(req.config)
    eng = get_engine(uid)
    if eng.clock is None:
        raise HTTPException(status_code=400, detail="Start Bar Replay or the live chart to preview a signal.")
    got = eng.visible_candles(eng.clock.symbol, eng.clock.chart_timeframe)
    candles = got[0] if got else []
    return {
        "symbol": eng.clock.symbol,
        "timeframe": eng.clock.chart_timeframe,
        "config": cfg,
        **summarize_signal(cfg, candles),
    }
