from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class ConditionReq(BaseModel):
    type: str
    mode: Optional[str] = None
    params: Dict[str, Any] = Field(default_factory=dict)


class ConditionGroupReq(BaseModel):
    logic: str = "AND"
    conditions: List[ConditionReq] = Field(default_factory=list)


class ExitRuleReq(BaseModel):
    kind: str = "none"
    value: float = 0.0


class BacktestRunReq(BaseModel):
    symbol: str
    timeframe: str = "1h"
    start_ts: int
    end_ts: int
    name: Optional[str] = Field(None, max_length=80)
    initial_capital: float = Field(100_000.0, gt=0)
    sizing_mode: str = "PERCENT_EQUITY"
    sizing_value: float = Field(10.0, gt=0)
    leverage: float = Field(1.0, ge=1, le=100)
    commission_pct: float = Field(0.02, ge=0, le=1)
    slippage_bps: float = Field(1.0, ge=0, le=100)
    direction: str = "LONG"
    long_entry: Optional[ConditionGroupReq] = None
    short_entry: Optional[ConditionGroupReq] = None
    exit: Optional[ConditionGroupReq] = None
    stop_loss: ExitRuleReq = Field(default_factory=ExitRuleReq)
    take_profit: ExitRuleReq = Field(default_factory=ExitRuleReq)


class ReviewOpenReq(BaseModel):
    result_id: str
    trade_index: int = Field(..., ge=0)
