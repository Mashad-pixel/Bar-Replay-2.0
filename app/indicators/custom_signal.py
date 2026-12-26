"""Custom signal configurations: a controlled, declarative rule language.

A user builds a signal from up to six conditions joined with AND or OR. Each condition
compares two operands (price, a constant, or an output of a whitelisted indicator) with
one of four operators. The configuration is plain JSON that is validated field by field.
Nothing here evaluates user-supplied code: there is no eval, exec, or expression parser.

Signal output for the chart is an oscillator series that is 1 while the rule holds,
0 while it does not, and empty during indicator warm-up.
"""
import math
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np

from .series import INDICATOR_OUTPUTS, closes, compare, constant, crosses_above, crosses_below, indicator_values

MAX_CONDITIONS = 6
MAX_NAME_LENGTH = 60
MAX_CONSTANT = 1e9
OPERATORS = ("above", "below", "crosses_above", "crosses_below")
LOGIC_MODES = ("AND", "OR")
CUSTOM_SIGNAL_NAME = "CUSTOM_SIGNAL"

# indicator -> parameter -> (min, max, default). Bounds keep every configuration cheap and sensible.
PARAM_SPECS: Dict[str, Dict[str, Tuple[float, float, float]]] = {
    "EMA": {"period": (1, 500, 20)},
    "SMA": {"period": (1, 500, 20)},
    "RSI": {"period": (2, 100, 14)},
    "ATR": {"period": (1, 100, 14)},
    "MACD": {"fast": (2, 100, 12), "slow": (3, 200, 26), "signal": (2, 100, 9)},
    "BOLLINGER": {"period": (2, 500, 20), "std": (0.5, 5.0, 2.0)},
}


class CustomSignalError(ValueError):
    """Raised for any configuration the validator refuses."""


def _as_number(value: Any, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise CustomSignalError(f"{label} must be a finite number")
    return float(value)


def normalize_params(indicator: str, raw: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    spec = PARAM_SPECS[indicator]
    raw = dict(raw or {})
    unknown = set(raw) - set(spec)
    if unknown:
        raise CustomSignalError(f"{indicator} has no parameter(s): {', '.join(sorted(unknown))}")
    out: Dict[str, Any] = {}
    for key, (lo, hi, default) in spec.items():
        value = _as_number(raw.get(key, default), f"{indicator} {key}")
        if isinstance(default, int):
            if not float(value).is_integer():
                raise CustomSignalError(f"{indicator} {key} must be a whole number")
            value = int(value)
        if not lo <= value <= hi:
            raise CustomSignalError(f"{indicator} {key} must be between {lo:g} and {hi:g}")
        out[key] = value
    if indicator == "MACD" and out["fast"] >= out["slow"]:
        raise CustomSignalError("MACD fast period must be shorter than the slow period")
    return out


def _normalize_operand(raw: Any, label: str) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise CustomSignalError(f"{label} must be an object")
    kind = raw.get("kind")
    if kind == "price":
        return {"kind": "price"}
    if kind == "value":
        value = _as_number(raw.get("value"), f"{label} value")
        if abs(value) > MAX_CONSTANT:
            raise CustomSignalError(f"{label} value is out of range")
        return {"kind": "value", "value": value}
    if kind == "indicator":
        indicator = str(raw.get("indicator", "")).strip().upper()
        if indicator not in INDICATOR_OUTPUTS:
            raise CustomSignalError(f"{label} indicator must be one of: {', '.join(INDICATOR_OUTPUTS)}")
        output = str(raw.get("output") or INDICATOR_OUTPUTS[indicator][0]).strip().lower()
        if output not in INDICATOR_OUTPUTS[indicator]:
            raise CustomSignalError(f"{indicator} output must be one of: {', '.join(INDICATOR_OUTPUTS[indicator])}")
        return {
            "kind": "indicator",
            "indicator": indicator,
            "params": normalize_params(indicator, raw.get("params")),
            "output": output,
        }
    raise CustomSignalError(f"{label} kind must be price, value or indicator")


def _normalize_condition(raw: Any, index: int) -> Dict[str, Any]:
    label = f"Condition {index + 1}"
    if not isinstance(raw, dict):
        raise CustomSignalError(f"{label} must be an object")
    lhs = _normalize_operand(raw.get("lhs"), f"{label} left side")
    rhs = _normalize_operand(raw.get("rhs"), f"{label} right side")
    if lhs["kind"] == "value":
        raise CustomSignalError(f"{label}: the left side cannot be a constant")
    op = str(raw.get("op", "")).strip().lower()
    if op not in OPERATORS:
        raise CustomSignalError(f"{label} operator must be one of: {', '.join(OPERATORS)}")
    return {"lhs": lhs, "op": op, "rhs": rhs}


def validate_signal_config(raw: Any) -> Dict[str, Any]:
    """Returns a normalized copy of the configuration, or raises CustomSignalError."""
    if not isinstance(raw, dict):
        raise CustomSignalError("Configuration must be an object")
    name = str(raw.get("name", "")).strip()
    if not 1 <= len(name) <= MAX_NAME_LENGTH:
        raise CustomSignalError(f"Name must be 1 to {MAX_NAME_LENGTH} characters")
    logic = str(raw.get("logic", "AND")).strip().upper()
    if logic not in LOGIC_MODES:
        raise CustomSignalError("Logic must be AND or OR")
    conditions = raw.get("conditions")
    if not isinstance(conditions, list) or not 1 <= len(conditions) <= MAX_CONDITIONS:
        raise CustomSignalError(f"Use between 1 and {MAX_CONDITIONS} conditions")
    return {
        "name": name,
        "logic": logic,
        "conditions": [_normalize_condition(c, i) for i, c in enumerate(conditions)],
    }


def _operand_values(operand: Dict[str, Any], candles: Sequence[Dict[str, Any]], cache: Dict[Any, np.ndarray]) -> np.ndarray:
    n = len(candles)
    if operand["kind"] == "price":
        return closes(candles)
    if operand["kind"] == "value":
        return constant(n, operand["value"])
    key = (operand["indicator"], tuple(sorted(operand["params"].items())), operand["output"])
    if key not in cache:
        cache[key] = indicator_values(candles, operand["indicator"], operand["params"], operand["output"])
    return cache[key]


def evaluate_signal_config(config: Dict[str, Any], candles: Sequence[Dict[str, Any]]) -> Dict[str, np.ndarray]:
    """Per-bar result: `value` is 1.0 (rule holds), 0.0 (does not), or NaN (warm-up)."""
    n = len(candles)
    if n == 0:
        return {"value": np.array([], dtype=float), "fires": np.array([], dtype=bool)}
    cache: Dict[Any, np.ndarray] = {}
    holds: List[np.ndarray] = []
    defined = np.ones(n, dtype=bool)
    for cond in config["conditions"]:
        a = _operand_values(cond["lhs"], candles, cache)
        b = _operand_values(cond["rhs"], candles, cache)
        defined &= np.isfinite(a) & np.isfinite(b)
        if cond["op"] == "crosses_above":
            holds.append(crosses_above(a, b))
        elif cond["op"] == "crosses_below":
            holds.append(crosses_below(a, b))
        else:
            holds.append(compare(a, b, cond["op"]))
    stacked = np.vstack(holds)
    combined = stacked.all(axis=0) if config["logic"] == "AND" else stacked.any(axis=0)
    value = np.where(defined, combined.astype(float), np.nan)
    fires = np.zeros(n, dtype=bool)
    fires[1:] = (value[1:] == 1.0) & (value[:-1] != 1.0)
    return {"value": value, "fires": fires}


def compute_custom_signal(candles: Sequence[Dict[str, Any]], params: Optional[Dict[str, Any]], visible: bool = True) -> Dict[str, Any]:
    """Indicator-engine entry point. Returns the same shape every other indicator returns."""
    config = validate_signal_config((params or {}).get("config"))
    result = evaluate_signal_config(config, candles)
    series = [
        {"time": int(c["time"]), "value": None if math.isnan(v) else float(v)}
        for c, v in zip(candles, result["value"])
    ]
    return {
        "name": CUSTOM_SIGNAL_NAME,
        "params": {"config": config, "label": config["name"]},
        "visible": visible,
        "pane": "oscillator",
        "series": {"signal": series},
    }


def summarize_signal(config: Dict[str, Any], candles: Sequence[Dict[str, Any]]) -> Dict[str, Any]:
    """Preview numbers for the builder: how often the rule fired and where it stands now."""
    result = evaluate_signal_config(config, candles)
    fire_idx = np.nonzero(result["fires"])[0]
    last = result["value"][-1] if len(candles) else np.nan
    return {
        "bars": len(candles),
        "warmup_bars": int(np.isnan(result["value"]).sum()),
        "signal_count": int(len(fire_idx)),
        "last_signal_time": int(candles[fire_idx[-1]]["time"]) if len(fire_idx) else None,
        "current_state": None if math.isnan(last) else ("HOLDS" if last == 1.0 else "NOT_HOLDING"),
    }
