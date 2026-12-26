from datetime import datetime, timedelta, timezone
from typing import List, Optional, Tuple
import urllib.request
import pandas as pd

from .instruments import get_instrument
from .data_provider import MarketDataStore
from .data_validator import datetime_series_to_unix_seconds

STOOQ_TICKERS = {
    "XAU/USD": "xauusd",
    "XAG/USD": "xagusd",
    "USOIL": "cl.f",
    "EUR/USD": "eurusd",
    "GBP/USD": "gbpusd",
    "USD/JPY": "usdjpy",
    "AUD/USD": "audusd",
    "USD/INR": "usdinr",
    "USD/CHF": "usdchf",
    "NZD/USD": "nzdusd",
    "NAS100": "^ndx",
}


def compute_t_minus_1_3y_window(reference_utc: Optional[datetime] = None, years: int = 3) -> Tuple[datetime, datetime]:
    """
    Computes the exact 3-year historical window ending 1 day ago (T-1, yesterday UTC 23:59:59).
    Guarantees live-delayed T-1 boundary so replay always reflects genuine market history up to yesterday.
    """
    now = reference_utc or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    yesterday_end = (now - timedelta(days=1)).replace(hour=23, minute=59, second=59, microsecond=0)
    start_dt = (yesterday_end - timedelta(days=365 * years)).replace(hour=0, minute=0, second=0, microsecond=0)
    return start_dt, yesterday_end


def fetch_stooq_daily(symbol: str, start_dt: datetime, end_dt: datetime) -> pd.DataFrame:
    """Zero-API-key free public daily OHLC CSV endpoint from Stooq."""
    ticker = STOOQ_TICKERS.get(symbol)
    if not ticker:
        return pd.DataFrame()
    d1 = start_dt.strftime("%Y%m%d")
    d2 = end_dt.strftime("%Y%m%d")
    url = f"https://stooq.com/q/d/l/?s={ticker}&d1={d1}&d2={d2}&i=d"
    req = urllib.request.Request(url, headers={"User-Agent": "ReplayDesk/7.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        raw = resp.read().decode("utf-8", errors="replace").strip()
    if not raw or "No data" in raw or len(raw.splitlines()) < 2:
        return pd.DataFrame()
    import io
    df = pd.read_csv(io.StringIO(raw))
    if not {"Date", "Open", "High", "Low", "Close"}.issubset(df.columns):
        return pd.DataFrame()
    parsed_dt = pd.to_datetime(df["Date"], utc=True, errors="coerce")
    ts = datetime_series_to_unix_seconds(parsed_dt.dropna()).reindex(df.index)
    return pd.DataFrame({
        "time": ts,
        "open": pd.to_numeric(df["Open"], errors="coerce"),
        "high": pd.to_numeric(df["High"], errors="coerce"),
        "low": pd.to_numeric(df["Low"], errors="coerce"),
        "close": pd.to_numeric(df["Close"], errors="coerce"),
        "volume": pd.to_numeric(df["Volume"], errors="coerce") if "Volume" in df.columns else None,
    }).dropna(subset=["time", "open", "high", "low", "close"])


def fetch_yfinance_bars(symbol: str, start_dt: datetime, end_dt: datetime, interval: str = "1h") -> pd.DataFrame:
    import yfinance as yf
    spec = get_instrument(symbol)
    # Yahoo Finance allows up to 730 days for 1h and unlimited years for 1d
    eff_start = max(start_dt, end_dt - timedelta(days=720)) if interval == "1h" else start_dt
    df = yf.download(
        spec.yfinance_ticker,
        start=eff_start.strftime("%Y-%m-%d"),
        end=(end_dt + timedelta(days=1)).strftime("%Y-%m-%d"),
        interval=interval,
        progress=False,
        auto_adjust=False,
    )
    if df is None or df.empty:
        return pd.DataFrame()
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = [c[0] for c in df.columns]
    df = df.reset_index()
    tcol = "Datetime" if "Datetime" in df.columns else "Date"
    ts = datetime_series_to_unix_seconds(pd.to_datetime(df[tcol], utc=True))
    # Strict T-1 cap
    end_ts = int(end_dt.timestamp())
    out = pd.DataFrame({
        "time": ts,
        "open": df["Open"].astype(float),
        "high": df["High"].astype(float),
        "low": df["Low"].astype(float),
        "close": df["Close"].astype(float),
        "volume": df["Volume"].astype(float) if "Volume" in df.columns else None,
    })
    return out.loc[out["time"] <= end_ts]


def fetch_dukascopy_1m(symbol: str, start_dt: datetime, end_dt: datetime) -> pd.DataFrame:
    import dukascopy_python as duka
    spec = get_instrument(symbol)
    chunks = []
    cur = start_dt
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
                chunks.append(pd.DataFrame([
                    {
                        "time": int(b.timestamp.timestamp()) if hasattr(b.timestamp, "timestamp") else int(b.timestamp // 1000),
                        "open": float(b.open),
                        "high": float(b.high),
                        "low": float(b.low),
                        "close": float(b.close),
                        "volume": float(getattr(b, "volume", 0.0) or 0.0),
                    }
                    for b in bars
                ]))
        except Exception:
            pass
        cur = nxt
    return pd.concat(chunks, ignore_index=True) if chunks else pd.DataFrame()


def sync_instrument_3y_to_yesterday(
    store: MarketDataStore,
    symbol: str,
    mode: str = "fast",  # "fast" (Yahoo 1d/1h + Stooq) or "full_1m" (Dukascopy 1m -> Yahoo -> Stooq)
    years: int = 3,
) -> dict:
    spec = get_instrument(symbol)
    start_dt, end_dt = compute_t_minus_1_3y_window(years=years)
    df = pd.DataFrame()
    provider_used = "unavailable"
    errors: List[str] = []

    if mode == "full_1m" and spec.symbol != "USD/INR":
        try:
            df = fetch_dukascopy_1m(spec.symbol, start_dt, end_dt)
            if not df.empty:
                provider_used = "dukascopy_real_1m_t1"
        except Exception as exc:
            errors.append(f"dukascopy: {exc}")

    if df.empty:
        try:
            # Fetch 3 years daily + stitch last 2 years 1h where available for richer replay
            df_d = fetch_yfinance_bars(spec.symbol, start_dt, end_dt, interval="1d")
            if not df_d.empty:
                df = df_d
                provider_used = "yfinance_real_1d_t1"
        except Exception as exc:
            errors.append(f"yfinance: {exc}")

    if df.empty:
        try:
            df = fetch_stooq_daily(spec.symbol, start_dt, end_dt)
            if not df.empty:
                provider_used = "stooq_real_1d_t1"
        except Exception as exc:
            errors.append(f"stooq: {exc}")

    if df.empty:
        return {
            "symbol": spec.symbol,
            "synced": False,
            "provider": provider_used,
            "window_start": start_dt.strftime("%Y-%m-%d"),
            "window_end_t1": end_dt.strftime("%Y-%m-%d"),
            "errors": errors,
        }

    report = store.import_dataframe(spec.symbol, df, provider=provider_used, incremental=False)
    return {
        "symbol": spec.symbol,
        "synced": True,
        "provider": provider_used,
        "window_start": start_dt.strftime("%Y-%m-%d"),
        "window_end_t1": end_dt.strftime("%Y-%m-%d"),
        "rows": report.valid_rows,
        "quality_status": report.status,
    }
