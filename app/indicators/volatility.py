from typing import Any, Dict
import numpy as np
import pandas as pd
from .helpers import to_series_list


def compute_volatility(ind: str, times: np.ndarray, h: pd.Series, l: pd.Series, c: pd.Series, params: Dict[str, Any], visible: bool):
    if ind == "BOLLINGER":
        p, mult = max(2, int(params.get("period", 20))), float(params.get("std", 2.0))
        mid, sd = c.rolling(p, min_periods=p).mean(), c.rolling(p, min_periods=p).std(ddof=0)
        return {"name": ind, "params": {"period": p, "std": mult}, "visible": visible, "pane": "overlay", "series": {"upper": to_series_list(times, (mid + mult * sd).to_numpy()), "middle": to_series_list(times, mid.to_numpy()), "lower": to_series_list(times, (mid - mult * sd).to_numpy())}}
    if ind == "DONCHIAN":
        p = max(2, int(params.get("period", 20)))
        up, lo = h.rolling(p, min_periods=p).max(), l.rolling(p, min_periods=p).min()
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "overlay", "series": {"upper": to_series_list(times, up.to_numpy()), "middle": to_series_list(times, ((up + lo) / 2.0).to_numpy()), "lower": to_series_list(times, lo.to_numpy())}}
    if ind == "FIBONACCI":
        p = max(10, int(params.get("period", 50)))
        hi, lo = h.rolling(p, min_periods=p).max(), l.rolling(p, min_periods=p).min()
        rng = hi - lo
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "overlay", "series": {"fib_0": to_series_list(times, hi.to_numpy()), "fib_236": to_series_list(times, (hi - rng * 0.236).to_numpy()), "fib_382": to_series_list(times, (hi - rng * 0.382).to_numpy()), "fib_500": to_series_list(times, (hi - rng * 0.500).to_numpy()), "fib_618": to_series_list(times, (hi - rng * 0.618).to_numpy()), "fib_100": to_series_list(times, lo.to_numpy())}}
    if ind == "ATR":
        p = max(1, int(params.get("period", 14)))
        tr = pd.concat([(h - l), (h - c.shift(1)).abs(), (l - c.shift(1)).abs()], axis=1).max(axis=1)
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "oscillator", "series": {"atr": to_series_list(times, tr.ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean().to_numpy())}}
    return None
