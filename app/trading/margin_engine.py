from decimal import Decimal, ROUND_HALF_UP
from typing import Tuple
from ..market_data.instruments import InstrumentSpec

D = lambda x: Decimal(str(x))
Q2 = Decimal("0.01")


def round_money(v: Decimal) -> Decimal:
    return v.quantize(Q2, rounding=ROUND_HALF_UP)


def resolve_position_sizing(
    spec: InstrumentSpec,
    mark_price: Decimal,
    leverage: Decimal,
    sizing_mode: str,  # "MARGIN", "LOTS", "UNITS", "CONTRACTS", "NOTIONAL"
    value: Decimal,
) -> Tuple[Decimal, Decimal, Decimal, Decimal]:
    """
    Resolves position sizing cleanly using instrument contract specifications without
    confusing lot size, contract quantity, margin, and notional exposure.

    Returns: (margin_usd, notional_usd, base_units, lots)
    """
    mode = sizing_mode.strip().upper()
    val = D(value)
    lev = D(leverage)
    price = D(mark_price)
    contract_sz = D(spec.contract_size)

    if val <= 0:
        raise ValueError("Order size / margin must be strictly positive (zero or negative is not allowed).")
    if lev < Decimal("1") or lev > Decimal("1000"):
        raise ValueError("Leverage must be between 1x and 1000x.")
    if price <= 0:
        raise ValueError("Market price must be positive.")

    if mode == "MARGIN":
        margin_usd = round_money(val)
        notional_usd = margin_usd * lev
        base_units = (notional_usd / price) if spec.quote_currency == "USD" else notional_usd
        lots = base_units / contract_sz
    elif mode == "NOTIONAL":
        notional_usd = val
        margin_usd = round_money(notional_usd / lev)
        base_units = (notional_usd / price) if spec.quote_currency == "USD" else notional_usd
        lots = base_units / contract_sz
    elif mode in ("LOTS", "CONTRACTS"):
        lots = val
        base_units = lots * contract_sz
        notional_usd = (base_units * price) if spec.quote_currency == "USD" else base_units
        margin_usd = round_money(notional_usd / lev)
    elif mode == "UNITS":
        base_units = val
        lots = base_units / contract_sz
        notional_usd = (base_units * price) if spec.quote_currency == "USD" else base_units
        margin_usd = round_money(notional_usd / lev)
    else:
        raise ValueError(f"Unsupported sizing_mode '{sizing_mode}'")

    if margin_usd <= 0:
        raise ValueError("Calculated required margin must be strictly positive.")
    return margin_usd, notional_usd, base_units, lots
