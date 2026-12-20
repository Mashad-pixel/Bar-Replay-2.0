"""
Free 3-Year Historical Market Data Importer (Dukascopy 1m + Yahoo Finance fallback)
Usage:
    python scripts/fetch_real_data.py --years 3 --source auto --all
    python scripts/fetch_real_data.py --years 3 --source dukascopy --symbols XAU/USD EUR/USD
"""
import argparse
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from app.market_data.instruments import registry, get_instrument
from app.market_data.data_provider import MarketDataStore
from app.market_data.data_validator import datetime_series_to_unix_seconds


def fetch_dukascopy_1m(symbol: str, start_dt: datetime, end_dt: datetime) -> pd.DataFrame:
    import dukascopy_python as duka

    spec = get_instrument(symbol)
    chunks = []
    cur = start_dt
    print(f"[Dukascopy 1m] {spec.symbol} ({spec.dukascopy_symbol}): {start_dt.date()} -> {end_dt.date()}")
    while cur < end_dt:
        nxt = min(cur + timedelta(days=30), end_dt)
        try:
            bars = list(
                duka.fetch_candles(
                    instrument=spec.dukascopy_symbol,
                    interval=1,
                    time_unit=duka.TimeUnit.MINUTE,
                    offer_side=duka.OfferSide.BID,
                    start=cur,
                    end=nxt,
                    validate_instrument_name=False,
                )
            )
            if bars:
                chunks.append(
                    pd.DataFrame([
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
                )
                print(f"  + {cur.date()} -> {nxt.date()}: {len(bars):,} bars")
        except Exception as exc:
            print(f"  ! Skipped {cur.date()} -> {nxt.date()}: {exc}")
        cur = nxt
    return pd.concat(chunks, ignore_index=True) if chunks else pd.DataFrame()


def fetch_yfinance(symbol: str, start_dt: datetime, end_dt: datetime, interval: str = "1d") -> pd.DataFrame:
    import yfinance as yf

    spec = get_instrument(symbol)
    print(f"[Yahoo Finance {interval}] {spec.symbol} ({spec.yfinance_ticker}): {start_dt.date()} -> {end_dt.date()}")
    df = yf.download(spec.yfinance_ticker, start=start_dt.strftime("%Y-%m-%d"), end=end_dt.strftime("%Y-%m-%d"), interval=interval, progress=False, auto_adjust=False)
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
        "volume": df["Volume"].astype(float) if "Volume" in df.columns else None,
    })


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--years", type=int, default=3)
    p.add_argument("--source", choices=["auto", "dukascopy", "yfinance"], default="auto")
    p.add_argument("--symbols", nargs="*")
    p.add_argument("--all", action="store_true")
    args = p.parse_args()

    symbols = [s.symbol for s in registry.list_all()] if (args.all or not args.symbols) else args.symbols
    end_dt = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    start_dt = end_dt - timedelta(days=365 * args.years)
    store = MarketDataStore()

    for sym in symbols:
        df = pd.DataFrame()
        src = args.source
        if args.source in ("auto", "dukascopy") and sym != "USD/INR":
            try:
                df = fetch_dukascopy_1m(sym, start_dt, end_dt)
                src = "dukascopy_1m"
            except Exception as exc:
                print(f"[Warn] Dukascopy failed for {sym}: {exc}")
        if df.empty and args.source in ("auto", "yfinance"):
            df = fetch_yfinance(sym, start_dt, end_dt, "1d")
            src = "yfinance_1d"
        if not df.empty:
            rep = store.import_dataframe(sym, df, provider=src)
            print(f"[OK] {sym}: {rep.valid_rows:,} valid bars | status={rep.status} | gaps={rep.missing_gaps_count}")
        else:
            print(f"[EMPTY] {sym}: import local CSV manually.")


if __name__ == "__main__":
    main()
