from dataclasses import dataclass, asdict
import io
from typing import List, Optional, Tuple
import numpy as np
import pandas as pd


@dataclass
class DataQualityReport:
    raw_rows: int
    valid_rows: int
    duplicates_removed: int
    invalid_ohlc_removed: int
    invalid_timestamp_removed: int
    missing_gaps_count: int
    weekend_breaks_count: int
    has_volume: bool
    volume_type: str
    provider: str
    start_ts: Optional[int]
    end_ts: Optional[int]
    detected_resolution_sec: Optional[int]
    status: str  # "CLEAN", "WARNINGS", "EMPTY"
    warnings: List[str]

    def to_dict(self) -> dict:
        return asdict(self)


def validate_and_clean_ohlcv(
    df: pd.DataFrame,
    provider: str = "local_import",
    volume_type: str = "tick_volume",
) -> Tuple[pd.DataFrame, DataQualityReport]:
    """
    Strict OHLCV validation & cleaning:
    - Validates timestamps are valid UTC integers and sorted ascending.
    - Detects and removes duplicate timestamps (keeping last).
    - Rejects invalid OHLC rows (high < max(o,c,l), low > min(o,c,h), <= 0 prices).
    - NEVER fabricates missing candles or invents volume when volume is absent.
    """
    warnings: List[str] = []
    if df is None or df.empty:
        return (
            pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"]),
            DataQualityReport(
                raw_rows=0, valid_rows=0, duplicates_removed=0, invalid_ohlc_removed=0,
                invalid_timestamp_removed=0, missing_gaps_count=0, weekend_breaks_count=0,
                has_volume=False, volume_type=volume_type, provider=provider,
                start_ts=None, end_ts=None, detected_resolution_sec=None,
                status="EMPTY", warnings=["Dataset contains no rows."],
            ),
        )

    raw_rows = len(df)
    work = df.copy()
    for col in ("time", "open", "high", "low", "close"):
        if col not in work.columns:
            raise ValueError(f"Missing required column '{col}'")

    work["time"] = pd.to_numeric(work["time"], errors="coerce")
    bad_ts_mask = work["time"].isna() | (work["time"] <= 0)
    invalid_ts = int(bad_ts_mask.sum())
    work = work.loc[~bad_ts_mask].copy()
    work["time"] = work["time"].astype("int64")

    for col in ("open", "high", "low", "close"):
        work[col] = pd.to_numeric(work[col], errors="coerce")

    has_vol_col = "volume" in work.columns
    if has_vol_col:
        work["volume"] = pd.to_numeric(work["volume"], errors="coerce")
        has_real_vol = bool(work["volume"].notna().any() and (work["volume"].fillna(0) > 0).any())
        # Keep NaN as NaN if not provided; do not fabricate volume
    else:
        work["volume"] = np.nan
        has_real_vol = False

    # Validate OHLC physical constraints
    max_oc = np.maximum(work["open"], work["close"])
    min_oc = np.minimum(work["open"], work["close"])
    valid_ohlc = (
        work["open"].notna()
        & work["high"].notna()
        & work["low"].notna()
        & work["close"].notna()
        & (work["open"] > 0)
        & (work["high"] > 0)
        & (work["low"] > 0)
        & (work["close"] > 0)
        & (work["high"] >= max_oc)
        & (work["high"] >= work["low"])
        & (work["low"] <= min_oc)
    )
    invalid_ohlc = int((~valid_ohlc).sum())
    work = work.loc[valid_ohlc].copy()

    # Deduplicate timestamps
    before_dedup = len(work)
    work = work.sort_values("time", kind="mergesort").drop_duplicates(subset=["time"], keep="last").reset_index(drop=True)
    duplicates_removed = before_dedup - len(work)

    if invalid_ts > 0:
        warnings.append(f"Removed {invalid_ts} rows with invalid timestamps.")
    if invalid_ohlc > 0:
        warnings.append(f"Removed {invalid_ohlc} rows violating OHLC bounds (high < open/close/low or low > open/close/high).")
    if duplicates_removed > 0:
        warnings.append(f"Deduplicated {duplicates_removed} duplicate timestamps.")

    # Detect base resolution and missing gaps
    detected_res = None
    missing_gaps = 0
    weekend_breaks = 0
    if len(work) >= 2:
        diffs = np.diff(work["time"].to_numpy(dtype=np.int64))
        pos_diffs = diffs[diffs > 0]
        if len(pos_diffs) > 0:
            detected_res = int(np.min(pos_diffs)) if len(pos_diffs) < 5 else int(np.median(pos_diffs))
            gap_thresh = min(180 * 60, max(detected_res * 3, 60 * 3)) if detected_res > 3600 else max(detected_res * 3, 180 * 60 if detected_res <= 60 else detected_res * 3)
            gap_idxs = np.where(diffs > gap_thresh)[0]
            times_arr = work["time"].to_numpy(dtype=np.int64)
            for idx in gap_idxs:
                dur_min = int((times_arr[idx + 1] - times_arr[idx]) // 60)
                start_dt = pd.to_datetime(int(times_arr[idx]), unit="s", utc=True)
                if start_dt.weekday() == 4 and 40 * 60 <= dur_min <= 56 * 60:
                    weekend_breaks += 1
                else:
                    missing_gaps += 1

    if missing_gaps > 0:
        warnings.append(f"Detected {missing_gaps} non-weekend missing data gap(s). Gaps are preserved—never fabricated.")
    if not has_real_vol:
        warnings.append("Source did not supply positive volume values; volume left unfabricated.")

    clean = work[["time", "open", "high", "low", "close", "volume"]].copy()
    status = "CLEAN" if not warnings else "WARNINGS"
    report = DataQualityReport(
        raw_rows=raw_rows,
        valid_rows=len(clean),
        duplicates_removed=duplicates_removed,
        invalid_ohlc_removed=invalid_ohlc,
        invalid_timestamp_removed=invalid_ts,
        missing_gaps_count=missing_gaps,
        weekend_breaks_count=weekend_breaks,
        has_volume=has_real_vol,
        volume_type=volume_type if has_real_vol else "unavailable",
        provider=provider,
        start_ts=int(clean["time"].iloc[0]) if not clean.empty else None,
        end_ts=int(clean["time"].iloc[-1]) if not clean.empty else None,
        detected_resolution_sec=detected_res,
        status=status,
        warnings=warnings,
    )
    return clean, report



def datetime_series_to_unix_seconds(series: pd.Series) -> pd.Series:
    """
    Converts a UTC tz-aware datetime Series to int64 Unix seconds safely across
    BOTH pandas 2 (nanosecond default) and pandas 3 (microsecond default).
    """
    epoch = pd.Timestamp("1970-01-01", tz="UTC")
    return ((series - epoch) // pd.Timedelta(seconds=1)).astype("int64")


def parse_csv_bytes(raw_bytes: bytes, source_timezone: str = "UTC") -> pd.DataFrame:
    """Parses CSV exports from Dukascopy, HistData, Investing.com, Yahoo Finance, and TradingView."""
    text = raw_bytes.decode("utf-8-sig", errors="replace").strip()
    if not text:
        raise ValueError("CSV file is empty")

    first_line = text.splitlines()[0]
    sep = ";" if ";" in first_line and "," not in first_line else ","
    first_token = first_line.split(sep)[0].strip()
    has_header = any(ch.isalpha() for ch in first_token)

    if has_header:
        df = pd.read_csv(io.StringIO(text), sep=sep)
    else:
        df = pd.read_csv(
            io.StringIO(text),
            sep=sep,
            header=None,
            names=["time", "open", "high", "low", "close", "volume"],
        )

    cols = {c.strip().lower().replace('"', ""): c for c in df.columns}

    def pick(cands: List[str]) -> Optional[str]:
        for c in cands:
            if c in cols:
                return cols[c]
        return None

    t_col = pick(["time", "timestamp", "datetime", "date", "gmt time", "local time"])
    o_col = pick(["open", "o"])
    h_col = pick(["high", "h"])
    l_col = pick(["low", "l"])
    c_col = pick(["close", "price", "last", "c", "adj close"])
    v_col = pick(["volume", "vol.", "vol", "v", "tick_volume", "real_volume"])

    if not all([t_col, o_col, h_col, l_col, c_col]):
        raise ValueError(f"Could not detect OHLC columns in {list(df.columns)}.")

    raw_t = df[t_col]
    if pd.api.types.is_numeric_dtype(raw_t):
        vals = raw_t.astype("int64")
        ts = (vals // 1000).astype("int64") if vals.median() > 1e12 else vals
    else:
        parsed = pd.to_datetime(raw_t.astype(str).str.strip(), errors="coerce")
        if parsed.isna().all():
            raise ValueError("Unable to parse timestamp strings.")
        if parsed.dt.tz is None:
            parsed = parsed.dt.tz_localize(source_timezone, ambiguous="infer", nonexistent="shift_forward").dt.tz_convert("UTC")
        else:
            parsed = parsed.dt.tz_convert("UTC")
        ts = datetime_series_to_unix_seconds(parsed)

    def to_num(s: pd.Series) -> pd.Series:
        if pd.api.types.is_numeric_dtype(s):
            return s.astype("float64")
        return pd.to_numeric(s.astype(str).str.replace(",", "", regex=False).str.strip(), errors="coerce")

    out = pd.DataFrame({
        "time": ts,
        "open": to_num(df[o_col]),
        "high": to_num(df[h_col]),
        "low": to_num(df[l_col]),
        "close": to_num(df[c_col]),
        "volume": to_num(df[v_col]) if v_col else np.nan,
    })
    return out
