import json
from decimal import Decimal
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response, StreamingResponse
from ...schemas.requests import AccountCreateReq, OrderCreateReq, PendingOrderModifyReq, PositionCloseReq, PositionModifyReq
from ...trading.trade_journal import filter_and_sort_trades, trades_to_csv
from ...trading.trading_engine import PaperTradingEngine
from ..dependencies import get_engine, resolve_uid

router = APIRouter(prefix="/api", tags=["trading"])


def _fast_json(payload) -> Response:
    return Response(content=json.dumps(payload, separators=(",", ":")), media_type="application/json")


@router.post("/account/new")
def create_account(req: AccountCreateReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    try:
        eng.trading = PaperTradingEngine(initial_capital=Decimal(str(req.initial_capital)), account_name=req.name)
        return _fast_json(eng.get_state_payload())
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/orders/preview")
def preview_order(req: OrderCreateReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    if not eng.clock:
        raise HTTPException(status_code=400, detail="Start replay before previewing orders.")
    mark = eng.mark_prices.get(req.symbol)
    if mark is None:
        raise HTTPException(status_code=400, detail=f"No historical replay price available for {req.symbol}")
    try:
        res = eng.trading.preview_order(
            symbol=req.symbol, direction=req.direction, order_type=req.order_type, sizing_mode=req.sizing_mode,
            size_value=Decimal(str(req.size_value)), leverage=Decimal(str(req.leverage)), mark_price=mark,
            margin_mode=req.margin_mode,
            trigger_price=Decimal(str(req.trigger_price)) if req.trigger_price is not None else None,
            limit_price=Decimal(str(req.limit_price)) if req.limit_price is not None else None,
            stop_loss=Decimal(str(req.stop_loss)) if req.stop_loss is not None else None,
            take_profit=Decimal(str(req.take_profit)) if req.take_profit is not None else None,
            trailing_stop_distance=Decimal(str(req.trailing_stop_distance)) if req.trailing_stop_distance is not None else None,
            mark_prices=eng.mark_prices,
        )
        return _fast_json(res)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/orders")
def place_order(req: OrderCreateReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    if not eng.clock:
        raise HTTPException(status_code=400, detail="Start replay before placing historical orders.")
    mark = eng.mark_prices.get(req.symbol)
    if mark is None:
        raise HTTPException(status_code=400, detail=f"No historical replay price available for {req.symbol}")
    try:
        res = eng.trading.place_order(
            symbol=req.symbol, direction=req.direction, order_type=req.order_type, sizing_mode=req.sizing_mode,
            size_value=Decimal(str(req.size_value)), leverage=Decimal(str(req.leverage)), mark_price=mark,
            replay_ts=eng.clock.current_ts, timeframe=eng.clock.chart_timeframe, margin_mode=req.margin_mode,
            trigger_price=Decimal(str(req.trigger_price)) if req.trigger_price is not None else None,
            limit_price=Decimal(str(req.limit_price)) if req.limit_price is not None else None,
            stop_loss=Decimal(str(req.stop_loss)) if req.stop_loss is not None else None,
            take_profit=Decimal(str(req.take_profit)) if req.take_profit is not None else None,
            trailing_stop_distance=Decimal(str(req.trailing_stop_distance)) if req.trailing_stop_distance is not None else None,
            mark_prices=eng.mark_prices,
        )
        return _fast_json({**res, "state": eng.get_state_payload()})
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch("/orders/{order_id}")
def modify_order(order_id: str, req: PendingOrderModifyReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    try:
        eng.trading.modify_pending_order(
            order_id,
            trigger_price=Decimal(str(req.trigger_price)) if req.trigger_price is not None else None,
            limit_price=Decimal(str(req.limit_price)) if req.limit_price is not None else None,
            stop_loss=Decimal(str(req.stop_loss)) if req.stop_loss is not None else None,
            take_profit=Decimal(str(req.take_profit)) if req.take_profit is not None else None,
        )
        return _fast_json(eng.get_state_payload())
    except ValueError as exc:
        status = 404 if "not found" in str(exc).lower() else 400
        raise HTTPException(status_code=status, detail=str(exc))


@router.delete("/orders/{order_id}")
def cancel_order(order_id: str, uid: str = Depends(resolve_uid)):
    try:
        get_engine(uid).trading.cancel_pending_order(order_id)
        return _fast_json(get_engine(uid).get_state_payload())
    except Exception as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@router.patch("/positions/{position_id}")
def modify_position(position_id: str, req: PositionModifyReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    try:
        eng.trading.modify_position(
            position_id,
            stop_loss=Decimal(str(req.stop_loss)) if req.stop_loss is not None else None,
            take_profit=Decimal(str(req.take_profit)) if req.take_profit is not None else None,
            clear_stop_loss=req.clear_stop_loss,
            clear_take_profit=req.clear_take_profit,
            bracket_levels=req.bracket_levels,
            trailing_stop_distance=Decimal(str(req.trailing_stop_distance)) if req.trailing_stop_distance is not None else None,
            breakeven=req.breakeven,
        )
        return _fast_json(eng.get_state_payload())
    except ValueError as exc:
        status = 404 if "not found" in str(exc).lower() else 400
        raise HTTPException(status_code=status, detail=str(exc))


@router.post("/positions/{position_id}/close")
def close_position(position_id: str, req: PositionCloseReq, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    if not eng.clock:
        raise HTTPException(status_code=400, detail="Replay not active")
    pos = next((p for p in eng.trading.positions if p.position_id == position_id), None)
    if not pos:
        raise HTTPException(status_code=404, detail="Position not found")
    mark = eng.mark_prices.get(pos.symbol, pos.entry_price)
    try:
        trade = eng.trading.close_position(
            position_id, exit_mark_price=mark, replay_ts=eng.clock.current_ts,
            close_fraction=Decimal(str(req.fraction)), session_id=eng.clock.session_id,
            update_interval=eng.clock.replay_update_interval,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return _fast_json({"trade": trade.to_dict(), "state": eng.get_state_payload()})


@router.post("/positions/{position_id}/reverse")
def reverse_position(position_id: str, uid: str = Depends(resolve_uid)):
    eng = get_engine(uid)
    if not eng.clock:
        raise HTTPException(status_code=400, detail="Replay not active")
    pos = next((p for p in eng.trading.positions if p.position_id == position_id), None)
    if not pos:
        raise HTTPException(status_code=404, detail="Position not found")
    mark = eng.mark_prices.get(pos.symbol, pos.entry_price)
    try:
        res = eng.trading.reverse_position(
            position_id=position_id, mark_price=mark, replay_ts=eng.clock.current_ts,
            session_id=eng.clock.session_id, update_interval=eng.clock.replay_update_interval,
            mark_prices=eng.mark_prices,
        )
        return _fast_json({**res, "state": eng.get_state_payload()})
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/trades")
def get_trades(instrument: Optional[str] = None, direction: Optional[str] = None, result: Optional[str] = None, sort_by: str = "exit_timestamp", uid: str = Depends(resolve_uid)):
    return filter_and_sort_trades(get_engine(uid).trading.trades, instrument=instrument, direction=direction, result=result, sort_by=sort_by)


@router.get("/trades/export-csv")
def export_trades(uid: str = Depends(resolve_uid)):
    csv_text = trades_to_csv(get_engine(uid).trading.trades)
    return StreamingResponse(iter([csv_text]), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=replaydesk_trade_journal.csv"})
