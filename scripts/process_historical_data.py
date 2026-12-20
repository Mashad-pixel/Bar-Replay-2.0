import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
for _cand in (REPO_ROOT, REPO_ROOT / "backend"):
    if _cand.exists() and str(_cand) not in sys.path:
        sys.path.insert(0, str(_cand))

from app.market_data.data_validator import parse_csv_bytes, validate_and_clean_ohlcv  # noqa: E402
from app.replay.candle_aggregation import SUPPORTED_TIMEFRAMES, aggregate_candles_strict  # noqa: E402

TF_FOLDER_MAP = {
    "1m": "1m",
    "5m": "5m",
    "15m": "15m",
    "30m": "30m",
    "45m": "45m",
    "1h": "1h",
    "2h": "2h",
    "4h": "4h",
    "1W": "1w",
}


def has_parquet_engine() -> bool:
    try:
        import pyarrow  # noqa: F401
        return True
    except ImportError:
        try:
            import fastparquet  # noqa: F401
            return True
        except ImportError:
            return False


def write_bars_storage(df: pd.DataFrame, out_base: Path, prefer_parquet: bool = True) -> str:
    out_base.parent.mkdir(parents=True, exist_ok=True)
    if prefer_parquet and has_parquet_engine():
        pq_path = out_base.with_suffix(".parquet")
        df.to_parquet(pq_path, index=False, compression="snappy")
        return str(pq_path)
    csv_path = out_base.with_suffix(".csv")
    df.to_csv(csv_path, index=False)
    return str(csv_path)


def collect_raw_csv_files(raw_dir: Path, root_dir: Path = None, duka_id: str = None) -> List[Path]:
    found: List[Path] = []
    if raw_dir.exists():
        found.extend([p for p in raw_dir.rglob("*") if p.is_file() and p.suffix.lower() in (".csv", ".txt")])
    if not found and root_dir is not None and duka_id:
        dl_dir = root_dir / "download"
        if dl_dir.exists():
            found.extend([
                p for p in dl_dir.glob("*.csv")
                if p.name.lower().startswith(f"{dukas_prefix(duka_id)}-") or p.name.lower() == f"{dukas_prefix(duka_id)}.csv"
            ])
    return sorted(found)


def dukas_prefix(duka_id: str) -> str:
    return duka_id.strip().lower()


def process_instrument(
    root_dir: Path,
    spec_entry: Dict[str, Any],
    source_timezone: str = "UTC",
    prefer_parquet: bool = True,
) -> Dict[str, Any]:
    symbol = spec_entry["symbol"]
    folder = spec_entry["folder"]
    category = spec_entry["category"]
    needs_separate = bool(spec_entry.get("requires_separate_source", False))

    raw_dir = root_dir / "data" / "raw" / category / folder
    csv_files = collect_raw_csv_files(raw_dir, root_dir=root_dir, duka_id=spec_entry.get("dukascopy_id"))

    if not csv_files:
        return {
            "symbol": symbol,
            "folder": folder,
            "category": category,
            "status": "NEEDS_SEPARATE_PROVIDER" if needs_separate else "MISSING_RAW_DATA",
            "raw_files": 0,
            "valid_1m_bars": 0,
            "duplicate_records_removed": 0,
            "invalid_ohlc_removed": 0,
            "missing_intervals_count": 0,
            "weekend_breaks_count": 0,
            "coverage_start_utc": None,
            "coverage_end_utc": None,
            "timeframes_generated": [],
            "source_info": spec_entry.get("note", "No raw CSV files found."),
        }

    frames: List[pd.DataFrame] = []
    total_raw_rows = 0
    total_dup_removed = 0
    total_inv_removed = 0
    total_missing_gaps = 0
    total_weekend_breaks = 0
    warnings: List[str] = []

    for cf in csv_files:
        parsed = parse_csv_bytes(cf.read_bytes(), source_timezone=source_timezone)
        clean_part, rep = validate_and_clean_ohlcv(parsed, provider=f"raw_csv:{cf.name}", volume_type=spec_entry.get("volume_type", "tick_volume"))
        total_raw_rows += rep.raw_rows
        total_dup_removed += rep.duplicates_removed
        total_inv_removed += rep.invalid_ohlc_removed
        total_missing_gaps += rep.missing_gaps_count
        total_weekend_breaks += rep.weekend_breaks_count
        warnings.extend(rep.warnings)
        if not clean_part.empty:
            frames.append(clean_part)

    if not frames:
        return {
            "symbol": symbol,
            "folder": folder,
            "status": "INVALID_DATA",
            "raw_files": len(csv_files),
            "valid_1m_bars": 0,
            "warnings": warnings,
        }

    merged = pd.concat(frames, ignore_index=True)
    merged_clean, merged_rep = validate_and_clean_ohlcv(merged, provider="dukascopy_processed", volume_type=spec_entry.get("volume_type", "tick_volume"))
    total_dup_removed += merged_rep.duplicates_removed

    base_out = root_dir / "data" / "processed" / "1m" / folder
    storage_used = "parquet" if (prefer_parquet and has_parquet_engine()) else "csv_fallback"
    write_bars_storage(merged_clean, base_out, prefer_parquet=prefer_parquet)

    max_ts = int(merged_clean["time"].iloc[-1])
    generated_tfs: List[str] = ["1m"]
    for tf_code, tf_folder in TF_FOLDER_MAP.items():
        if tf_code == "1m":
            continue
        bars, _ = aggregate_candles_strict(merged_clean, tf_code, max_ts, max_bars=2_000_000)
        if bars:
            tf_df = pd.DataFrame([
                {"time": b["time"], "open": b["open"], "high": b["high"], "low": b["low"], "close": b["close"], "volume": b["volume"]}
                for b in bars
            ])
            write_bars_storage(tf_df, root_dir / "data" / "processed" / tf_folder / folder, prefer_parquet=prefer_parquet)
            generated_tfs.append(tf_code)

    start_ts = int(merged_clean["time"].iloc[0])
    end_ts = int(merged_clean["time"].iloc[-1])
    return {
        "symbol": symbol,
        "folder": folder,
        "category": category,
        "status": "PROCESSED",
        "storage_format": storage_used,
        "raw_files": len(csv_files),
        "raw_rows": total_raw_rows,
        "valid_1m_bars": int(len(merged_clean)),
        "duplicate_records_removed": int(total_dup_removed),
        "invalid_ohlc_removed": int(total_inv_removed),
        "missing_intervals_count": int(total_missing_gaps),
        "weekend_breaks_count": int(total_weekend_breaks),
        "coverage_start_ts": start_ts,
        "coverage_end_ts": end_ts,
        "coverage_start_utc": datetime.fromtimestamp(start_ts, tz=timezone.utc).isoformat(),
        "coverage_end_utc": datetime.fromtimestamp(end_ts, tz=timezone.utc).isoformat(),
        "timeframes_generated": generated_tfs,
        "source_info": [f.name for f in csv_files],
    }


def run_pipeline(root_dir: Path, source_timezone: str = "UTC", prefer_parquet: bool = True) -> Dict[str, Any]:
    meta_path = root_dir / "data" / "metadata" / "instruments.json"
    specs = json.loads(meta_path.read_text(encoding="utf-8"))["instruments"]

    results: Dict[str, Any] = {}
    for entry in specs:
        res = process_instrument(root_dir, entry, source_timezone=source_timezone, prefer_parquet=prefer_parquet)
        results[entry["symbol"]] = res

    report = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "parquet_engine_available": has_parquet_engine(),
        "storage_policy": "parquet_with_csv_fallback",
        "fabricates_missing_bars": False,
        "instruments": results,
    }
    out_meta = root_dir / "data" / "metadata" / "data_quality.json"
    out_meta.parent.mkdir(parents=True, exist_ok=True)
    out_meta.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


def main():
    parser = argparse.ArgumentParser(description="Validate raw 1m CSVs, generate all timeframes, and write data_quality.json.")
    parser.add_argument("--root", type=Path, default=REPO_ROOT)
    parser.add_argument("--timezone", type=str, default="UTC")
    parser.add_argument("--csv-only", action="store_true", help="Force CSV fallback even if Parquet is installed.")
    args = parser.parse_args()

    rep = run_pipeline(args.root, source_timezone=args.timezone, prefer_parquet=not args.csv_only)
    print(json.dumps(rep, indent=2))


if __name__ == "__main__":
    main()
