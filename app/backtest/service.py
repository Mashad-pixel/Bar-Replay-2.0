"""Loads closed historical candles, runs backtests and keeps each user's recent results."""

import uuid
from collections import OrderedDict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from ..replay.candle_aggregation import SUPPORTED_TIMEFRAMES, aggregate_candles_strict
from .backtester import BacktestConfig, run_backtest, validate_config
from .conditions import max_lookback_bars

MAX_SAVED_PER_USER = 20
_results: Dict[str, "OrderedDict[str, Dict[str, Any]]"] = {}


def _fmt(ts: int) -> str:
    return datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d")


def load_closed_candles(store, symbol: str, timeframe: str, start_ts: int, end_ts: int, warmup_bars: int) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Closed candles from stored bars only: from `warmup_bars` before the start to the end.

    Uses the replay aggregation so candles match the chart. The still-forming last candle is
    dropped, so no bar is ever used before it has closed.
    """
    tf_sec = SUPPORTED_TIMEFRAMES[timeframe]
    tf_min, tf_max = store.get_timeframe_bounds(symbol, timeframe)
    if tf_min == 0 and tf_max == 0:
        raise ValueError(f"No historical data is loaded for {symbol}. Import data first.")
    if start_ts < tf_min or end_ts > tf_max:
        raise ValueError(
            f"{symbol} {timeframe} history covers {_fmt(tf_min)} to {_fmt(tf_max)}. Choose a date range inside it."
        )
    warm_start = max(tf_min, start_ts - warmup_bars * tf_sec * 3)  # x3: weekends and market closures
    raw = store.get_bars_for_timeframe(symbol, timeframe, end_ts)
    raw = raw[raw["time"] >= warm_start]
    if raw.empty:
        raise ValueError(f"No {symbol} {timeframe} bars in the selected range")
    candles, warn = aggregate_candles_strict(raw, timeframe, end_ts, max_bars=len(raw) + 10)
    if warn:
        raise ValueError(f"{timeframe} is not available for {symbol} at its stored resolution. {warn}")
    closed = [c for c in candles if not c.get("is_developing")]
    if len(closed) < 2:
        raise ValueError("Not enough closed bars in the selected range")
    return closed, []


def run_for_user(store, uid: str, cfg: BacktestConfig, name: Optional[str] = None) -> Dict[str, Any]:
    cfg = validate_config(cfg)
    warm = max_lookback_bars(cfg.long_entry.conditions + cfg.short_entry.conditions + cfg.exit.conditions)
    candles, warnings = load_closed_candles(store, cfg.symbol, cfg.timeframe, cfg.start_ts, cfg.end_ts, warm)
    result = run_backtest(cfg, candles, warnings)
    rid = uuid.uuid4().hex[:8]
    result["id"] = rid
    result["name"] = name or f"{cfg.symbol} {cfg.timeframe} {_fmt(cfg.start_ts)} to {_fmt(cfg.end_ts)}"
    result["created_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    bucket = _results.setdefault(uid, OrderedDict())
    bucket[rid] = result
    while len(bucket) > MAX_SAVED_PER_USER:
        bucket.popitem(last=False)
    return result


def list_results(uid: str) -> List[Dict[str, Any]]:
    bucket = _results.get(uid, OrderedDict())
    return [
        {
            "id": r["id"], "name": r["name"], "created_at": r["created_at"], "symbol": r["symbol"],
            "timeframe": r["timeframe"], "start_ts": r["start_ts"], "end_ts": r["end_ts"],
            "net_profit": r["metrics"]["net_profit"], "total_return_pct": r["metrics"]["total_return_pct"],
            "total_trades": r["metrics"]["total_trades"], "max_drawdown_pct": r["metrics"]["max_drawdown_pct"],
        }
        for r in reversed(list(bucket.values()))
    ]


def get_result(uid: str, rid: str) -> Optional[Dict[str, Any]]:
    return _results.get(uid, {}).get(rid)


def delete_result(uid: str, rid: str) -> bool:
    bucket = _results.get(uid, {})
    return bucket.pop(rid, None) is not None
