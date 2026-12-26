"""Daily and monthly performance from completed paper trades.

Definitions (all times are UTC epoch seconds from the replay/live clock):
- A trade belongs to the UTC calendar day on which it closed (exit timestamp).
- Realized P&L is the trade's net_pnl (after fees). Open positions are never passed in,
  so they cannot appear in any figure here.
- Win = net P&L > 0, loss = net P&L < 0, break-even = exactly 0.
  Win rate = wins / trades (break-even trades count as trades but not wins).
- Start equity of a day is the account's realized balance before that day's first
  closed trade: initial capital plus the net P&L of every earlier closed trade.
- Daily return % = filtered net P&L of the day / account start equity of the day.
  Filters change which trades are counted, but the denominator is always the whole
  account, so a per-instrument or per-strategy return reads as a contribution to the account.
- Daily drawdown = the largest fall from a running peak of the day's cumulative filtered
  P&L, starting from zero at the beginning of the day. Stated as a % of start equity.
- Strategy comes from the strategy name in the journal note linked to the trade. Trades
  without one are grouped under "Unassigned".
"""
import calendar as _calendar
from datetime import date, datetime, timezone
from typing import Any, Dict, Iterable, List, Optional, Tuple

UNASSIGNED = "Unassigned"
TIMEZONE = "UTC"


def utc_day(ts: int) -> str:
    return datetime.fromtimestamp(int(ts), tz=timezone.utc).strftime("%Y-%m-%d")


def parse_day(value: str) -> str:
    """Validates a YYYY-MM-DD string and returns it normalized."""
    return date.fromisoformat(value).isoformat()


def validate_month(year: int, month: int) -> Tuple[int, int]:
    if not 2000 <= int(year) <= 2100:
        raise ValueError("year must be between 2000 and 2100")
    if not 1 <= int(month) <= 12:
        raise ValueError("month must be between 1 and 12")
    return int(year), int(month)


def strategy_for(trade: Dict[str, Any], strategy_by_trade: Dict[str, str]) -> str:
    name = (strategy_by_trade.get(trade.get("trade_id")) or "").strip()
    return name or UNASSIGNED


def annotate(trades: Iterable[Dict[str, Any]], strategy_by_trade: Dict[str, str]) -> List[Dict[str, Any]]:
    out = []
    for t in trades:
        row = dict(t)
        row["strategy"] = strategy_for(t, strategy_by_trade)
        row["day"] = utc_day(t["exit_timestamp"])
        out.append(row)
    out.sort(key=lambda r: (r["exit_timestamp"], r["entry_timestamp"], r["trade_id"]))
    return out


def filter_closed_trades(
    trades: Iterable[Dict[str, Any]],
    strategy_by_trade: Dict[str, str],
    instrument: Optional[str] = None,
    strategy: Optional[str] = None,
) -> List[Dict[str, Any]]:
    rows = annotate(trades, strategy_by_trade)
    if instrument:
        rows = [r for r in rows if r["instrument"] == instrument]
    if strategy:
        rows = [r for r in rows if r["strategy"] == strategy]
    return rows


def available_filters(trades: Iterable[Dict[str, Any]], strategy_by_trade: Dict[str, str]) -> Dict[str, List[str]]:
    rows = annotate(trades, strategy_by_trade)
    return {
        "instruments": sorted({r["instrument"] for r in rows}),
        "strategies": sorted({r["strategy"] for r in rows}),
    }


def _account_daily_net(all_trades: List[Dict[str, Any]]) -> Dict[str, float]:
    net: Dict[str, float] = {}
    for t in all_trades:
        net[t["day"]] = net.get(t["day"], 0.0) + float(t["net_pnl"])
    return net


def _start_equity_by_day(all_trades: List[Dict[str, Any]], initial_capital: float) -> Dict[str, float]:
    """Account realized equity at the start of every day that has any closed trade."""
    daily = _account_daily_net(all_trades)
    equity = float(initial_capital)
    out: Dict[str, float] = {}
    for day in sorted(daily):
        out[day] = equity
        equity += daily[day]
    return out


def _day_stats(day_trades: List[Dict[str, Any]], start_equity: float) -> Dict[str, Any]:
    count = len(day_trades)
    wins = sum(1 for t in day_trades if float(t["net_pnl"]) > 0)
    losses = sum(1 for t in day_trades if float(t["net_pnl"]) < 0)
    net = sum(float(t["net_pnl"]) for t in day_trades)

    running = peak = max_dd = 0.0
    for t in sorted(day_trades, key=lambda r: (r["exit_timestamp"], r["trade_id"])):
        running += float(t["net_pnl"])
        peak = max(peak, running)
        max_dd = max(max_dd, peak - running)

    gross_profit = sum(float(t["net_pnl"]) for t in day_trades if float(t["net_pnl"]) > 0)
    gross_loss = sum(float(t["net_pnl"]) for t in day_trades if float(t["net_pnl"]) < 0)
    base = start_equity if start_equity > 0 else None
    return {
        "trades": count,
        "wins": wins,
        "losses": losses,
        "breakeven": count - wins - losses,
        "win_rate_pct": round(wins / count * 100.0, 2) if count else None,
        "net_pnl": round(net, 2),
        "gross_profit": round(gross_profit, 2),
        "gross_loss": round(gross_loss, 2),
        "start_equity": round(start_equity, 2),
        "return_pct": round(net / base * 100.0, 4) if base else None,
        "drawdown_amount": round(max_dd, 2),
        "drawdown_pct": round(max_dd / base * 100.0, 4) if base else None,
    }


def _group_by_day(rows: List[Dict[str, Any]]) -> Dict[str, List[Dict[str, Any]]]:
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for r in rows:
        grouped.setdefault(r["day"], []).append(r)
    return grouped


def build_daily_stats(
    all_trades: Iterable[Dict[str, Any]],
    strategy_by_trade: Dict[str, str],
    initial_capital: float,
    instrument: Optional[str] = None,
    strategy: Optional[str] = None,
) -> Dict[str, Dict[str, Any]]:
    everything = annotate(all_trades, strategy_by_trade)
    start_equity = _start_equity_by_day(everything, initial_capital)
    filtered = filter_closed_trades(everything, strategy_by_trade, instrument, strategy)
    out = {}
    for day, rows in _group_by_day(filtered).items():
        out[day] = _day_stats(rows, start_equity.get(day, float(initial_capital)))
    return out


def calendar_month(
    all_trades: Iterable[Dict[str, Any]],
    strategy_by_trade: Dict[str, str],
    initial_capital: float,
    year: int,
    month: int,
    instrument: Optional[str] = None,
    strategy: Optional[str] = None,
) -> Dict[str, Any]:
    year, month = validate_month(year, month)
    everything = annotate(all_trades, strategy_by_trade)
    start_equity = _start_equity_by_day(everything, initial_capital)
    prefix = f"{year:04d}-{month:02d}-"
    days_in_month = _calendar.monthrange(year, month)[1]

    filtered = [r for r in filter_closed_trades(everything, strategy_by_trade, instrument, strategy) if r["day"].startswith(prefix)]
    days = {}
    for day, rows in _group_by_day(filtered).items():
        days[day] = _day_stats(rows, start_equity.get(day, float(initial_capital)))

    month_start_equity = float(initial_capital) + sum(
        float(t["net_pnl"]) for t in everything if t["day"] < f"{year:04d}-{month:02d}-01"
    )
    month_stats = _day_stats(filtered, month_start_equity)
    best = max(days.items(), key=lambda kv: kv[1]["net_pnl"], default=None)
    worst = min(days.items(), key=lambda kv: kv[1]["net_pnl"], default=None)
    dd_values = [d["drawdown_pct"] for d in days.values() if d["drawdown_pct"] is not None]
    summary = {
        **{k: month_stats[k] for k in ("trades", "wins", "losses", "breakeven", "win_rate_pct", "net_pnl", "gross_profit", "gross_loss", "return_pct")},
        "start_equity": round(month_start_equity, 2),
        "trading_days": len(days),
        "days_in_month": days_in_month,
        "best_day": {"date": best[0], "net_pnl": best[1]["net_pnl"]} if best else None,
        "worst_day": {"date": worst[0], "net_pnl": worst[1]["net_pnl"]} if worst else None,
        "max_daily_drawdown_pct": round(max(dd_values), 4) if dd_values else None,
    }
    return {
        "timezone": TIMEZONE,
        "year": year,
        "month": month,
        "days_in_month": days_in_month,
        "days": days,
        "summary": summary,
    }


def calendar_day(
    all_trades: Iterable[Dict[str, Any]],
    strategy_by_trade: Dict[str, str],
    initial_capital: float,
    day: str,
    instrument: Optional[str] = None,
    strategy: Optional[str] = None,
) -> Dict[str, Any]:
    day = parse_day(day)
    everything = annotate(all_trades, strategy_by_trade)
    start_equity = _start_equity_by_day(everything, initial_capital)
    rows = [r for r in filter_closed_trades(everything, strategy_by_trade, instrument, strategy) if r["day"] == day]
    return {
        "timezone": TIMEZONE,
        "date": day,
        "stats": _day_stats(rows, start_equity.get(day, float(initial_capital))),
        "trades": rows,
    }
