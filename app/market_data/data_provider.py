import json
import os
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Dict, List, Optional, Tuple
import numpy as np
import pandas as pd

from .instruments import get_instrument, safe_filename
from .data_validator import DataQualityReport, parse_csv_bytes, validate_and_clean_ohlcv

from ..core.config import DATA_DIR
DATA_DIR.mkdir(parents=True, exist_ok=True)

HISTORY_WINDOW_SECONDS = {
    "1D": 86400,
    "1W": 7 * 86400,
    "1M": 30 * 86400,
    "3M": 90 * 86400,
    "6M": 180 * 86400,
    "1Y": 365 * 86400,
    "2Y": 730 * 86400,
    "3Y": 1095 * 86400,
}


def _has_parquet() -> bool:
    try:
        import pyarrow  # noqa: F401
        return True
    except ImportError:
        try:
            import fastparquet  # noqa: F401
            return True
        except ImportError:
            return False


class HistoricalDataProvider(ABC):
    """Modular provider interface — replay engine never hardcodes a single provider."""

    @abstractmethod
    def provider_name(self) -> str:
        ...

    @abstractmethod
    def load_bars(self, symbol: str) -> pd.DataFrame:
        ...


class MarketDataStore(HistoricalDataProvider):
    """
    Central Backend Data-Access Gatekeeper with STRICT No-Lookahead Enforcement.
    - LRU memory cache capped at 2 instruments for 8 GB RAM laptops.
    - Stores real historical data in Parquet (CSV fallback).
    - Supports incremental merges without losing prior data.
    - Enforces `time <= replay_ts` at the data layer for all replay reads.
    """

    def __init__(self, data_dir: Path = DATA_DIR, max_cached: int = 2):
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self._cache: Dict[str, pd.DataFrame] = {}
        self._lru: List[str] = []
        self._max_cached = max_cached

    def provider_name(self) -> str:
        return "local_store"

    def _pq_path(self, symbol: str) -> Path:
        return self.data_dir / f"{safe_filename(symbol)}_base.parquet"

    def _csv_path(self, symbol: str) -> Path:
        return self.data_dir / f"{safe_filename(symbol)}_base.csv"

    def _meta_path(self, symbol: str) -> Path:
        return self.data_dir / f"{safe_filename(symbol)}_meta.json"

    def _touch(self, symbol: str, df: pd.DataFrame):
        self._cache[symbol] = df
        if symbol in self._lru:
            self._lru.remove(symbol)
        self._lru.append(symbol)
        while len(self._lru) > self._max_cached:
            evict = self._lru.pop(0)
            self._cache.pop(evict, None)

    def load_bars(self, symbol: str) -> pd.DataFrame:
        spec = get_instrument(symbol)
        key = spec.symbol
        if key in self._cache:
            self._lru.remove(key)
            self._lru.append(key)
            return self._cache[key]

        proc_folder = safe_filename(key).replace("_", "")
        local_proc_pq = self.data_dir / "processed" / "1m" / f"{proc_folder}.parquet"
        local_proc_csv = self.data_dir / "processed" / "1m" / f"{proc_folder}.csv"
        repo_root = self.data_dir.parent.parent
        legacy_proc_pq = repo_root / "data" / "processed" / "1m" / f"{proc_folder}.parquet"
        legacy_proc_csv = repo_root / "data" / "processed" / "1m" / f"{proc_folder}.csv"

        pq = self._pq_path(key)
        csv = self._csv_path(key)
        sample = self.data_dir / f"SAMPLE_{safe_filename(key)}_REAL_DAILY_NOV_DEC_2026.csv"

        if local_proc_pq.exists() and _has_parquet():
            df = pd.read_parquet(local_proc_pq)
        elif local_proc_csv.exists():
            df = parse_csv_bytes(local_proc_csv.read_bytes())
        elif legacy_proc_pq.exists() and _has_parquet():
            df = pd.read_parquet(legacy_proc_pq)
        elif legacy_proc_csv.exists():
            df = parse_csv_bytes(legacy_proc_csv.read_bytes())
        elif pq.exists() and _has_parquet():
            df = pd.read_parquet(pq)
        elif csv.exists():
            df = parse_csv_bytes(csv.read_bytes())
        elif sample.exists():
            df = parse_csv_bytes(sample.read_bytes())
        else:
            return pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"])

        clean, _ = validate_and_clean_ohlcv(df, provider=self.provider_name(), volume_type=spec.volume_type)
        self._touch(key, clean)
        return clean

    def import_dataframe(
        self,
        symbol: str,
        df: pd.DataFrame,
        provider: str = "csv_import",
        incremental: bool = False,
    ) -> DataQualityReport:
        spec = get_instrument(symbol)
        incoming = df
        if incremental:
            existing = self.load_bars(spec.symbol)
            if not existing.empty:
                incoming = pd.concat([existing, df], ignore_index=True)

        clean, report = validate_and_clean_ohlcv(incoming, provider=provider, volume_type=spec.volume_type)
        if _has_parquet():
            clean.to_parquet(self._pq_path(spec.symbol), index=False, compression="snappy")
        else:
            clean.to_csv(self._csv_path(spec.symbol), index=False)

        self._meta_path(spec.symbol).write_text(json.dumps(report.to_dict(), indent=2), encoding="utf-8")
        self._touch(spec.symbol, clean)
        return report

    def import_csv_bytes(
        self,
        symbol: str,
        raw_bytes: bytes,
        provider: str = "csv_import",
        source_timezone: str = "UTC",
        incremental: bool = False,
    ) -> DataQualityReport:
        df = parse_csv_bytes(raw_bytes, source_timezone=source_timezone)
        return self.import_dataframe(symbol, df, provider=provider, incremental=incremental)


    def import_parquet_bytes(
        self,
        symbol: str,
        raw_bytes: bytes,
        provider: str = "parquet_import",
        incremental: bool = False,
    ) -> DataQualityReport:
        import io
        if not _has_parquet():
            raise ValueError("Parquet engine (pyarrow or fastparquet) is not installed.")
        df = pd.read_parquet(io.BytesIO(raw_bytes))
        return self.import_dataframe(symbol, df, provider=provider, incremental=incremental)

    # STRICT NO-LOOKAHEAD DATA ACCESS BOUNDARY
    def get_bars_up_to(
        self,
        symbol: str,
        replay_ts: int,
        range_start_ts: Optional[int] = None,
    ) -> pd.DataFrame:
        """
        THE ONLY method replay, indicators, and trading should call for market data.
        Strictly guarantees ZERO rows with `time > replay_ts` can ever be returned.
        """
        df = self.load_bars(symbol)
        if df.empty:
            return df
        times = df["time"].to_numpy(dtype=np.int64)
        end_idx = int(np.searchsorted(times, replay_ts, side="right"))
        start_idx = 0
        if range_start_ts is not None:
            start_idx = int(np.searchsorted(times, range_start_ts, side="left"))
        if end_idx <= start_idx:
            return df.iloc[0:0]
        return df.iloc[start_idx:end_idx]

    def get_availability(self, symbol: str) -> dict:
        spec = get_instrument(symbol)
        df = self.load_bars(spec.symbol)
        meta_path = self._meta_path(spec.symbol)
        quality = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else None
        if df.empty:
            return {
                "symbol": spec.symbol,
                "available": False,
                "bar_count": 0,
                "start_ts": None,
                "end_ts": None,
                "detected_resolution_sec": None,
                "available_windows": [],
                "quality": quality,
            }
        start_ts = int(df["time"].iloc[0])
        end_ts = int(df["time"].iloc[-1])
        span = end_ts - start_ts
        avail_windows = [k for k, sec in HISTORY_WINDOW_SECONDS.items() if span >= sec * 0.5]
        if not avail_windows:
            avail_windows = ["1D"]
        diffs = np.diff(df["time"].to_numpy(dtype=np.int64)) if len(df) > 1 else np.array([60])
        res_sec = int(np.median(diffs[diffs > 0])) if np.any(diffs > 0) else 60
        return {
            "symbol": spec.symbol,
            "available": True,
            "bar_count": int(len(df)),
            "start_ts": start_ts,
            "end_ts": end_ts,
            "detected_resolution_sec": res_sec,
            "available_windows": avail_windows,
            "quality": quality,
        }
