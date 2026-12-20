from dataclasses import dataclass, asdict
from enum import Enum
from typing import Optional
from .candle_aggregation import SUPPORTED_TIMEFRAMES


class ReplayStatus(str, Enum):
    IDLE = "IDLE"
    SELECTING_START = "SELECTING_START"
    READY = "READY"
    PLAYING = "PLAYING"
    PAUSED = "PAUSED"
    COMPLETED = "COMPLETED"
    ERROR = "ERROR"


REPLAY_UPDATE_INTERVALS = {
    "1m": 60,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "45m": 2700,
    "1h": 3600,
    "2h": 7200,
    "4h": 14400,
    "1D": 86400,
    "SAME_AS_TF": 0,
}

PRESET_SPEEDS = [0.25, 0.5, 1.0, 2.0, 3.0, 5.0, 10.0, 20.0, 50.0]


@dataclass
class ReplayClockState:
    session_id: str
    symbol: str
    start_ts: int
    current_ts: int
    end_ts: int
    chart_timeframe: str = "15m"
    replay_update_interval: str = "SAME_AS_TF"
    playback_speed: float = 1.0  # Independent of timestamp & update interval!
    status: ReplayStatus = ReplayStatus.READY
    step_count: int = 0
    error_message: Optional[str] = None

    def effective_step_seconds(self) -> int:
        if self.replay_update_interval == "SAME_AS_TF":
            return SUPPORTED_TIMEFRAMES[self.chart_timeframe]
        if self.replay_update_interval not in REPLAY_UPDATE_INTERVALS:
            raise ValueError(f"Unsupported replay update interval '{self.replay_update_interval}'")
        return REPLAY_UPDATE_INTERVALS[self.replay_update_interval]

    def set_speed(self, speed: float) -> float:
        s = float(speed)
        if s <= 0 or s > 200:
            raise ValueError("Playback speed must be > 0 and <= 200x")
        self.playback_speed = round(s, 3)
        return self.playback_speed

    def set_timeframe(self, tf: str) -> str:
        if tf not in SUPPORTED_TIMEFRAMES:
            raise ValueError(f"Unsupported chart timeframe '{tf}'")
        # NEVER mutates current_ts, start_ts, end_ts, or status!
        self.chart_timeframe = tf
        return tf

    def set_update_interval(self, interval: str) -> str:
        if interval not in REPLAY_UPDATE_INTERVALS:
            raise ValueError(f"Unsupported replay update interval '{interval}'")
        self.replay_update_interval = interval
        return interval

    def to_dict(self) -> dict:
        d = asdict(self)
        d["status"] = self.status.value
        d["effective_step_seconds"] = self.effective_step_seconds()
        return d
