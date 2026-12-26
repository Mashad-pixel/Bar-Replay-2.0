from typing import Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from ...trading.calendar import available_filters, calendar_day, calendar_month, parse_day
from ..dependencies import get_engine, repo, resolve_uid

router = APIRouter(prefix="/api/calendar", tags=["calendar"])


def _strategy_map(uid: str) -> Dict[str, str]:
    """trade_id -> strategy name from the newest journal note that names one."""
    out: Dict[str, str] = {}
    for note in repo.list_notes(uid):  # newest first
        trade_id = note.get("trade_id")
        name = (note.get("strategy_name") or "").strip()
        if trade_id and name:
            out.setdefault(trade_id, name)
    return out


def _inputs(uid: str):
    eng = get_engine(uid)
    trades = [t.to_dict() for t in eng.trading.trades]  # closed trades only; open positions are not in this list
    return trades, _strategy_map(uid), float(eng.trading.account.initial_capital)


def _bad(exc: Exception):
    raise HTTPException(status_code=400, detail=str(exc))


@router.get("/month")
def month(
    year: int = Query(..., ge=2000, le=2100),
    month: int = Query(..., ge=1, le=12),
    instrument: Optional[str] = Query(None, max_length=20),
    strategy: Optional[str] = Query(None, max_length=80),
    uid: str = Depends(resolve_uid),
):
    trades, strategies, capital = _inputs(uid)
    try:
        return calendar_month(trades, strategies, capital, year, month, instrument=instrument, strategy=strategy)
    except ValueError as exc:
        _bad(exc)


@router.get("/day")
def day(
    date: str = Query(..., max_length=10),
    instrument: Optional[str] = Query(None, max_length=20),
    strategy: Optional[str] = Query(None, max_length=80),
    uid: str = Depends(resolve_uid),
):
    trades, strategies, capital = _inputs(uid)
    try:
        return calendar_day(trades, strategies, capital, parse_day(date), instrument=instrument, strategy=strategy)
    except ValueError as exc:
        _bad(exc)


@router.get("/filters")
def filters(uid: str = Depends(resolve_uid)):
    trades, strategies, _ = _inputs(uid)
    return available_filters(trades, strategies)
