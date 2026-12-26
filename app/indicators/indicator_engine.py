from typing import Any, Dict, List
import numpy as np
import pandas as pd
from .trend import compute_trend
from .momentum import compute_momentum
from .volatility import compute_volatility
from .volume import compute_volume

SUPPORTED_INDICATORS = [
    "SMA", "EMA", "WMA", "VWAP",
    "BOLLINGER", "RSI", "MACD", "STOCH_RSI",
    "STOCHASTIC", "ATR", "ADX", "CCI",
    "ROC", "MOMENTUM", "OBV", "VOLUME",
    "PSAR", "ICHIMOKU", "FIBONACCI", "DONCHIAN", "SUPERTREND",
]


def compute_indicator(candles: List[Dict[str, Any]], name: str, params: Dict[str, Any] = None, visible: bool = True) -> Dict[str, Any]:
    params = params or {}
    ind = name.strip().upper()
    if not candles:
        return {"name": ind, "params": params, "visible": visible, "pane": "overlay", "series": {}}
    if ind == "CUSTOM_SIGNAL":
        from .custom_signal import compute_custom_signal
        return compute_custom_signal(candles, params, visible)

    df = pd.DataFrame(candles)
    times = df["time"].to_numpy(dtype=np.int64)
    h, l, c = df["high"].astype(float), df["low"].astype(float), df["close"].astype(float)
    v = pd.to_numeric(df["volume"], errors="coerce").fillna(0.0).astype(float)

    for fn in (compute_trend, compute_momentum, compute_volatility):
        res = fn(ind, times, h, l, c, params, visible)
        if res is not None:
            return res
    res = compute_volume(ind, times, h, l, c, v, params, visible)
    if res is not None:
        return res
    raise ValueError(f"Unsupported indicator '{name}'")
