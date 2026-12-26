"""Request and workspace shapes for the multi-chart workspace: layouts, chart panes and comparisons."""
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from ..market_data.data_provider import HISTORY_WINDOW_SECONDS
from ..replay.candle_aggregation import SUPPORTED_TIMEFRAMES

LAYOUT_CAPACITY: Dict[str, int] = {"1": 1, "2H": 2, "2V": 2, "4": 4}
CHART_TYPES = ("CANDLES", "HOLLOW", "OHLC", "LINE", "AREA")
MAX_LAYOUT_NAME = 80


def _check_timeframe(value: str) -> str:
    if value not in SUPPORTED_TIMEFRAMES:
        raise ValueError(f"Unsupported timeframe '{value}'. Supported: {list(SUPPORTED_TIMEFRAMES)}")
    return value


class IndicatorSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str = Field(default="", max_length=120)
    name: str = Field(..., min_length=1, max_length=32)
    params: Dict[str, float] = Field(default_factory=dict)
    visible: bool = True


class PaneSpec(BaseModel):
    """One chart in a saved workspace. Drawings are kept per pane, never per instrument."""

    model_config = ConfigDict(extra="ignore")

    id: str = Field(..., min_length=1, max_length=40)
    symbol: str = Field(..., min_length=1, max_length=32)
    timeframe: str = "15m"
    chart_type: str = "CANDLES"
    indicators: List[IndicatorSpec] = Field(default_factory=list, max_length=20)
    drawings: List[Dict[str, Any]] = Field(default_factory=list, max_length=500)
    replay_sync: bool = True
    cursor_ts: Optional[int] = None

    @field_validator("timeframe")
    @classmethod
    def _timeframe(cls, value: str) -> str:
        return _check_timeframe(value)

    @field_validator("chart_type")
    @classmethod
    def _chart_type(cls, value: str) -> str:
        if value not in CHART_TYPES:
            raise ValueError(f"Unsupported chart type '{value}'")
        return value


class SyncSettings(BaseModel):
    model_config = ConfigDict(extra="ignore")

    crosshair: bool = True
    time_axis: bool = False
    scroll: bool = False
    replay: bool = True


class SplitSettings(BaseModel):
    model_config = ConfigDict(extra="ignore")

    x: float = Field(0.5, ge=0.15, le=0.85)
    y: float = Field(0.5, ge=0.15, le=0.85)


class WorkspaceSpec(BaseModel):
    model_config = ConfigDict(extra="ignore")

    layout: str = "1"
    panes: List[PaneSpec] = Field(..., min_length=1, max_length=4)
    splits: SplitSettings = Field(default_factory=SplitSettings)
    sync: SyncSettings = Field(default_factory=SyncSettings)
    active_pane_id: Optional[str] = None

    @model_validator(mode="after")
    def _check_layout(self) -> "WorkspaceSpec":
        if self.layout not in LAYOUT_CAPACITY:
            raise ValueError(f"Unknown layout '{self.layout}'. Use one of {list(LAYOUT_CAPACITY)}")
        if len(self.panes) > LAYOUT_CAPACITY[self.layout]:
            raise ValueError(f"Layout '{self.layout}' shows at most {LAYOUT_CAPACITY[self.layout]} pane(s)")
        ids = [p.id for p in self.panes]
        if len(set(ids)) != len(ids):
            raise ValueError("Pane ids must be unique")
        return self


class ChartPaneReq(BaseModel):
    """Read request for one pane: the cursor, delta anchor or older-history anchor for that chart."""

    model_config = ConfigDict(extra="ignore")

    id: str = Field(..., min_length=1, max_length=40)
    symbol: str = Field(..., min_length=1, max_length=32)
    timeframe: str = "15m"
    indicators: List[IndicatorSpec] = Field(default_factory=list, max_length=20)
    replay_sync: bool = True
    cursor_ts: Optional[int] = None
    since_ts: Optional[int] = None
    before_ts: Optional[int] = None

    @field_validator("timeframe")
    @classmethod
    def _timeframe(cls, value: str) -> str:
        return _check_timeframe(value)


class ChartPanesReq(BaseModel):
    panes: List[ChartPaneReq] = Field(..., min_length=1, max_length=4)
    limit: int = Field(5000, ge=100, le=5000)


class CompareReq(BaseModel):
    symbols: List[str] = Field(..., min_length=2, max_length=6)
    timeframe: str = "1h"
    window: str = "3M"
    start_ts: Optional[int] = None
    end_ts: Optional[int] = None
    as_of_ts: Optional[int] = None

    @field_validator("timeframe")
    @classmethod
    def _timeframe(cls, value: str) -> str:
        return _check_timeframe(value)

    @model_validator(mode="after")
    def _check_window(self) -> "CompareReq":
        if self.window == "CUSTOM":
            if self.start_ts is None:
                raise ValueError("A custom comparison period needs start_ts")
            if self.end_ts is not None and self.end_ts <= self.start_ts:
                raise ValueError("end_ts must be after start_ts")
        elif self.window not in HISTORY_WINDOW_SECONDS:
            raise ValueError(f"Unknown window '{self.window}'. Use one of {list(HISTORY_WINDOW_SECONDS)} or CUSTOM")
        return self


class LayoutCreateReq(BaseModel):
    name: str = Field(..., min_length=1, max_length=MAX_LAYOUT_NAME)
    workspace: WorkspaceSpec


class LayoutUpdateReq(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=MAX_LAYOUT_NAME)
    workspace: Optional[WorkspaceSpec] = None
    is_default: Optional[bool] = None


class SnapshotSaveReq(BaseModel):
    workspace: WorkspaceSpec
