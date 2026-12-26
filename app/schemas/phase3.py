from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class AlertCreateReq(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    symbol: str = Field(..., min_length=1, max_length=20)
    timeframe: str = Field("15m", min_length=1, max_length=5)
    condition: Dict[str, Any]
    cooldown_sec: int = Field(0, ge=0, le=604800)
    repeat_alert: bool = True
    expires_in_hours: Optional[float] = Field(None, gt=0, le=8760)


class AlertUpdateReq(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=80)
    symbol: Optional[str] = Field(None, min_length=1, max_length=20)
    timeframe: Optional[str] = Field(None, min_length=1, max_length=5)
    condition: Optional[Dict[str, Any]] = None
    cooldown_sec: Optional[int] = Field(None, ge=0, le=604800)
    repeat_alert: Optional[bool] = None
    expires_in_hours: Optional[float] = Field(None, gt=0, le=8760)
    clear_expiry: bool = False


class AlertReadReq(BaseModel):
    event_ids: Optional[List[str]] = None


class VolumeAnalysisReq(BaseModel):
    symbol: str = Field(..., min_length=1, max_length=20)
    timeframe: str = Field("15m", min_length=1, max_length=5)
    mode: str = Field("VISIBLE", pattern="^(VISIBLE|FIXED)$")
    bars: int = Field(100, ge=10, le=5000)
    from_ts: Optional[int] = None
    to_ts: Optional[int] = None
    rows: int = Field(24, ge=4, le=200)
    value_area: float = Field(0.70, ge=0.5, le=0.95)


class CustomIndicatorReq(BaseModel):
    config: Dict[str, Any]
