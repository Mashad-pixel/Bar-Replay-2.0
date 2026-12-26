"""Causal entry and exit conditions for backtests.

Every condition produces one boolean per bar. The value for bar i uses only bars 0..i,
so a signal is known once bar i has closed. The backtester acts on it at bar i+1's open.
Indicator maths is reused from app.indicators (compute_indicator), which is causal:
rolling and exponentially weighted windows that never look forward.
"""

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

import numpy as np

from ..indicators.indicator_engine import compute_indicator

CROSS_MODES = ("cross_above", "cross_below", "above", "below")
RSI_MODES = ("below", "above", "cross_below", "cross_above")
BOLLINGER_MODES = (
    "close_below_lower", "close_above_upper",
    "cross_above_lower", "cross_below_upper",
    "close_above_middle", "close_below_middle",
)
LOGIC_MODES = ("AND", "OR")

# Catalogue drives both validation and the frontend condition builder.
CONDITION_CATALOG: Dict[str, Dict[str, Any]] = {
    "ema_cross": {
        "label": "EMA crossover",
        "params": [{"key": "fast", "label": "Fast EMA", "default": 9, "min": 1, "max": 500, "int": True},
                   {"key": "slow", "label": "Slow EMA", "default": 21, "min": 2, "max": 1000, "int": True}],
        "modes": list(CROSS_MODES), "default_mode": "cross_above",
        "mode_help": "Fast EMA vs slow EMA: cross events or state",
    },
    "sma_cross": {
        "label": "SMA crossover",
        "params": [{"key": "fast", "label": "Fast SMA", "default": 20, "min": 1, "max": 500, "int": True},
                   {"key": "slow", "label": "Slow SMA", "default": 50, "min": 2, "max": 1000, "int": True}],
        "modes": list(CROSS_MODES), "default_mode": "cross_above",
        "mode_help": "Fast SMA vs slow SMA: cross events or state",
    },
    "macd_cross": {
        "label": "MACD crossover",
        "params": [{"key": "fast", "label": "Fast", "default": 12, "min": 2, "max": 200, "int": True},
                   {"key": "slow", "label": "Slow", "default": 26, "min": 3, "max": 400, "int": True},
                   {"key": "signal", "label": "Signal", "default": 9, "min": 2, "max": 200, "int": True}],
        "modes": list(CROSS_MODES), "default_mode": "cross_above",
        "mode_help": "MACD line vs signal line",
    },
    "rsi": {
        "label": "RSI level",
        "params": [{"key": "period", "label": "Period", "default": 14, "min": 2, "max": 200, "int": True},
                   {"key": "level", "label": "Level", "default": 30, "min": 0, "max": 100, "int": False}],
        "modes": list(RSI_MODES), "default_mode": "below",
        "mode_help": "below = oversold, above = overbought, cross_* = level crossed on this bar",
    },
    "bollinger": {
        "label": "Bollinger Bands",
        "params": [{"key": "period", "label": "Period", "default": 20, "min": 2, "max": 500, "int": True},
                   {"key": "std", "label": "Std dev", "default": 2.0, "min": 0.1, "max": 10, "int": False}],
        "modes": list(BOLLINGER_MODES), "default_mode": "cross_above_lower",
        "mode_help": "Close versus the upper, middle or lower band",
    },
    "price_level": {
        "label": "Price vs level",
        "params": [{"key": "level", "label": "Level (price)", "default": 0.0, "min": 0.0, "max": 1e12, "int": False}],
        "modes": list(CROSS_MODES), "default_mode": "cross_above",
        "mode_help": "Close vs a fixed price level",
    },
}


@dataclass
class ConditionGroup:
    """A set of conditions combined with one logic operator. Empty groups never fire."""
    conditions: List[Dict[str, Any]] = field(default_factory=list)
    logic: str = "AND"


def _num(params: Dict[str, Any], key: str, spec: Dict[str, Any]) -> float:
    if key not in params:
        raise ValueError(f"Missing parameter '{key}'")
    try:
        v = float(params[key])
    except (TypeError, ValueError):
        raise ValueError(f"Parameter '{key}' must be a number")
    if not np.isfinite(v):
        raise ValueError(f"Parameter '{key}' must be finite")
    if v < spec["min"] or v > spec["max"]:
        raise ValueError(f"Parameter '{key}' must be between {spec['min']:g} and {spec['max']:g}")
    if spec.get("int") and v != int(v):
        raise ValueError(f"Parameter '{key}' must be a whole number")
    return float(v)


def normalize_condition(raw: Dict[str, Any]) -> Dict[str, Any]:
    """Validates one condition and fills defaults. Raises ValueError with a readable message."""
    ctype = str(raw.get("type", "")).strip().lower()
    if ctype not in CONDITION_CATALOG:
        raise ValueError(f"Unknown condition type '{ctype}'. Supported: {', '.join(CONDITION_CATALOG)}")
    cat = CONDITION_CATALOG[ctype]
    raw_params = raw.get("params") or {}
    params: Dict[str, float] = {}
    for spec in cat["params"]:
        if spec["key"] in raw_params:
            params[spec["key"]] = _num(raw_params, spec["key"], spec)
        else:
            params[spec["key"]] = float(spec["default"])
    mode = str(raw.get("mode", cat["default_mode"])).strip().lower()
    if mode not in cat["modes"]:
        raise ValueError(f"Mode '{mode}' is not valid for {cat['label']}. Choose one of: {', '.join(cat['modes'])}")
    if ctype in ("ema_cross", "sma_cross", "macd_cross") and params.get("fast") == params.get("slow"):
        raise ValueError(f"{cat['label']}: fast and slow periods must differ")
    return {"type": ctype, "mode": mode, "params": {k: (int(v) if float(v).is_integer() and k in _int_keys(ctype) else v) for k, v in params.items()}}


def _int_keys(ctype: str) -> set:
    return {p["key"] for p in CONDITION_CATALOG[ctype]["params"] if p.get("int")}


def validate_group(group: Optional[ConditionGroup]) -> ConditionGroup:
    if group is None:
        return ConditionGroup()
    logic = str(group.logic).strip().upper()
    if logic not in LOGIC_MODES:
        raise ValueError("Logic must be AND or OR")
    return ConditionGroup(conditions=[normalize_condition(c) for c in group.conditions], logic=logic)


def max_lookback_bars(conditions: List[Dict[str, Any]]) -> int:
    """Warmup bars an indicator set needs before its values are reliable."""
    lb = 0
    for c in conditions:
        vals = [v for k, v in c["params"].items() if k != "level"]
        if vals:
            lb = max(lb, int(max(vals) * 3))
    return max(lb, 30)


# ---- series helpers -------------------------------------------------------

def _indicator_series(candles: List[Dict[str, Any]], name: str, params: Dict[str, Any], key: str) -> np.ndarray:
    res = compute_indicator(candles, name, params, visible=True)
    pts = res["series"][key]
    if len(pts) != len(candles):
        raise RuntimeError(f"Indicator {name} returned {len(pts)} points for {len(candles)} bars")
    return np.array([np.nan if p["value"] is None else p["value"] for p in pts], dtype=np.float64)


def _cross_bool(a: np.ndarray, b: np.ndarray, mode: str) -> np.ndarray:
    """Evaluates `a <mode> b` per bar. Cross modes compare bar i with bar i-1; NaNs never fire."""
    out = np.zeros(len(a), dtype=bool)
    if mode == "above":
        out = a > b
    elif mode == "below":
        out = a < b
    elif mode == "cross_above":
        prev_a, prev_b = np.roll(a, 1), np.roll(b, 1)
        out = (prev_a <= prev_b) & (a > b)
        out[0] = False
    elif mode == "cross_below":
        prev_a, prev_b = np.roll(a, 1), np.roll(b, 1)
        out = (prev_a >= prev_b) & (a < b)
        out[0] = False
    return np.nan_to_num(out, nan=0.0).astype(bool) & np.isfinite(a) & np.isfinite(b)


def evaluate_condition(candles: List[Dict[str, Any]], cond: Dict[str, Any], closes: Optional[np.ndarray] = None) -> np.ndarray:
    """Boolean array, one value per candle. Index i depends only on candles[0..i]."""
    ctype, mode, p = cond["type"], cond["mode"], cond["params"]
    if closes is None:
        closes = np.array([float(c["close"]) for c in candles], dtype=np.float64)
    if ctype in ("ema_cross", "sma_cross"):
        name, key = ("EMA", "ema") if ctype == "ema_cross" else ("SMA", "sma")
        fast = _indicator_series(candles, name, {"period": int(p["fast"])}, key)
        slow = _indicator_series(candles, name, {"period": int(p["slow"])}, key)
        return _cross_bool(fast, slow, mode)
    if ctype == "macd_cross":
        macd_params = {"fast": int(p["fast"]), "slow": int(p["slow"]), "signal": int(p["signal"])}
        line = _indicator_series(candles, "MACD", macd_params, "macd")
        sig = _indicator_series(candles, "MACD", macd_params, "signal")
        return _cross_bool(line, sig, mode)
    if ctype == "rsi":
        rsi = _indicator_series(candles, "RSI", {"period": int(p["period"])}, "rsi")
        level = np.full(len(candles), float(p["level"]))
        if mode == "below":
            return _cross_bool(rsi, level, "below")
        if mode == "above":
            return _cross_bool(rsi, level, "above")
        return _cross_bool(rsi, level, mode)
    if ctype == "bollinger":
        bp = {"period": int(p["period"]), "std": float(p["std"])}
        upper = _indicator_series(candles, "BOLLINGER", bp, "upper")
        middle = _indicator_series(candles, "BOLLINGER", bp, "middle")
        lower = _indicator_series(candles, "BOLLINGER", bp, "lower")
        if mode == "close_below_lower":
            return _cross_bool(closes, lower, "below")
        if mode == "close_above_upper":
            return _cross_bool(closes, upper, "above")
        if mode == "cross_above_lower":
            return _cross_bool(closes, lower, "cross_above")
        if mode == "cross_below_upper":
            return _cross_bool(closes, upper, "cross_below")
        if mode == "close_above_middle":
            return _cross_bool(closes, middle, "above")
        if mode == "close_below_middle":
            return _cross_bool(closes, middle, "below")
    if ctype == "price_level":
        level = np.full(len(candles), float(p["level"]))
        return _cross_bool(closes, level, mode)
    raise ValueError(f"Unsupported condition '{ctype}'")


def evaluate_group(candles: List[Dict[str, Any]], group: ConditionGroup, closes: Optional[np.ndarray] = None) -> np.ndarray:
    n = len(candles)
    if not group.conditions:
        return np.zeros(n, dtype=bool)
    results = [evaluate_condition(candles, c, closes) for c in group.conditions]
    stacked = np.vstack(results)
    return stacked.all(axis=0) if group.logic == "AND" else stacked.any(axis=0)
