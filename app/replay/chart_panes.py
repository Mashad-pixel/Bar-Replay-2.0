"""Stateless multi-pane chart data for the multi-chart workspace.

Each pane has its own instrument, timeframe, indicators and replay position, but every pane follows the
same no-lookahead rule as the main chart: while a replay session is active, nothing after the replay clock
is returned to any pane. A pane that is not replay-synchronized keeps its own cursor, and that cursor is
capped at the clock. Panes read through the engine's visible-bar path, so live mode and history limits
behave exactly as they do for the single chart.
"""
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import numpy as np

from ..indicators.indicator_engine import compute_indicator
from ..market_data.instruments import get_instrument
from .candle_aggregation import SUPPORTED_TIMEFRAMES, aggregate_candles_strict, bucket_start_ts

FAR_FUTURE_TS = 4102444800  # 2100-01-01 UTC: sentinel meaning "latest available bar"
DEFAULT_LIMIT = 5000
WARMUP_BARS = 500  # indicator warm-up in front of the first delta candle


def effective_cutoff(engine, replay_sync: bool, cursor_ts: Optional[int]) -> int:
    """Upper time bound for one pane.

    - Live mode: the latest bar, always.
    - Replay session: the clock is the frontier. Replay-synchronized panes follow it; other panes keep their
      own cursor, capped at the frontier.
    - No replay session: there is no frontier, so a pane's own cursor (when set) is the only bound.
    """
    if engine.is_live:
        return FAR_FUTURE_TS
    clock = engine.clock
    if clock is None:
        return FAR_FUTURE_TS if (replay_sync or cursor_ts is None) else int(cursor_ts)
    frontier = int(clock.current_ts)
    if replay_sync or cursor_ts is None:
        return frontier
    return min(int(cursor_ts), frontier)


def _normalize_params(params: Dict[str, Any]) -> Dict[str, Any]:
    """The API carries numbers as floats; indicator windows must be integers."""
    out: Dict[str, Any] = {}
    for key, value in (params or {}).items():
        num = float(value)
        out[key] = int(num) if num.is_integer() else num
    return out


def _fmt(ts: Optional[int]) -> Optional[str]:
    if ts is None:
        return None
    return datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d %H:%M")


def _pane_shell(pane_id: str, symbol: str, timeframe: str, status: str, message: Optional[str], replay_ts: Optional[int]) -> Dict[str, Any]:
    return {
        "id": pane_id,
        "symbol": symbol,
        "timeframe": timeframe,
        "status": status,
        "message": message,
        "replay_ts": replay_ts,
        "is_delta": False,
        "prepend": False,
        "candles": [],
        "indicators": [],
        "has_older": False,
        "current_price": None,
        "first_ts": None,
        "last_ts": None,
        "available_from_ts": None,
        "available_to_ts": None,
    }


def build_pane(
    engine,
    *,
    pane_id: str,
    symbol: str,
    timeframe: str,
    indicators: List[Dict[str, Any]],
    replay_sync: bool = True,
    cursor_ts: Optional[int] = None,
    since_ts: Optional[int] = None,
    before_ts: Optional[int] = None,
    limit: int = DEFAULT_LIMIT,
) -> Dict[str, Any]:
    """Candles and indicators for one pane at its effective cursor.

    since_ts: client already holds candles up to this time; returns only the changed tail (delta).
    before_ts: returns the chunk of candles strictly older than this time (for panning into history).
    """
    if timeframe not in SUPPORTED_TIMEFRAMES:
        raise ValueError(f"Unsupported timeframe '{timeframe}'")
    spec = get_instrument(symbol)
    sym = spec.symbol
    tf_sec = SUPPORTED_TIMEFRAMES[timeframe]
    cutoff = effective_cutoff(engine, replay_sync, cursor_ts)
    end = cutoff if before_ts is None else min(cutoff, int(before_ts) - 1)
    frontier = int(engine.clock.current_ts) if (engine.clock is not None and not engine.is_live) else None
    indicators = [{**cfg, "params": _normalize_params(cfg.get("params") or {})} for cfg in indicators]

    if engine.is_live:
        try:
            base_df = engine.data_store.load_bars(sym)
            stored_last = int(base_df["time"].iloc[-1]) if not base_df.empty else 0
            if hasattr(engine.live_feed, "seed_symbol"):
                engine.live_feed.seed_symbol(sym, base_df)
            engine.live_feed.refresh_live(sym, stored_last_ts=stored_last, force_backfill=False)
        except Exception:
            pass

    vis = engine._get_visible_bars(sym, timeframe, end)
    if vis.empty:
        lo, hi = engine.data_store.get_timeframe_bounds(sym, timeframe)
        shell = _pane_shell(pane_id, sym, timeframe, "no_data", None, None)
        shell["message"] = (
            f"No {sym} bars at this replay position for {timeframe}. "
            f"Available history: {_fmt(lo) or '-'} to {_fmt(hi) or '-'} UTC."
        )
        shell["available_from_ts"] = int(lo) if lo else None
        shell["available_to_ts"] = int(hi) if hi else None
        return shell

    last_t = int(vis["time"].iloc[-1])
    replay_ts = min(end, last_t)
    shell = _pane_shell(pane_id, sym, timeframe, "ok", None, replay_ts)
    shell["cursor_ts"] = None if cutoff >= FAR_FUTURE_TS else int(cutoff)
    shell["frontier_ts"] = frontier

    if since_ts is not None and before_ts is None and int(since_ts) <= replay_ts:
        # Delta: rebuild only the tail from the bucket that was developing last time, plus indicator warm-up.
        cut = bucket_start_ts(int(since_ts), timeframe)
        v_times = vis["time"].to_numpy(dtype=np.int64)
        start = int(np.searchsorted(v_times, cut - WARMUP_BARS * tf_sec, side="left"))
        tail, warn = aggregate_candles_strict(vis.iloc[start:], timeframe, replay_ts)
        cut_candles = [c for c in tail if c["time"] >= cut]
        ind_delta = []
        for cfg in indicators:
            res = compute_indicator(tail, cfg["name"], cfg["params"], visible=bool(cfg.get("visible", True)))
            res["series"] = {k: [pt for pt in pts if pt["time"] >= cut] for k, pts in res["series"].items()}
            ind_delta.append(res)
        shell.update(
            is_delta=True,
            message=warn,
            candles_delta=cut_candles,
            indicators_delta=ind_delta,
            current_price=cut_candles[-1]["close"] if cut_candles else None,
            first_ts=cut_candles[0]["time"] if cut_candles else None,
            last_ts=cut_candles[-1]["time"] if cut_candles else None,
        )
        return shell

    candles, warn = aggregate_candles_strict(vis, timeframe, replay_ts, max_bars=limit)
    if before_ts is not None:
        candles = [c for c in candles if c["time"] < int(before_ts)]
    inds = [
        compute_indicator(candles, cfg["name"], cfg["params"], visible=bool(cfg.get("visible", True)))
        for cfg in indicators
    ]
    has_older = bool(candles) and candles[0]["time"] > bucket_start_ts(int(vis["time"].iloc[0]), timeframe)
    shell.update(
        message=warn,
        prepend=before_ts is not None,
        candles=candles,
        indicators=inds,
        has_older=has_older,
        current_price=candles[-1]["close"] if candles else None,
        first_ts=candles[0]["time"] if candles else None,
        last_ts=candles[-1]["time"] if candles else None,
    )
    return shell


def build_panes(engine, panes: List[Dict[str, Any]], limit: int = DEFAULT_LIMIT) -> Dict[str, Any]:
    """Builds every pane in one call. One bad pane is reported on its own and does not blank the others."""
    results = []
    for pane in panes:
        args = {**pane, "pane_id": pane.get("pane_id", pane.get("id"))}
        args.pop("id", None)
        try:
            results.append(build_pane(engine, limit=limit, **args))
        except Exception as exc:  # noqa: BLE001 - reported per pane, never fails the batch
            shell = _pane_shell(str(args.get("pane_id")), str(pane.get("symbol")), str(pane.get("timeframe")), "error", str(exc), None)
            results.append(shell)
    if engine.clock is None:
        mode = "NO_REPLAY"
    elif engine.is_live:
        mode = "LIVE_MARKET"
    else:
        mode = "HISTORICAL_REPLAY"
    frontier = int(engine.clock.current_ts) if (engine.clock is not None and not engine.is_live) else None
    return {"mode": mode, "frontier_ts": frontier, "panes": results}
