"""Pure, deterministic evaluation of one alert against a window of closed candles.

Guarantees:
- Each bar is evaluated at most once per alert on a given timeline (`eval_through`).
  Moving the replay cursor backwards never fires anything, and stepping forwards again
  does not re-fire bars that were already notified (`fired_bars`).
- Cooldown: after an alert fires at bar time T, it cannot fire again before T + cooldown.
  A crossing that lands inside the cooldown is consumed and does not fire later.
- Expiry: bars at or after `expires_at` never produce events, and the alert is marked expired.
- A non-repeating alert stops after its first event.
- The first evaluation only sets the baseline. Crossings that happened before the alert
  existed are never reported.
"""
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Set

import numpy as np

from .conditions import condition_fires, describe_condition


@dataclass
class EvalOutcome:
    events: List[Dict[str, Any]] = field(default_factory=list)
    eval_through: Optional[int] = None
    reference_price: Optional[float] = None
    last_fired_at: Optional[int] = None
    expired: bool = False
    stopped: bool = False


def evaluate_alert(
    alert: Dict[str, Any],
    candles: Sequence[Dict[str, Any]],
    mode: str,
    eval_through: Optional[int],
    fired_bars: Set[int],
    now_ts: int,
) -> EvalOutcome:
    cond = alert["condition"]
    expires_at = alert.get("expires_at")
    cooldown = int(alert.get("cooldown_sec") or 0)
    out = EvalOutcome(
        eval_through=eval_through,
        reference_price=alert.get("reference_price"),
        last_fired_at=alert.get("last_fired_at"),
    )
    if not candles:
        return out

    last_bar = int(candles[-1]["time"])
    if out.reference_price is None:
        out.reference_price = float(candles[-1]["close"])

    if eval_through is None:
        out.eval_through = last_bar
        return out
    if last_bar <= eval_through:
        if last_bar < eval_through:
            out.eval_through = last_bar  # cursor moved backwards: resync without firing
        return out

    if expires_at is not None and last_bar >= int(expires_at):
        out.expired = True

    times = np.array([int(c["time"]) for c in candles], dtype=np.int64)
    fires = condition_fires(cond, candles, out.reference_price)
    in_window = times > eval_through
    if expires_at is not None:
        in_window &= times < int(expires_at)

    for i in np.nonzero(fires & in_window)[0]:
        t = int(times[i])
        if t in fired_bars:
            continue
        if out.last_fired_at is not None and cooldown > 0 and t - int(out.last_fired_at) < cooldown:
            continue
        price = float(candles[i]["close"])
        out.events.append({
            "alert_id": alert["id"],
            "alert_name": alert.get("name", ""),
            "symbol": alert["symbol"],
            "timeframe": alert["timeframe"],
            "condition_type": cond["type"],
            "bar_time": t,
            "price": price,
            "description": f"{describe_condition(cond)} (close {price:,.4f})",
            "mode": mode,
            "created_at": int(now_ts),
        })
        fired_bars.add(t)
        out.last_fired_at = t
        if not alert.get("repeat_alert", True):
            out.stopped = True
            break

    out.eval_through = last_bar
    return out
