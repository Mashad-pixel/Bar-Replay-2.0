import json
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from ...analytics.volume_analysis import analyze_volume
from ...market_data.instruments import get_instrument
from ...replay.candle_aggregation import SUPPORTED_TIMEFRAMES
from ...schemas.phase3 import VolumeAnalysisReq
from ..dependencies import get_engine, resolve_uid

router = APIRouter(prefix="/api/analysis", tags=["analysis"])


def _fast_json(payload) -> Response:
    return Response(content=json.dumps(payload, separators=(",", ":")), media_type="application/json")


@router.post("/volume")
def volume_analysis(req: VolumeAnalysisReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    if eng.clock is None:
        raise HTTPException(status_code=400, detail="Start Bar Replay or the live chart before analysing volume.")
    if req.timeframe not in SUPPORTED_TIMEFRAMES:
        raise HTTPException(status_code=400, detail=f"Unsupported timeframe '{req.timeframe}'")
    try:
        spec = get_instrument(req.symbol)
    except Exception:
        raise HTTPException(status_code=400, detail=f"Unknown instrument '{req.symbol}'")

    got = eng.visible_candles(spec.symbol, req.timeframe, max_bars=250000)
    candles, mode = got if got else ([], "LIVE" if eng.is_live else "REPLAY")
    cursor = int(eng.clock.current_ts)

    if req.mode == "FIXED":
        if req.from_ts is None or req.to_ts is None:
            raise HTTPException(status_code=400, detail="Fixed range needs from_ts and to_ts.")
        if req.from_ts > req.to_ts:
            raise HTTPException(status_code=400, detail="from_ts must be before to_ts.")
        upper = min(int(req.to_ts), cursor)  # never read past the replay cursor
        candles = [c for c in candles if int(req.from_ts) <= int(c["time"]) <= upper]
    else:
        candles = candles[-req.bars:]

    result = analyze_volume(candles, volume_type=spec.volume_type, rows=req.rows, value_area=req.value_area)
    result.update({
        "symbol": spec.symbol,
        "timeframe": req.timeframe,
        "mode": req.mode,
        "replay_ts": cursor,
        "data_mode": mode,
    })
    return _fast_json(result)
