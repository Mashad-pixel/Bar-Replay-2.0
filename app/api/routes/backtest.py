from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
import json

from ...backtest import review as review_mod
from ...backtest import service
from ...backtest.backtester import BacktestConfig, ExitRule
from ...backtest.conditions import CONDITION_CATALOG, ConditionGroup
from ...backtest.backtester import DIRECTIONS, SIZING_MODES, MAX_LEVERAGE
from ...market_data.instruments import registry
from ...replay.candle_aggregation import SUPPORTED_TIMEFRAMES
from ...schemas.backtest import BacktestRunReq, ReviewOpenReq
from ..dependencies import resolve_uid, store

router = APIRouter(prefix="/api/backtests", tags=["backtests"])


def _json(payload) -> Response:
    return Response(content=json.dumps(payload, separators=(",", ":")), media_type="application/json")


def _group(req) -> ConditionGroup:
    if req is None:
        return ConditionGroup()
    return ConditionGroup(conditions=[c.model_dump() for c in req.conditions], logic=req.logic)


def _to_config(req: BacktestRunReq) -> BacktestConfig:
    return BacktestConfig(
        symbol=req.symbol, timeframe=req.timeframe, start_ts=req.start_ts, end_ts=req.end_ts,
        initial_capital=req.initial_capital, sizing_mode=req.sizing_mode, sizing_value=req.sizing_value,
        leverage=req.leverage, commission_pct=req.commission_pct, slippage_bps=req.slippage_bps,
        direction=req.direction, long_entry=_group(req.long_entry), short_entry=_group(req.short_entry),
        exit=_group(req.exit),
        stop_loss=ExitRule(req.stop_loss.kind, req.stop_loss.value),
        take_profit=ExitRule(req.take_profit.kind, req.take_profit.value),
    )


@router.get("/meta")
def backtest_meta(uid: str = Depends(resolve_uid)):
    """Everything the backtest form needs: instruments with data bounds, timeframes, condition catalogue."""
    instruments = []
    for spec in registry.list_all():
        bounds = {}
        for tf in SUPPORTED_TIMEFRAMES:
            lo, hi = store.get_timeframe_bounds(spec.symbol, tf)
            if lo or hi:
                bounds[tf] = {"start_ts": lo, "end_ts": hi}
        instruments.append({
            "symbol": spec.symbol,
            "display_name": spec.display_name,
            "commission_pct": float(spec.commission_rate) * 100.0,
            "price_precision": spec.price_precision,
            "timeframes": bounds,
        })
    return _json({
        "instruments": instruments,
        "timeframes": list(SUPPORTED_TIMEFRAMES),
        "directions": list(DIRECTIONS),
        "sizing_modes": list(SIZING_MODES),
        "max_leverage": MAX_LEVERAGE,
        "conditions": CONDITION_CATALOG,
    })


@router.post("/run")
def run_backtest_route(req: BacktestRunReq, uid: str = Depends(resolve_uid)):
    try:
        result = service.run_for_user(store, uid, _to_config(req), name=req.name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return _json(result)


@router.get("")
def list_backtests(uid: str = Depends(resolve_uid)):
    return _json(service.list_results(uid))


@router.get("/{result_id}")
def get_backtest(result_id: str, uid: str = Depends(resolve_uid)):
    res = service.get_result(uid, result_id)
    if res is None:
        raise HTTPException(status_code=404, detail="Backtest not found")
    return _json(res)


@router.delete("/{result_id}")
def delete_backtest(result_id: str, uid: str = Depends(resolve_uid)):
    if not service.delete_result(uid, result_id):
        raise HTTPException(status_code=404, detail="Backtest not found")
    return {"status": "deleted"}


@router.post("/review/open")
def open_review(req: ReviewOpenReq, uid: str = Depends(resolve_uid)):
    res = service.get_result(uid, req.result_id)
    if res is None:
        raise HTTPException(status_code=404, detail="Backtest not found")
    try:
        return _json(review_mod.open_review(store, uid, res, req.trade_index))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/review/state")
def review_state(uid: str = Depends(resolve_uid)):
    try:
        return _json(review_mod.review_payload(uid))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/review/step")
def review_step(direction: str = Query("forward", pattern="^(forward|backward)$"), uid: str = Depends(resolve_uid)):
    try:
        return _json(review_mod.step(uid, direction))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.post("/review/close")
def review_close(uid: str = Depends(resolve_uid)):
    return {"closed": review_mod.close_review(uid)}
