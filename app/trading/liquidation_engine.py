from decimal import Decimal, ROUND_HALF_UP
from ..market_data.instruments import InstrumentSpec

D = lambda x: Decimal(str(x))


def compute_simulated_liquidation_price(
    spec: InstrumentSpec,
    direction: str,
    entry_price: Decimal,
    leverage: Decimal,
    margin_used: Decimal,
    margin_mode: str,
    account_balance: Decimal,
) -> Decimal:
    """
    Simulated liquidation price using configurable per-instrument maintenance margin
    and closing commission assumptions.
    NOTE: Explicitly simulated — high leverage (e.g., 1000x) is a simulation setting.
    """
    mmr = D(spec.maintenance_margin_rate)
    fee_rate = D(spec.commission_rate)
    notional = margin_used * leverage
    if notional <= 0:
        return Decimal("0")

    effective_margin = margin_used if margin_mode.upper() == "ISOLATED" else max(margin_used, account_balance)
    maint_req = notional * mmr
    est_close_fee = notional * fee_rate
    buffer_ratio = max(Decimal("0.0001"), (effective_margin - maint_req - est_close_fee) / notional)

    if direction.upper() == "LONG":
        liq = entry_price * (Decimal("1") - buffer_ratio)
    else:
        liq = entry_price * (Decimal("1") + buffer_ratio)

    tick = D(spec.min_price_increment)
    return max(Decimal("0"), liq.quantize(tick, rounding=ROUND_HALF_UP))
