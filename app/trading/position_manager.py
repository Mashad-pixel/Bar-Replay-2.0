from dataclasses import dataclass, field
from decimal import Decimal
from typing import List, Optional
import uuid
from ..market_data.instruments import get_instrument
from .pnl_engine import compute_gross_pnl_usd, round_money


@dataclass
class BracketLevel:
    level_id: str
    kind: str        # "TP" or "SL"
    price: Decimal
    qty_pct: Decimal  # Percentage of remaining/original position (e.g., 50 = 50%, 100 = 100%)
    executed: bool = False

    def to_dict(self) -> dict:
        return {
            "level_id": self.level_id,
            "kind": self.kind,
            "price": float(self.price),
            "qty_pct": float(self.qty_pct),
            "executed": self.executed,
        }

    def snapshot(self) -> dict:
        return {
            "level_id": self.level_id,
            "kind": self.kind,
            "price": str(self.price),
            "qty_pct": str(self.qty_pct),
            "executed": self.executed,
        }

    @classmethod
    def from_snapshot(cls, s: dict) -> "BracketLevel":
        return cls(
            level_id=s["level_id"],
            kind=s["kind"],
            price=Decimal(s["price"]),
            qty_pct=Decimal(s["qty_pct"]),
            executed=bool(s["executed"]),
        )


@dataclass
class OpenPosition:
    position_id: str
    account_id: str
    symbol: str
    direction: str  # LONG or SHORT
    order_type: str
    entry_price: Decimal
    base_units: Decimal
    lots: Decimal
    leverage: Decimal
    margin_used: Decimal
    margin_mode: str  # ISOLATED or CROSS
    entry_ts: int
    timeframe: str
    initial_stop_loss: Optional[Decimal]
    stop_loss: Optional[Decimal]
    take_profit: Optional[Decimal]
    trailing_stop_distance: Optional[Decimal]
    best_price_seen: Decimal
    opening_fee: Decimal
    spread_cost: Decimal
    slippage_cost: Decimal
    liquidation_price: Optional[Decimal]
    bracket_levels: List[BracketLevel] = field(default_factory=list)

    def unrealized_pnl(self, mark_price: Decimal) -> Decimal:
        spec = get_instrument(self.symbol)
        return compute_gross_pnl_usd(spec, self.direction, self.entry_price, mark_price, self.base_units)

    def projected_pnl_at(self, target_price: Decimal, fraction: Decimal = Decimal("1")) -> Decimal:
        spec = get_instrument(self.symbol)
        return compute_gross_pnl_usd(spec, self.direction, self.entry_price, target_price, self.base_units * fraction)

    def update_trailing_stop(self, high_d: Decimal, low_d: Decimal):
        if self.trailing_stop_distance is None or self.trailing_stop_distance <= 0:
            return
        if self.direction == "LONG":
            if high_d > self.best_price_seen:
                self.best_price_seen = high_d
                candidate = self.best_price_seen - self.trailing_stop_distance
                if self.stop_loss is None or candidate > self.stop_loss:
                    self.stop_loss = candidate
        else:
            if low_d < self.best_price_seen:
                self.best_price_seen = low_d
                candidate = self.best_price_seen + self.trailing_stop_distance
                if self.stop_loss is None or candidate < self.stop_loss:
                    self.stop_loss = candidate

    def move_to_breakeven(self):
        self.stop_loss = self.entry_price

    def set_bracket_levels(self, levels: List[dict]):
        """TradingView-style multiple TP/SL levels (up to 4 per kind, cumulative <= 100%)."""
        parsed: List[BracketLevel] = []
        tp_sum = Decimal("0")
        sl_sum = Decimal("0")
        tp_cnt = 0
        sl_cnt = 0
        for lv in levels:
            kind = str(lv["kind"]).upper()
            if kind not in ("TP", "SL"):
                raise ValueError("Bracket level kind must be TP or SL")
            px = Decimal(str(lv["price"]))
            pct = Decimal(str(lv.get("qty_pct", 100)))
            if px <= 0 or pct <= 0 or pct > 100:
                raise ValueError("Bracket level price must be > 0 and qty_pct in (0, 100]")
            if kind == "TP":
                tp_cnt += 1
                tp_sum += pct
                if tp_cnt > 4 or tp_sum > 100:
                    raise ValueError("Maximum 4 TP levels and total TP quantity cannot exceed 100%")
            else:
                sl_cnt += 1
                sl_sum += pct
                if sl_cnt > 4 or sl_sum > 100:
                    raise ValueError("Maximum 4 SL levels and total SL quantity cannot exceed 100%")
            parsed.append(
                BracketLevel(
                    level_id=lv.get("level_id") or f"BRK-{uuid.uuid4().hex[:6].upper()}",
                    kind=kind,
                    price=px,
                    qty_pct=pct,
                    executed=bool(lv.get("executed", False)),
                )
            )
        self.bracket_levels = parsed

    def to_dict(self, mark_price: Optional[Decimal] = None) -> dict:
        mp = mark_price if mark_price is not None else self.entry_price
        upnl = self.unrealized_pnl(mp)
        tp_pnl = float(round_money(self.projected_pnl_at(self.take_profit))) if self.take_profit is not None else None
        sl_pnl = float(round_money(self.projected_pnl_at(self.stop_loss))) if self.stop_loss is not None else None
        rr = None
        if self.take_profit is not None and self.stop_loss is not None:
            risk = abs(self.entry_price - self.stop_loss)
            reward = abs(self.take_profit - self.entry_price)
            if risk > 0:
                rr = float(round(reward / risk, 2))
        return {
            "position_id": self.position_id,
            "account_id": self.account_id,
            "symbol": self.symbol,
            "direction": self.direction,
            "order_type": self.order_type,
            "entry_price": float(round(self.entry_price, 6)),
            "mark_price": float(mp),
            "base_units": float(round(self.base_units, 6)),
            "lots": float(round(self.lots, 4)),
            "leverage": float(self.leverage),
            "margin_used": float(round_money(self.margin_used)),
            "margin_mode": self.margin_mode,
            "entry_ts": self.entry_ts,
            "timeframe": self.timeframe,
            "initial_stop_loss": float(self.initial_stop_loss) if self.initial_stop_loss is not None else None,
            "stop_loss": float(self.stop_loss) if self.stop_loss is not None else None,
            "take_profit": float(self.take_profit) if self.take_profit is not None else None,
            "tp_projected_pnl": tp_pnl,
            "sl_projected_pnl": sl_pnl,
            "risk_reward_ratio": rr,
            "bracket_levels": [b.to_dict() for b in self.bracket_levels],
            "trailing_stop_distance": float(self.trailing_stop_distance) if self.trailing_stop_distance is not None else None,
            "opening_fee": float(round_money(self.opening_fee)),
            "liquidation_price": float(self.liquidation_price) if self.liquidation_price is not None else None,
            "liquidation_label": "SIMULATED" if self.liquidation_price is not None else "NOT_REACHABLE",
            "unrealized_pnl": float(round_money(upnl)),
        }

    def snapshot(self) -> dict:
        return {
            "position_id": self.position_id,
            "account_id": self.account_id,
            "symbol": self.symbol,
            "direction": self.direction,
            "order_type": self.order_type,
            "entry_price": str(self.entry_price),
            "base_units": str(self.base_units),
            "lots": str(self.lots),
            "leverage": str(self.leverage),
            "margin_used": str(self.margin_used),
            "margin_mode": self.margin_mode,
            "entry_ts": self.entry_ts,
            "timeframe": self.timeframe,
            "initial_stop_loss": str(self.initial_stop_loss) if self.initial_stop_loss is not None else None,
            "stop_loss": str(self.stop_loss) if self.stop_loss is not None else None,
            "take_profit": str(self.take_profit) if self.take_profit is not None else None,
            "trailing_stop_distance": str(self.trailing_stop_distance) if self.trailing_stop_distance is not None else None,
            "best_price_seen": str(self.best_price_seen),
            "opening_fee": str(self.opening_fee),
            "spread_cost": str(self.spread_cost),
            "slippage_cost": str(self.slippage_cost),
            "liquidation_price": str(self.liquidation_price) if self.liquidation_price is not None else None,
            "bracket_levels": [b.snapshot() for b in self.bracket_levels],
        }

    @classmethod
    def from_snapshot(cls, s: dict) -> "OpenPosition":
        return cls(
            position_id=s["position_id"],
            account_id=s["account_id"],
            symbol=s["symbol"],
            direction=s["direction"],
            order_type=s["order_type"],
            entry_price=Decimal(s["entry_price"]),
            base_units=Decimal(s["base_units"]),
            lots=Decimal(s["lots"]),
            leverage=Decimal(s["leverage"]),
            margin_used=Decimal(s["margin_used"]),
            margin_mode=s["margin_mode"],
            entry_ts=int(s["entry_ts"]),
            timeframe=s["timeframe"],
            initial_stop_loss=Decimal(s["initial_stop_loss"]) if s["initial_stop_loss"] is not None else None,
            stop_loss=Decimal(s["stop_loss"]) if s["stop_loss"] is not None else None,
            take_profit=Decimal(s["take_profit"]) if s["take_profit"] is not None else None,
            trailing_stop_distance=Decimal(s["trailing_stop_distance"]) if s["trailing_stop_distance"] is not None else None,
            best_price_seen=Decimal(s["best_price_seen"]),
            opening_fee=Decimal(s["opening_fee"]),
            spread_cost=Decimal(s["spread_cost"]),
            slippage_cost=Decimal(s["slippage_cost"]),
            liquidation_price=Decimal(s["liquidation_price"]) if s.get("liquidation_price") is not None else None,
            bracket_levels=[BracketLevel.from_snapshot(b) for b in s.get("bracket_levels", [])],
        )
