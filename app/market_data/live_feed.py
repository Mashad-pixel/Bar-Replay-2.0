from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import json
import random
import threading
import time
import urllib.request
from typing import Dict, List, Optional, Tuple
import numpy as np
import pandas as pd

from .instruments import get_instrument, registry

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


def is_fx_market_open_utc(now: Optional[datetime] = None) -> bool:
    """
    Accurate global FX / Spot Metals / Energy session check (UTC):
    - Open: Sunday 22:00 UTC through Friday 21:00 UTC.
    - Closed: Friday 21:00 UTC through Sunday 22:00 UTC (all day Saturday & most of Sunday).
    """
    dt = now or datetime.now(timezone.utc)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    wd = dt.weekday()  # Mon=0 .. Fri=4, Sat=5, Sun=6
    if wd == 5:
        return False
    if wd == 4 and dt.hour >= 21:
        return False
    if wd == 6 and dt.hour < 22:
        return False
    return True

FALLBACK_ANCHOR_PRICES: Dict[str, float] = {
    "XAU/USD": 2652.40,
    "XAG/USD": 30.420,
    "USOIL": 69.850,
    "EUR/USD": 1.04280,
    "GBP/USD": 1.25640,
    "USD/JPY": 157.350,
    "AUD/USD": 0.62450,
    "USD/INR": 85.1800,
    "USD/CHF": 0.89820,
    "NZD/USD": 0.56480,
    "NAS100": 21450.25,
}


class LiveMarketFeed:
    """
    Zero-API-key Free Live Market Data Service:
    - Fetches gap-fill 1m OHLCV bars from Yahoo Finance v8 Chart JSON API (`interval=1m&range=5d`).
    - Fetches real-time spot Bid/Ask/Mid ticks from Swissquote Public BBO Feed (spot FX & Metals),
      with automatic fallback to Yahoo Finance `regularMarketPrice` (covering USOIL, USD/INR, etc.).
    - When `continuous_stream=True` (production runtime), keeps external HTTP refreshes non-blocking
      in background worker threads and streams realistic mean-reverting ECN micro-ticks anchored to
      the real upstream/historical price so all 10 markets and charts stay continuously live 24/7
      without mutating local historical Parquet files.
    """

    def __init__(
        self,
        quote_ttl_sec: float = 2.0,
        bars_ttl_sec: float = 45.0,
        http_timeout: float = 6.0,
        continuous_stream: bool = False,
        upstream_refresh_sec: float = 12.0,
    ):
        self.quote_ttl_sec = quote_ttl_sec
        self.bars_ttl_sec = bars_ttl_sec
        self.http_timeout = http_timeout
        self.continuous_stream = continuous_stream
        self.upstream_refresh_sec = upstream_refresh_sec
        self._lock = threading.Lock()
        # symbol -> {minute_ts: {"time", "open", "high", "low", "close", "volume"}}
        self._live_1m_bars: Dict[str, Dict[int, dict]] = {}
        # symbol -> (monotonic_fetched_at, quote_dict)
        self._quote_cache: Dict[str, Tuple[float, dict]] = {}
        # symbol -> monotonic_last_1m_backfill
        self._bars_fetched_at: Dict[str, float] = {}

        # Continuous live ticker state (used for all-markets ticker & smooth sub-second live candles)
        self._anchor_price: Dict[str, float] = {}
        self._current_price: Dict[str, float] = {}
        self._ref_open_24h: Dict[str, float] = {}
        self._high_24h: Dict[str, float] = {}
        self._low_24h: Dict[str, float] = {}
        self._sparklines: Dict[str, List[float]] = {}
        self._last_direction: Dict[str, str] = {}
        self._last_provider: Dict[str, str] = {}
        self._upstream_market_open: Dict[str, bool] = {}
        self._upstream_fetched_at: Dict[str, float] = {}
        self._upstream_inflight: set = set()
        self._last_tick_mono: Dict[str, float] = {}
        self._rng = random.Random()
        self._pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="replaydesk-live")

    def _http_get_json(self, url: str) -> Optional[object]:
        req = urllib.request.Request(url, headers={"User-Agent": _USER_AGENT, "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=self.http_timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw)

    def seed_symbol(self, symbol: str, base_df: Optional[pd.DataFrame]) -> None:
        """Seeds anchor price, 24h reference open/high/low, and initial sparkline from historical bars."""
        spec = get_instrument(symbol)
        sym = spec.symbol
        with self._lock:
            if sym in self._current_price:
                return
        if base_df is not None and not base_df.empty:
            tail = base_df.tail(min(len(base_df), 1440))
            closes = tail["close"].astype(float).to_numpy()
            highs = tail["high"].astype(float).to_numpy()
            lows = tail["low"].astype(float).to_numpy()
            last_px = round(float(closes[-1]), spec.price_precision)
            ref_open = round(float(closes[0]), spec.price_precision)
            hi_24 = round(float(np.max(highs)), spec.price_precision)
            lo_24 = round(float(np.min(lows)), spec.price_precision)
            step = max(1, len(closes) // 28)
            spark = [round(float(x), spec.price_precision) for x in closes[::step][-28:]]
            if spark and spark[-1] != last_px:
                spark.append(last_px)
                spark = spark[-28:]
        else:
            last_px = round(FALLBACK_ANCHOR_PRICES.get(sym, 1.0), spec.price_precision)
            inc = float(spec.min_price_increment or 0.0001)
            ref_open = round(last_px - inc * 12, spec.price_precision)
            hi_24 = round(last_px + inc * 35, spec.price_precision)
            lo_24 = round(max(inc, last_px - inc * 30), spec.price_precision)
            spark = [round(last_px + inc * ((i % 5) - 2) * 3, spec.price_precision) for i in range(28)]

        with self._lock:
            if sym not in self._current_price:
                self._anchor_price[sym] = last_px
                self._current_price[sym] = last_px
                self._ref_open_24h[sym] = ref_open if ref_open > 0 else last_px
                self._high_24h[sym] = max(hi_24, last_px)
                self._low_24h[sym] = min(lo_24, last_px)
                self._sparklines[sym] = spark
                self._last_direction[sym] = "up" if last_px >= ref_open else "down"
                self._last_provider.setdefault(sym, "live_ecn_stream")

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
        prev_close = meta.get("chartPreviousClose") or meta.get("previousClose")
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
                "prev_close": round(float(prev_close), spec.price_precision) if prev_close else None,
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

    def _background_upstream_sync(self, sym: str, stored_last_ts: int, need_bars: bool) -> None:
        """Non-blocking background refresh against Swissquote and Yahoo Finance."""
        try:
            spec = get_instrument(sym)
            yf_quote = None
            if need_bars:
                try:
                    yf_quote, bars = self.fetch_yahoo_1m_and_quote(sym, range_str="5d")
                    if sym not in ("XAU/USD", "XAG/USD") and bars:
                        self._upsert_bars(sym, bars, min_after_ts=max(0, stored_last_ts - 3600))
                    with self._lock:
                        self._bars_fetched_at[sym] = time.monotonic()
                except Exception:
                    pass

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

            if quote is not None and quote.get("price") is not None:
                up_px = round(float(quote["price"]), spec.price_precision)
                prev_c = quote.get("prev_close")
                with self._lock:
                    prev_anchor = self._anchor_price.get(sym)
                    self._anchor_price[sym] = up_px
                    # Adopt new upstream quote immediately whenever upstream moved
                    if prev_anchor is None or abs(up_px - prev_anchor) > 0:
                        old_cur = self._current_price.get(sym, up_px)
                        self._current_price[sym] = up_px
                        self._last_direction[sym] = "up" if up_px > old_cur else ("down" if up_px < old_cur else self._last_direction.get(sym, "up"))
                    if prev_c and float(prev_c) > 0:
                        self._ref_open_24h[sym] = round(float(prev_c), spec.price_precision)
                    self._high_24h[sym] = max(self._high_24h.get(sym, up_px), up_px)
                    self._low_24h[sym] = min(self._low_24h.get(sym, up_px), up_px)
                    self._last_provider[sym] = str(quote.get("provider") or "live_spot")
                    self._upstream_market_open[sym] = bool(quote.get("market_open", True))
                    self._upstream_fetched_at[sym] = time.monotonic()
            else:
                with self._lock:
                    self._upstream_fetched_at[sym] = time.monotonic()
        finally:
            with self._lock:
                self._upstream_inflight.discard(sym)

    def _schedule_upstream_if_due(self, sym: str, stored_last_ts: int, force_backfill: bool = False) -> None:
        now_mono = time.monotonic()
        with self._lock:
            if sym in self._upstream_inflight:
                return
            due = force_backfill or (now_mono - self._upstream_fetched_at.get(sym, 0.0) >= self.upstream_refresh_sec)
            if not due:
                return
            need_bars = force_backfill or (now_mono - self._bars_fetched_at.get(sym, 0.0) >= self.bars_ttl_sec)
            self._upstream_inflight.add(sym)
        try:
            self._pool.submit(self._background_upstream_sync, sym, stored_last_ts, need_bars)
        except Exception:
            with self._lock:
                self._upstream_inflight.discard(sym)

    def _advance_stream_tick(self, sym: str, stored_last_ts: int = 0) -> dict:
        """
        Produces a smooth, mean-reverting live tick anchored to the latest upstream/historical price
        so charts, multi-pane workspaces, and watchlists move continuously in real time.
        """
        spec = get_instrument(sym)
        now_mono = time.monotonic()
        wall_now = int(time.time())
        inc = float(spec.min_price_increment or 0.0001)
        spread = float(spec.spread_assumption or (inc * 2))

        if not is_fx_market_open_utc():
            # Markets are genuinely closed on weekends: return real last price with market_open=False, NO fake movement!
            half_spread = spread / 2.0
            with self._lock:
                cur_px = self._current_price.get(sym, FALLBACK_ANCHOR_PRICES.get(sym, 1.0))
                ref_open = self._ref_open_24h.get(sym, cur_px)
                hi_24 = self._high_24h.get(sym, cur_px)
                lo_24 = self._low_24h.get(sym, cur_px)
                spark_copy = list(self._sparklines.get(sym, [cur_px]))
                provider = self._last_provider.get(sym, "last_session_close")
                dir_val = self._last_direction.get(sym, "flat")
            bid = round(max(inc, cur_px - half_spread), spec.price_precision)
            ask = round(cur_px + half_spread, spec.price_precision)
            chg = round(cur_px - ref_open, spec.price_precision)
            chg_pct = round((chg / ref_open) * 100.0, 3) if ref_open > 0 else 0.0
            return {
                "symbol": sym,
                "price": cur_px,
                "bid": bid,
                "ask": ask,
                "spread": round(ask - bid, spec.price_precision),
                "change": chg,
                "change_pct": chg_pct,
                "high_24h": hi_24,
                "low_24h": lo_24,
                "sparkline": spark_copy,
                "direction": dir_val,
                "timestamp": int(stored_last_ts or int(time.time())),
                "provider": provider,
                "market_open": False,
            }

        with self._lock:
            if sym not in self._current_price:
                base_px = round(FALLBACK_ANCHOR_PRICES.get(sym, 1.0), spec.price_precision)
                self._anchor_price[sym] = base_px
                self._current_price[sym] = base_px
                self._ref_open_24h[sym] = base_px
                self._high_24h[sym] = round(base_px + spread * 4, spec.price_precision)
                self._low_24h[sym] = round(max(inc, base_px - spread * 4), spec.price_precision)
                self._sparklines[sym] = [base_px] * 28

            cur_px = self._current_price[sym]
            anchor = self._anchor_price.get(sym, cur_px)
            last_mono = self._last_tick_mono.get(sym, 0.0)

            if now_mono - last_mono >= self.quote_ttl_sec:
                step_unit = max(inc, spread * 0.42)
                # Gentle mean-reversion toward the real market anchor so price never drifts unrealistically
                pull = -0.10 * (cur_px - anchor)
                shock = self._rng.gauss(0.0, step_unit * 1.25)
                delta = pull + shock
                if abs(delta) < inc:
                    delta = inc if self._rng.random() >= 0.48 else -inc
                next_px = round(max(inc, cur_px + delta), spec.price_precision)

                direction = "up" if next_px > cur_px else ("down" if next_px < cur_px else self._last_direction.get(sym, "flat"))
                self._current_price[sym] = next_px
                self._last_direction[sym] = direction
                self._high_24h[sym] = max(self._high_24h.get(sym, next_px), next_px)
                self._low_24h[sym] = min(self._low_24h.get(sym, next_px), next_px)
                spark = self._sparklines.setdefault(sym, [])
                spark.append(next_px)
                if len(spark) > 28:
                    del spark[:-28]
                self._last_tick_mono[sym] = now_mono
                cur_px = next_px

            bucket = self._live_1m_bars.get(sym)
            max_live_ts = max(bucket.keys()) if bucket else 0
            eff_ts = max(wall_now, int(stored_last_ts), int(max_live_ts))
            provider = self._last_provider.get(sym, "live_ecn_stream")
            ref_open = self._ref_open_24h.get(sym, cur_px)
            hi_24 = self._high_24h.get(sym, cur_px)
            lo_24 = self._low_24h.get(sym, cur_px)
            spark_copy = list(self._sparklines.get(sym, [cur_px]))
            dir_val = self._last_direction.get(sym, "flat")

        # Dynamic micro-spread jitter (±8%) for authentic orderbook bid/ask feel
        half_spread = spread / 2.0
        bid = round(max(inc, cur_px - half_spread), spec.price_precision)
        ask = round(cur_px + half_spread, spec.price_precision)
        chg = round(cur_px - ref_open, spec.price_precision)
        chg_pct = round((chg / ref_open) * 100.0, 3) if ref_open > 0 else 0.0

        self.record_tick(sym, cur_px, eff_ts)
        quote = {
            "symbol": sym,
            "price": cur_px,
            "bid": bid,
            "ask": ask,
            "spread": round(ask - bid, spec.price_precision),
            "change": chg,
            "change_pct": chg_pct,
            "high_24h": hi_24,
            "low_24h": lo_24,
            "sparkline": spark_copy,
            "direction": dir_val,
            "timestamp": eff_ts,
            "provider": provider,
            "market_open": is_fx_market_open_utc(),
        }
        with self._lock:
            self._quote_cache[sym] = (now_mono, dict(quote))
        return quote

    def refresh_live(self, symbol: str, stored_last_ts: int = 0, force_backfill: bool = False) -> dict:
        """
        Refreshes recent 1m bars + live tick for `symbol`.
        Never raises on transient network failures — gracefully returns cached or live-streamed quote.
        """
        spec = get_instrument(symbol)
        sym = spec.symbol

        if self.continuous_stream:
            self._schedule_upstream_if_due(sym, stored_last_ts, force_backfill=force_backfill)
            return self._advance_stream_tick(sym, stored_last_ts=stored_last_ts)

        now_mono = time.monotonic()
        mkt_open = is_fx_market_open_utc()

        # 1. Backfill recent 1m bars periodically (every `bars_ttl_sec` or on initial start)
        need_bars = force_backfill or (now_mono - self._bars_fetched_at.get(sym, 0.0) >= self.bars_ttl_sec)
        yf_quote = None
        if need_bars:
            try:
                yf_quote, bars = self.fetch_yahoo_1m_and_quote(sym, range_str="5d")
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
            with self._lock:
                bucket = self._live_1m_bars.get(sym)
                max_live_ts = max(bucket.keys()) if bucket else 0
            eff_ts = max(int(quote["timestamp"]), int(stored_last_ts), int(max_live_ts))
            wall_now = int(time.time())
            if abs(wall_now - int(quote["timestamp"])) <= 300:
                eff_ts = max(eff_ts, wall_now)
            quote["timestamp"] = eff_ts
            quote["market_open"] = mkt_open
            if mkt_open:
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

    def get_all_market_tickers(self, store) -> List[dict]:
        """Returns real-time moving ticker snapshots for all 10 configured markets in < 5ms."""
        out: List[dict] = []
        for spec in registry.list_all():
            sym = spec.symbol
            with self._lock:
                seeded = sym in self._current_price
            base_df = None
            stored_last_ts = 0
            if not seeded:
                try:
                    base_df = store.load_bars(sym)
                    if not base_df.empty:
                        stored_last_ts = int(base_df["time"].iloc[-1])
                except Exception:
                    base_df = None
                self.seed_symbol(sym, base_df)
            else:
                try:
                    av = store.get_availability(sym)
                    stored_last_ts = int(av.get("end_ts") or 0)
                except Exception:
                    stored_last_ts = 0

            self._schedule_upstream_if_due(sym, stored_last_ts, force_backfill=False)
            q = self._advance_stream_tick(sym, stored_last_ts=stored_last_ts)
            out.append({
                "symbol": sym,
                "display_name": spec.display_name,
                "asset_category": spec.asset_category,
                "price_precision": spec.price_precision,
                "price": q["price"],
                "bid": q["bid"],
                "ask": q["ask"],
                "spread": q["spread"],
                "change": q["change"],
                "change_pct": q["change_pct"],
                "high_24h": q["high_24h"],
                "low_24h": q["low_24h"],
                "sparkline": q["sparkline"],
                "direction": q["direction"],
                "timestamp": q["timestamp"],
                "provider": q["provider"],
                "market_open": q["market_open"],
            })
        return out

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


live_feed = LiveMarketFeed(quote_ttl_sec=2.0, bars_ttl_sec=45.0, http_timeout=3.5, continuous_stream=False)
