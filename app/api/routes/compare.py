"""Instrument comparison over a common period. Never uses bars after the replay cursor."""
from typing import Dict

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException

from ...analytics.comparison import compare_series
from ...market_data.data_provider import HISTORY_WINDOW_SECONDS
from ...market_data.instruments import get_instrument
from ...replay.candle_aggregation import SUPPORTED_TIMEFRAMES, aggregate_candles_strict
from ...replay.chart_panes import FAR_FUTURE_TS
from ...schemas.workspace import CompareReq
from ..dependencies import get_engine, resolve_uid

router = APIRouter(prefix="/api", tags=["compare"])


def _closes_from_candles(candles) -> pd.Series:
    complete = [(c["time"], c["close"]) for c in candles if not c.get("is_developing")]
    return pd.Series(
        [v for _, v in complete],
        index=pd.Index([t for t, _ in complete], dtype="int64"),
        dtype="float64",
    )


@router.post("/compare")
def compare_instruments(req: CompareReq, uid: str = Depends(resolve_uid)):
    engine = get_engine(uid)
    tf = req.timeframe
    tf_sec = SUPPORTED_TIMEFRAMES[tf]
    live = engine.is_live or engine.clock is None
    frontier = None if live else int(engine.clock.current_ts)
    if frontier is None:
        as_of = FAR_FUTURE_TS if req.as_of_ts is None else int(req.as_of_ts)
    else:
        as_of = frontier if req.as_of_ts is None else min(int(req.as_of_ts), frontier)

    # Resolve instruments and their visible bars first, so the period can be the latest bar all of them share.
    symbols, excluded, visible = [], [], {}
    seen: Dict[str, bool] = {}
    for raw in req.symbols:
        try:
            sym = get_instrument(raw).symbol
        except Exception:  # noqa: BLE001
            excluded.append({"symbol": raw, "reason": "Unknown instrument"})
            continue
        if sym in seen:
            continue
        seen[sym] = True
        symbols.append(sym)
        vis = engine._get_visible_bars(sym, tf, as_of)
        if vis.empty:
            excluded.append({"symbol": sym, "reason": f"No {tf} bars at or before the comparison date"})
            continue
        visible[sym] = vis

    if len(symbols) < 2:
        raise HTTPException(status_code=422, detail="Choose at least two different instruments.")

    latest_common = min(int(v["time"].iloc[-1]) for v in visible.values()) if visible else None
    if req.window == "CUSTOM":
        start = int(req.start_ts)
        end = min(int(req.end_ts), latest_common) if req.end_ts is not None and latest_common is not None else latest_common
    else:
        end = latest_common
        start = (end - HISTORY_WINDOW_SECONDS[req.window]) if end is not None else None
    if start is None or end is None or start >= end:
        raise HTTPException(status_code=422, detail="The comparison period is empty. Choose a later start or a longer window.")

    series: Dict[str, pd.Series] = {}
    warnings = []
    for sym, vis in visible.items():
        window_vis = vis.loc[(vis["time"] >= start) & (vis["time"] <= end)]
        if window_vis.empty:
            excluded.append({"symbol": sym, "reason": "No bars in the selected period"})
            continue
        candles, _ = aggregate_candles_strict(window_vis, tf, end)
        closes = _closes_from_candles(candles)
        if closes.empty:
            excluded.append({"symbol": sym, "reason": "No complete bars in the selected period"})
            continue
        series[sym] = closes
        # Ignore gaps shorter than a few days: weekend closes make a Saturday window start look late.
        if int(closes.index[0]) > start + max(2 * tf_sec, 4 * 86400):
            warnings.append(f"{sym} history starts after the period start; overlapping bars only are compared.")

    if len(series) < 2:
        return {
            "status": "need_two_instruments", "timeframe": tf, "window": req.window,
            "start_ts": start, "end_ts": end, "replay_cursor_ts": frontier,
            "instruments": [], "common": {"bars": 0, "first_ts": None, "last_ts": None},
            "normalized": {"times": [], "series": {}}, "relative": {"base": None, "times": [], "series": {}},
            "correlation": {"matrix": {}, "overlap": {}, "min_overlap": 30},
            "excluded": excluded, "warnings": warnings,
        }

    result = compare_series(series)
    status = "ok" if result["common"]["bars"] >= 2 else "no_overlap"
    if status == "no_overlap":
        warnings.append("The selected instruments share no common bars in this period.")
    return {
        "status": status, "timeframe": tf, "window": req.window,
        "start_ts": start, "end_ts": end, "replay_cursor_ts": frontier,
        **result, "excluded": excluded, "warnings": warnings,
    }
