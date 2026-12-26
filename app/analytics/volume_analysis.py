"""Volume analysis over closed candles: volume profile, relative volume, spikes, sessions.

Data honesty rules:
- Volume comes only from the candles' own `volume` field. Nothing is estimated or filled.
- If every value in the window is missing or zero, the result is UNAVAILABLE with a reason
  and no numbers are produced.
- Every result states its volume type. In this app that is tick volume (the number of
  price updates per bar), which is not the exchange-reported traded volume.
- Bull and bear volume is classified only from each candle's direction (close vs open).
  It is labelled as such and is not order-flow data.
- Sessions are UTC calendar days, matching the rest of the app.
"""
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Sequence

import numpy as np

DEFAULT_ROWS = 24
MIN_ROWS = 4
MAX_ROWS = 200
DEFAULT_VALUE_AREA = 0.70
DEFAULT_RVOL_WINDOW = 20
MIN_RVOL_HISTORY = 5
SPIKE_MULTIPLIER = 2.0
MAX_SPIKES = 25
MAX_SESSIONS = 10

VOLUME_TYPE_LABELS = {
    "tick_volume": "Tick volume (price-update count, not exchange-reported traded volume)",
    "real_volume": "Exchange-reported traded volume",
}


def _unavailable(reason: str, volume_type: str, bars: int) -> Dict[str, Any]:
    return {
        "status": "UNAVAILABLE",
        "message": reason,
        "volume_type": volume_type,
        "volume_label": VOLUME_TYPE_LABELS.get(volume_type, volume_type),
        "bars": bars,
        "bars_with_volume": 0,
        "profile": None,
        "relative_volume": None,
        "spikes": [],
        "sessions": [],
        "bull_bear": None,
    }


def volume_profile(candles: Sequence[Dict[str, Any]], volumes: np.ndarray, rows: int = DEFAULT_ROWS,
                   value_area: float = DEFAULT_VALUE_AREA) -> Dict[str, Any]:
    """Volume-by-price histogram with Point of Control and Value Area.

    Each candle's volume is spread over the price bins its high-low range touches, in
    proportion to the overlap. A candle with no range (high == low) goes to the bin that
    contains that price. The Value Area grows outward from the POC, one neighbouring bin
    at a time, always adding the larger of the two neighbours, until it holds `value_area`
    of total volume.
    """
    highs = np.array([float(c["high"]) for c in candles])
    lows = np.array([float(c["low"]) for c in candles])
    lo, hi = float(lows.min()), float(highs.max())
    if hi <= lo:
        hi = lo + max(abs(lo) * 1e-9, 1e-9)
    edges = np.linspace(lo, hi, rows + 1)
    bins = np.zeros(rows, dtype=float)

    for l, h, v in zip(lows, highs, volumes):
        if not np.isfinite(v) or v <= 0:
            continue
        if h <= l:
            idx = int(np.clip(np.searchsorted(edges, l, side="right") - 1, 0, rows - 1))
            bins[idx] += v
            continue
        first = int(np.clip(np.searchsorted(edges, l, side="right") - 1, 0, rows - 1))
        last = int(np.clip(np.searchsorted(edges, h, side="left") - 1, 0, rows - 1))
        for b in range(first, last + 1):
            overlap = min(h, edges[b + 1]) - max(l, edges[b])
            if overlap > 0:
                bins[b] += v * overlap / (h - l)

    total = float(bins.sum())
    poc_i = int(np.argmax(bins))
    target = total * value_area
    lo_i = hi_i = poc_i
    acc = float(bins[poc_i])
    while acc < target and (lo_i > 0 or hi_i < rows - 1):
        below = bins[lo_i - 1] if lo_i > 0 else -1.0
        above = bins[hi_i + 1] if hi_i < rows - 1 else -1.0
        if above >= below:
            hi_i += 1
            acc += float(bins[hi_i])
        else:
            lo_i -= 1
            acc += float(bins[lo_i])

    bin_rows = []
    for b in range(rows):
        bin_rows.append({
            "low": float(edges[b]),
            "high": float(edges[b + 1]),
            "mid": float((edges[b] + edges[b + 1]) / 2.0),
            "volume": float(bins[b]),
            "share_pct": float(bins[b] / total * 100.0) if total > 0 else 0.0,
            "in_value_area": lo_i <= b <= hi_i,
        })
    return {
        "rows": rows,
        "value_area_target": value_area,
        "total_volume": total,
        "poc": float((edges[poc_i] + edges[poc_i + 1]) / 2.0),
        "poc_volume": float(bins[poc_i]),
        "vah": float(edges[hi_i + 1]),
        "val": float(edges[lo_i]),
        "value_area_volume_pct": float(acc / total * 100.0) if total > 0 else 0.0,
        "bins": bin_rows,
    }


def relative_volume(volumes: np.ndarray, window: int = DEFAULT_RVOL_WINDOW) -> np.ndarray:
    """Each bar's volume divided by the mean of the previous `window` bars.

    NaN until at least MIN_RVOL_HISTORY prior bars with volume exist, so early bars never
    produce a misleading ratio.
    """
    n = len(volumes)
    out = np.full(n, np.nan)
    for i in range(n):
        if not np.isfinite(volumes[i]):
            continue
        prev = volumes[max(0, i - window):i]
        prev = prev[np.isfinite(prev)]
        if len(prev) < MIN_RVOL_HISTORY:
            continue
        mean = float(prev.mean())
        if mean > 0:
            out[i] = float(volumes[i]) / mean
    return out


def _utc_day(ts: int) -> str:
    return datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d")


def analyze_volume(
    candles: Sequence[Dict[str, Any]],
    volume_type: str = "tick_volume",
    rows: int = DEFAULT_ROWS,
    value_area: float = DEFAULT_VALUE_AREA,
    rvol_window: int = DEFAULT_RVOL_WINDOW,
    spike_multiplier: float = SPIKE_MULTIPLIER,
) -> Dict[str, Any]:
    bars = len(candles)
    if bars == 0:
        return _unavailable("No closed bars are available in the selected range.", volume_type, 0)

    volumes = np.array([np.nan if c.get("volume") is None else float(c["volume"]) for c in candles])
    with_volume = int(np.sum(np.isfinite(volumes) & (volumes > 0)))
    if with_volume == 0:
        return _unavailable(
            "Volume data is unavailable for this instrument in this range (every bar reports zero or no volume). "
            "No volume has been estimated.",
            volume_type,
            bars,
        )

    rows = int(min(max(rows, MIN_ROWS), MAX_ROWS))
    value_area = float(min(max(value_area, 0.5), 0.95))
    profile = volume_profile(candles, np.nan_to_num(volumes, nan=0.0), rows, value_area)

    rvol = relative_volume(volumes, rvol_window)
    last_rvol = float(rvol[-1]) if np.isfinite(rvol[-1]) else None
    hist = volumes[max(0, bars - 1 - rvol_window):bars - 1]
    hist = hist[np.isfinite(hist)]
    avg_prev = float(hist.mean()) if len(hist) else None

    spike_idx = np.nonzero(np.isfinite(rvol) & (rvol >= spike_multiplier))[0]
    spikes = []
    for i in spike_idx[::-1][:MAX_SPIKES]:
        c = candles[int(i)]
        direction = "UP" if c["close"] > c["open"] else ("DOWN" if c["close"] < c["open"] else "FLAT")
        spikes.append({
            "time": int(c["time"]),
            "volume": float(volumes[i]),
            "relative_volume": float(rvol[i]),
            "direction": direction,
        })

    session_totals: Dict[str, Dict[str, float]] = {}
    for c, v in zip(candles, volumes):
        day = _utc_day(c["time"])
        entry = session_totals.setdefault(day, {"volume": 0.0, "bars": 0})
        entry["bars"] += 1
        if np.isfinite(v):
            entry["volume"] += float(v)
    sessions = [
        {"date": day, "volume": t["volume"], "bars": int(t["bars"])}
        for day, t in sorted(session_totals.items())[-MAX_SESSIONS:]
    ]

    up_vol = down_vol = 0.0
    for c, v in zip(candles, volumes):
        if not np.isfinite(v) or v <= 0:
            continue
        if c["close"] > c["open"]:
            up_vol += float(v)
        elif c["close"] < c["open"]:
            down_vol += float(v)
    classified = up_vol + down_vol
    bull_bear = {
        "method": "Candle direction (close vs open). Tick volume, not order-flow data.",
        "bullish_volume": up_vol,
        "bearish_volume": down_vol,
        "bullish_share_pct": float(up_vol / classified * 100.0) if classified > 0 else None,
    }

    return {
        "status": "OK",
        "message": None,
        "volume_type": volume_type,
        "volume_label": VOLUME_TYPE_LABELS.get(volume_type, volume_type),
        "bars": bars,
        "bars_with_volume": with_volume,
        "window": {"from": int(candles[0]["time"]), "to": int(candles[-1]["time"])},
        "profile": profile,
        "relative_volume": {
            "last": last_rvol,
            "last_volume": float(volumes[-1]) if np.isfinite(volumes[-1]) else None,
            "average_prior": avg_prev,
            "window": rvol_window,
        },
        "spikes": spikes,
        "spike_multiplier": spike_multiplier,
        "sessions": sessions,
        "bull_bear": bull_bear,
    }
