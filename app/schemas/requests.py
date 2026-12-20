from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class AuthCredentialsReq(BaseModel):
    username: str = Field(..., min_length=3, max_length=64)
    password: str = Field(..., min_length=8, max_length=128)


class ReplayStartReq(BaseModel):
    symbol: str = "XAU/USD"
    mode: str = "DATE_TIME"
    start_ts: Optional[int] = None
    range_window: Optional[str] = "6M"
    range_start_ts: Optional[int] = None
    range_end_ts: Optional[int] = None
    timeframe: str = "15m"
    update_interval: str = "SAME_AS_TF"
    speed: float = Field(1.0, gt=0, le=200)
    reset_account: bool = True


class LiveStartReq(BaseModel):
    symbol: str = "XAU/USD"
    timeframe: str = "15m"
    reset_account: bool = False


class SyncChartsReq(BaseModel):
    sync_mode: str = "ALL_CHARTS"
    charts: List[Dict[str, str]]


class OrderCreateReq(BaseModel):
    symbol: str
    direction: str
    order_type: str = "MARKET"
    sizing_mode: str = "MARGIN"
    size_value: float = Field(..., gt=0)
    leverage: float = Field(100.0, ge=1, le=1000)
    margin_mode: str = "ISOLATED"
    trigger_price: Optional[float] = None
    limit_price: Optional[float] = None
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    trailing_stop_distance: Optional[float] = None


class PendingOrderModifyReq(BaseModel):
    trigger_price: Optional[float] = None
    limit_price: Optional[float] = None
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None


class PositionModifyReq(BaseModel):
    stop_loss: Optional[float] = None
    take_profit: Optional[float] = None
    clear_stop_loss: bool = False
    clear_take_profit: bool = False
    bracket_levels: Optional[List[Dict[str, Any]]] = None
    trailing_stop_distance: Optional[float] = None
    breakeven: bool = False


class PositionCloseReq(BaseModel):
    fraction: float = Field(1.0, gt=0, le=1.0)


class AccountCreateReq(BaseModel):
    initial_capital: float = Field(100000.0, ge=1000.0)
    name: str = "New Replay Account"


class SessionSaveReq(BaseModel):
    name: str
    drawings: Optional[List[Dict[str, Any]]] = None


class DrawingReq(BaseModel):
    id: str
    instrument: str
    tool_type: str
    data: dict


class NoteReq(BaseModel):
    session_id: Optional[str] = None
    instrument: str = "XAU/USD"
    strategy_name: str = ""
    replay_ts: Optional[int] = None
    trade_id: Optional[str] = None
    drawing_id: Optional[str] = None
    market_conditions: str = ""
    observations: str = ""
    mistakes: str = ""
    lessons: str = ""
