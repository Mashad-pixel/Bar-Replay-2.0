import calendar
from typing import Iterable, Optional, Sequence


def candles_from_closes(closes: Sequence[float], start: int = 1_700_000_000, step: int = 900,
                        spread: float = 0.5, volumes: Optional[Sequence[float]] = None) -> list:
    out = []
    for i, c in enumerate(closes):
        prev = closes[i - 1] if i else c
        o = float(prev)
        out.append({
            "time": start + i * step,
            "open": o,
            "high": max(o, float(c)) + spread,
            "low": min(o, float(c)) - spread,
            "close": float(c),
            "volume": float(volumes[i]) if volumes is not None else 100.0,
        })
    return out


def utc(y: int, mo: int, d: int, h: int = 0, mi: int = 0, s: int = 0) -> int:
    return calendar.timegm((y, mo, d, h, mi, s, 0, 0, 0))


def trade(trade_id: str, net: float, exit_ts: int, instrument: str = "XAU/USD", entry_ts: Optional[int] = None) -> dict:
    return {
        "trade_id": trade_id,
        "instrument": instrument,
        "direction": "LONG",
        "net_pnl": float(net),
        "gross_pnl": float(net),
        "entry_timestamp": int(entry_ts if entry_ts is not None else exit_ts - 600),
        "exit_timestamp": int(exit_ts),
    }
