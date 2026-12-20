import csv
import io
from dataclasses import dataclass, asdict
from typing import List, Optional


@dataclass
class TradeRecord:
    trade_id: str
    account_id: str
    instrument: str
    asset_category: str
    direction: str
    order_type: str
    entry_price: float
    exit_price: float
    entry_timestamp: int
    exit_timestamp: int
    position_size: float
    lot_size: float
    contract_quantity: float
    leverage: float
    margin_used: float
    initial_stop_loss: Optional[float]
    final_stop_loss: Optional[float]
    take_profit: Optional[float]
    gross_pnl: float
    opening_fees: float
    closing_fees: float
    spread_cost: float
    slippage_cost: float
    net_pnl: float
    return_percentage: float
    trade_duration: int
    closing_reason: str
    replay_session_id: str
    replay_date: str
    chart_timeframe: str
    replay_update_interval: str
    user_notes: str = ""

    def to_dict(self) -> dict:
        return asdict(self)


def filter_and_sort_trades(
    trades: List[TradeRecord],
    instrument: Optional[str] = None,
    direction: Optional[str] = None,
    result: Optional[str] = None,  # WIN, LOSS, LIQUIDATED
    min_leverage: Optional[float] = None,
    account_id: Optional[str] = None,
    session_id: Optional[str] = None,
    start_ts: Optional[int] = None,
    end_ts: Optional[int] = None,
    sort_by: str = "exit_timestamp",
    descending: bool = True,
) -> List[dict]:
    rows = [t.to_dict() for t in trades]
    if instrument:
        rows = [r for r in rows if r["instrument"] == instrument]
    if direction:
        rows = [r for r in rows if r["direction"] == direction.upper()]
    if result == "WIN":
        rows = [r for r in rows if r["net_pnl"] > 0]
    elif result == "LOSS":
        rows = [r for r in rows if r["net_pnl"] <= 0]
    elif result == "LIQUIDATED":
        rows = [r for r in rows if "LIQUIDATION" in r["closing_reason"]]
    if min_leverage is not None:
        rows = [r for r in rows if r["leverage"] >= min_leverage]
    if account_id:
        rows = [r for r in rows if r["account_id"] == account_id]
    if session_id:
        rows = [r for r in rows if r["replay_session_id"] == session_id]
    if start_ts is not None:
        rows = [r for r in rows if r["entry_timestamp"] >= start_ts]
    if end_ts is not None:
        rows = [r for r in rows if r["exit_timestamp"] <= end_ts]

    valid_sort = {"entry_timestamp", "exit_timestamp", "net_pnl", "trade_duration", "position_size"}
    key = sort_by if sort_by in valid_sort else "exit_timestamp"
    rows.sort(key=lambda r: r[key], reverse=descending)
    return rows


def trades_to_csv(trades: List[TradeRecord]) -> str:
    buf = io.StringIO()
    if not trades:
        fields = list(TradeRecord.__dataclass_fields__.keys())
        csv.DictWriter(buf, fieldnames=fields).writeheader()
        return buf.getvalue()
    fields = list(TradeRecord.__dataclass_fields__.keys())
    writer = csv.DictWriter(buf, fieldnames=fields)
    writer.writeheader()
    for t in trades:
        writer.writerow(t.to_dict())
    return buf.getvalue()
