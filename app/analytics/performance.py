from collections import defaultdict
from datetime import datetime, timezone
from typing import TYPE_CHECKING, Dict, List

if TYPE_CHECKING:  # type-only import; avoids a circular import with app.trading
    from ..trading.trade_journal import TradeRecord


def compute_performance_analytics(
    initial_capital: float,
    current_balance: float,
    unrealized_pnl: float,
    used_margin: float,
    trades: List["TradeRecord"],
) -> dict:
    """Computes all Section 19 profitability, quality, risk, and breakdown metrics."""
    wins = [t for t in trades if t.net_pnl > 0]
    losses = [t for t in trades if t.net_pnl <= 0]
    longs = [t for t in trades if t.direction == "LONG"]
    shorts = [t for t in trades if t.direction == "SHORT"]
    total = len(trades)

    gross_profit = round(sum(t.gross_pnl for t in trades if t.gross_pnl > 0), 2)
    gross_loss = round(sum(t.gross_pnl for t in trades if t.gross_pnl < 0), 2)
    net_profit = round(sum(t.net_pnl for t in wins), 2)
    net_loss = round(sum(t.net_pnl for t in losses), 2)
    realized_net = round(current_balance - initial_capital, 2)
    equity = round(current_balance + unrealized_pnl, 2)
    total_net = round(equity - initial_capital, 2)
    return_pct = round((total_net / initial_capital) * 100.0, 2) if initial_capital > 0 else 0.0

    win_rate = round((len(wins) / total) * 100.0, 2) if total > 0 else 0.0
    loss_rate = round((len(losses) / total) * 100.0, 2) if total > 0 else 0.0
    long_win_rate = round((sum(1 for t in longs if t.net_pnl > 0) / len(longs)) * 100.0, 2) if longs else 0.0
    short_win_rate = round((sum(1 for t in shorts if t.net_pnl > 0) / len(shorts)) * 100.0, 2) if shorts else 0.0

    avg_win = round(net_profit / len(wins), 2) if wins else 0.0
    avg_loss = round(net_loss / len(losses), 2) if losses else 0.0
    profit_factor = round(net_profit / abs(net_loss), 3) if net_loss < 0 else (999.99 if net_profit > 0 else 0.0)
    expectancy = round(((win_rate / 100.0) * avg_win) + ((loss_rate / 100.0) * avg_loss), 2) if total > 0 else 0.0
    avg_rr = round(avg_win / abs(avg_loss), 3) if avg_loss < 0 else 0.0

    largest_win = round(max((t.net_pnl for t in trades), default=0.0), 2)
    largest_loss = round(min((t.net_pnl for t in trades), default=0.0), 2)
    avg_duration = round(sum(t.trade_duration for t in trades) / total, 1) if total > 0 else 0.0
    total_fees = round(sum(t.opening_fees + t.closing_fees for t in trades), 2)
    liquidation_count = sum(1 for t in trades if "LIQUIDATION" in t.closing_reason)
    avg_margin = round(sum(t.margin_used for t in trades) / total, 2) if total > 0 else 0.0
    max_margin = round(max((t.margin_used for t in trades), default=0.0), 2)

    # Consecutive wins / losses + Equity/Balance/Drawdown Curves
    max_consec_wins = 0
    max_consec_losses = 0
    cw = 0
    cl = 0
    running = initial_capital
    peak = initial_capital
    max_dd_usd = 0.0
    max_dd_pct = 0.0
    balance_curve = [{"index": 0, "ts": 0, "balance": running, "drawdown_usd": 0.0, "drawdown_pct": 0.0}]

    daily_pnl: Dict[str, float] = defaultdict(float)
    weekly_pnl: Dict[str, float] = defaultdict(float)
    monthly_pnl: Dict[str, float] = defaultdict(float)
    by_instrument: Dict[str, float] = defaultdict(float)
    by_timeframe: Dict[str, float] = defaultdict(float)
    by_leverage: Dict[str, float] = defaultdict(float)

    for i, t in enumerate(trades, start=1):
        if t.net_pnl > 0:
            cw += 1
            cl = 0
            max_consec_wins = max(max_consec_wins, cw)
        else:
            cl += 1
            cw = 0
            max_consec_losses = max(max_consec_losses, cl)

        running = round(running + t.net_pnl, 2)
        if running > peak:
            peak = running
        dd_usd = round(peak - running, 2)
        dd_pct = round((dd_usd / peak) * 100.0, 2) if peak > 0 else 0.0
        if dd_usd > max_dd_usd:
            max_dd_usd = dd_usd
            max_dd_pct = dd_pct
        balance_curve.append({"index": i, "ts": t.exit_timestamp, "balance": running, "drawdown_usd": dd_usd, "drawdown_pct": dd_pct})

        dt = datetime.fromtimestamp(t.exit_timestamp, tz=timezone.utc)
        daily_pnl[dt.strftime("%Y-%m-%d")] = round(daily_pnl[dt.strftime("%Y-%m-%d")] + t.net_pnl, 2)
        weekly_pnl[dt.strftime("%Y-W%W")] = round(weekly_pnl[dt.strftime("%Y-W%W")] + t.net_pnl, 2)
        monthly_pnl[dt.strftime("%Y-%m")] = round(monthly_pnl[dt.strftime("%Y-%m")] + t.net_pnl, 2)
        by_instrument[t.instrument] = round(by_instrument[t.instrument] + t.net_pnl, 2)
        by_timeframe[t.chart_timeframe] = round(by_timeframe[t.chart_timeframe] + t.net_pnl, 2)
        by_leverage[f"{int(t.leverage)}x"] = round(by_leverage[f"{int(t.leverage)}x"] + t.net_pnl, 2)

    return {
        "account": {
            "initial_capital": initial_capital,
            "current_balance": current_balance,
            "current_equity": equity,
            "realized_pnl": realized_net,
            "unrealized_pnl": unrealized_pnl,
            "net_pnl": total_net,
            "return_percentage": return_pct,
            "used_margin": used_margin,
            "available_margin": round(max(0.0, equity - used_margin), 2),
            "margin_level_pct": round((equity / used_margin) * 100.0, 2) if used_margin > 0 else None,
            "total_trading_fees": total_fees,
        },
        "profitability": {
            "total_gross_profit": gross_profit,
            "total_gross_loss": gross_loss,
            "net_profit": net_profit,
            "net_loss": net_loss,
            "net_pnl": total_net,
            "return_percentage": return_pct,
            "average_winning_trade": avg_win,
            "average_losing_trade": avg_loss,
            "largest_winning_trade": largest_win,
            "largest_losing_trade": largest_loss,
        },
        "quality": {
            "total_trades": total,
            "winning_trades": len(wins),
            "losing_trades": len(losses),
            "win_rate_pct": win_rate,
            "loss_rate_pct": loss_rate,
            "profit_factor": profit_factor,
            "expectancy_usd": expectancy,
            "average_risk_reward": avg_rr,
            "average_trade_duration_sec": avg_duration,
            "long_win_rate_pct": long_win_rate,
            "short_win_rate_pct": short_win_rate,
        },
        "risk": {
            "max_drawdown_usd": max_dd_usd,
            "max_drawdown_pct": max_dd_pct,
            "max_consecutive_wins": max_consec_wins,
            "max_consecutive_losses": max_consec_losses,
            "largest_equity_decline_usd": max_dd_usd,
            "average_margin_usage_usd": avg_margin,
            "max_margin_usage_usd": max_margin,
            "liquidation_count": liquidation_count,
        },
        "visual": {
            "balance_curve": balance_curve,
            "daily_pnl": dict(daily_pnl),
            "weekly_pnl": dict(weekly_pnl),
            "monthly_pnl": dict(monthly_pnl),
            "by_instrument": dict(by_instrument),
            "by_timeframe": dict(by_timeframe),
            "by_leverage": dict(by_leverage),
        },
    }
