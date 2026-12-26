import random
import uuid
from typing import Any, Dict, List, Optional
from decimal import Decimal
import numpy as np
import pandas as pd

from ..market_data.instruments import get_instrument
from ..market_data.data_provider import MarketDataStore, HISTORY_WINDOW_SECONDS, SIX_MONTHS_SEC, THREE_YEARS_SEC
from ..market_data.live_feed import LiveMarketFeed, live_feed as default_live_feed
from .candle_aggregation import aggregate_candles_strict, bucket_start_ts, SUPPORTED_TIMEFRAMES
from ..indicators.indicator_engine import compute_indicator
from .replay_clock import ReplayClockState, ReplayStatus
from ..trading.trading_engine import PaperTradingEngine

D = lambda x: Decimal(str(x))

DEFAULT_MAX_CHART_BARS = 5_000  # candles sent per payload; older bars load on demand


def _rewind_notice(info: dict) -> Optional[str]:
    parts = []
    if info["cleared_positions"]:
        parts.append(f"{info['cleared_positions']} open position(s)")
    if info["cleared_pending_orders"]:
        parts.append(f"{info['cleared_pending_orders']} pending order(s)")
    if info["removed_trades"]:
        parts.append(f"{info['removed_trades']} trade(s) that closed after this bar")
    if not parts:
        return None
    return "Moved to a different point in time. Cleared " + ", ".join(parts) + "."


class ReplayEngine:
    """
    Deterministic Historical Bar Replay State Machine.
    - Single authoritative UTC clock (`clock.current_ts`) independent of chart timeframe.
    - Separates Chart Timeframe, Replay Update Interval, and Playback Speed.
    - Timeframe History Policy:
      * 15m, 30m, 45m, 1h, 2h, 4h, 1W -> Full 3 years of historical candlesticks.
      * 1m, 5m -> Strictly limited to the most recent 6 months of historical candlesticks.
    - Full Step Backward reconstruction via deterministic state snapshots.
    - Zero lookahead enforced strictly via `MarketDataStore`.
    """

    def __init__(
        self,
        data_store: MarketDataStore,
        initial_capital: Decimal = Decimal("100000"),
        live_feed: Optional[LiveMarketFeed] = None,
    ):
        self.data_store = data_store
        self.live_feed = live_feed or default_live_feed
        self.trading = PaperTradingEngine(initial_capital=initial_capital)
        self.clock: Optional[ReplayClockState] = None
        self.active_indicators: List[Dict[str, Any]] = []
        self.mark_prices: Dict[str, Decimal] = {}
        self.history_stack: List[dict] = []
        self.max_history_depth: int = 500
        self.sync_charts: List[Dict[str, str]] = []
        self.sync_mode: str = "SINGLE"
        self.notice: Optional[str] = None
        self.is_live: bool = False
        self.live_meta: Optional[Dict[str, Any]] = None

    def _push_snapshot(self):
        if self.clock is None:
            return
        snap = {
            "clock": self.clock.to_dict(),
            "trading": self.trading.snapshot(),
            "mark_prices": {k: str(v) for k, v in self.mark_prices.items()},
        }
        self.history_stack.append(snap)
        if len(self.history_stack) > self.max_history_depth:
            self.history_stack.pop(0)

    def _restore_snapshot(self, snap: dict):
        cd = snap["clock"]
        self.clock = ReplayClockState(
            session_id=cd["session_id"],
            symbol=cd["symbol"],
            start_ts=int(cd["start_ts"]),
            current_ts=int(cd["current_ts"]),
            end_ts=int(cd["end_ts"]),
            chart_timeframe=cd["chart_timeframe"],
            replay_update_interval=cd["replay_update_interval"],
            playback_speed=float(cd["playback_speed"]),
            status=ReplayStatus(cd["status"]),
            step_count=int(cd["step_count"]),
        )
        self.trading = PaperTradingEngine.from_snapshot(snap["trading"])
        self.mark_prices = {k: Decimal(v) for k, v in snap["mark_prices"].items()}

    def start_replay(
        self,
        symbol: str,
        mode: str = "DATE_TIME",  # SELECT_BAR, DATE_TIME, FIRST_DAY, RANDOM_BAR, LATEST
        start_ts: Optional[int] = None,
        range_window: Optional[str] = None,  # 1D, 1W, 1M, 3M, 6M, 1Y, 2Y, 3Y
        range_start_ts: Optional[int] = None,
        range_end_ts: Optional[int] = None,
        timeframe: str = "15m",
        update_interval: str = "SAME_AS_TF",
        speed: float = 1.0,
        warmup_bars: int = 30,
        random_seed: Optional[int] = None,
        reset_account: bool = True,
    ) -> dict:
        if timeframe not in SUPPORTED_TIMEFRAMES:
            raise ValueError(f"Unsupported timeframe '{timeframe}'. Supported: {list(SUPPORTED_TIMEFRAMES.keys())}")
        spec = get_instrument(symbol)
        df = self.data_store.load_bars(spec.symbol)
        if df.empty:
            raise ValueError(f"No genuine historical data available for {spec.symbol}. Import CSV/Parquet first.")

        times = df["time"].to_numpy(dtype=np.int64)
        tf_min_ts, tf_max_ts = self.data_store.get_timeframe_bounds(spec.symbol, timeframe)

        # Enforce timeframe history bounds (6M max for 1m/5m; 3Y for 15m..1W)
        eff_end = min(tf_max_ts, int(range_end_ts)) if range_end_ts is not None else tf_max_ts
        if range_start_ts is not None:
            eff_start = max(tf_min_ts, int(range_start_ts))
        elif range_window and range_window in HISTORY_WINDOW_SECONDS:
            eff_start = max(tf_min_ts, eff_end - HISTORY_WINDOW_SECONDS[range_window])
        else:
            eff_start = tf_min_ts

        if eff_start >= eff_end:
            eff_start = tf_min_ts
            eff_end = tf_max_ts

        # Resolve exact starting bar timestamp
        mode_u = mode.strip().upper()
        if mode_u == "SELECT_BAR" and start_ts is None:
            raise ValueError("Select Bar needs a chart bar to start from.")
        if mode_u == "FIRST_DAY":
            idx = int(np.searchsorted(times, eff_start, side="left"))
            chosen_ts = int(times[min(idx, len(times) - 1)])
        elif mode_u == "LATEST":
            idx = int(np.searchsorted(times, eff_end, side="right")) - 1
            chosen_ts = int(times[max(0, min(idx, len(times) - 1))])
        elif mode_u == "RANDOM_BAR":
            lo_idx = int(np.searchsorted(times, eff_start, side="left")) + warmup_bars
            hi_idx = int(np.searchsorted(times, eff_end, side="right")) - 2
            if hi_idx <= lo_idx:
                lo_idx = max(int(np.searchsorted(times, tf_min_ts, side="left")), min(warmup_bars, len(times) - 2))
                hi_idx = max(lo_idx, len(times) - 1)
            rng = random.Random(random_seed)
            chosen_idx = rng.randint(lo_idx, hi_idx)
            chosen_ts = int(times[chosen_idx])
        else:
            if start_ts is not None:
                target = max(tf_min_ts, int(start_ts))
                idx = int(np.searchsorted(times, target, side="right")) - 1
                min_i = int(np.searchsorted(times, tf_min_ts, side="left"))
                idx = max(min_i, min(idx, len(times) - 1))
                chosen_ts = int(times[idx])
            else:
                # Default initial view: start ~3 days before eff_end so 99%+ of the entire 3-year
                # (or 6-month for 1m/5m) historical chart is immediately visible & scrollable,
                # while keeping forward bars ready for instant Play / Step Forward!
                span_sec = eff_end - eff_start
                if span_sec > 14 * 86400:
                    target = eff_end - 3 * 86400
                elif span_sec > 0:
                    target = eff_start + int(span_sec * 0.8)
                else:
                    target = eff_end
                idx = int(np.searchsorted(times, target, side="right")) - 1
                min_i = int(np.searchsorted(times, eff_start, side="left"))
                idx = max(min_i, min(idx, len(times) - 1))
                chosen_ts = int(times[idx])

        prev_clock = self.clock
        self.is_live = False
        self.live_meta = None
        self.notice = None
        if reset_account:
            self.trading = PaperTradingEngine(
                initial_capital=self.trading.account.initial_capital,
                account_name=self.trading.account.name,
                slippage_bps=self.trading.slippage_bps,
            )
        elif prev_clock is not None and (prev_clock.symbol != spec.symbol or prev_clock.current_ts != chosen_ts):
            # Jumping to another bar starts a new timeline: positions/orders from the old one are invalid.
            self.notice = _rewind_notice(self.trading.rewind_to(chosen_ts))
        self.history_stack.clear()

        self.clock = ReplayClockState(
            session_id=f"RPL-{uuid.uuid4().hex[:8].upper()}",
            symbol=spec.symbol,
            start_ts=chosen_ts,
            current_ts=chosen_ts,
            end_ts=eff_end,
            chart_timeframe=timeframe,
            replay_update_interval=update_interval,
            playback_speed=speed,
            status=ReplayStatus.READY,
            step_count=0,
        )
        vis = self.data_store.get_bars_up_to(spec.symbol, chosen_ts)
        if not vis.empty:
            self.mark_prices[spec.symbol] = D(vis["close"].iloc[-1])

        payload = self.get_state_payload()
        if self.notice:
            payload["notice"] = self.notice
        return payload

    def play(self, delta_only: bool = False) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        if self.is_live:
            raise ValueError("Exit Live Chart mode before starting Bar Replay playback.")
        if self.clock.status == ReplayStatus.COMPLETED:
            return self.get_state_payload(delta_only=delta_only)
        self.clock.status = ReplayStatus.PLAYING
        return self.get_state_payload(delta_only=delta_only)

    def pause(self, delta_only: bool = False) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        if self.is_live:
            return self.get_state_payload(delta_only=delta_only)
        if self.clock.status == ReplayStatus.PLAYING:
            self.clock.status = ReplayStatus.PAUSED
        return self.get_state_payload(delta_only=delta_only)

    def switch_timeframe(self, new_timeframe: str) -> dict:
        """
        Switches chart timeframe WITHOUT resetting positions, pending orders, balance, drawings, or trade history.
        If switching to 1m or 5m while replay_ts is older than the 6-month limit, advances replay_ts into the
        valid 6-month window so 1m/5m never expose >6M data or an empty chart.
        """
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        self.clock.set_timeframe(new_timeframe)
        tf_min_ts, tf_max_ts = self.data_store.get_timeframe_bounds(self.clock.symbol, new_timeframe)
        note = None
        rewind_notice = None
        if self.is_live:
            _, tf_max_live = self._get_effective_bounds(self.clock.symbol, new_timeframe)
            self.clock.current_ts = max(self.clock.current_ts, tf_max_live)
            self.clock.end_ts = max(self.clock.end_ts, self.clock.current_ts)
            return self.get_state_payload()
        if new_timeframe in ("1m", "5m") and self.clock.current_ts < tf_min_ts:
            df = self.data_store.load_bars(self.clock.symbol)
            times = df["time"].to_numpy(dtype=np.int64)
            target = min(tf_max_ts, tf_min_ts + 7 * 86400)
            idx = int(np.searchsorted(times, target, side="right")) - 1
            min_i = int(np.searchsorted(times, tf_min_ts, side="left"))
            old_ts = self.clock.current_ts
            self.clock.current_ts = int(times[max(min_i, min(idx, len(times) - 1))])
            self.clock.end_ts = max(self.clock.end_ts, tf_max_ts)
            if self.clock.current_ts != old_ts:
                rewind_notice = _rewind_notice(self.trading.rewind_to(self.clock.current_ts))
            else:
                rewind_notice = None
            note = f"{new_timeframe} timeframe is limited to 6 months of historical data; moved cursor into 6M window."
        payload = self.get_state_payload()
        if note and not payload.get("timeframe_warning"):
            payload["timeframe_warning"] = note
        if rewind_notice:
            payload["notice"] = rewind_notice
        return payload

    def set_update_interval(self, interval: str, delta_only: bool = False) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        self.clock.set_update_interval(interval)
        return self.get_state_payload(delta_only=delta_only)

    def set_speed(self, speed: float, delta_only: bool = False) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        self.clock.set_speed(speed)
        return self.get_state_payload(delta_only=delta_only)

    def step_forward(self, delta_only: bool = False) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        if self.is_live:
            raise ValueError("Step forward is disabled in Live Chart mode.")
        if self.clock.status == ReplayStatus.COMPLETED:
            return self.get_state_payload(delta_only=delta_only)

        df = self.data_store.load_bars(self.clock.symbol)
        times = df["time"].to_numpy(dtype=np.int64)
        cur_idx = int(np.searchsorted(times, self.clock.current_ts, side="right")) - 1

        if cur_idx >= len(times) - 1 or self.clock.current_ts >= self.clock.end_ts:
            self.clock.status = ReplayStatus.COMPLETED
            return self.get_state_payload(delta_only=delta_only)

        self._push_snapshot()

        step_sec = self.clock.effective_step_seconds()
        target_ts = min(self.clock.current_ts + step_sec, self.clock.end_ts)
        next_idx = int(np.searchsorted(times, target_ts, side="right")) - 1
        if next_idx <= cur_idx:
            next_idx = min(cur_idx + 1, len(times) - 1)

        prev_ts = self.clock.current_ts
        new_ts = int(times[next_idx])
        if new_ts > self.clock.end_ts:
            end_i = int(np.searchsorted(times, self.clock.end_ts, side="right")) - 1
            next_idx = max(cur_idx, end_i)
            new_ts = int(times[next_idx])

        newly_revealed = df.iloc[cur_idx + 1 : next_idx + 1]
        triggered_trades = []
        for row in newly_revealed.itertuples(index=False):
            bar_dict = {
                "time": int(row.time),
                "open": float(row.open),
                "high": float(row.high),
                "low": float(row.low),
                "close": float(row.close),
            }
            closed = self.trading.evaluate_bar(
                symbol=self.clock.symbol,
                bar=bar_dict,
                mark_prices=self.mark_prices,
                session_id=self.clock.session_id,
                update_interval=self.clock.replay_update_interval,
            )
            triggered_trades.extend([t.to_dict() for t in closed])

        if self.sync_mode == "ALL_CHARTS":
            for panel in self.sync_charts:
                psym = panel["symbol"]
                if psym == self.clock.symbol:
                    continue
                p_vis = self.data_store.get_bars_up_to(psym, new_ts)
                if not p_vis.empty:
                    p_new = p_vis.loc[p_vis["time"] > prev_ts]
                    for r in p_new.itertuples(index=False):
                        self.trading.evaluate_bar(
                            symbol=psym,
                            bar={"time": int(r.time), "open": float(r.open), "high": float(r.high), "low": float(r.low), "close": float(r.close)},
                            mark_prices=self.mark_prices,
                            session_id=self.clock.session_id,
                            update_interval=self.clock.replay_update_interval,
                        )

        self.clock.current_ts = new_ts
        self.clock.step_count += 1
        if new_ts >= self.clock.end_ts or next_idx >= len(times) - 1:
            self.clock.status = ReplayStatus.COMPLETED

        payload = self.get_state_payload(delta_only=delta_only, since_ts=prev_ts)
        payload["newly_closed_trades"] = triggered_trades
        return payload

    def step_backward(self) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        if self.is_live:
            raise ValueError("Step backward is disabled in Live Chart mode.")
        if not self.history_stack:
            return self.get_state_payload()

        snap = self.history_stack.pop()
        self._restore_snapshot(snap)
        return self.get_state_payload()

    def restart(self) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        if self.is_live:
            raise ValueError("Restart is disabled in Live Chart mode.")
        return self.start_replay(
            symbol=self.clock.symbol,
            mode="DATE_TIME",
            start_ts=self.clock.start_ts,
            range_end_ts=self.clock.end_ts,
            timeframe=self.clock.chart_timeframe,
            update_interval=self.clock.replay_update_interval,
            speed=self.clock.playback_speed,
            reset_account=True,
        )

    def _get_effective_bounds(self, symbol: str, timeframe: str) -> tuple:
        if not self.is_live:
            return self.data_store.get_timeframe_bounds(symbol, timeframe)
        base_df = self.data_store.load_bars(symbol)
        merged = self.live_feed.merge_with_dataframe(symbol, base_df)
        if merged.empty:
            return 0, 0
        min_ts = int(merged["time"].iloc[0])
        max_ts = int(merged["time"].iloc[-1])
        span = SIX_MONTHS_SEC if timeframe in ("1m", "5m") else THREE_YEARS_SEC
        return max(min_ts, max_ts - span), max_ts

    def _get_visible_bars(self, symbol: str, timeframe: str, current_ts: int):
        if not self.is_live:
            return self.data_store.get_bars_for_timeframe(symbol, timeframe, current_ts)
        if timeframe in ("1m", "5m"):
            _, df_1m = self.data_store._load_tiers(symbol)
            base_src = df_1m if (df_1m is not None and not df_1m.empty) else self.data_store.load_bars(symbol)
            merged = self.live_feed.merge_with_dataframe(symbol, base_src)
            if merged.empty:
                return merged
            max_ts = int(merged["time"].iloc[-1])
            tf_min = max(int(merged["time"].iloc[0]), max_ts - SIX_MONTHS_SEC)
        else:
            base_src = self.data_store.load_bars(symbol)
            merged = self.live_feed.merge_with_dataframe(symbol, base_src)
            if merged.empty:
                return merged
            max_ts = int(merged["time"].iloc[-1])
            tf_min = max(int(merged["time"].iloc[0]), max_ts - THREE_YEARS_SEC)

        times = merged["time"].to_numpy(dtype=np.int64)
        start_idx = int(np.searchsorted(times, tf_min, side="left"))
        end_idx = int(np.searchsorted(times, current_ts, side="right"))
        if end_idx <= start_idx:
            return merged.iloc[0:0]
        return merged.iloc[start_idx:end_idx]

    def start_live(self, symbol: str, timeframe: str = "15m", reset_account: bool = False) -> dict:
        if timeframe not in SUPPORTED_TIMEFRAMES:
            raise ValueError(f"Unsupported timeframe '{timeframe}'. Supported: {list(SUPPORTED_TIMEFRAMES.keys())}")
        spec = get_instrument(symbol)
        base_df = self.data_store.load_bars(spec.symbol)
        stored_last_ts = int(base_df["time"].iloc[-1]) if not base_df.empty else 0
        if hasattr(self.live_feed, "seed_symbol"):
            self.live_feed.seed_symbol(spec.symbol, base_df)

        quote = self.live_feed.refresh_live(spec.symbol, stored_last_ts=stored_last_ts, force_backfill=True)
        merged = self.live_feed.merge_with_dataframe(spec.symbol, base_df)
        if merged.empty:
            raise ValueError(f"No historical or live data available for {spec.symbol}.")

        latest_ts = max(int(merged["time"].iloc[-1]), int(quote.get("timestamp") or 0))
        prev_clock = self.clock
        self.notice = None
        if reset_account:
            self.trading = PaperTradingEngine(
                initial_capital=self.trading.account.initial_capital,
                account_name=self.trading.account.name,
                slippage_bps=self.trading.slippage_bps,
            )
        elif prev_clock is not None and prev_clock.symbol != spec.symbol:
            self.notice = _rewind_notice(self.trading.rewind_to(latest_ts))

        self.history_stack.clear()
        self.is_live = True
        self.live_meta = quote
        self.clock = ReplayClockState(
            session_id=f"LIVE-{uuid.uuid4().hex[:8].upper()}",
            symbol=spec.symbol,
            start_ts=latest_ts,
            current_ts=latest_ts,
            end_ts=latest_ts,
            chart_timeframe=timeframe,
            replay_update_interval="1m",
            playback_speed=1.0,
            status=ReplayStatus.READY,
            step_count=0,
        )
        px = quote.get("price")
        if px is not None:
            self.mark_prices[spec.symbol] = D(px)
        else:
            self.mark_prices[spec.symbol] = D(merged["close"].iloc[-1])

        payload = self.get_state_payload()
        if self.notice:
            payload["notice"] = self.notice
        return payload

    def poll_live(self, delta_only: bool = True) -> dict:
        if self.clock is None or not self.is_live:
            raise ValueError("Live chart mode is not active.")
        sym = self.clock.symbol
        base_df = self.data_store.load_bars(sym)
        stored_last_ts = int(base_df["time"].iloc[-1]) if not base_df.empty else 0
        if hasattr(self.live_feed, "seed_symbol"):
            self.live_feed.seed_symbol(sym, base_df)
        prev_ts = self.clock.current_ts

        quote = self.live_feed.refresh_live(sym, stored_last_ts=stored_last_ts, force_backfill=False)
        self.live_meta = quote
        merged = self.live_feed.merge_with_dataframe(sym, base_df)
        if merged.empty:
            return self.get_state_payload(delta_only=delta_only)

        new_ts = max(prev_ts, int(merged["time"].iloc[-1]), int(quote.get("timestamp") or 0))
        # Evaluate paper trading brackets/limits/stops against the updated live bar(s)
        times = merged["time"].to_numpy(dtype=np.int64)
        from_idx = max(0, int(np.searchsorted(times, (prev_ts // 60) * 60, side="left")))
        recent_bars = merged.iloc[from_idx:]
        triggered_trades = []
        for row in recent_bars.itertuples(index=False):
            r_time = int(row.time)
            r_open = float(row.open)
            r_high = float(row.high)
            r_low = float(row.low)
            r_close = float(row.close)
            if r_time == int(merged["time"].iloc[-1]) and quote.get("price") is not None:
                q_px = float(quote["price"])
                r_high = max(r_high, q_px)
                r_low = min(r_low, q_px)
                r_close = q_px
            bar_dict = {
                "time": r_time,
                "open": r_open,
                "high": r_high,
                "low": r_low,
                "close": r_close,
            }
            closed = self.trading.evaluate_bar(
                symbol=sym,
                bar=bar_dict,
                mark_prices=self.mark_prices,
                session_id=self.clock.session_id,
                update_interval="1m",
            )
            triggered_trades.extend([t.to_dict() for t in closed])

        if quote.get("price") is not None:
            self.mark_prices[sym] = D(quote["price"])

        self.clock.current_ts = new_ts
        self.clock.end_ts = max(self.clock.end_ts, new_ts)
        self.clock.step_count += 1
        payload = self.get_state_payload(delta_only=delta_only, since_ts=max(0, prev_ts - SUPPORTED_TIMEFRAMES[self.clock.chart_timeframe]))
        if quote.get("price") is not None:
            payload["current_price"] = float(quote["price"])
            self.mark_prices[sym] = D(quote["price"])
        payload["newly_closed_trades"] = triggered_trades
        return payload

    def visible_candles(self, symbol: str, timeframe: str, max_bars: int = 1500, include_developing: bool = False):
        """Candles for any instrument at the current replay or live cursor, never past it.

        Returns (candles, mode) or None when there is no session. By default the candle still
        forming at the cursor is left out, so alerts and volume analysis only see completed bars.
        Uses the same visible-bar path as the chart, so the two always agree.
        """
        if self.clock is None:
            return None
        if timeframe not in SUPPORTED_TIMEFRAMES:
            raise ValueError(f"Unsupported timeframe '{timeframe}'")
        now = self.clock.current_ts
        vis = self._get_visible_bars(symbol, timeframe, now)
        candles, _ = aggregate_candles_strict(vis, timeframe, now, max_bars=max_bars)
        if not include_developing:
            candles = [c for c in candles if not c.get("is_developing")]
        return candles, ("LIVE" if self.is_live else "REPLAY")

    def get_multi_chart_state(self) -> List[dict]:
        if self.clock is None:
            return []
        panels = self.sync_charts or [{"id": "pane-1", "symbol": self.clock.symbol, "timeframe": self.clock.chart_timeframe, "chart_type": "CANDLES"}]
        out = []
        for idx, p in enumerate(panels):
            sym = p["symbol"]
            tf = p["timeframe"]
            vis = self._get_visible_bars(sym, tf, self.clock.current_ts)
            candles, warn = aggregate_candles_strict(vis, tf, self.clock.current_ts, max_bars=DEFAULT_MAX_CHART_BARS)
            p_inds = [
                compute_indicator(candles, cfg["name"], cfg.get("params", {}), visible=bool(cfg.get("visible", True)))
                for cfg in (p.get("indicators") if p.get("indicators") is not None else self.active_indicators)
            ]
            out.append({
                "id": p.get("id", f"pane-{idx + 1}"),
                "symbol": sym,
                "timeframe": tf,
                "chart_type": p.get("chart_type", "CANDLES"),
                "replay_ts": self.clock.current_ts,
                "current_price": candles[-1]["close"] if candles else None,
                "candle_count": len(candles),
                "warning": warn,
                "candles": candles,
                "indicators": p_inds,
            })
        return out

    def get_history_chunk(self, before_ts: int, limit: int = DEFAULT_MAX_CHART_BARS) -> dict:
        """Candles (and indicator series) strictly older than before_ts, for panning into earlier history."""
        if self.clock is None:
            return {"candles": [], "indicators": [], "has_older": False}
        tf = self.clock.chart_timeframe
        end = int(before_ts) - 1
        vis = self._get_visible_bars(self.clock.symbol, tf, end)
        if vis.empty:
            return {"candles": [], "indicators": [], "has_older": False}
        candles, _ = aggregate_candles_strict(vis, tf, end, max_bars=int(limit))
        candles = [c for c in candles if c["time"] < int(before_ts)]
        has_older = bool(candles) and candles[0]["time"] > bucket_start_ts(int(vis["time"].iloc[0]), tf)
        indicators = [
            {"series": compute_indicator(candles, cfg["name"], cfg.get("params", {}), visible=True)["series"]}
            for cfg in self.active_indicators
        ]
        return {"candles": candles, "indicators": indicators, "has_older": has_older}

    def get_close_history(self, symbols: List[str], lookback: int) -> Dict[str, pd.Series]:
        """Closes at the chart timeframe for each symbol, up to the replay clock (no lookahead).

        Uses the same visible-bar and aggregation path as the chart, so the last
        point matches the chart's current price. Symbols without data are omitted.
        """
        if self.clock is None:
            return {}
        tf = self.clock.chart_timeframe
        now = self.clock.current_ts
        out: Dict[str, pd.Series] = {}
        for sym in symbols:
            vis = self._get_visible_bars(sym, tf, now)
            candles, _ = aggregate_candles_strict(vis, tf, now, max_bars=lookback + 1)
            if not candles:
                continue
            out[sym] = pd.Series(
                [c["close"] for c in candles],
                index=[c["time"] for c in candles],
                dtype="float64",
            )
        return out

    def get_state_payload(self, max_bars: int = DEFAULT_MAX_CHART_BARS, delta_only: bool = False, since_ts: Optional[int] = None) -> dict:
        if self.clock is None:
            return {"status": ReplayStatus.IDLE.value, "candles": []}

        tf = self.clock.chart_timeframe
        tf_sec = SUPPORTED_TIMEFRAMES[tf]
        vis = self._get_visible_bars(self.clock.symbol, tf, self.clock.current_ts)
        mode_label = "LIVE_MARKET" if self.is_live else "HISTORICAL_REPLAY"

        if delta_only and not vis.empty:
            # Slice recent tail (enough for indicator warmup + developing candle update).
            # When a step is given, the delta must carry every candle changed since that step,
            # otherwise a step larger than the tail leaves gaps in the client's chart.
            warmup_sec = max(tf_sec * 250, 7 * 86400)
            min_tail_ts = self.clock.current_ts - warmup_sec
            cutoff = bucket_start_ts(int(since_ts), tf) if since_ts is not None else None
            tail_max = 300
            if cutoff is not None:
                min_tail_ts = min(min_tail_ts, cutoff - tf_sec * 250)
                span_bars = max(0, int((bucket_start_ts(self.clock.current_ts, tf) - cutoff) // tf_sec)) + 1
                tail_max = max(300, span_bars + 250)
            v_times = vis["time"].to_numpy(dtype=np.int64)
            tail_start = int(np.searchsorted(v_times, min_tail_ts, side="left"))
            vis_tail = vis.iloc[tail_start:]
            tail_candles, tf_warning = aggregate_candles_strict(vis_tail, tf, self.clock.current_ts, max_bars=tail_max)
            current_price = tail_candles[-1]["close"] if tail_candles else None
            if current_price is not None:
                self.mark_prices[self.clock.symbol] = D(current_price)

            if cutoff is not None:
                candles_delta = [c for c in tail_candles if c["time"] >= cutoff] or tail_candles[-1:]
                series_cutoff = cutoff
            else:
                candles_delta = tail_candles[-12:]
                series_cutoff = candles_delta[0]["time"] if candles_delta else 0

            indicators_delta = []
            for cfg in self.active_indicators:
                ind_res = compute_indicator(tail_candles, cfg["name"], cfg.get("params", {}), visible=bool(cfg.get("visible", True)))
                ind_res["series"] = {k: [pt for pt in pts if pt["time"] >= series_cutoff] for k, pts in ind_res["series"].items()}
                indicators_delta.append(ind_res)

            return {
                "mode": mode_label,
                "is_live": self.is_live,
                "live_quote": self.live_meta if self.is_live else None,
                "is_delta": True,
                "clock": self.clock.to_dict(),
                "current_price": current_price,
                "timeframe_warning": tf_warning,
                "candles": [],
                "candles_delta": candles_delta,
                "indicators_delta": indicators_delta,
                "positions": [p.to_dict(self.mark_prices.get(p.symbol, p.entry_price)) for p in self.trading.positions],
                "pending_orders": [o.to_dict() for o in self.trading.pending_orders],
                "cancelled_orders": [o.to_dict() for o in self.trading.cancelled_orders],
                "trades": [t.to_dict() for t in self.trading.trades],
                "analytics": self.trading.analytics(self.mark_prices),
                "can_step_backward": len(self.history_stack) > 0,
                "sync_mode": self.sync_mode,
                "multi_chart_panels": self.get_multi_chart_state() if len(self.sync_charts) > 1 else [],
            }

        candles, tf_warning = aggregate_candles_strict(vis, tf, self.clock.current_ts, max_bars=max_bars)
        current_price = candles[-1]["close"] if candles else None
        if current_price is not None:
            self.mark_prices[self.clock.symbol] = D(current_price)

        indicators_out = []
        for cfg in self.active_indicators:
            indicators_out.append(compute_indicator(candles, cfg["name"], cfg.get("params", {}), visible=bool(cfg.get("visible", True))))

        has_older = bool(candles) and not vis.empty and candles[0]["time"] > bucket_start_ts(int(vis["time"].iloc[0]), tf)

        return {
            "mode": mode_label,
            "is_live": self.is_live,
            "live_quote": self.live_meta if self.is_live else None,
            "is_delta": False,
            "has_older": has_older,
            "history_first_ts": candles[0]["time"] if candles else None,
            "clock": self.clock.to_dict(),
            "current_price": current_price,
            "timeframe_warning": tf_warning,
            "candle_count": len(candles),
            "candles": candles,
            "indicators": indicators_out,
            "positions": [p.to_dict(self.mark_prices.get(p.symbol, p.entry_price)) for p in self.trading.positions],
            "pending_orders": [o.to_dict() for o in self.trading.pending_orders],
            "cancelled_orders": [o.to_dict() for o in self.trading.cancelled_orders],
            "trades": [t.to_dict() for t in self.trading.trades],
            "analytics": self.trading.analytics(self.mark_prices),
            "can_step_backward": len(self.history_stack) > 0,
            "sync_mode": self.sync_mode,
            "multi_chart_panels": self.get_multi_chart_state() if len(self.sync_charts) > 1 else [],
        }

    def export_session_blob(self) -> dict:
        if self.clock is None:
            raise ValueError("No active replay session to save.")
        return {
            "clock": self.clock.to_dict(),
            "trading": self.trading.snapshot(),
            "mark_prices": {k: str(v) for k, v in self.mark_prices.items()},
            "active_indicators": self.active_indicators,
            "sync_charts": self.sync_charts,
            "sync_mode": self.sync_mode,
            "multi_chart_panels": self.get_multi_chart_state() if len(self.sync_charts) > 1 else [],
        }

    def export_persistent_blob(self) -> Optional[dict]:
        """Autosave payload: paper account, positions, orders, trades, replay cursor. None if nothing to save yet."""
        if self.clock is None:
            return None
        blob = self.export_session_blob()
        blob.pop("multi_chart_panels", None)
        blob["was_live"] = bool(self.is_live)
        return blob

    def restore_persistent_blob(self, blob: dict) -> None:
        """
        Reloads an autosaved workspace after a restart. The paper account always comes back. The replay cursor
        comes back too, paused, unless the user was on the live chart (live has no fixed cursor to resume).
        """
        if blob.get("was_live"):
            self.trading = PaperTradingEngine.from_snapshot(blob["trading"])
            self.mark_prices = {k: Decimal(v) for k, v in blob.get("mark_prices", {}).items()}
        else:
            self._restore_snapshot(blob)
            if self.clock is not None and self.clock.status == ReplayStatus.PLAYING:
                self.clock.status = ReplayStatus.PAUSED
        self.active_indicators = list(blob.get("active_indicators", []))
        self.sync_charts = list(blob.get("sync_charts", []))
        self.sync_mode = blob.get("sync_mode", "SINGLE")
        self.is_live = False
        self.live_meta = None
        self.history_stack.clear()

    def restore_session_blob(self, blob: dict) -> dict:
        self.is_live = False
        self.live_meta = None
        self._restore_snapshot(blob)
        self.active_indicators = list(blob.get("active_indicators", []))
        self.sync_charts = list(blob.get("sync_charts", []))
        self.sync_mode = blob.get("sync_mode", "SINGLE")
        self.history_stack.clear()
        return self.get_state_payload()
