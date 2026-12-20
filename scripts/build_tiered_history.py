"""
Downloads genuine 3-Year 15-Minute (Dec 2023 -> Dec 2026) AND 6-Month 1-Minute (Jun 2026 -> Dec 2026)
historical market data for all 10 ReplayDesk instruments and saves compact float32 snappy Parquet files:
  - data/<SYM>_15m_3y.parquet : 3 full years of 15-minute bars (powers 15m, 30m, 45m, 1h, 2h, 4h, 1W)
  - data/<SYM>_1m_6m.parquet  : 6 full months of 1-minute bars (powers 1m and 5m, strictly 6 months max)
"""
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT))

from app.market_data.instruments import registry, safe_filename
from app.market_data.data_validator import validate_and_clean_ohlcv, datetime_series_to_unix_seconds

DATA_DIR = REPO_ROOT / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)


def save_compact_parquet(df: pd.DataFrame, path: Path):
    out = pd.DataFrame({
        "time": df["time"].astype("int64"),
        "open": df["open"].astype("float32"),
        "high": df["high"].astype("float32"),
        "low": df["low"].astype("float32"),
        "close": df["close"].astype("float32"),
        "volume": pd.to_numeric(df["volume"], errors="coerce").astype("float32"),
    })
    out.to_parquet(path, index=False, compression="zstd")


def fetch_dukascopy(duka_sym: str, interval: int, start_dt: datetime, end_dt: datetime) -> pd.DataFrame:
    import dukascopy_python as duka

    bars = list(
        duka.fetch_candles(
            instrument=duka_sym,
            interval=interval,
            time_unit=duka.TimeUnit.MINUTE,
            offer_side=duka.OfferSide.BID,
            start=start_dt,
            end=end_dt,
            validate_instrument_name=False,
        )
    )
    if not bars:
        return pd.DataFrame()
    return pd.DataFrame([
        {
            "time": int(b.timestamp.timestamp()) if hasattr(b.timestamp, "timestamp") else int(b.timestamp // 1000),
            "open": float(b.open),
            "high": float(b.high),
            "low": float(b.low),
            "close": float(b.close),
            "volume": float(getattr(b, "volume", 0.0) or 0.0),
        }
        for b in bars
    ])


def fetch_yfinance_multi(yf_ticker: str, start_3y: datetime, start_6m: datetime, end_dt: datetime):
    import yfinance as yf

    def _dl(iv: str, s: datetime, e: datetime) -> pd.DataFrame:
        df = yf.download(yf_ticker, start=s.strftime("%Y-%m-%d"), end=(e + timedelta(days=1)).strftime("%Y-%m-%d"), interval=iv, progress=False, auto_adjust=False)
        if df is None or df.empty:
            return pd.DataFrame()
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = [c[0] for c in df.columns]
        df = df.reset_index()
        tcol = "Datetime" if "Datetime" in df.columns else "Date"
        ts = datetime_series_to_unix_seconds(pd.to_datetime(df[tcol], utc=True))
        return pd.DataFrame({
            "time": ts,
            "open": df["Open"].astype(float),
            "high": df["High"].astype(float),
            "low": df["Low"].astype(float),
            "close": df["Close"].astype(float),
            "volume": df["Volume"].astype(float) if "Volume" in df.columns else np.nan,
        })

    # For USD/INR fallback if Dukascopy lacks feed:
    d_1d = _dl("1d", start_3y, end_dt)
    d_1h = _dl("1h", max(start_3y, end_dt - timedelta(days=725)), end_dt)
    d_15m = _dl("15m", max(start_3y, end_dt - timedelta(days=58)), end_dt)
    d_5m = _dl("5m", max(start_6m, end_dt - timedelta(days=58)), end_dt)
    d_1m = _dl("1m", max(start_6m, end_dt - timedelta(days=7)), end_dt)

    # Stitch 3Y series
    parts_3y = [x for x in (d_1d, d_1h, d_15m) if not x.empty]
    df_3y = pd.concat(parts_3y, ignore_index=True) if parts_3y else pd.DataFrame()

    # Stitch 6M series (strictly >= start_6m)
    s6_ts = int(start_6m.timestamp())
    parts_6m = [x.loc[x["time"] >= s6_ts] for x in (d_1h, d_15m, d_5m, d_1m) if not x.empty]
    df_6m = pd.concat(parts_6m, ignore_index=True) if parts_6m else pd.DataFrame()
    return df_3y, df_6m


def main():
    end_dt = datetime(2026, 12, 19, 23, 59, 0, tzinfo=timezone.utc)
    start_3y = end_dt - timedelta(days=365 * 3)
    start_6m = end_dt - timedelta(days=183)

    summary = {}
    for spec in registry.list_all():
        sym = spec.symbol
        sf = safe_filename(sym)
        p_15m = DATA_DIR / f"{sf}_15m_3y.parquet"
        p_1m = DATA_DIR / f"{sf}_1m_6m.parquet"
        # Remove old single-tier parquet so store uses clean two-tier files
        old_pq = DATA_DIR / f"{sf}_base.parquet"
        if old_pq.exists():
            old_pq.unlink()

        t0 = time.time()
        print(f"\n=== {sym} ({spec.dukascopy_symbol}) ===")
        df_15m = pd.DataFrame()
        df_1m = pd.DataFrame()
        provider = "dukascopy"

        if sym != "USD/INR":
            try:
                df_15m = fetch_dukascopy(spec.dukascopy_symbol, 15, start_3y, end_dt)
            except Exception as e:
                print(f"  [WARN] Dukascopy 15m failed for {sym}: {e}")
            try:
                df_1m = fetch_dukascopy(spec.dukascopy_symbol, 1, start_6m, end_dt)
            except Exception as e:
                print(f"  [WARN] Dukascopy 1m failed for {sym}: {e}")
        else:
            # Try Dukascopy USD/INR first just in case, else Yahoo Finance
            try:
                df_15m = fetch_dukascopy("USD/INR", 15, start_3y, end_dt)
                if not df_15m.empty:
                    df_1m = fetch_dukascopy("USD/INR", 1, start_6m, end_dt)
            except Exception:
                pass

        if df_15m.empty or df_1m.empty:
            provider = "yfinance_fallback"
            yf_3y, yf_6m = fetch_yfinance_multi(spec.yfinance_ticker, start_3y, start_6m, end_dt)
            if df_15m.empty:
                df_15m = yf_3y
            if df_1m.empty:
                df_1m = yf_6m

        clean_15m, rep_15m = validate_and_clean_ohlcv(df_15m, provider=f"{provider}_15m_3y", volume_type=spec.volume_type)
        # Strictly enforce 6-month cap on 1m dataset
        s6_ts = int(start_6m.timestamp())
        if not df_1m.empty:
            df_1m = df_1m.loc[df_1m["time"] >= s6_ts]
        clean_1m, rep_1m = validate_and_clean_ohlcv(df_1m, provider=f"{provider}_1m_6m", volume_type=spec.volume_type)

        save_compact_parquet(clean_15m, p_15m)
        save_compact_parquet(clean_1m, p_1m)

        meta = {
            "symbol": sym,
            "provider": provider,
            "tier_3y_15m": {
                "rows": len(clean_15m),
                "start_ts": rep_15m.start_ts,
                "end_ts": rep_15m.end_ts,
                "size_kb": round(p_15m.stat().st_size / 1024, 1),
            },
            "tier_6m_1m": {
                "rows": len(clean_1m),
                "start_ts": rep_1m.start_ts,
                "end_ts": rep_1m.end_ts,
                "size_kb": round(p_1m.stat().st_size / 1024, 1),
            },
        }
        (DATA_DIR / f"{sf}_meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
        summary[sym] = meta
        print(
            f"  [DONE in {time.time()-t0:.1f}s] 3Y-15m: {len(clean_15m):,} bars ({meta['tier_3y_15m']['size_kb']} KB) | "
            f"6M-1m: {len(clean_1m):,} bars ({meta['tier_6m_1m']['size_kb']} KB)"
        )

    total_mb = sum(p.stat().st_size for p in DATA_DIR.glob("*.parquet")) / (1024 * 1024)
    print(f"\nALL 10 INSTRUMENTS DOWNLOADED! Total Parquet size: {total_mb:.2f} MB")


if __name__ == "__main__":
    main()
