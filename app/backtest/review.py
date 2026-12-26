"""Trade replay review: opens a completed backtest trade in its own replay session.

The review uses a separate ReplayEngine per user, so it never touches the user's live paper
account or journal. The replay only reveals candles up to its clock, so future bars stay hidden.
"""

from dataclasses import dataclass
from decimal import Decimal
from typing import Any, Dict, Optional

from ..replay.replay_engine import ReplayEngine

_sessions: Dict[str, "ReviewSession"] = {}


@dataclass
class ReviewSession:
    result_id: str
    trade_index: int
    trade: Dict[str, Any]
    timeframe: str
    engine: ReplayEngine


def _markers(trade: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "direction": trade["direction"],
        "entry_ts": int(trade["entry_timestamp"]),
        "entry_price": float(trade["entry_price"]),
        "exit_ts": int(trade["exit_timestamp"]),
        "exit_price": float(trade["exit_price"]),
        "stop_loss": trade.get("initial_stop_loss"),
        "take_profit": trade.get("take_profit"),
        "final_stop_loss": trade.get("final_stop_loss"),
        "closing_reason": trade["closing_reason"],
        "net_pnl": float(trade["net_pnl"]),
        "fees": float(trade["fees"]),
        "quantity": float(trade["quantity"]),
        "return_pct": float(trade["return_percentage"]),
    }


def open_review(store, uid: str, result: Dict[str, Any], trade_index: int) -> Dict[str, Any]:
    trades = result["trades"]
    if not (0 <= trade_index < len(trades)):
        raise ValueError(f"Trade index {trade_index} is out of range (0..{len(trades) - 1})")
    trade = trades[trade_index]
    eng = ReplayEngine(store, initial_capital=Decimal(str(result["config"]["initial_capital"])))
    # Start on the entry bar: everything before it is visible context, nothing after it is revealed.
    eng.start_replay(
        result["symbol"], mode="DATE_TIME", start_ts=int(trade["entry_timestamp"]),
        timeframe=result["timeframe"], update_interval="SAME_AS_TF", reset_account=True,
    )
    _sessions[uid] = ReviewSession(result["id"], trade_index, trade, result["timeframe"], eng)
    return review_payload(uid)


def _session(uid: str) -> ReviewSession:
    s = _sessions.get(uid)
    if s is None:
        raise ValueError("No trade review is open. Open a trade from the backtest results first.")
    return s


def review_payload(uid: str) -> Dict[str, Any]:
    s = _session(uid)
    state = s.engine.get_state_payload()
    return {
        "result_id": s.result_id,
        "trade_index": s.trade_index,
        "trade": _markers(s.trade),
        "timeframe": s.timeframe,
        "state": state,
    }


def step(uid: str, direction: str) -> Dict[str, Any]:
    s = _session(uid)
    if direction == "forward":
        s.engine.step_forward()
    elif direction == "backward":
        s.engine.step_backward()
    else:
        raise ValueError("direction must be forward or backward")
    return review_payload(uid)


def close_review(uid: str) -> bool:
    return _sessions.pop(uid, None) is not None
