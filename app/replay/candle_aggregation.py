from typing import Dict, List, Any, Optional, Tuple
import numpy as np
import pandas as pd

SUPPORTED_TIMEFRAMES: Dict[str, int] = {
    "1m": 60,
    "5m": 300,
    "15m": 900,
    "30m": 1800,
    "45m": 2700,
    "1h": 3600,
    "2h": 7200,
    "4h": 14400,
    "1W": 604800,
}

WEEK_OFFSET_SEC = 345600  # Align Unix epoch to Monday 00:00 UTC


def bucket_start_ts(ts_sec: int, timeframe: str) -> int:
    if timeframe not in SUPPORTED_TIMEFRAMES:
        raise ValueError(f"Unsupported timeframe '{timeframe}'. Supported: {list(SUPPORTED_TIMEFRAMES.keys())}")
    if timeframe == "1W":
        return ((ts_sec + WEEK_OFFSET_SEC) // 604800) * 604800 - WEEK_OFFSET_SEC
    tf_sec = SUPPORTED_TIMEFRAMES[timeframe]
    return (ts_sec // tf_sec) * tf_sec


def aggregate_candles_strict(
    df_visible: pd.DataFrame,
    timeframe: str,
    replay_ts: int,
    max_bars: int = 1500,
) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """
    Aggregates strictly revealed historical bars (`time <= replay_ts`) into any of the 9 timeframes.
    - Guarantees ZERO lookahead (`time <= replay_ts` double-enforced here as defense-in-depth).
    - Accurately constructs developing/incomplete higher-timeframe candles (e.g. 10:07 AM -> developing 10:00-10:15 15m bar).
    - Emits a warning if requested timeframe is finer than the underlying dataset resolution.
    """
    if timeframe not in SUPPORTED_TIMEFRAMES:
        raise ValueError(f"Unsupported timeframe '{timeframe}'")
    if df_visible is None or df_visible.empty:
        return [], None

    # Defense-in-depth zero-lookahead filter
    vis = df_visible.loc[df_visible["time"] <= replay_ts]
    if vis.empty:
        return [], None

    tf_sec = SUPPORTED_TIMEFRAMES[timeframe]
    warning = None
    if len(vis) >= 2:
        diffs = np.diff(vis["time"].to_numpy(dtype=np.int64))
        pos = diffs[diffs > 0]
        if len(pos) > 0:
            base_res = int(np.median(pos))
            if tf_sec < base_res:
                warning = (
                    f"Underlying data resolution is ~{base_res}s, which is coarser than requested timeframe '{timeframe}' ({tf_sec}s). "
                    "Showing available base bars without fabricating intrabar data."
                )

    if timeframe == "1m" or warning is not None:
        sliced = vis.tail(max_bars)
        out = []
        for r in sliced.itertuples(index=False):
            vol = None if pd.isna(r.volume) else float(r.volume)
            out.append({
                "time": int(r.time),
                "open": float(r.open),
                "high": float(r.high),
                "low": float(r.low),
                "close": float(r.close),
                "volume": vol,
                "is_developing": False,
            })
        return out, warning

    times = vis["time"].to_numpy(dtype=np.int64)
    if timeframe == "1W":
        buckets = ((times + WEEK_OFFSET_SEC) // 604800) * 604800 - WEEK_OFFSET_SEC
    else:
        buckets = (times // tf_sec) * tf_sec

    work = vis.assign(bucket=buckets)
    has_vol = bool(work["volume"].notna().any())
    grouped = work.groupby("bucket", sort=True, as_index=False).agg(
        open=("open", "first"),
        high=("high", "max"),
        low=("low", "min"),
        close=("close", "last"),
        volume=("volume", "sum"),
        last_bar_time=("time", "max"),
    )

    if len(grouped) > max_bars:
        grouped = grouped.tail(max_bars)

    records: List[Dict[str, Any]] = []
    for row in grouped.itertuples(index=False):
        b_start = int(row.bucket)
        b_end_exclusive = b_start + tf_sec
        is_developing = replay_ts < (b_end_exclusive - 60)
        records.append({
            "time": b_start,
            "open": float(row.open),
            "high": float(row.high),
            "low": float(row.low),
            "close": float(row.close),
            "volume": float(row.volume) if has_vol else None,
            "is_developing": bool(is_developing),
        })
    return records, None
