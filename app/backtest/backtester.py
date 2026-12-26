"""Bar-by-bar backtest runner.

Drives the existing PaperTradingEngine (orders, fees, slippage, margin, liquidation, stops and
targets) with signals from causal conditions. Timing rules:

  * A signal is decided when bar i has closed, using only bars 0..i.
  * Orders execute at bar i+1's open (market order, plus the engine's spread and slippage).
  * Stop-loss and take-profit are checked on each bar with realistic fills (see the engine).
  * Positions still open at the end are closed at the final bar's close (END_OF_BACKTEST).
"""

import uuid
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

from ..market_data.instruments import get_instrument
from ..replay.candle_aggregation import SUPPORTED_TIMEFRAMES
from ..analytics.performance import compute_performance_analytics
from ..trading.trading_engine import PaperTradingEngine
from .conditions import ConditionGroup, evaluate_group, max_lookback_bars, validate_group

D = lambda x: Decimal(str(x))

SIZING_MODES = {
    "PERCENT_EQUITY": "MARGIN",   # margin = equity * value / 100, evaluated at the order
    "FIXED_MARGIN": "MARGIN",     # margin in USD
    "FIXED_NOTIONAL": "NOTIONAL", # position notional in USD
}
DIRECTIONS = ("LONG", "SHORT", "BOTH")
EXIT_KINDS = ("none", "percent", "points")
MAX_LEVERAGE = 100.0
MAX_CURVE_POINTS = 1500
MAX_REJECTIONS = 50


@dataclass
class ExitRule:
    kind: str = "none"
    value: float = 0.0


@dataclass
class BacktestConfig:
    symbol: str
    timeframe: str
    start_ts: int
    end_ts: int
    initial_capital: float = 100_000.0
    sizing_mode: str = "PERCENT_EQUITY"
    sizing_value: float = 10.0
    leverage: float = 1.0
    commission_pct: float = 0.02      # per side, percent of notional (0.02% = 0.0002)
    slippage_bps: float = 1.0
    direction: str = "LONG"
    long_entry: ConditionGroup = field(default_factory=ConditionGroup)
    short_entry: ConditionGroup = field(default_factory=ConditionGroup)
    exit: ConditionGroup = field(default_factory=ConditionGroup)
    stop_loss: ExitRule = field(default_factory=ExitRule)
    take_profit: ExitRule = field(default_factory=ExitRule)


def validate_config(cfg: BacktestConfig) -> BacktestConfig:
    """Checks every setting. Raises ValueError with a message the user can act on."""
    tf = str(cfg.timeframe).strip()
    if tf not in SUPPORTED_TIMEFRAMES:
        raise ValueError(f"Unsupported timeframe '{tf}'. Supported: {', '.join(SUPPORTED_TIMEFRAMES)}")
    get_instrument(cfg.symbol)  # raises ValueError for unknown instruments
    if cfg.start_ts >= cfg.end_ts:
        raise ValueError("Start date must be before end date")
    if not cfg.initial_capital > 0:
        raise ValueError("Starting capital must be positive")
    mode = cfg.sizing_mode.strip().upper()
    if mode not in SIZING_MODES:
        raise ValueError(f"Sizing mode must be one of {', '.join(SIZING_MODES)}")
    if not cfg.sizing_value > 0:
        raise ValueError("Position size must be positive")
    if mode == "PERCENT_EQUITY" and cfg.sizing_value > 100:
        raise ValueError("Position size cannot exceed 100% of equity")
    if not (1 <= cfg.leverage <= MAX_LEVERAGE):
        raise ValueError(f"Leverage must be between 1x and {MAX_LEVERAGE:g}x")
    if not (0 <= cfg.commission_pct <= 1):
        raise ValueError("Commission must be between 0% and 1% per side")
    if not (0 <= cfg.slippage_bps <= 100):
        raise ValueError("Slippage must be between 0 and 100 bps")
    direction = cfg.direction.strip().upper()
    if direction not in DIRECTIONS:
        raise ValueError("Direction must be LONG, SHORT or BOTH")
    long_g, short_g, exit_g = validate_group(cfg.long_entry), validate_group(cfg.short_entry), validate_group(cfg.exit)
    if direction in ("LONG", "BOTH") and not long_g.conditions:
        raise ValueError("Add at least one long entry condition")
    if direction in ("SHORT", "BOTH") and not short_g.conditions:
        raise ValueError("Add at least one short entry condition")
    for label, rule in (("Stop-loss", cfg.stop_loss), ("Take-profit", cfg.take_profit)):
        if rule.kind not in EXIT_KINDS:
            raise ValueError(f"{label} type must be none, percent or points")
        if rule.kind == "percent" and not (0 < rule.value < 100):
            raise ValueError(f"{label} percent must be between 0 and 100")
        if rule.kind == "points" and not rule.value > 0:
            raise ValueError(f"{label} distance must be positive")
    return BacktestConfig(
        symbol=get_instrument(cfg.symbol).symbol, timeframe=tf, start_ts=int(cfg.start_ts), end_ts=int(cfg.end_ts),
        initial_capital=float(cfg.initial_capital), sizing_mode=mode, sizing_value=float(cfg.sizing_value),
        leverage=float(cfg.leverage), commission_pct=float(cfg.commission_pct), slippage_bps=float(cfg.slippage_bps),
        direction=direction, long_entry=long_g, short_entry=short_g, exit=exit_g,
        stop_loss=cfg.stop_loss, take_profit=cfg.take_profit,
    )


def _level(open_px: Decimal, direction: str, rule: ExitRule, tick: Decimal, is_stop: bool) -> Optional[Decimal]:
    if rule.kind == "none":
        return None
    delta = open_px * D(rule.value) / D(100) if rule.kind == "percent" else D(rule.value)
    # Stop sits against the position; take-profit sits in its favour.
    below = (direction == "LONG") == is_stop
    px = open_px - delta if below else open_px + delta
    return px.quantize(tick, rounding=ROUND_HALF_UP)


def _downsample(points: List[Dict[str, Any]], max_points: int = MAX_CURVE_POINTS) -> List[Dict[str, Any]]:
    if len(points) <= max_points:
        return points
    idx = np.unique(np.linspace(0, len(points) - 1, max_points).round().astype(int))
    return [points[i] for i in idx]


def run_backtest(cfg: BacktestConfig, candles: List[Dict[str, Any]], warnings: Optional[List[str]] = None) -> Dict[str, Any]:
    """Runs one backtest over `candles`. `candles` may include warmup bars before cfg.start_ts;
    no order is placed before that time. Candles must be closed bars (no developing candle)."""
    warnings = list(warnings or [])
    n = len(candles)
    if n < 2:
        raise ValueError("Not enough historical bars in the selected range")
    spec = get_instrument(cfg.symbol)
    tf = cfg.timeframe
    tick = D(spec.min_price_increment)
    closes = np.array([float(c["close"]) for c in candles], dtype=np.float64)
    times = [int(c["time"]) for c in candles]

    direction = cfg.direction
    long_sig = evaluate_group(candles, cfg.long_entry, closes) if direction in ("LONG", "BOTH") else np.zeros(n, dtype=bool)
    short_sig = evaluate_group(candles, cfg.short_entry, closes) if direction in ("SHORT", "BOTH") else np.zeros(n, dtype=bool)
    exit_sig = evaluate_group(candles, cfg.exit, closes) if cfg.exit.conditions else np.zeros(n, dtype=bool)

    first_idx = next((i for i, t in enumerate(times) if t >= cfg.start_ts), None)
    if first_idx is None or first_idx >= n - 1:
        raise ValueError("No tradable bars inside the selected date range")
    warmup = first_idx
    if warmup < max_lookback_bars(cfg.long_entry.conditions + cfg.short_entry.conditions + cfg.exit.conditions):
        warnings.append(f"Only {warmup} bars of history before the start date; early signals may be unreliable.")

    engine = PaperTradingEngine(
        initial_capital=D(cfg.initial_capital),
        account_name="Backtest",
        slippage_bps=D(cfg.slippage_bps),
        commission_rate=D(cfg.commission_pct) / D(100),
        realistic_exits=True,
    )
    session_id = f"BT-{uuid.uuid4().hex[:8].upper()}"
    mark_prices: Dict[str, Decimal] = {}
    rejections: List[Dict[str, Any]] = []
    curve: List[Tuple[int, float, float]] = []
    pending_close = False
    pending_open: Optional[str] = None

    def reject(ts: int, reason: str) -> None:
        if len(rejections) < MAX_REJECTIONS:
            rejections.append({"time": ts, "reason": reason})

    for i in range(first_idx, n):
        bar = candles[i]
        ts = times[i]
        open_px = D(bar["open"])

        # 1. Orders decided on the previous bar execute at this bar's open.
        if pending_close or pending_open:
            for pos in list(engine.positions):
                if pending_close or (pending_open and pos.direction != pending_open):
                    engine.close_position(
                        pos.position_id, open_px, ts, "SIGNAL_EXIT",
                        session_id=session_id, update_interval=tf, apply_exit_costs=True,
                    )
            if pending_open and not engine.positions:
                mark_prices[cfg.symbol] = open_px
                sizing_mode = SIZING_MODES[cfg.sizing_mode]
                if cfg.sizing_mode == "PERCENT_EQUITY":
                    equity = engine.equity(mark_prices)
                    size_value = (equity * D(cfg.sizing_value) / D(100)).quantize(D("0.01"), rounding=ROUND_HALF_UP)
                else:
                    size_value = D(cfg.sizing_value)
                sl = _level(open_px, pending_open, cfg.stop_loss, tick, is_stop=True)
                tp = _level(open_px, pending_open, cfg.take_profit, tick, is_stop=False)
                try:
                    engine.place_order(
                        symbol=cfg.symbol, direction=pending_open, order_type="MARKET",
                        sizing_mode=sizing_mode, size_value=size_value, leverage=D(cfg.leverage),
                        mark_price=open_px, replay_ts=ts, timeframe=tf, margin_mode="ISOLATED",
                        stop_loss=sl, take_profit=tp, mark_prices=mark_prices,
                    )
                except ValueError as exc:
                    reject(ts, str(exc))
            pending_close = False
            pending_open = None

        # 2. Intrabar stops, targets and liquidation on this bar.
        engine.evaluate_bar(cfg.symbol, bar, mark_prices, session_id=session_id, update_interval=tf)

        # 3. Mark-to-market equity at the bar close.
        curve.append((ts, float(engine.equity(mark_prices)), float(engine.account.current_balance)))

        # 4. Decide on this closed bar; the order (if any) runs at bar i+1's open.
        if i >= n - 1:
            continue
        held = {p.direction for p in engine.positions}
        if cfg.exit.conditions and exit_sig[i] and held:
            pending_close = True
        want = None
        if long_sig[i] and not short_sig[i]:
            want = "LONG"
        elif short_sig[i] and not long_sig[i]:
            want = "SHORT"
        elif long_sig[i] and short_sig[i]:
            reject(ts, "Long and short entry conditions fired on the same bar; no order placed")
        if want and want not in held:
            if held:
                pending_close = True  # reverse: close the opposite side first
            pending_open = want

    # Close anything still open at the final close.
    last = candles[-1]
    if engine.positions:
        last_px = D(last["close"])
        for pos in list(engine.positions):
            engine.close_position(
                pos.position_id, last_px, times[-1], "END_OF_BACKTEST",
                session_id=session_id, update_interval=tf, apply_exit_costs=True,
            )
        mark_prices[cfg.symbol] = last_px
        curve[-1] = (times[-1], float(engine.equity(mark_prices)), float(engine.account.current_balance))

    trades = engine.trades
    initial = float(cfg.initial_capital)
    final_balance = float(engine.account.current_balance)
    an = compute_performance_analytics(
        initial_capital=initial, current_balance=final_balance, unrealized_pnl=0.0, used_margin=0.0, trades=trades,
    )

    # Mark-to-market drawdown over the whole curve (not just closed trades).
    eq = np.array([p[1] for p in curve], dtype=np.float64)
    peak = np.maximum.accumulate(eq)
    dd_usd = peak - eq
    dd_pct = np.where(peak > 0, dd_usd / peak * 100.0, 0.0)
    max_i = int(np.argmax(dd_usd)) if len(dd_usd) else 0

    first_close = float(candles[first_idx]["close"])
    buy_hold = (float(last["close"]) / first_close - 1.0) * 100.0 if first_close > 0 else 0.0

    trade_rows = []
    for t in trades:
        row = t.to_dict()
        row["fees"] = round(row["opening_fees"] + row["closing_fees"], 2)
        row["quantity"] = row["position_size"]
        row["pnl"] = row["net_pnl"]
        trade_rows.append(row)

    curve_pts = [{"time": t, "equity": round(e, 2), "balance": round(b, 2)} for t, e, b in curve]
    dd_pts = [{"time": t, "drawdown_pct": round(float(d), 3)} for (t, _, _), d in zip(curve, dd_pct)]

    metrics = {
        "net_profit": round(final_balance - initial, 2),
        "total_return_pct": round((final_balance - initial) / initial * 100.0, 2) if initial > 0 else 0.0,
        "final_equity": round(float(eq[-1]) if len(eq) else final_balance, 2),
        "win_rate_pct": an["quality"]["win_rate_pct"],
        "profit_factor": an["quality"]["profit_factor"],
        "max_drawdown_usd": round(float(dd_usd[max_i]), 2) if len(dd_usd) else 0.0,
        "max_drawdown_pct": round(float(dd_pct[max_i]), 2) if len(dd_pct) else 0.0,
        "max_drawdown_time": times[first_idx + max_i] if len(dd_usd) else None,
        "average_winning_trade": an["profitability"]["average_winning_trade"],
        "average_losing_trade": an["profitability"]["average_losing_trade"],
        "risk_reward_ratio": an["quality"]["average_risk_reward"],
        "expectancy_usd": an["quality"]["expectancy_usd"],
        "total_trades": an["quality"]["total_trades"],
        "winning_trades": an["quality"]["winning_trades"],
        "losing_trades": an["quality"]["losing_trades"],
        "average_trade_duration_sec": an["quality"]["average_trade_duration_sec"],
        "total_fees": an["account"]["total_trading_fees"],
        "gross_profit": an["profitability"]["total_gross_profit"],
        "gross_loss": an["profitability"]["total_gross_loss"],
        "largest_winning_trade": an["profitability"]["largest_winning_trade"],
        "largest_losing_trade": an["profitability"]["largest_losing_trade"],
        "max_consecutive_losses": an["risk"]["max_consecutive_losses"],
        "liquidations": an["risk"]["liquidation_count"],
        "rejected_orders": len(rejections),
        "buy_and_hold_return_pct": round(buy_hold, 2),
    }

    return {
        "symbol": cfg.symbol,
        "timeframe": tf,
        "start_ts": cfg.start_ts,
        "end_ts": cfg.end_ts,
        "bars": {"total": n, "warmup": warmup, "tradable": n - first_idx, "first_ts": times[first_idx], "last_ts": times[-1]},
        "metrics": metrics,
        "equity_curve": _downsample(curve_pts),
        "drawdown_curve": _downsample(dd_pts),
        "trades": trade_rows,
        "rejected_orders": rejections,
        "warnings": warnings,
        "config": {
            "initial_capital": cfg.initial_capital,
            "sizing_mode": cfg.sizing_mode,
            "sizing_value": cfg.sizing_value,
            "leverage": cfg.leverage,
            "commission_pct": cfg.commission_pct,
            "slippage_bps": cfg.slippage_bps,
            "direction": cfg.direction,
            "stop_loss": {"kind": cfg.stop_loss.kind, "value": cfg.stop_loss.value},
            "take_profit": {"kind": cfg.take_profit.kind, "value": cfg.take_profit.value},
            "long_entry": {"logic": cfg.long_entry.logic, "conditions": cfg.long_entry.conditions},
            "short_entry": {"logic": cfg.short_entry.logic, "conditions": cfg.short_entry.conditions},
            "exit": {"logic": cfg.exit.logic, "conditions": cfg.exit.conditions},
        },
        "session_id": session_id,
    }
