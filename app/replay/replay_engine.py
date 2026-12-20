import random
import uuid
from typing import Any, Dict, List, Optional
from decimal import Decimal
import numpy as np
import pandas as pd

from ..market_data.instruments import get_instrument
from ..market_data.data_provider import MarketDataStore, HISTORY_WINDOW_SECONDS
from .candle_aggregation import aggregate_candles_strict, SUPPORTED_TIMEFRAMES
from ..indicators.indicator_engine import compute_indicator
from .replay_clock import ReplayClockState, ReplayStatus
from ..trading.trading_engine import PaperTradingEngine

D = lambda x: Decimal(str(x))


class ReplayEngine:
    """
    Deterministic Historical Bar Replay State Machine.
    - Single authoritative UTC clock (`clock.current_ts`) independent of chart timeframe.
    - Separates Chart Timeframe, Replay Update Interval, and Playback Speed.
    - Full Step Backward reconstruction via deterministic state snapshots (restores candles,
      indicators, open positions, pending orders, balance, equity, realized/unrealized P&L,
      trade history, ledger, and liquidation state!).
    - Multi-Chart Synchronized Replay architecture (`SINGLE` or `ALL_CHARTS`).
    - Zero lookahead enforced strictly via `MarketDataStore.get_bars_up_to`.
    """

    def __init__(self, data_store: MarketDataStore, initial_capital: Decimal = Decimal("100000")):
        self.data_store = data_store
        self.trading = PaperTradingEngine(initial_capital=initial_capital)
        self.clock: Optional[ReplayClockState] = None
        self.active_indicators: List[Dict[str, Any]] = []
        self.mark_prices: Dict[str, Decimal] = {}
        self.history_stack: List[dict] = []  # Deterministic snapshots for exact Step Backward!
        self.max_history_depth: int = 500
        self.sync_charts: List[Dict[str, str]] = []  # e.g. [{"symbol": "XAU/USD", "timeframe": "15m"}, ...]
        self.sync_mode: str = "SINGLE"  # "SINGLE" or "ALL_CHARTS"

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
        mode: str = "DATE_TIME",  # SELECT_BAR, DATE_TIME, FIRST_DAY, RANDOM_BAR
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
        min_ts, max_ts = int(times[0]), int(times[-1])

        # Resolve selectable historical window (1D .. 3Y or custom)
        eff_end = min(max_ts, int(range_end_ts)) if range_end_ts is not None else max_ts
        if range_start_ts is not None:
            eff_start = max(min_ts, int(range_start_ts))
        elif range_window and range_window in HISTORY_WINDOW_SECONDS:
            eff_start = max(min_ts, eff_end - HISTORY_WINDOW_SECONDS[range_window])
        else:
            eff_start = min_ts

        if eff_start >= eff_end:
            eff_start = min_ts
            eff_end = max_ts

        # Resolve exact starting bar timestamp
        mode_u = mode.strip().upper()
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
                lo_idx = max(0, min(warmup_bars, len(times) - 2))
                hi_idx = len(times) - 1
            rng = random.Random(random_seed)
            chosen_idx = rng.randint(lo_idx, hi_idx)
            chosen_ts = int(times[chosen_idx])
        else:
            if start_ts is not None:
                target = int(start_ts)
                idx = int(np.searchsorted(times, target, side="right")) - 1
                idx = max(0, min(idx, len(times) - 1))
                chosen_ts = int(times[idx])
            else:
                # Default initial view: start ~120 chart candles BEFORE the latest bar so the user sees
                # 120 recent intraday/historical candles immediately and can replay forward or select any bar
                # across the entire 3-year dataset!
                start_i = int(np.searchsorted(times, eff_start, side="left"))
                end_i = max(start_i, int(np.searchsorted(times, eff_end, side="right")) - 1)
                span_bars = end_i - start_i
                tf_sec = SUPPORTED_TIMEFRAMES[timeframe]
                tail_slice = times[max(0, end_i - 500) : end_i + 1]
                tail_res = int(np.median(np.diff(tail_slice))) if len(tail_slice) > 1 else 60
                tail_res = max(1, tail_res)
                bars_back_for_replay = max(warmup_bars, int((60 * tf_sec) // tail_res))
                if span_bars <= 5:
                    chosen_idx = end_i
                elif bars_back_for_replay < span_bars:
                    chosen_idx = max(start_i + warmup_bars, end_i - bars_back_for_replay)
                else:
                    chosen_idx = start_i + max(1, int(span_bars * 0.75))
                chosen_ts = int(times[min(chosen_idx, len(times) - 1)])

        if reset_account:
            self.trading = PaperTradingEngine(
                initial_capital=self.trading.account.initial_capital,
                account_name=self.trading.account.name,
                slippage_bps=self.trading.slippage_bps,
            )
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
        # Initialize mark price from exact revealed bar
        vis = self.data_store.get_bars_up_to(spec.symbol, chosen_ts)
        if not vis.empty:
            self.mark_prices[spec.symbol] = D(vis["close"].iloc[-1])

        return self.get_state_payload()

    def play(self) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        if self.clock.status == ReplayStatus.COMPLETED:
            return self.get_state_payload()
        self.clock.status = ReplayStatus.PLAYING
        return self.get_state_payload()

    def pause(self) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        # Pausing NEVER closes positions, cancels orders, mutates balance, or changes timestamp
        if self.clock.status == ReplayStatus.PLAYING:
            self.clock.status = ReplayStatus.PAUSED
        return self.get_state_payload()

    def switch_timeframe(self, new_timeframe: str) -> dict:
        """
        CRITICAL REQUIREMENT: Switches chart timeframe WITHOUT resetting replay_ts,
        positions, pending orders, balance, drawings, or trade history.
        """
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        self.clock.set_timeframe(new_timeframe)
        return self.get_state_payload()

    def set_update_interval(self, interval: str) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        self.clock.set_update_interval(interval)
        return self.get_state_payload()

    def set_speed(self, speed: float) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        self.clock.set_speed(speed)
        return self.get_state_payload()

    def step_forward(self) -> dict:
        """
        Deterministic 13-step replay pipeline:
        1. Save pre-step snapshot (enables exact Step Backward).
        2. Read next eligible historical bars between (prev_ts, next_ts].
        3. Advance authoritative replay clock.
        4. For each newly revealed underlying 1m bar in chronological order:
           evaluate pending orders -> trailing stops -> liquidation -> SL/TP -> equity/margin.
        5. Reconstruct developing candles & indicators strictly <= current_ts.
        """
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        if self.clock.status == ReplayStatus.COMPLETED:
            return self.get_state_payload()

        df = self.data_store.load_bars(self.clock.symbol)
        times = df["time"].to_numpy(dtype=np.int64)
        cur_idx = int(np.searchsorted(times, self.clock.current_ts, side="right")) - 1

        if cur_idx >= len(times) - 1 or self.clock.current_ts >= self.clock.end_ts:
            self.clock.status = ReplayStatus.COMPLETED
            return self.get_state_payload()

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

        # Process every newly revealed base bar strictly in chronological order so playback speed
        # and chart timeframe NEVER alter trade outcomes!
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

        # Update synchronized charts' mark prices (strictly <= new_ts, respecting each market calendar!)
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

        payload = self.get_state_payload()
        payload["newly_closed_trades"] = triggered_trades
        return payload

    def step_backward(self) -> dict:
        """
        True state-reconstructing Step Backward:
        Restores exact prior snapshot (candles, indicators, open positions, pending orders,
        account balance, realized/unrealized P&L, trade history, ledger, liquidation state).
        """
        if self.clock is None:
            raise ValueError("Replay not initialized.")
        if not self.history_stack:
            return self.get_state_payload()

        snap = self.history_stack.pop()
        self._restore_snapshot(snap)
        return self.get_state_payload()

    def restart(self) -> dict:
        if self.clock is None:
            raise ValueError("Replay not initialized.")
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

    def get_multi_chart_state(self) -> List[dict]:
        if self.clock is None:
            return []
        panels = self.sync_charts or [{"id": "pane-1", "symbol": self.clock.symbol, "timeframe": self.clock.chart_timeframe, "chart_type": "CANDLES"}]
        out = []
        for idx, p in enumerate(panels):
            sym = p["symbol"]
            tf = p["timeframe"]
            vis = self.data_store.get_bars_up_to(sym, self.clock.current_ts)
            candles, warn = aggregate_candles_strict(vis, tf, self.clock.current_ts, max_bars=800)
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

    def get_state_payload(self, max_bars: int = 1200) -> dict:
        if self.clock is None:
            return {"status": ReplayStatus.IDLE.value, "candles": []}

        vis = self.data_store.get_bars_up_to(self.clock.symbol, self.clock.current_ts)
        candles, tf_warning = aggregate_candles_strict(vis, self.clock.chart_timeframe, self.clock.current_ts, max_bars=max_bars)
        current_price = candles[-1]["close"] if candles else None
        if current_price is not None:
            self.mark_prices[self.clock.symbol] = D(current_price)

        indicators_out = []
        for cfg in self.active_indicators:
            indicators_out.append(compute_indicator(candles, cfg["name"], cfg.get("params", {}), visible=bool(cfg.get("visible", True))))

        return {
            "mode": "HISTORICAL_REPLAY",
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

    def restore_session_blob(self, blob: dict) -> dict:
        self._restore_snapshot(blob)
        self.active_indicators = list(blob.get("active_indicators", []))
        self.sync_charts = list(blob.get("sync_charts", []))
        self.sync_mode = blob.get("sync_mode", "SINGLE")
        self.history_stack.clear()
        return self.get_state_payload()
