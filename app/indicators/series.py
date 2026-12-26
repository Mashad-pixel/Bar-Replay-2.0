"""Shared indicator-series helpers for price alerts and the custom signal builder.

Values come from the same `compute_indicator` engine that draws the chart, so an alert
or custom signal sees exactly the numbers the user sees on screen. Every series is
aligned index-for-index with the candle list it was computed from. Warm-up bars and
missing values are NaN, and a NaN never counts as a crossing or a match.
"""
from typing import Any, Dict, List, Sequence

import numpy as np

# Output keys each indicator exposes through compute_indicator's `series` dict.
INDICATOR_OUTPUTS: Dict[str, tuple] = {
    "EMA": ("ema",),
    "SMA": ("sma",),
    "RSI": ("rsi",),
    "ATR": ("atr",),
    "MACD": ("macd", "signal", "histogram"),
    "BOLLINGER": ("upper", "middle", "lower"),
}


def _column(candles: Sequence[Dict[str, Any]], key: str) -> np.ndarray:
    return np.array([float(c[key]) for c in candles], dtype=float)


def closes(candles: Sequence[Dict[str, Any]]) -> np.ndarray:
    return _column(candles, "close")


def highs(candles: Sequence[Dict[str, Any]]) -> np.ndarray:
    return _column(candles, "high")


def lows(candles: Sequence[Dict[str, Any]]) -> np.ndarray:
    return _column(candles, "low")


def indicator_values(candles: Sequence[Dict[str, Any]], name: str, params: Dict[str, Any], output: str) -> np.ndarray:
    """One output series of an existing indicator, as floats aligned with `candles`."""
    from .indicator_engine import compute_indicator  # local import avoids an import cycle

    if not candles:
        return np.array([], dtype=float)
    res = compute_indicator(list(candles), name, params, visible=True)
    points = res["series"].get(output)
    if points is None:
        raise ValueError(f"{name} has no output '{output}'")
    return np.array([np.nan if p["value"] is None else float(p["value"]) for p in points], dtype=float)


def _finite(*arrays: np.ndarray) -> np.ndarray:
    mask = np.ones(len(arrays[0]), dtype=bool)
    for arr in arrays:
        mask &= np.isfinite(arr)
    return mask


def crosses_above(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """True on bars where `a` moves from at-or-below `b` to strictly above it."""
    n = len(a)
    out = np.zeros(n, dtype=bool)
    if n < 2:
        return out
    ok = _finite(a, b)
    out[1:] = (a[:-1] <= b[:-1]) & (a[1:] > b[1:]) & ok[1:] & ok[:-1]
    return out


def crosses_below(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """True on bars where `a` moves from at-or-above `b` to strictly below it."""
    n = len(a)
    out = np.zeros(n, dtype=bool)
    if n < 2:
        return out
    ok = _finite(a, b)
    out[1:] = (a[:-1] >= b[:-1]) & (a[1:] < b[1:]) & ok[1:] & ok[:-1]
    return out


def compare(a: np.ndarray, b: np.ndarray, op: str) -> np.ndarray:
    """Level comparison; NaN on either side is never a match."""
    ok = _finite(a, b)
    if op == "above":
        return (a > b) & ok
    if op == "below":
        return (a < b) & ok
    raise ValueError(f"Unknown comparison '{op}'")


def constant(n: int, value: float) -> np.ndarray:
    return np.full(n, float(value), dtype=float)
