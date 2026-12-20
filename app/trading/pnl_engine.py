from decimal import Decimal, ROUND_HALF_UP
from ..market_data.instruments import InstrumentSpec

D = lambda x: Decimal(str(x))
Q2 = Decimal("0.01")


def round_money(v: Decimal) -> Decimal:
    return v.quantize(Q2, rounding=ROUND_HALF_UP)


def compute_gross_pnl_usd(
    spec: InstrumentSpec,
    direction: str,
    entry_price: Decimal,
    exit_price: Decimal,
    base_units: Decimal,
) -> Decimal:
    """
    Exact Decimal P&L calculation using instrument-specific quote currency conversion:
    - Linear USD-quoted instruments (XAU/USD, XAG/USD, USOIL, EUR/USD, GBP/USD, AUD/USD, NZD/USD):
      (exit - entry) * base_units
    - USD-base FX pairs (USD/JPY, USD/INR, USD/CHF):
      ((exit - entry) * base_units) / exit_price -> converted accurately into USD account currency.
    """
    diff = (exit_price - entry_price) if direction == "LONG" else (entry_price - exit_price)
    raw = diff * base_units
    if spec.quote_currency != "USD" and exit_price > 0:
        raw = raw / exit_price
    return raw


def apply_execution_costs(
    spec: InstrumentSpec,
    direction: str,
    mark_price: Decimal,
    slippage_bps: Decimal,
    is_entry: bool,
) -> tuple[Decimal, Decimal, Decimal]:
    """Returns (fill_price, half_spread_price, slippage_price)."""
    half_spread = D(spec.spread_assumption) / Decimal("2")
    slip = mark_price * (D(slippage_bps) / Decimal("10000"))
    adverse = half_spread + slip

    # Buying pays ask (+), selling receives bid (-)
    is_buy = (direction == "LONG" and is_entry) or (direction == "SHORT" and not is_entry)
    fill = (mark_price + adverse) if is_buy else (mark_price - adverse)
    tick = D(spec.min_price_increment)
    fill = max(tick, fill.quantize(tick, rounding=ROUND_HALF_UP))
    return fill, half_spread, slip
