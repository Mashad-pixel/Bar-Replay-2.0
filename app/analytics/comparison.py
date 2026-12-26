"""Instrument comparison math: own-history stats, normalized performance, relative movement and correlation.

Input is one closes series per instrument, indexed by bar time in seconds, already limited to the period and
with any developing (incomplete) candle removed by the caller. All percentages are in percent units.

Definitions
- return_pct: last close / first close - 1 over the instrument's own bars in the period.
- annualized_vol_pct: sample stdev of bar-to-bar simple returns, scaled by sqrt(observed bars per day * 365).
  The bars-per-day figure comes from the data itself, so weekend gaps are averaged in. It is an estimate.
- max_drawdown_pct: worst close relative to the running peak close (<= 0).
- normalized: each instrument divided by its own first common close, base 100.
- relative: ratio of each instrument to the first selected instrument, rebased to 100 at the first common bar.
- correlation: Pearson correlation of simple returns on bars both instruments share. Shown only when at least
  MIN_CORRELATION_OVERLAP returns overlap and both series vary.
"""
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

MIN_CORRELATION_OVERLAP = 30
MAX_SERIES_POINTS = 1500
SECONDS_PER_DAY = 86400.0


def _round(value: float, digits: int = 4) -> Optional[float]:
    if value is None or not np.isfinite(value):
        return None
    return round(float(value), digits)


def decimate_indices(n: int, max_points: int = MAX_SERIES_POINTS) -> np.ndarray:
    """Evenly spaced positions that always include the first and last point."""
    if n <= max_points:
        return np.arange(n)
    return np.unique(np.linspace(0, n - 1, max_points).round().astype(int))


def instrument_stats(closes: pd.Series) -> Dict[str, Any]:
    closes = closes.dropna().astype(float)
    n = len(closes)
    out: Dict[str, Any] = {
        "bars": n, "first_ts": None, "last_ts": None, "first_close": None, "last_close": None,
        "return_pct": None, "annualized_vol_pct": None, "max_drawdown_pct": None,
        "best_bar_pct": None, "worst_bar_pct": None,
    }
    if n == 0:
        return out
    times = closes.index.to_numpy(dtype=np.int64)
    vals = closes.to_numpy(dtype=float)
    out.update(first_ts=int(times[0]), last_ts=int(times[-1]), first_close=_round(vals[0], 6), last_close=_round(vals[-1], 6))
    if vals[0] > 0:
        out["return_pct"] = _round((vals[-1] / vals[0] - 1.0) * 100.0)
    peak = np.maximum.accumulate(vals)
    out["max_drawdown_pct"] = _round(float(((vals / peak) - 1.0).min()) * 100.0)
    if n >= 2:
        rets = vals[1:] / vals[:-1] - 1.0
        out["best_bar_pct"] = _round(float(rets.max()) * 100.0)
        out["worst_bar_pct"] = _round(float(rets.min()) * 100.0)
        if len(rets) >= 2:
            span_days = max((times[-1] - times[0]) / SECONDS_PER_DAY, 1e-9)
            bars_per_day = (n - 1) / span_days
            out["annualized_vol_pct"] = _round(float(np.std(rets, ddof=1)) * np.sqrt(bars_per_day * 365.0) * 100.0)
    return out


def aligned_closes(series: Dict[str, pd.Series]) -> pd.DataFrame:
    """Closes on bars every instrument shares (inner join on time)."""
    if not series:
        return pd.DataFrame()
    frames = [s.rename(sym) for sym, s in series.items()]
    return pd.concat(frames, axis=1, join="inner").dropna()


def normalized_performance(aligned: pd.DataFrame) -> pd.DataFrame:
    return aligned.div(aligned.iloc[0]).mul(100.0)


def relative_movement(aligned: pd.DataFrame, base: str) -> Dict[str, pd.Series]:
    """Each other instrument divided by the base, rebased to 100 at the first common bar."""
    out: Dict[str, pd.Series] = {}
    ratio_base = aligned[base]
    for sym in aligned.columns:
        if sym == base:
            continue
        ratio = aligned[sym] / ratio_base
        out[f"{sym} / {base}"] = ratio / ratio.iloc[0] * 100.0
    return out


def correlation_matrix(series: Dict[str, pd.Series], min_overlap: int = MIN_CORRELATION_OVERLAP):
    symbols = list(series.keys())
    matrix: Dict[str, Dict[str, Optional[float]]] = {a: {b: None for b in symbols} for a in symbols}
    overlap: Dict[str, Dict[str, int]] = {a: {b: 0 for b in symbols} for a in symbols}
    for i, a in enumerate(symbols):
        for j, b in enumerate(symbols):
            if j < i:
                continue
            joined = pd.concat([series[a].rename("a"), series[b].rename("b")], axis=1, join="inner").dropna()
            rets = joined.pct_change().dropna()
            n = len(rets)
            overlap[a][b] = overlap[b][a] = n
            if n < min_overlap:
                continue
            if rets["a"].std(ddof=1) == 0 or rets["b"].std(ddof=1) == 0:
                continue
            value = _round(rets["a"].corr(rets["b"]))
            matrix[a][b] = matrix[b][a] = value
    return matrix, overlap


def compare_series(series: Dict[str, pd.Series], max_points: int = MAX_SERIES_POINTS) -> Dict[str, Any]:
    """Full comparison result for two or more non-empty instrument series, in the order given."""
    symbols = list(series.keys())
    instruments = [{"symbol": s, **instrument_stats(series[s])} for s in symbols]
    aligned = aligned_closes(series)
    common = {
        "bars": int(len(aligned)),
        "first_ts": int(aligned.index[0]) if len(aligned) else None,
        "last_ts": int(aligned.index[-1]) if len(aligned) else None,
    }
    normalized: Dict[str, Any] = {"times": [], "series": {}}
    relative: Dict[str, Any] = {"base": symbols[0] if symbols else None, "times": [], "series": {}}
    if len(aligned) >= 2:
        idx = decimate_indices(len(aligned), max_points)
        norm = normalized_performance(aligned)
        normalized = {
            "times": [int(aligned.index[i]) for i in idx],
            "series": {s: [_round(norm[s].iloc[i], 4) for i in idx] for s in symbols},
        }
        if len(symbols) >= 2:
            rel = relative_movement(aligned, symbols[0])
            relative = {
                "base": symbols[0],
                "times": normalized["times"],
                "series": {name: [_round(s.iloc[i], 4) for i in idx] for name, s in rel.items()},
            }
    matrix, overlap = correlation_matrix(series)
    return {
        "instruments": instruments,
        "common": common,
        "normalized": normalized,
        "relative": relative,
        "correlation": {"matrix": matrix, "overlap": overlap, "min_overlap": MIN_CORRELATION_OVERLAP},
    }
