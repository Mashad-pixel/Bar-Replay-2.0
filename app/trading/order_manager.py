from dataclasses import dataclass, asdict
from decimal import Decimal
from typing import List, Optional
import uuid

D = lambda x: Decimal(str(x))


@dataclass
class PendingOrder:
    order_id: str
    account_id: str
    symbol: str
    direction: str       # LONG or SHORT
    order_type: str      # LIMIT, STOP, STOP_LIMIT
    trigger_price: Decimal
    limit_price: Optional[Decimal]  # Used for STOP_LIMIT
    sizing_mode: str     # MARGIN, LOTS, UNITS, CONTRACTS, NOTIONAL
    size_value: Decimal
    leverage: Decimal
    margin_mode: str     # ISOLATED or CROSS
    placed_ts: int
    timeframe: str
    stop_loss: Optional[Decimal] = None
    take_profit: Optional[Decimal] = None
    trailing_stop_distance: Optional[Decimal] = None
    stop_triggered: bool = False  # For STOP_LIMIT two-stage activation
    status: str = "PENDING"       # PENDING, FILLED, CANCELLED

    def to_dict(self) -> dict:
        return {
            "order_id": self.order_id,
            "account_id": self.account_id,
            "symbol": self.symbol,
            "direction": self.direction,
            "order_type": self.order_type,
            "trigger_price": float(self.trigger_price),
            "limit_price": float(self.limit_price) if self.limit_price is not None else None,
            "sizing_mode": self.sizing_mode,
            "size_value": float(self.size_value),
            "leverage": float(self.leverage),
            "margin_mode": self.margin_mode,
            "placed_ts": self.placed_ts,
            "timeframe": self.timeframe,
            "stop_loss": float(self.stop_loss) if self.stop_loss is not None else None,
            "take_profit": float(self.take_profit) if self.take_profit is not None else None,
            "trailing_stop_distance": float(self.trailing_stop_distance) if self.trailing_stop_distance is not None else None,
            "stop_triggered": self.stop_triggered,
            "status": self.status,
        }

    def snapshot(self) -> dict:
        d = self.to_dict()
        d["trigger_price"] = str(self.trigger_price)
        d["limit_price"] = str(self.limit_price) if self.limit_price is not None else None
        d["size_value"] = str(self.size_value)
        d["leverage"] = str(self.leverage)
        d["stop_loss"] = str(self.stop_loss) if self.stop_loss is not None else None
        d["take_profit"] = str(self.take_profit) if self.take_profit is not None else None
        d["trailing_stop_distance"] = str(self.trailing_stop_distance) if self.trailing_stop_distance is not None else None
        return d

    @classmethod
    def from_snapshot(cls, s: dict) -> "PendingOrder":
        return cls(
            order_id=s["order_id"],
            account_id=s["account_id"],
            symbol=s["symbol"],
            direction=s["direction"],
            order_type=s["order_type"],
            trigger_price=Decimal(s["trigger_price"]),
            limit_price=Decimal(s["limit_price"]) if s["limit_price"] is not None else None,
            sizing_mode=s["sizing_mode"],
            size_value=Decimal(s["size_value"]),
            leverage=Decimal(s["leverage"]),
            margin_mode=s["margin_mode"],
            placed_ts=int(s["placed_ts"]),
            timeframe=s["timeframe"],
            stop_loss=Decimal(s["stop_loss"]) if s["stop_loss"] is not None else None,
            take_profit=Decimal(s["take_profit"]) if s["take_profit"] is not None else None,
            trailing_stop_distance=Decimal(s["trailing_stop_distance"]) if s["trailing_stop_distance"] is not None else None,
            stop_triggered=bool(s["stop_triggered"]),
            status=s["status"],
        )


def check_order_trigger(order: PendingOrder, high_d: Decimal, low_d: Decimal) -> Optional[Decimal]:
    """
    Deterministically checks whether a historical candle's [low, high] path triggers a pending order.
    Returns execution price if triggered, else None.
    """
    if order.order_type == "LIMIT":
        if order.direction == "LONG" and low_d <= order.trigger_price:
            return order.trigger_price
        if order.direction == "SHORT" and high_d >= order.trigger_price:
            return order.trigger_price
        return None

    if order.order_type == "STOP":
        if order.direction == "LONG" and high_d >= order.trigger_price:
            return order.trigger_price
        if order.direction == "SHORT" and low_d <= order.trigger_price:
            return order.trigger_price
        return None

    if order.order_type == "STOP_LIMIT":
        if not order.stop_triggered:
            if (order.direction == "LONG" and high_d >= order.trigger_price) or (
                order.direction == "SHORT" and low_d <= order.trigger_price
            ):
                order.stop_triggered = True
        if order.stop_triggered:
            lp = order.limit_price if order.limit_price is not None else order.trigger_price
            if (order.direction == "LONG" and low_d <= lp) or (order.direction == "SHORT" and high_d >= lp):
                return lp
        return None

    return None
