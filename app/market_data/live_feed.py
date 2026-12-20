import json
import threading
import time
import urllib.request
from typing import Dict, List, Optional, Tuple
import numpy as np
import pandas as pd

from .instruments import get_instrument

_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

# Swissquote provides zero-API-key spot BBO (bid/ask) for spot Metals & G10 FX
SWISSQUOTE_SPOT_SYMBOLS = {
    "XAU/USD",
    "XAG/USD",
    "EUR/USD",
    "GBP/USD",
    "USD/JPY",
    "AUD/USD",
    "USD/CHF",
    "NZD/USD",
}


class LiveMarketFeed:
    """
    Zero-API-key Free Live Market Data Service:
    - Fetches gap-fill 1m OHLCV bars from Yahoo Finance v8 Chart JSON API (`interval=1m&range=5d`).
    - Fetches real-time spot Bid/Ask/Mid ticks from Swissquote Public BBO Feed (spot FX & Metals),
      with automatic fallback to Yahoo Finance `regularMarketPrice` (covering USOIL, USD/INR, etc.).
    - Maintains a lightweight thread-safe in-memory 1m bar overlay + short TTL caches so local
      historical Parquet files are NEVER modified and historical Bar Replay stays 100% deterministic.
    """

    def __init__(self, quote_ttl_sec: float = 2.0, bars_ttl_sec: float = 45.0, http_timeout: float = 6.0):
        self.quote_ttl_sec = quote_ttl_sec
        self.bars_ttl_sec = bars_ttl_sec
        self.http_timeout = http_timeout
        self._lock = threading.Lock()
        # symbol -> {minute_ts: {"time", "open", "high", "low", "close", "volume"}}
        self._live_1m_bars: Dict[str, Dict[int, dict]] = {}
        # symbol -> (monotonic_fetched_at, quote_dict)
        self._quote_cache: Dict[str, Tuple[float, dict]] = {}
        # symbol -> monotonic_last_1m_backfill
        self._bars_fetched_at: Dict[str, float] = {}

    def _http_get_json(self, url: str) -> Optional[object]:
        req = urllib.request.Request(url, headers={"User-Agent": _USER_AGENT, "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=self.http_timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw)

    def fetch_swissquote_bbo(self, symbol: str) -> Optional[dict]:
        spec = get_instrument(symbol)
        if spec.symbol not in SWISSQUOTE_SPOT_SYMBOLS:
            return None
        url = f"https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/{spec.symbol}"
        data = self._http_get_json(url)
        if not isinstance(data, list) or not data:
            return None
        entry = data[0]
        prices = entry.get("spreadProfilePrices") or []
        if not prices:
            return None
        best = prices[0]
        bid = float(best["bid"])
        ask = float(best["ask"])
        if bid <= 0 or ask <= 0:
            return None
        mid = round((bid + ask) / 2.0, spec.price_precision)
        ts_ms = int(entry.get("ts") or int(time.time() * 1000))
        ts_sec = int(ts_ms // 1000)
        return {
            "symbol": spec.symbol,
            "price": mid,
            "bid": round(bid, spec.price_precision),
            "ask": round(ask, spec.price_precision),
            "timestamp": ts_sec,
            "provider": "swissquote_spot_bbo",
            "market_open": True,
        }

    def fetch_yahoo_1m_and_quote(self, symbol: str, range_str: str = "5d") -> Tuple[Optional[dict], List[dict]]:
        spec = get_instrument(symbol)
        url = f"https://query1.finance.yahoo.com/v8/finance/chart/{spec.yfinance_ticker}?interval=1m&range={range_str}"
        data = self._http_get_json(url)
        if not isinstance(data, dict):
            return None, []
        results = (data.get("chart") or {}).get("result") or []
        if not results:
            return None, []
        res = results[0]
        meta = res.get("meta") or {}
        timestamps = res.get("timestamp") or []
        quotes_list = ((res.get("indicators") or {}).get("quote") or [{}])
        q0 = quotes_list[0] if quotes_list else {}
        opens = q0.get("open") or []
        highs = q0.get("high") or []
        lows = q0.get("low") or []
        closes = q0.get("close") or []
        volumes = q0.get("volume") or []

        bars = []
        n = min(len(timestamps), len(opens), len(highs), len(lows), len(closes))
        for i in range(n):
            t = timestamps[i]
            o, h, l, c = opens[i], highs[i], lows[i], closes[i]
            if t is None or o is None or h is None or l is None or c is None:
                continue
            o_f, h_f, l_f, c_f = float(o), float(h), float(l), float(c)
            if min(o_f, h_f, l_f, c_f) <= 0:
                continue
            v_raw = volumes[i] if i < len(volumes) else None
            v_f = float(v_raw) if v_raw is not None else 0.0
            minute_ts = (int(t) // 60) * 60
            bars.append({
                "time": minute_ts,
                "open": round(o_f, spec.price_precision),
                "high": round(max(h_f, o_f, c_f), spec.price_precision),
                "low": round(min(l_f, o_f, c_f), spec.price_precision),
                "close": round(c_f, spec.price_precision),
                "volume": v_f,
            })

        reg_price = meta.get("regularMarketPrice")
        reg_time = meta.get("regularMarketTime")
        quote = None
        if reg_price is not None and float(reg_price) > 0:
            px = round(float(reg_price), spec.price_precision)
            spread = float(spec.spread_assumption or 0.0)
            q_ts = int(reg_time) if reg_time else (bars[-1]["time"] if bars else int(time.time()))
            m_state = str(meta.get("marketState") or "").upper()
            is_open = m_state in ("REGULAR", "PRE", "POST", "OPEN") or (abs(int(time.time()) - q_ts) < 900)
            quote = {
                "symbol": spec.symbol,
                "price": px,
                "bid": round(px - spread / 2.0, spec.price_precision),
                "ask": round(px + spread / 2.0, spec.price_precision),
                "timestamp": q_ts,
                "provider": "yahoo_finance_live",
                "market_open": is_open,
            }
        return quote, bars

    def _upsert_bars(self, symbol: str, bars: list, min_after_ts: int = 0) -> None:
        if not bars:
            return
        with self._lock:
            bucket = self._live_1m_bars.setdefault(symbol, {})
            for b in bars:
                t = int(b["time"])
                if t < min_after_ts:
                    continue
                bucket[t] = dict(b)
            # Cap in-memory live overlay at 10,000 1m bars (~7 days) per symbol
            if len(bucket) > 10_000:
                for k in sorted(bucket.keys())[:-10_000]:
                    bucket.pop(k, None)

    def record_tick(self, symbol: str, price: float, ts_sec: int) -> dict:
        """Folds a real-time price tick into the developing 1m candle in memory."""
        spec = get_instrument(symbol)
        px = round(float(price), spec.price_precision)
        minute_ts = (int(ts_sec) // 60) * 60
        with self._lock:
            bucket = self._live_1m_bars.setdefault(spec.symbol, {})
            cur = bucket.get(minute_ts)
            if cur is None:
                prev_keys = [k for k in bucket.keys() if k < minute_ts]
                open_px = bucket[max(prev_keys)]["close"] if prev_keys else px
                cur = {
                    "time": minute_ts,
                    "open": open_px,
                    "high": max(open_px, px),
                    "low": min(open_px, px),
                    "close": px,
                    "volume": 1.0,
                }
                bucket[minute_ts] = cur
            else:
                cur["high"] = max(float(cur["high"]), px)
                cur["low"] = min(float(cur["low"]), px)
                cur["close"] = px
                cur["volume"] = float(cur.get("volume") or 0.0) + 1.0
            return dict(cur)

    def refresh_live(self, symbol: str, stored_last_ts: int = 0, force_backfill: bool = False) -> dict:
        """
        Refreshes recent 1m bars + live tick for `symbol`.
        Never raises on transient network failures — gracefully returns cached or offline metadata.
        """
        spec = get_instrument(symbol)
        sym = spec.symbol
        now_mono = time.monotonic()

        # 1. Backfill recent 1m bars periodically (every `bars_ttl_sec` or on initial start)
        need_bars = force_backfill or (now_mono - self._bars_fetched_at.get(sym, 0.0) >= self.bars_ttl_sec)
        yf_quote = None
        if need_bars:
            try:
                yf_quote, bars = self.fetch_yahoo_1m_and_quote(sym, range_str="5d")
                # For spot metals where GC=F / SI=F futures have a basis spread vs spot XAU/USD / XAG/USD,
                # only backfill Yahoo 1m bars for non-futures-basis tickers OR scale/skip basis mismatch.
                if sym not in ("XAU/USD", "XAG/USD"):
                    self._upsert_bars(sym, bars, min_after_ts=max(0, stored_last_ts - 3600))
                self._bars_fetched_at[sym] = now_mono
            except Exception:
                pass

        # 2. Check short quote TTL cache (prevents rate limiting under rapid UI polling)
        with self._lock:
            cached = self._quote_cache.get(sym)
        if cached and (now_mono - cached[0]) < self.quote_ttl_sec and not force_backfill:
            return dict(cached[1])

        # 3. Fetch real-time spot quote (Swissquote spot BBO first, Yahoo Finance fallback)
        quote = None
        try:
            quote = self.fetch_swissquote_bbo(sym)
        except Exception:
            quote = None

        if quote is None:
            if yf_quote is not None:
                quote = yf_quote
            else:
                try:
                    yf_q, bars = self.fetch_yahoo_1m_and_quote(sym, range_str="1d")
                    if sym not in ("XAU/USD", "XAG/USD") and bars:
                        self._upsert_bars(sym, bars, min_after_ts=max(0, stored_last_ts - 3600))
                    quote = yf_q
                except Exception:
                    quote = None

        if quote is not None:
            # Ensure tick timestamp is strictly past or at the latest live/stored 1m bar so it always updates the tip bar
            with self._lock:
                bucket = self._live_1m_bars.get(sym)
                max_live_ts = max(bucket.keys()) if bucket else 0
            eff_ts = max(int(quote["timestamp"]), int(stored_last_ts), int(max_live_ts))
            wall_now = int(time.time())
            if abs(wall_now - int(quote["timestamp"])) <= 300:
                eff_ts = max(eff_ts, wall_now)
            quote["timestamp"] = eff_ts
            self.record_tick(sym, quote["price"], eff_ts)
            with self._lock:
                self._quote_cache[sym] = (now_mono, dict(quote))
            return quote

        # Offline / weekend fallback
        with self._lock:
            if cached:
                return {**cached[1], "stale": True}
        return {
            "symbol": sym,
            "price": None,
            "bid": None,
            "ask": None,
            "timestamp": stored_last_ts or int(time.time()),
            "provider": "offline_cache",
            "market_open": False,
        }

    def merge_with_dataframe(self, symbol: str, base_df: pd.DataFrame) -> pd.DataFrame:
        """
        Overlays in-memory live 1m bars onto `base_df` (`time`, `open`, `high`, `low`, `close`, `volume`)
        without mutating `base_df` or touching disk.
        """
        spec = get_instrument(symbol)
        with self._lock:
            bucket = dict(self._live_1m_bars.get(spec.symbol, {}))
        if not bucket:
            return base_df

        live_rows = [bucket[k] for k in sorted(bucket.keys())]
        live_df = pd.DataFrame(live_rows)
        live_df = pd.DataFrame({
            "time": live_df["time"].astype("int64"),
            "open": live_df["open"].astype("float64"),
            "high": live_df["high"].astype("float64"),
            "low": live_df["low"].astype("float64"),
            "close": live_df["close"].astype("float64"),
            "volume": live_df["volume"].astype("float64"),
        })
        if base_df is None or base_df.empty:
            return live_df

        first_live_ts = int(live_df["time"].iloc[0])
        base_times = base_df["time"].to_numpy(dtype=np.int64)
        cut_idx = int(np.searchsorted(base_times, first_live_ts, side="left"))
        if cut_idx >= len(base_df):
            return pd.concat([base_df, live_df], ignore_index=True)

        # Keep historical bars strictly before `first_live_ts`, and for overlapping timestamps prefer historical
        # bars except at or after the last historical timestamp (where live developing ticks update the tip).
        last_hist_ts = int(base_times[-1])
        hist_prefix = base_df.iloc[:cut_idx]
        hist_tail = base_df.iloc[cut_idx:]
        tail_map = {
            int(r.time): {
                "time": int(r.time),
                "open": float(r.open),
                "high": float(r.high),
                "low": float(r.low),
                "close": float(r.close),
                "volume": float(r.volume) if not pd.isna(r.volume) else 0.0,
            }
            for r in hist_tail.itertuples(index=False)
        }
        for k, b in bucket.items():
            if k < last_hist_ts and k in tail_map:
                continue
            if k == last_hist_ts and k in tail_map:
                prev = tail_map[k]
                tail_map[k] = {
                    "time": k,
                    "open": prev["open"],
                    "high": max(prev["high"], float(b["high"])),
                    "low": min(prev["low"], float(b["low"])),
                    "close": float(b["close"]),
                    "volume": max(prev["volume"], float(b.get("volume") or 0.0)),
                }
            else:
                tail_map[k] = dict(b)

        merged_tail = pd.DataFrame([tail_map[k] for k in sorted(tail_map.keys())])
        merged_tail = pd.DataFrame({
            "time": merged_tail["time"].astype("int64"),
            "open": merged_tail["open"].astype("float64"),
            "high": merged_tail["high"].astype("float64"),
            "low": merged_tail["low"].astype("float64"),
            "close": merged_tail["close"].astype("float64"),
            "volume": merged_tail["volume"].astype("float64"),
        })
        return pd.concat([hist_prefix, merged_tail], ignore_index=True)


live_feed = LiveMarketFeed()
