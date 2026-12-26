"""Alert condition definitions, validation, and bar-by-bar detection.

Every condition is edge-triggered. It fires on the bar where the condition becomes true
(a cross, a first touch, or a threshold move), not on every bar where it stays true.
Detection uses closed bars only, so an alert never fires on a candle still forming.
"""
from typing import Any, Dict, Optional, Sequence

import numpy as np

from ..indicators.series import (
    closes,
    constant,
    crosses_above,
    crosses_below,
    highs,
    indicator_values,
    lows,
)

PRICE_CONDITIONS = ("PRICE_CROSS_ABOVE", "PRICE_CROSS_BELOW", "PRICE_REACH")
CONDITION_TYPES = PRICE_CONDITIONS + (
    "PCT_MOVE", "RSI_CROSS", "EMA_CROSS", "SMA_CROSS", "MACD_CROSS", "BOLLINGER_BREAK",
)
MAX_LEVEL = 1e9


class ConditionError(ValueError):
    pass


def _number(raw: Dict[str, Any], key: str, lo: float, hi: float, default: Optional[float] = None) -> float:
    value = raw.get(key, default)
    if value is None:
        raise ConditionError(f"'{key}' is required")
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not np.isfinite(value):
        raise ConditionError(f"'{key}' must be a finite number")
    value = float(value)
    if not lo <= value <= hi:
        raise ConditionError(f"'{key}' must be between {lo:g} and {hi:g}")
    return value


def _integer(raw: Dict[str, Any], key: str, lo: int, hi: int, default: int) -> int:
    value = _number(raw, key, lo, hi, default)
    if not float(value).is_integer():
        raise ConditionError(f"'{key}' must be a whole number")
    return int(value)


def _choice(raw: Dict[str, Any], key: str, options: Sequence[str], default: Optional[str] = None) -> str:
    value = str(raw.get(key, default) or "").strip().upper()
    if value not in options:
        raise ConditionError(f"'{key}' must be one of: {', '.join(options)}")
    return value


def validate_condition(raw: Any) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise ConditionError("Condition must be an object")
    ctype = str(raw.get("type", "")).strip().upper()
    if ctype not in CONDITION_TYPES:
        raise ConditionError(f"Condition type must be one of: {', '.join(CONDITION_TYPES)}")

    if ctype in PRICE_CONDITIONS:
        return {"type": ctype, "level": _number(raw, "level", 1e-9, MAX_LEVEL)}
    if ctype == "PCT_MOVE":
        return {
            "type": ctype,
            "percent": _number(raw, "percent", 0.01, 100.0),
            "direction": _choice(raw, "direction", ("UP", "DOWN", "ANY"), "ANY"),
        }
    if ctype == "RSI_CROSS":
        return {
            "type": ctype,
            "period": _integer(raw, "period", 2, 100, 14),
            "level": _number(raw, "level", 0.0, 100.0, 70.0),
            "direction": _choice(raw, "direction", ("ABOVE", "BELOW"), "ABOVE"),
        }
    if ctype in ("EMA_CROSS", "SMA_CROSS"):
        fast = _integer(raw, "fast", 1, 500, 9)
        slow = _integer(raw, "slow", 2, 500, 21)
        if fast >= slow:
            raise ConditionError("'fast' must be shorter than 'slow'")
        return {"type": ctype, "fast": fast, "slow": slow, "direction": _choice(raw, "direction", ("ABOVE", "BELOW"), "ABOVE")}
    if ctype == "MACD_CROSS":
        fast = _integer(raw, "fast", 2, 100, 12)
        slow = _integer(raw, "slow", 3, 200, 26)
        if fast >= slow:
            raise ConditionError("'fast' must be shorter than 'slow'")
        return {
            "type": ctype,
            "fast": fast,
            "slow": slow,
            "signal": _integer(raw, "signal", 2, 100, 9),
            "direction": _choice(raw, "direction", ("ABOVE", "BELOW"), "ABOVE"),
        }
    # BOLLINGER_BREAK
    return {
        "type": ctype,
        "period": _integer(raw, "period", 2, 500, 20),
        "std": _number(raw, "std", 0.5, 5.0, 2.0),
        "band": _choice(raw, "band", ("UPPER", "LOWER"), "UPPER"),
    }


def condition_fires(cond: Dict[str, Any], candles: Sequence[Dict[str, Any]], reference_price: Optional[float] = None) -> np.ndarray:
    """Boolean array, one entry per candle: True where this condition becomes true."""
    n = len(candles)
    out = np.zeros(n, dtype=bool)
    if n < 2:
        return out
    ctype = cond["type"]
    close = closes(candles)

    if ctype in PRICE_CONDITIONS:
        level = constant(n, cond["level"])
        if ctype == "PRICE_CROSS_ABOVE":
            return crosses_above(close, level)
        if ctype == "PRICE_CROSS_BELOW":
            return crosses_below(close, level)
        touch = (lows(candles) <= cond["level"]) & (highs(candles) >= cond["level"])
        out[1:] = touch[1:] & ~touch[:-1]
        return out

    if ctype == "PCT_MOVE":
        if not reference_price or reference_price <= 0:
            return out
        pct = (close / float(reference_price) - 1.0) * 100.0
        p = cond["percent"]
        if cond["direction"] == "UP":
            return crosses_above(pct, constant(n, p))
        if cond["direction"] == "DOWN":
            return crosses_below(pct, constant(n, -p))
        return crosses_above(np.abs(pct), constant(n, p))

    if ctype == "RSI_CROSS":
        rsi = indicator_values(candles, "RSI", {"period": cond["period"]}, "rsi")
        level = constant(n, cond["level"])
        return crosses_above(rsi, level) if cond["direction"] == "ABOVE" else crosses_below(rsi, level)

    if ctype in ("EMA_CROSS", "SMA_CROSS"):
        name, output = ("EMA", "ema") if ctype == "EMA_CROSS" else ("SMA", "sma")
        fast = indicator_values(candles, name, {"period": cond["fast"]}, output)
        slow = indicator_values(candles, name, {"period": cond["slow"]}, output)
        return crosses_above(fast, slow) if cond["direction"] == "ABOVE" else crosses_below(fast, slow)

    if ctype == "MACD_CROSS":
        params = {"fast": cond["fast"], "slow": cond["slow"], "signal": cond["signal"]}
        macd = indicator_values(candles, "MACD", params, "macd")
        signal = indicator_values(candles, "MACD", params, "signal")
        return crosses_above(macd, signal) if cond["direction"] == "ABOVE" else crosses_below(macd, signal)

    # BOLLINGER_BREAK
    params = {"period": cond["period"], "std": cond["std"]}
    if cond["band"] == "UPPER":
        return crosses_above(close, indicator_values(candles, "BOLLINGER", params, "upper"))
    return crosses_below(close, indicator_values(candles, "BOLLINGER", params, "lower"))


def describe_condition(cond: Dict[str, Any]) -> str:
    t = cond["type"]
    if t == "PRICE_CROSS_ABOVE":
        return f"Price crossed above {cond['level']:,.4f}".rstrip("0").rstrip(".")
    if t == "PRICE_CROSS_BELOW":
        return f"Price crossed below {cond['level']:,.4f}".rstrip("0").rstrip(".")
    if t == "PRICE_REACH":
        return f"Price reached {cond['level']:,.4f}".rstrip("0").rstrip(".")
    if t == "PCT_MOVE":
        word = {"UP": "up", "DOWN": "down", "ANY": "either way"}[cond["direction"]]
        return f"Price moved {cond['percent']:g}% {word} from the reference price"
    if t == "RSI_CROSS":
        return f"RSI({cond['period']}) crossed {cond['direction'].lower()} {cond['level']:g}"
    if t == "EMA_CROSS":
        return f"EMA({cond['fast']}) crossed {cond['direction'].lower()} EMA({cond['slow']})"
    if t == "SMA_CROSS":
        return f"SMA({cond['fast']}) crossed {cond['direction'].lower()} SMA({cond['slow']})"
    if t == "MACD_CROSS":
        return f"MACD({cond['fast']},{cond['slow']},{cond['signal']}) crossed {cond['direction'].lower()} its signal line"
    return f"Price closed {cond['band'].lower()} Bollinger band({cond['period']}, {cond['std']:g})"
