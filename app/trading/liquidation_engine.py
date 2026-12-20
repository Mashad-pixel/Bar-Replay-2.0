from decimal import Decimal, ROUND_HALF_UP
from typing import Optional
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
) -> Optional[Decimal]:
    """
    Simulated liquidation price using configurable per-instrument maintenance margin
    and closing commission assumptions.
    Returns None when liquidation is not reachable (e.g. a cross-margin LONG whose
    account balance exceeds full notional exposure + maintenance + closing fee, so
    price would have to drop below 0).
    """
    mmr = D(spec.maintenance_margin_rate)
    fee_rate = D(spec.commission_rate)
    notional = margin_used * leverage
    if notional <= 0 or entry_price <= 0:
        return None

    effective_margin = margin_used if margin_mode.upper() == "ISOLATED" else max(margin_used, account_balance)
    maint_req = notional * mmr
    est_close_fee = notional * fee_rate
    raw_buffer = (effective_margin - maint_req - est_close_fee) / notional

    if direction.upper() == "LONG" and raw_buffer >= Decimal("1"):
        return None

    buffer_ratio = max(Decimal("0.0001"), raw_buffer)
    if direction.upper() == "LONG":
        liq = entry_price * (Decimal("1") - buffer_ratio)
    else:
        liq = entry_price * (Decimal("1") + buffer_ratio)

    if liq <= Decimal("0"):
        return None

    tick = D(spec.min_price_increment)
    quantized = liq.quantize(tick, rounding=ROUND_HALF_UP)
    return quantized if quantized > Decimal("0") else None
