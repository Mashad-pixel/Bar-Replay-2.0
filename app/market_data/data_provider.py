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

SIX_MONTHS_SEC = 183 * 86400
THREE_YEARS_SEC = 1095 * 86400

DUKASCOPY_PREFIX_MAP = {
    "EUR/USD": "eurusd",
    "GBP/USD": "gbpusd",
    "USD/JPY": "usdjpy",
    "AUD/USD": "audusd",
    "USD/CHF": "usdchf",
    "NZD/USD": "nzdusd",
    "USD/INR": "usdinr",
    "XAU/USD": "xauusd",
    "XAG/USD": "xagusd",
    "USOIL": "lightcmdusd",
}

HISTORY_WINDOW_SECONDS = {
    "1D": 86400,
    "1W": 7 * 86400,
    "1M": 30 * 86400,
    "3M": 90 * 86400,
    "6M": SIX_MONTHS_SEC,
    "1Y": 365 * 86400,
    "2Y": 730 * 86400,
    "3Y": THREE_YEARS_SEC,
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


def _normalize_parquet_df(df: pd.DataFrame) -> pd.DataFrame:
    if df is None or df.empty:
        return pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"])
    return pd.DataFrame({
        "time": df["time"].astype("int64"),
        "open": df["open"].astype("float64"),
        "high": df["high"].astype("float64"),
        "low": df["low"].astype("float64"),
        "close": df["close"].astype("float64"),
        "volume": df["volume"].astype("float64") if "volume" in df.columns else np.nan,
    })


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
    Central Backend Data-Access Gatekeeper with STRICT No-Lookahead & Timeframe History Rules:
    - 15m, 30m, 45m, 1h, 2h, 4h, 1W: full 3 years of historical candlesticks (`<SYM>_15m_3y.parquet` + `<SYM>_1m_6m.parquet`).
    - 1m, 5m: strictly capped to 6 months maximum (`<SYM>_1m_6m.parquet`, `time >= max_ts - 6M`).
    - LRU memory cache capped at 3 instruments for 8 GB RAM laptops.
    - Enforces `time <= replay_ts` at the data layer for all replay reads.
    """

    def __init__(self, data_dir: Path = DATA_DIR, max_cached: int = 3):
        self.data_dir = Path(data_dir)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self._cache: Dict[str, pd.DataFrame] = {}
        self._cache_1m: Dict[str, Optional[pd.DataFrame]] = {}
        self._lru: List[str] = []
        self._max_cached = max_cached

    def provider_name(self) -> str:
        return "local_store"

    def _pq_path(self, symbol: str) -> Path:
        return self.data_dir / f"{safe_filename(symbol)}_base.parquet"

    def _p15m_3y_path(self, symbol: str) -> Path:
        return self.data_dir / f"{safe_filename(symbol)}_15m_3y.parquet"

    def _p1m_6m_path(self, symbol: str) -> Path:
        return self.data_dir / f"{safe_filename(symbol)}_1m_6m.parquet"

    def _csv_path(self, symbol: str) -> Path:
        return self.data_dir / f"{safe_filename(symbol)}_base.csv"

    def _meta_path(self, symbol: str) -> Path:
        return self.data_dir / f"{safe_filename(symbol)}_meta.json"

    def _touch(self, symbol: str, df_all: pd.DataFrame, df_1m: Optional[pd.DataFrame] = None):
        self._cache[symbol] = df_all
        self._cache_1m[symbol] = df_1m
        if symbol in self._lru:
            self._lru.remove(symbol)
        self._lru.append(symbol)
        while len(self._lru) > self._max_cached:
            evict = self._lru.pop(0)
            self._cache.pop(evict, None)
            self._cache_1m.pop(evict, None)

    def _find_dukascopy_raw_csvs(self, symbol: str) -> List[Path]:
        proc_folder = safe_filename(symbol).replace("_", "")
        duka_id = DUKASCOPY_PREFIX_MAP.get(symbol, proc_folder.lower())
        project_root = self.data_dir.parent

        search_dirs = [
            project_root / "download",
            self.data_dir / "download",
            self.data_dir / "raw" / "forex" / proc_folder,
            self.data_dir / "raw" / "metals" / proc_folder,
            self.data_dir / "raw" / "commodities" / proc_folder,
            self.data_dir / "historical" / "raw",
            project_root.parent / "download",
            project_root.parent / "replaydesk-data" / "download",
        ]

        matches: List[Path] = []
        seen = set()
        prefixes = (duka_id.lower(), proc_folder.lower())
        for d in search_dirs:
            if not d.is_dir():
                continue
            for f in sorted(d.glob("*.csv")):
                low = f.name.lower()
                if low.startswith("sample_"):
                    continue
                if any(low == f"{p}.csv" or low.startswith(f"{p}-") or low.startswith(f"{p}_") for p in prefixes):
                    rp = str(f.resolve())
                    if rp not in seen:
                        seen.add(rp)
                        matches.append(f)
        return matches

    def _load_tiers(self, symbol: str) -> Tuple[pd.DataFrame, Optional[pd.DataFrame]]:
        spec = get_instrument(symbol)
        key = spec.symbol
        if key in self._cache:
            self._lru.remove(key)
            self._lru.append(key)
            return self._cache[key], self._cache_1m.get(key)

        proc_folder = safe_filename(key).replace("_", "")
        local_proc_pq = self.data_dir / "processed" / "1m" / f"{proc_folder}.parquet"
        local_proc_csv = self.data_dir / "processed" / "1m" / f"{proc_folder}.csv"
        repo_root = self.data_dir.parent.parent
        legacy_proc_pq = repo_root / "data" / "processed" / "1m" / f"{proc_folder}.parquet"
        legacy_proc_csv = repo_root / "data" / "processed" / "1m" / f"{proc_folder}.csv"

        pq = self._pq_path(key)
        csv = self._csv_path(key)
        p15_3y = self._p15m_3y_path(key)
        p1_6m = self._p1m_6m_path(key)
        sample = self.data_dir / f"SAMPLE_{safe_filename(key)}_REAL_DAILY_NOV_DEC_2026.csv"

        # 1. Explicit processed/imported overrides first
        if local_proc_pq.exists() and _has_parquet():
            clean = _normalize_parquet_df(pd.read_parquet(local_proc_pq))
            self._touch(key, clean, None)
            return clean, None
        if local_proc_csv.exists():
            clean, _ = validate_and_clean_ohlcv(parse_csv_bytes(local_proc_csv.read_bytes()), provider=self.provider_name(), volume_type=spec.volume_type)
            self._touch(key, clean, None)
            return clean, None
        if legacy_proc_pq.exists() and _has_parquet():
            clean = _normalize_parquet_df(pd.read_parquet(legacy_proc_pq))
            self._touch(key, clean, None)
            return clean, None
        if legacy_proc_csv.exists():
            clean, _ = validate_and_clean_ohlcv(parse_csv_bytes(legacy_proc_csv.read_bytes()), provider=self.provider_name(), volume_type=spec.volume_type)
            self._touch(key, clean, None)
            return clean, None
        if pq.exists() and _has_parquet():
            clean = _normalize_parquet_df(pd.read_parquet(pq))
            self._touch(key, clean, None)
            return clean, None
        if csv.exists():
            clean, _ = validate_and_clean_ohlcv(parse_csv_bytes(csv.read_bytes()), provider=self.provider_name(), volume_type=spec.volume_type)
            self._touch(key, clean, None)
            return clean, None

        # 2. Bundled two-tier 3-Year 15m + 6-Month 1m Parquet files
        if (p15_3y.exists() or p1_6m.exists()) and _has_parquet():
            df_15m = _normalize_parquet_df(pd.read_parquet(p15_3y)) if p15_3y.exists() else pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"])
            df_1m = _normalize_parquet_df(pd.read_parquet(p1_6m)) if p1_6m.exists() else pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"])
            if not df_1m.empty:
                max_1m = int(df_1m["time"].iloc[-1])
                df_1m = df_1m.loc[df_1m["time"] >= max_1m - SIX_MONTHS_SEC].reset_index(drop=True)
            if not df_15m.empty and not df_1m.empty:
                first_1m_ts = int(df_1m["time"].iloc[0])
                df_all = pd.concat([df_15m.loc[df_15m["time"] < first_1m_ts], df_1m], ignore_index=True)
            elif not df_15m.empty:
                df_all = df_15m
            else:
                df_all = df_1m
            self._touch(key, df_all, df_1m if not df_1m.empty else None)
            return df_all, (df_1m if not df_1m.empty else None)

        # 3. Auto-discovered npx dukascopy-node raw CSVs
        raw_duka_files = self._find_dukascopy_raw_csvs(key)
        if raw_duka_files:
            frames = [parse_csv_bytes(f.read_bytes()) for f in raw_duka_files]
            combined = pd.concat(frames, ignore_index=True) if len(frames) > 1 else frames[0]
            clean, report = validate_and_clean_ohlcv(combined, provider="dukascopy_auto_discovered", volume_type=spec.volume_type)
            if not clean.empty:
                try:
                    if _has_parquet():
                        clean.to_parquet(pq, index=False, compression="snappy")
                    else:
                        clean.to_csv(csv, index=False)
                    self._meta_path(key).write_text(json.dumps(report.to_dict(), indent=2), encoding="utf-8")
                except Exception:
                    pass
            self._touch(key, clean, None)
            return clean, None

        # 4. Bundled sample CSV fallback (used in isolated unit tests)
        if sample.exists():
            clean, _ = validate_and_clean_ohlcv(parse_csv_bytes(sample.read_bytes()), provider=self.provider_name(), volume_type=spec.volume_type)
            self._touch(key, clean, None)
            return clean, None

        empty = pd.DataFrame(columns=["time", "open", "high", "low", "close", "volume"])
        return empty, None

    def load_bars(self, symbol: str) -> pd.DataFrame:
        df_all, _ = self._load_tiers(symbol)
        return df_all

    def get_timeframe_bounds(self, symbol: str, timeframe: str) -> Tuple[int, int]:
        """
        Returns (min_allowed_ts, max_allowed_ts) for a given timeframe:
        - 1m and 5m: strictly capped to at most 6 months old (`max_ts - SIX_MONTHS_SEC`).
        - 15m, 30m, 45m, 1h, 2h, 4h, 1W: full 3 years (`max_ts - THREE_YEARS_SEC`).
        """
        df_all, df_1m = self._load_tiers(symbol)
        if df_all.empty:
            return 0, 0
        min_all = int(df_all["time"].iloc[0])
        max_all = int(df_all["time"].iloc[-1])

        if timeframe in ("1m", "5m"):
            if df_1m is not None and not df_1m.empty:
                max_1m = int(df_1m["time"].iloc[-1])
                min_1m = int(df_1m["time"].iloc[0])
                return max(min_1m, max_1m - SIX_MONTHS_SEC), max_1m
            return max(min_all, max_all - SIX_MONTHS_SEC), max_all

        return max(min_all, max_all - THREE_YEARS_SEC), max_all

    def get_bars_for_timeframe(self, symbol: str, timeframe: str, replay_ts: int) -> pd.DataFrame:
        """
        STRICT NO-LOOKAHEAD + TIMEFRAME SPAN GATEKEEPER:
        - Returns bars `<= replay_ts` AND `>= timeframe_min_ts`
          (6 months max for 1m/5m; full 3 years for 15m, 30m, 45m, 1h, 2h, 4h, 1W).
        """
        df_all, df_1m = self._load_tiers(symbol)
        if df_all.empty:
            return df_all

        tf_min, _ = self.get_timeframe_bounds(symbol, timeframe)
        if timeframe in ("1m", "5m") and df_1m is not None and not df_1m.empty:
            src = df_1m
        else:
            src = df_all

        times = src["time"].to_numpy(dtype=np.int64)
        start_idx = int(np.searchsorted(times, tf_min, side="left"))
        end_idx = int(np.searchsorted(times, replay_ts, side="right"))
        if end_idx <= start_idx:
            return src.iloc[0:0]
        return src.iloc[start_idx:end_idx]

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
        self._touch(spec.symbol, clean, None)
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
        df_all, df_1m = self._load_tiers(spec.symbol)
        meta_path = self._meta_path(spec.symbol)
        quality = json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else None
        if df_all.empty:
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
        start_ts = int(df_all["time"].iloc[0])
        end_ts = int(df_all["time"].iloc[-1])
        span = end_ts - start_ts
        avail_windows = [k for k, sec in HISTORY_WINDOW_SECONDS.items() if span >= sec * 0.5]
        if not avail_windows:
            avail_windows = ["1D"]
        sample_times = df_all["time"].to_numpy(dtype=np.int64)[-min(len(df_all), 1001):]
        diffs = np.diff(sample_times) if len(sample_times) > 1 else np.array([60])
        res_sec = int(np.median(diffs[diffs > 0])) if np.any(diffs > 0) else 60
        return {
            "symbol": spec.symbol,
            "available": True,
            "bar_count": int(len(df_all)),
            "start_ts": start_ts,
            "end_ts": end_ts,
            "detected_resolution_sec": res_sec,
            "available_windows": avail_windows,
            "timeframe_max_windows": {
                "1m": "6M",
                "5m": "6M",
                "15m": "3Y",
                "30m": "3Y",
                "45m": "3Y",
                "1h": "3Y",
                "2h": "3Y",
                "4h": "3Y",
                "1W": "3Y",
            },
            "quality": quality,
        }
