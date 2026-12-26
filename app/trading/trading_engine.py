from datetime import datetime, timezone
from decimal import Decimal
from typing import Dict, List, Optional
import uuid

from ..market_data.instruments import get_instrument
from ..accounts.account_manager import TradingAccount, round_money
from .margin_engine import resolve_position_sizing
from .pnl_engine import apply_execution_costs, compute_gross_pnl_usd
from .liquidation_engine import compute_simulated_liquidation_price
from .order_manager import PendingOrder, check_order_trigger
from .position_manager import OpenPosition
from .trade_journal import TradeRecord
from ..analytics.performance import compute_performance_analytics

D = lambda x: Decimal(str(x))


# Exit reasons that pay spread + slippage when apply_exit_costs=True. Live replay passes
# apply_exit_costs=False for stops/targets, so it never reaches these.
COSTED_EXIT_REASONS = frozenset({"SIGNAL_EXIT", "END_OF_BACKTEST", "STOP_LOSS"})


def validate_protective_levels(
    direction: str,
    reference: Decimal,
    stop_loss: Optional[Decimal],
    take_profit: Optional[Decimal],
) -> None:
    """
    A LONG needs stop-loss below and take-profit above the reference price; a SHORT is the reverse.
    Without this check a wrong-side stop fires on the next bar and records a fake exit.
    """
    d = direction.strip().upper()
    ref = D(reference)
    if stop_loss is not None:
        sl = D(stop_loss)
        if sl <= 0:
            raise ValueError("Stop-loss must be a positive price.")
        if d == "LONG" and sl >= ref:
            raise ValueError(f"LONG stop-loss {sl} must be below the entry price {ref}.")
        if d == "SHORT" and sl <= ref:
            raise ValueError(f"SHORT stop-loss {sl} must be above the entry price {ref}.")
    if take_profit is not None:
        tp = D(take_profit)
        if tp <= 0:
            raise ValueError("Take-profit must be a positive price.")
        if d == "LONG" and tp <= ref:
            raise ValueError(f"LONG take-profit {tp} must be above the entry price {ref}.")
        if d == "SHORT" and tp >= ref:
            raise ValueError(f"SHORT take-profit {tp} must be below the entry price {ref}.")


class PaperTradingEngine:
    """
    Deterministic, Decimal-accurate Paper Trading Engine.
    - All trades execute strictly against revealed historical replay prices.
    - Conservative intrabar policy: if both Stop-Loss and Take-Profit are touched inside
      the same 1-minute candle (unknown intraminute sequence), Liquidation -> Stop-Loss -> Take-Profit.
    - Supports full state snapshotting so Step Backward & Session Restore reconstruct exact truth.
    """

    def __init__(
        self,
        initial_capital: Decimal = Decimal("100000"),
        account_name: str = "Primary Replay Account",
        slippage_bps: Decimal = Decimal("1"),
        commission_rate: Optional[Decimal] = None,
        realistic_exits: bool = False,
    ):
        self.account = TradingAccount(initial_capital=D(initial_capital), name=account_name)
        self.slippage_bps: Decimal = D(slippage_bps)
        # Optional per-side commission override (fraction of notional). None = instrument default.
        self.commission_rate_override: Optional[Decimal] = D(commission_rate) if commission_rate is not None else None
        # Backtests: stops gap-fill at the open and pay adverse slippage; targets fill at the level or better.
        self.realistic_exits: bool = bool(realistic_exits)
        self.positions: List[OpenPosition] = []
        self.pending_orders: List[PendingOrder] = []
        self.cancelled_orders: List[PendingOrder] = []
        self.trades: List[TradeRecord] = []

    def _commission_rate(self, spec) -> Decimal:
        if self.commission_rate_override is not None:
            return self.commission_rate_override
        return D(spec.commission_rate)

    def used_margin(self) -> Decimal:
        return sum((p.margin_used for p in self.positions), Decimal("0"))

    def unrealized_pnl(self, mark_prices: Dict[str, Decimal]) -> Decimal:
        total = Decimal("0")
        for p in self.positions:
            mp = D(mark_prices.get(p.symbol, p.entry_price))
            total += p.unrealized_pnl(mp)
        return total

    def equity(self, mark_prices: Dict[str, Decimal]) -> Decimal:
        return self.account.current_balance + self.unrealized_pnl(mark_prices)

    def available_margin(self, mark_prices: Dict[str, Decimal]) -> Decimal:
        return max(Decimal("0"), self.equity(mark_prices) - self.used_margin())

    def preview_order(
        self,
        symbol: str,
        direction: str,
        order_type: str,
        sizing_mode: str,
        size_value: Decimal,
        leverage: Decimal,
        mark_price: Decimal,
        margin_mode: str = "ISOLATED",
        trigger_price: Optional[Decimal] = None,
        limit_price: Optional[Decimal] = None,
        stop_loss: Optional[Decimal] = None,
        take_profit: Optional[Decimal] = None,
        trailing_stop_distance: Optional[Decimal] = None,
        mark_prices: Optional[Dict[str, Decimal]] = None,
    ) -> dict:
        """
        Dry-run preview using the exact same execution cost, sizing, fee, margin,
        same-direction position merge, and simulated liquidation formulas as `place_order`.
        Never mutates account, positions, orders, or ledger.
        """
        spec = get_instrument(symbol)
        direction = direction.strip().upper()
        order_type = order_type.strip().upper()
        margin_mode = margin_mode.strip().upper()

        if direction not in ("LONG", "SHORT"):
            raise ValueError("Direction must be LONG or SHORT")
        if order_type not in ("MARKET", "LIMIT", "STOP", "STOP_LIMIT"):
            raise ValueError("order_type must be MARKET, LIMIT, STOP, or STOP_LIMIT")
        if margin_mode not in ("ISOLATED", "CROSS"):
            raise ValueError("margin_mode must be ISOLATED or CROSS")

        if order_type == "MARKET":
            base_exec_px = D(mark_price)
            fill_price, half_spread, slip = apply_execution_costs(spec, direction, base_exec_px, self.slippage_bps, is_entry=True)
        else:
            if trigger_price is None or D(trigger_price) <= 0:
                raise ValueError(f"{order_type} order requires a positive trigger_price")
            if order_type == "STOP_LIMIT" and (limit_price is None or D(limit_price) <= 0):
                raise ValueError("STOP_LIMIT order requires a positive limit_price")
            base_exec_px = D(limit_price) if order_type == "STOP_LIMIT" else D(trigger_price)
            fill_price, half_spread, slip = apply_execution_costs(spec, direction, base_exec_px, self.slippage_bps, is_entry=True)

        if trailing_stop_distance is not None and D(trailing_stop_distance) <= 0:
            raise ValueError("Trailing stop distance must be positive.")

        margin_usd, notional_usd, base_units, lots = resolve_position_sizing(
            spec, fill_price, D(leverage), sizing_mode, D(size_value)
        )
        opening_fee = round_money(notional_usd * self._commission_rate(spec))
        spread_cost = round_money(half_spread * base_units / (fill_price if spec.quote_currency != "USD" else Decimal("1")))
        slip_cost = round_money(slip * base_units / (fill_price if spec.quote_currency != "USD" else Decimal("1")))

        mp_map = dict(mark_prices or {})
        mp_map[spec.symbol] = D(mark_price)
        avail_before = self.available_margin(mp_map)
        total_required = round_money(margin_usd + opening_fee)

        lev_d = D(leverage)
        existing = (
            next(
                (
                    p
                    for p in self.positions
                    if p.symbol == spec.symbol
                    and p.direction == direction
                    and p.margin_mode == margin_mode
                    and p.leverage == lev_d
                ),
                None,
            )
            if order_type == "MARKET"
            else None
        )

        sl_d = D(stop_loss) if stop_loss is not None else None
        tp_d = D(take_profit) if take_profit is not None else None

        if existing is not None:
            res_units = existing.base_units + base_units
            res_lots = existing.lots + lots
            res_entry = (existing.entry_price * existing.base_units + fill_price * base_units) / res_units
            res_margin = round_money(existing.margin_used + margin_usd)
            res_notional = existing.margin_used * existing.leverage + notional_usd
            res_lev = (res_notional / res_margin).quantize(Decimal("0.01")) if res_margin > 0 else D(leverage)
            validate_protective_levels(direction, res_entry, sl_d, tp_d)
            liq_price = compute_simulated_liquidation_price(
                spec, direction, res_entry, res_lev, res_margin, margin_mode, self.account.current_balance - opening_fee
            )
        else:
            ref_for_sl_tp = D(mark_price) if order_type == "MARKET" else base_exec_px
            validate_protective_levels(direction, ref_for_sl_tp, sl_d, tp_d)
            res_units = base_units
            res_lots = lots
            res_entry = fill_price
            res_margin = margin_usd
            res_notional = notional_usd
            res_lev = D(leverage)
            liq_price = compute_simulated_liquidation_price(
                spec, direction, fill_price, D(leverage), margin_usd, margin_mode, self.account.current_balance - opening_fee
            )

        if order_type == "MARKET" and total_required > avail_before:
            raise ValueError(
                f"Insufficient available margin. Need ${total_required} "
                f"(margin ${margin_usd} + fee ${opening_fee}), available ${round_money(avail_before)}."
            )

        immediate_upnl = (
            round_money(compute_gross_pnl_usd(spec, direction, fill_price, D(mark_price), base_units))
            if order_type == "MARKET"
            else Decimal("0")
        )
        avail_after = round_money(max(Decimal("0"), avail_before - total_required + immediate_upnl))
        return {
            "symbol": spec.symbol,
            "direction": direction,
            "order_type": order_type,
            "sizing_mode": sizing_mode.strip().upper(),
            "margin_mode": margin_mode,
            "mark_price": float(D(mark_price)),
            "fill_price": float(round(fill_price, 6)),
            "margin_usd": float(margin_usd),
            "notional_usd": float(round_money(notional_usd)),
            "base_units": float(round(base_units, 6)),
            "lots": float(round(lots, 4)),
            "leverage": float(D(leverage)),
            "opening_fee": float(opening_fee),
            "spread_cost": float(spread_cost),
            "slippage_cost": float(slip_cost),
            "total_required": float(total_required),
            "available_margin_before": float(round_money(avail_before)),
            "available_margin_after": float(avail_after),
            "liquidation_price": float(liq_price) if liq_price is not None else None,
            "liquidation_reachable": liq_price is not None,
            "merges_existing": existing is not None,
            "existing_position_id": existing.position_id if existing is not None else None,
            "resulting_entry_price": float(round(res_entry, 6)),
            "resulting_base_units": float(round(res_units, 6)),
            "resulting_lots": float(round(res_lots, 4)),
            "resulting_margin_usd": float(res_margin),
            "resulting_notional_usd": float(round_money(res_notional)),
            "resulting_leverage": float(res_lev),
        }

    def place_order(
        self,
        symbol: str,
        direction: str,
        order_type: str,  # MARKET, LIMIT, STOP, STOP_LIMIT
        sizing_mode: str,  # MARGIN, LOTS, UNITS, CONTRACTS, NOTIONAL
        size_value: Decimal,
        leverage: Decimal,
        mark_price: Decimal,
        replay_ts: int,
        timeframe: str,
        margin_mode: str = "ISOLATED",
        trigger_price: Optional[Decimal] = None,
        limit_price: Optional[Decimal] = None,
        stop_loss: Optional[Decimal] = None,
        take_profit: Optional[Decimal] = None,
        trailing_stop_distance: Optional[Decimal] = None,
        mark_prices: Optional[Dict[str, Decimal]] = None,
    ) -> dict:
        spec = get_instrument(symbol)
        direction = direction.strip().upper()
        order_type = order_type.strip().upper()
        margin_mode = margin_mode.strip().upper()

        if direction not in ("LONG", "SHORT"):
            raise ValueError("Direction must be LONG or SHORT")
        if order_type not in ("MARKET", "LIMIT", "STOP", "STOP_LIMIT"):
            raise ValueError("order_type must be MARKET, LIMIT, STOP, or STOP_LIMIT")
        if margin_mode not in ("ISOLATED", "CROSS"):
            raise ValueError("margin_mode must be ISOLATED or CROSS")

        if order_type == "MARKET":
            validate_protective_levels(
                direction, D(mark_price),
                D(stop_loss) if stop_loss is not None else None,
                D(take_profit) if take_profit is not None else None,
            )
            pos = self._open_position(
                symbol=spec.symbol,
                direction=direction,
                order_type="MARKET",
                sizing_mode=sizing_mode,
                size_value=D(size_value),
                leverage=D(leverage),
                exec_price=D(mark_price),
                replay_ts=replay_ts,
                timeframe=timeframe,
                margin_mode=margin_mode,
                stop_loss=D(stop_loss) if stop_loss is not None else None,
                take_profit=D(take_profit) if take_profit is not None else None,
                trailing_stop_distance=D(trailing_stop_distance) if trailing_stop_distance is not None else None,
                mark_prices=mark_prices,
            )
            return {"kind": "POSITION", "position": pos.to_dict(D(mark_price))}

        if trigger_price is None or D(trigger_price) <= 0:
            raise ValueError(f"{order_type} order requires a positive trigger_price")
        if order_type == "STOP_LIMIT" and (limit_price is None or D(limit_price) <= 0):
            raise ValueError("STOP_LIMIT order requires a positive limit_price")

        # Validate sizing & leverage up front
        resolve_position_sizing(spec, D(trigger_price), D(leverage), sizing_mode, D(size_value))
        if trailing_stop_distance is not None and D(trailing_stop_distance) <= 0:
            raise ValueError("Trailing stop distance must be positive.")
        ref_price = D(limit_price) if order_type == "STOP_LIMIT" else D(trigger_price)
        validate_protective_levels(
            direction, ref_price,
            D(stop_loss) if stop_loss is not None else None,
            D(take_profit) if take_profit is not None else None,
        )

        pending = PendingOrder(
            order_id=f"ORD-{uuid.uuid4().hex[:8].upper()}",
            account_id=self.account.account_id,
            symbol=spec.symbol,
            direction=direction,
            order_type=order_type,
            trigger_price=D(trigger_price),
            limit_price=D(limit_price) if limit_price is not None else None,
            sizing_mode=sizing_mode.upper(),
            size_value=D(size_value),
            leverage=D(leverage),
            margin_mode=margin_mode,
            placed_ts=int(replay_ts),
            timeframe=timeframe,
            stop_loss=D(stop_loss) if stop_loss is not None else None,
            take_profit=D(take_profit) if take_profit is not None else None,
            trailing_stop_distance=D(trailing_stop_distance) if trailing_stop_distance is not None else None,
        )
        self.pending_orders.append(pending)
        return {"kind": "PENDING_ORDER", "order": pending.to_dict()}

    def modify_pending_order(
        self,
        order_id: str,
        trigger_price: Optional[Decimal] = None,
        limit_price: Optional[Decimal] = None,
        stop_loss: Optional[Decimal] = None,
        take_profit: Optional[Decimal] = None,
    ) -> PendingOrder:
        order = next((o for o in self.pending_orders if o.order_id == order_id), None)
        if order is None:
            raise ValueError(f"Pending order not found: {order_id}")
        if trigger_price is not None:
            if D(trigger_price) <= 0:
                raise ValueError("trigger_price must be positive")
            order.trigger_price = D(trigger_price)
        if limit_price is not None:
            if D(limit_price) <= 0:
                raise ValueError("limit_price must be positive")
            order.limit_price = D(limit_price)
        ref_price = order.limit_price if (order.order_type == "STOP_LIMIT" and order.limit_price is not None) else order.trigger_price
        validate_protective_levels(order.direction, ref_price, stop_loss, take_profit)
        if stop_loss is not None:
            order.stop_loss = D(stop_loss)
        if take_profit is not None:
            order.take_profit = D(take_profit)
        return order

    def cancel_pending_order(self, order_id: str) -> PendingOrder:
        order = next((o for o in self.pending_orders if o.order_id == order_id), None)
        if order is None:
            raise ValueError(f"Pending order not found: {order_id}")
        self.pending_orders.remove(order)
        order.status = "CANCELLED"
        self.cancelled_orders.append(order)
        return order

    def modify_position(
        self,
        position_id: str,
        stop_loss: Optional[Decimal] = None,
        take_profit: Optional[Decimal] = None,
        clear_stop_loss: bool = False,
        clear_take_profit: bool = False,
        bracket_levels: Optional[List[dict]] = None,
        trailing_stop_distance: Optional[Decimal] = None,
        breakeven: bool = False,
    ) -> OpenPosition:
        pos = next((p for p in self.positions if p.position_id == position_id), None)
        if pos is None:
            raise ValueError(f"Position not found: {position_id}")
        validate_protective_levels(
            pos.direction,
            pos.entry_price,
            None if (clear_stop_loss or stop_loss is None) else stop_loss,
            None if (clear_take_profit or take_profit is None) else take_profit,
        )
        if breakeven:
            pos.move_to_breakeven()
        if clear_stop_loss:
            pos.stop_loss = None
        elif stop_loss is not None:
            pos.stop_loss = D(stop_loss)
        if clear_take_profit:
            pos.take_profit = None
        elif take_profit is not None:
            pos.take_profit = D(take_profit)
        if bracket_levels is not None:
            pos.set_bracket_levels(bracket_levels)
        if trailing_stop_distance is not None:
            pos.trailing_stop_distance = D(trailing_stop_distance) if D(trailing_stop_distance) > 0 else None
        return pos

    def _open_position(
        self,
        symbol: str,
        direction: str,
        order_type: str,
        sizing_mode: str,
        size_value: Decimal,
        leverage: Decimal,
        exec_price: Decimal,
        replay_ts: int,
        timeframe: str,
        margin_mode: str,
        stop_loss: Optional[Decimal],
        take_profit: Optional[Decimal],
        trailing_stop_distance: Optional[Decimal],
        mark_prices: Optional[Dict[str, Decimal]] = None,
    ) -> OpenPosition:
        spec = get_instrument(symbol)
        fill_price, half_spread, slip = apply_execution_costs(spec, direction, exec_price, self.slippage_bps, is_entry=True)
        margin_usd, notional_usd, base_units, lots = resolve_position_sizing(spec, fill_price, leverage, sizing_mode, size_value)
        opening_fee = round_money(notional_usd * self._commission_rate(spec))

        mp_map = dict(mark_prices or {})
        mp_map[symbol] = exec_price
        avail = self.available_margin(mp_map)
        if margin_usd + opening_fee > avail:
            raise ValueError(
                f"Insufficient available margin. Need ${round_money(margin_usd + opening_fee)} "
                f"(margin ${margin_usd} + fee ${opening_fee}), available ${round_money(avail)}."
            )

        spread_cost = round_money(half_spread * base_units / (fill_price if spec.quote_currency != "USD" else Decimal("1")))
        slip_cost = round_money(slip * base_units / (fill_price if spec.quote_currency != "USD" else Decimal("1")))

        existing = next(
            (
                p
                for p in self.positions
                if p.symbol == symbol
                and p.direction == direction
                and p.margin_mode == margin_mode
                and p.leverage == D(leverage)
            ),
            None,
        )
        if existing is not None:
            total_units = existing.base_units + base_units
            total_lots = existing.lots + lots
            avg_entry = (existing.entry_price * existing.base_units + fill_price * base_units) / total_units
            total_margin = round_money(existing.margin_used + margin_usd)
            total_notional = existing.margin_used * existing.leverage + notional_usd
            eff_leverage = (total_notional / total_margin).quantize(Decimal("0.01")) if total_margin > 0 else leverage

            # Validate any newly supplied protective levels against the merged average entry BEFORE mutating ledger
            if stop_loss is not None or take_profit is not None:
                validate_protective_levels(direction, avg_entry, stop_loss, take_profit)

            self.account.record_ledger(replay_ts, "OPENING_FEE", -opening_fee, existing.position_id, f"Add to {direction} {symbol}")

            existing.entry_price = avg_entry
            existing.base_units = total_units
            existing.lots = total_lots
            existing.margin_used = total_margin
            existing.leverage = eff_leverage
            existing.opening_fee = round_money(existing.opening_fee + opening_fee)
            existing.spread_cost = round_money(existing.spread_cost + spread_cost)
            existing.slippage_cost = round_money(existing.slippage_cost + slip_cost)

            if stop_loss is not None:
                existing.stop_loss = stop_loss
                if existing.initial_stop_loss is None:
                    existing.initial_stop_loss = stop_loss
            elif existing.stop_loss is not None:
                if (direction == "LONG" and existing.stop_loss >= avg_entry) or (direction == "SHORT" and existing.stop_loss <= avg_entry):
                    existing.stop_loss = None

            if take_profit is not None:
                existing.take_profit = take_profit
            elif existing.take_profit is not None:
                if (direction == "LONG" and existing.take_profit <= avg_entry) or (direction == "SHORT" and existing.take_profit >= avg_entry):
                    existing.take_profit = None

            if trailing_stop_distance is not None:
                existing.trailing_stop_distance = trailing_stop_distance

            existing.best_price_seen = max(existing.best_price_seen, fill_price) if direction == "LONG" else min(existing.best_price_seen, fill_price)
            existing.liquidation_price = compute_simulated_liquidation_price(
                spec, direction, existing.entry_price, existing.leverage, existing.margin_used, margin_mode, self.account.current_balance
            )
            return existing

        pos_id = f"POS-{uuid.uuid4().hex[:8].upper()}"
        self.account.record_ledger(replay_ts, "OPENING_FEE", -opening_fee, pos_id, f"Open {direction} {symbol}")

        liq_price = compute_simulated_liquidation_price(
            spec, direction, fill_price, leverage, margin_usd, margin_mode, self.account.current_balance
        )

        pos = OpenPosition(
            position_id=pos_id,
            account_id=self.account.account_id,
            symbol=symbol,
            direction=direction,
            order_type=order_type,
            entry_price=fill_price,
            base_units=base_units,
            lots=lots,
            leverage=leverage,
            margin_used=margin_usd,
            margin_mode=margin_mode,
            entry_ts=int(replay_ts),
            timeframe=timeframe,
            initial_stop_loss=stop_loss,
            stop_loss=stop_loss,
            take_profit=take_profit,
            trailing_stop_distance=trailing_stop_distance,
            best_price_seen=fill_price,
            opening_fee=opening_fee,
            spread_cost=spread_cost,
            slippage_cost=slip_cost,
            liquidation_price=liq_price,
        )
        self.positions.append(pos)
        return pos

    def close_position(
        self,
        position_id: str,
        exit_mark_price: Decimal,
        replay_ts: int,
        reason: str = "MANUAL",
        close_fraction: Decimal = Decimal("1"),
        session_id: str = "local",
        update_interval: str = "SAME_AS_TF",
        apply_exit_costs: bool = True,
    ) -> TradeRecord:
        pos = next((p for p in self.positions if p.position_id == position_id), None)
        if pos is None:
            raise ValueError(f"Position not found: {position_id}")

        frac = D(close_fraction)
        if frac <= 0 or frac > 1:
            raise ValueError("close_fraction must be in (0, 1]")

        spec = get_instrument(pos.symbol)
        if apply_exit_costs and (reason == "MANUAL" or reason in COSTED_EXIT_REASONS):
            exit_price, half_spread, slip = apply_execution_costs(spec, pos.direction, D(exit_mark_price), self.slippage_bps, is_entry=False)
        else:
            exit_price = D(exit_mark_price)
            half_spread = Decimal("0")
            slip = Decimal("0")

        close_units = pos.base_units * frac
        close_lots = pos.lots * frac
        close_margin = round_money(pos.margin_used * frac)
        alloc_open_fee = round_money(pos.opening_fee * frac)
        alloc_spread = round_money(pos.spread_cost * frac + (half_spread * close_units / (exit_price if spec.quote_currency != "USD" else Decimal("1"))))
        alloc_slip = round_money(pos.slippage_cost * frac + (slip * close_units / (exit_price if spec.quote_currency != "USD" else Decimal("1"))))

        gross_pnl = compute_gross_pnl_usd(spec, pos.direction, pos.entry_price, exit_price, close_units)
        close_notional = close_margin * pos.leverage
        closing_fee = round_money(close_notional * self._commission_rate(spec))
        if "LIQUIDATION" in reason:
            closing_fee = round_money(closing_fee + close_margin * Decimal("0.005"))

        # Balance already deducted opening_fee on entry — never double-count!
        trade_id = f"TRD-{uuid.uuid4().hex[:8].upper()}"
        self.account.record_ledger(replay_ts, "REALIZED_PNL", round_money(gross_pnl), trade_id, f"Close {pos.symbol} ({reason})")
        if closing_fee > 0:
            self.account.record_ledger(replay_ts, "CLOSING_FEE", -closing_fee, trade_id, f"Closing fee {pos.symbol}")

        net_pnl = round_money(gross_pnl - alloc_open_fee - closing_fee)
        ret_pct = float(round((net_pnl / close_margin) * Decimal("100"), 2)) if close_margin > 0 else 0.0
        iso_date = datetime.fromtimestamp(replay_ts, tz=timezone.utc).strftime("%Y-%m-%d")

        rec = TradeRecord(
            trade_id=trade_id,
            account_id=self.account.account_id,
            instrument=pos.symbol,
            asset_category=spec.asset_category,
            direction=pos.direction,
            order_type=pos.order_type,
            entry_price=float(pos.entry_price),
            exit_price=float(exit_price),
            entry_timestamp=pos.entry_ts,
            exit_timestamp=int(replay_ts),
            position_size=float(round(close_units, 6)),
            lot_size=float(round(close_lots, 4)),
            contract_quantity=float(round(close_lots, 4)),
            leverage=float(pos.leverage),
            margin_used=float(close_margin),
            initial_stop_loss=float(pos.initial_stop_loss) if pos.initial_stop_loss is not None else None,
            final_stop_loss=float(pos.stop_loss) if pos.stop_loss is not None else None,
            take_profit=float(pos.take_profit) if pos.take_profit is not None else None,
            gross_pnl=float(round_money(gross_pnl)),
            opening_fees=float(alloc_open_fee),
            closing_fees=float(closing_fee),
            spread_cost=float(alloc_spread),
            slippage_cost=float(alloc_slip),
            net_pnl=float(net_pnl),
            return_percentage=ret_pct,
            trade_duration=max(0, int(replay_ts) - pos.entry_ts),
            closing_reason=reason if frac == 1 else f"PARTIAL_{reason}",
            replay_session_id=session_id,
            replay_date=iso_date,
            chart_timeframe=pos.timeframe,
            replay_update_interval=update_interval,
        )
        self.trades.append(rec)

        if frac == 1:
            self.positions.remove(pos)
        else:
            pos.base_units -= close_units
            pos.lots -= close_lots
            pos.margin_used = round_money(pos.margin_used - close_margin)
            pos.opening_fee = round_money(pos.opening_fee - alloc_open_fee)
            pos.spread_cost = round_money(pos.spread_cost - alloc_spread)
            pos.slippage_cost = round_money(pos.slippage_cost - alloc_slip)
        return rec


    def reverse_position(
        self,
        position_id: str,
        mark_price: Decimal,
        replay_ts: int,
        session_id: str = "local",
        update_interval: str = "SAME_AS_TF",
        mark_prices: Optional[Dict[str, Decimal]] = None,
    ) -> dict:
        """Closes an open position at the current historical replay price and immediately opens an opposite position."""
        pos = next((p for p in self.positions if p.position_id == position_id), None)
        if pos is None:
            raise ValueError(f"Position not found: {position_id}")

        sym = pos.symbol
        opp_dir = "SHORT" if pos.direction == "LONG" else "LONG"
        orig_margin = pos.margin_used
        orig_lev = pos.leverage
        orig_mode = pos.margin_mode
        orig_tf = pos.timeframe

        closed_trade = self.close_position(
            position_id=position_id,
            exit_mark_price=D(mark_price),
            replay_ts=replay_ts,
            reason="REVERSAL",
            close_fraction=Decimal("1"),
            session_id=session_id,
            update_interval=update_interval,
        )
        new_pos = self._open_position(
            symbol=sym,
            direction=opp_dir,
            order_type="MARKET",
            sizing_mode="MARGIN",
            size_value=orig_margin,
            leverage=orig_lev,
            exec_price=D(mark_price),
            replay_ts=replay_ts,
            timeframe=orig_tf,
            margin_mode=orig_mode,
            stop_loss=None,
            take_profit=None,
            trailing_stop_distance=None,
            mark_prices=mark_prices,
        )
        return {"closed_trade": closed_trade.to_dict(), "new_position": new_pos.to_dict(D(mark_price))}

    def evaluate_bar(
        self,
        symbol: str,
        bar: dict,
        mark_prices: Dict[str, Decimal],
        session_id: str = "local",
        update_interval: str = "SAME_AS_TF",
    ) -> List[TradeRecord]:
        """
        Deterministic intrabar event evaluation sequence:
        1. Evaluate pending LIMIT / STOP / STOP_LIMIT triggers.
        2. Update trailing stops on open positions.
        3. Evaluate conservative exit priority: SIMULATED_LIQUIDATION -> STOP_LOSS -> TAKE_PROFIT.
        4. Check Cross-Margin account-level liquidation (equity <= total maintenance margin).
        """
        closed: List[TradeRecord] = []
        high_d = D(bar["high"])
        low_d = D(bar["low"])
        close_d = D(bar["close"])
        open_d = D(bar.get("open", bar["close"]))
        ts = int(bar["time"])
        mark_prices[symbol] = close_d

        # 1. Pending orders
        for order in list(self.pending_orders):
            if order.symbol != symbol:
                continue
            exec_px = check_order_trigger(order, high_d, low_d)
            if exec_px is not None:
                self.pending_orders.remove(order)
                order.status = "FILLED"
                try:
                    self._open_position(
                        symbol=order.symbol,
                        direction=order.direction,
                        order_type=order.order_type,
                        sizing_mode=order.sizing_mode,
                        size_value=order.size_value,
                        leverage=order.leverage,
                        exec_price=exec_px,
                        replay_ts=ts,
                        timeframe=order.timeframe,
                        margin_mode=order.margin_mode,
                        stop_loss=order.stop_loss,
                        take_profit=order.take_profit,
                        trailing_stop_distance=order.trailing_stop_distance,
                        mark_prices=mark_prices,
                    )
                except ValueError:
                    order.status = "CANCELLED"
                    self.cancelled_orders.append(order)

        # 2 & 3. Open positions (Liquidation -> Existing SL -> Existing TP conservative priority, then update trailing stop)
        for pos in list(self.positions):
            if pos.symbol != symbol:
                continue

            if pos.margin_mode == "ISOLATED" and pos.liquidation_price is not None:
                if (pos.direction == "LONG" and low_d <= pos.liquidation_price) or (
                    pos.direction == "SHORT" and high_d >= pos.liquidation_price
                ):
                    closed.append(
                        self.close_position(pos.position_id, pos.liquidation_price, ts, "SIMULATED_LIQUIDATION", session_id=session_id, update_interval=update_interval, apply_exit_costs=False)
                    )
                    continue

            if pos.stop_loss is not None:
                if (pos.direction == "LONG" and low_d <= pos.stop_loss) or (
                    pos.direction == "SHORT" and high_d >= pos.stop_loss
                ):
                    if self.realistic_exits:
                        closed.append(self._realistic_stop_exit(pos, open_d, ts, session_id, update_interval))
                    else:
                        closed.append(
                            self.close_position(pos.position_id, pos.stop_loss, ts, "STOP_LOSS", session_id=session_id, update_interval=update_interval, apply_exit_costs=False)
                        )
                    continue

            # Multiple SL bracket levels (checked before TP for conservative priority)
            pos_closed_completely = False
            for bl in [b for b in pos.bracket_levels if not b.executed and b.kind == "SL"]:
                if (pos.direction == "LONG" and low_d <= bl.price) or (pos.direction == "SHORT" and high_d >= bl.price):
                    bl.executed = True
                    frac = min(Decimal("1"), bl.qty_pct / Decimal("100"))
                    closed.append(
                        self.close_position(pos.position_id, bl.price, ts, "STOP_LOSS", close_fraction=frac, session_id=session_id, update_interval=update_interval, apply_exit_costs=False)
                    )
                    if pos not in self.positions:
                        pos_closed_completely = True
                        break
            if pos_closed_completely:
                continue

            # Multiple TP bracket levels (partial exits like TradingView Paper Trading)
            for bl in [b for b in pos.bracket_levels if not b.executed and b.kind == "TP"]:
                if (pos.direction == "LONG" and high_d >= bl.price) or (pos.direction == "SHORT" and low_d <= bl.price):
                    bl.executed = True
                    frac = min(Decimal("1"), bl.qty_pct / Decimal("100"))
                    closed.append(
                        self.close_position(pos.position_id, bl.price, ts, "TAKE_PROFIT", close_fraction=frac, session_id=session_id, update_interval=update_interval, apply_exit_costs=False)
                    )
                    if pos not in self.positions:
                        pos_closed_completely = True
                        break
            if pos_closed_completely:
                continue

            if pos.take_profit is not None:
                if (pos.direction == "LONG" and high_d >= pos.take_profit) or (
                    pos.direction == "SHORT" and low_d <= pos.take_profit
                ):
                    if self.realistic_exits:
                        # Limit-style exit: fills at the level, or at the open if the bar gapped through it.
                        gapped = (pos.direction == "LONG" and open_d > pos.take_profit) or (pos.direction == "SHORT" and open_d < pos.take_profit)
                        fill_px = open_d if gapped else pos.take_profit
                        closed.append(
                            self.close_position(pos.position_id, fill_px, ts, "TAKE_PROFIT", session_id=session_id, update_interval=update_interval, apply_exit_costs=False)
                        )
                    else:
                        closed.append(
                            self.close_position(pos.position_id, pos.take_profit, ts, "TAKE_PROFIT", session_id=session_id, update_interval=update_interval, apply_exit_costs=False)
                        )
                    continue

            # Position survived current bar -> advance trailing stop for subsequent bars
            pos.update_trailing_stop(high_d, low_d)

        # 4. Cross-margin account-level liquidation check
        cross_positions = [p for p in self.positions if p.margin_mode == "CROSS"]
        if cross_positions:
            total_maint = sum(
                (p.margin_used * p.leverage * D(get_instrument(p.symbol).maintenance_margin_rate) for p in cross_positions),
                Decimal("0"),
            )
            if self.equity(mark_prices) <= total_maint:
                for p in list(cross_positions):
                    exit_px = mark_prices.get(p.symbol, p.entry_price)
                    closed.append(
                        self.close_position(p.position_id, exit_px, ts, "SIMULATED_CROSS_LIQUIDATION", session_id=session_id, update_interval=update_interval, apply_exit_costs=False)
                    )
        return closed

    def _realistic_stop_exit(self, pos, open_d: Decimal, ts: int, session_id: str, update_interval: str) -> TradeRecord:
        """Stop-market exit: a bar that opens through the stop fills at the open (worse than the stop),
        otherwise at the stop. Adverse slippage and spread are then applied to the fill."""
        stop = pos.stop_loss
        gapped = (pos.direction == "LONG" and open_d < stop) or (pos.direction == "SHORT" and open_d > stop)
        base = open_d if gapped else stop
        return self.close_position(pos.position_id, base, ts, "STOP_LOSS", session_id=session_id, update_interval=update_interval, apply_exit_costs=True)

    def rewind_to(self, cursor_ts: int) -> dict:
        """
        Make the account consistent with a replay cursor that jumped to cursor_ts.

        Open positions and pending orders belong to the previous timeline. The bars between their
        entry and the new cursor were never evaluated, so they cannot be carried over and are cleared.
        Closed trades are kept only if they finished at or before cursor_ts; trades that closed after
        the new cursor did not happen yet on this timeline and are removed. Balance and ledger are
        rebuilt from the surviving trades.
        """
        cursor = int(cursor_ts)
        cleared_positions = len(self.positions)
        cleared_pending = len(self.pending_orders)
        removed_trades = [t for t in self.trades if int(t.exit_timestamp) > cursor]
        self.trades = [t for t in self.trades if int(t.exit_timestamp) <= cursor]
        self.positions = []
        self.pending_orders = []
        self.cancelled_orders = [o for o in self.cancelled_orders if int(o.placed_ts) <= cursor]
        self.account.rebuild_from_trades(self.trades)
        return {
            "cleared_positions": cleared_positions,
            "cleared_pending_orders": cleared_pending,
            "removed_trades": len(removed_trades),
        }

    def analytics(self, mark_prices: Dict[str, Decimal]) -> dict:
        return compute_performance_analytics(
            initial_capital=float(self.account.initial_capital),
            current_balance=float(self.account.current_balance),
            unrealized_pnl=float(round_money(self.unrealized_pnl(mark_prices))),
            used_margin=float(round_money(self.used_margin())),
            trades=self.trades,
        )

    def snapshot(self) -> dict:
        return {
            "slippage_bps": str(self.slippage_bps),
            "account": self.account.snapshot(),
            "positions": [p.snapshot() for p in self.positions],
            "pending_orders": [o.snapshot() for o in self.pending_orders],
            "cancelled_orders": [o.snapshot() for o in self.cancelled_orders],
            "trades": [t.to_dict() for t in self.trades],
        }

    @classmethod
    def from_snapshot(cls, snap: dict) -> "PaperTradingEngine":
        acc = TradingAccount.from_snapshot(snap["account"])
        eng = cls(initial_capital=acc.initial_capital, account_name=acc.name, slippage_bps=Decimal(snap["slippage_bps"]))
        eng.account = acc
        eng.positions = [OpenPosition.from_snapshot(p) for p in snap["positions"]]
        eng.pending_orders = [PendingOrder.from_snapshot(o) for o in snap["pending_orders"]]
        eng.cancelled_orders = [PendingOrder.from_snapshot(o) for o in snap["cancelled_orders"]]
        eng.trades = [TradeRecord(**t) for t in snap["trades"]]
        return eng
