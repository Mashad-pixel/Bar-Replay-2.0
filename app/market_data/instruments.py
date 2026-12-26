from dataclasses import dataclass, asdict
from typing import Dict, List


@dataclass(frozen=True)
class InstrumentSpec:
    symbol: str
    display_name: str
    asset_category: str
    base_currency: str
    quote_currency: str
    price_precision: int
    min_price_increment: str
    contract_size: str
    lot_size: str
    min_order_size: str
    max_order_size: str
    volume_increment: str
    trading_sessions: str
    market_timezone: str
    trading_calendar: str
    spread_assumption: str
    commission_rate: str
    initial_margin_rate: str
    maintenance_margin_rate: str
    volume_type: str  # "tick_volume" or "real_volume"
    dukascopy_symbol: str
    yfinance_ticker: str

    def to_dict(self) -> dict:
        return asdict(self)


DEFAULT_INSTRUMENTS: Dict[str, InstrumentSpec] = {
    "XAU/USD": InstrumentSpec(
        symbol="XAU/USD",
        display_name="Gold Spot / US Dollar",
        asset_category="Metals",
        base_currency="XAU",
        quote_currency="USD",
        price_precision=2,
        min_price_increment="0.01",
        contract_size="100",
        lot_size="100",
        min_order_size="0.01",
        max_order_size="500",
        volume_increment="0.01",
        trading_sessions="Sun 22:00 - Fri 21:00 UTC (Daily break 21:00-22:00 UTC)",
        market_timezone="UTC",
        trading_calendar="LBMA_OTC_23X5",
        spread_assumption="0.25",
        commission_rate="0.0002",
        initial_margin_rate="0.01",
        maintenance_margin_rate="0.005",
        volume_type="tick_volume",
        dukascopy_symbol="XAU/USD",
        yfinance_ticker="GC=F",
    ),
    "XAG/USD": InstrumentSpec(
        symbol="XAG/USD",
        display_name="Silver Spot / US Dollar",
        asset_category="Metals",
        base_currency="XAG",
        quote_currency="USD",
        price_precision=3,
        min_price_increment="0.001",
        contract_size="5000",
        lot_size="5000",
        min_order_size="0.01",
        max_order_size="200",
        volume_increment="0.01",
        trading_sessions="Sun 22:00 - Fri 21:00 UTC (Daily break 21:00-22:00 UTC)",
        market_timezone="UTC",
        trading_calendar="LBMA_OTC_23X5",
        spread_assumption="0.025",
        commission_rate="0.0002",
        initial_margin_rate="0.01",
        maintenance_margin_rate="0.005",
        volume_type="tick_volume",
        dukascopy_symbol="XAG/USD",
        yfinance_ticker="SI=F",
    ),
    "USOIL": InstrumentSpec(
        symbol="USOIL",
        display_name="US WTI Crude Oil",
        asset_category="Energy",
        base_currency="BBL",
        quote_currency="USD",
        price_precision=3,
        min_price_increment="0.001",
        contract_size="1000",
        lot_size="1000",
        min_order_size="0.01",
        max_order_size="200",
        volume_increment="0.01",
        trading_sessions="Sun 22:00 - Fri 21:00 UTC (Daily break 21:00-22:00 UTC)",
        market_timezone="America/New_York",
        trading_calendar="NYMEX_23X5",
        spread_assumption="0.030",
        commission_rate="0.0003",
        initial_margin_rate="0.02",
        maintenance_margin_rate="0.01",
        volume_type="tick_volume",
        dukascopy_symbol="LIGHT.CMD/USD",
        yfinance_ticker="CL=F",
    ),
    "EUR/USD": InstrumentSpec(
        symbol="EUR/USD",
        display_name="Euro / US Dollar",
        asset_category="Forex",
        base_currency="EUR",
        quote_currency="USD",
        price_precision=5,
        min_price_increment="0.00001",
        contract_size="100000",
        lot_size="100000",
        min_order_size="0.01",
        max_order_size="500",
        volume_increment="0.01",
        trading_sessions="Sun 22:00 - Fri 22:00 UTC",
        market_timezone="UTC",
        trading_calendar="FX_24X5",
        spread_assumption="0.00010",
        commission_rate="0.0001",
        initial_margin_rate="0.01",
        maintenance_margin_rate="0.005",
        volume_type="tick_volume",
        dukascopy_symbol="EUR/USD",
        yfinance_ticker="EURUSD=X",
    ),
    "GBP/USD": InstrumentSpec(
        symbol="GBP/USD",
        display_name="British Pound / US Dollar",
        asset_category="Forex",
        base_currency="GBP",
        quote_currency="USD",
        price_precision=5,
        min_price_increment="0.00001",
        contract_size="100000",
        lot_size="100000",
        min_order_size="0.01",
        max_order_size="500",
        volume_increment="0.01",
        trading_sessions="Sun 22:00 - Fri 22:00 UTC",
        market_timezone="UTC",
        trading_calendar="FX_24X5",
        spread_assumption="0.00012",
        commission_rate="0.0001",
        initial_margin_rate="0.01",
        maintenance_margin_rate="0.005",
        volume_type="tick_volume",
        dukascopy_symbol="GBP/USD",
        yfinance_ticker="GBPUSD=X",
    ),
    "USD/JPY": InstrumentSpec(
        symbol="USD/JPY",
        display_name="US Dollar / Japanese Yen",
        asset_category="Forex",
        base_currency="USD",
        quote_currency="JPY",
        price_precision=3,
        min_price_increment="0.001",
        contract_size="100000",
        lot_size="100000",
        min_order_size="0.01",
        max_order_size="500",
        volume_increment="0.01",
        trading_sessions="Sun 22:00 - Fri 22:00 UTC",
        market_timezone="Asia/Tokyo",
        trading_calendar="FX_24X5",
        spread_assumption="0.012",
        commission_rate="0.0001",
        initial_margin_rate="0.01",
        maintenance_margin_rate="0.005",
        volume_type="tick_volume",
        dukascopy_symbol="USD/JPY",
        yfinance_ticker="USDJPY=X",
    ),
    "AUD/USD": InstrumentSpec(
        symbol="AUD/USD",
        display_name="Australian Dollar / US Dollar",
        asset_category="Forex",
        base_currency="AUD",
        quote_currency="USD",
        price_precision=5,
        min_price_increment="0.00001",
        contract_size="100000",
        lot_size="100000",
        min_order_size="0.01",
        max_order_size="500",
        volume_increment="0.01",
        trading_sessions="Sun 22:00 - Fri 22:00 UTC",
        market_timezone="Australia/Sydney",
        trading_calendar="FX_24X5",
        spread_assumption="0.00012",
        commission_rate="0.0001",
        initial_margin_rate="0.01",
        maintenance_margin_rate="0.005",
        volume_type="tick_volume",
        dukascopy_symbol="AUD/USD",
        yfinance_ticker="AUDUSD=X",
    ),
    "USD/INR": InstrumentSpec(
        symbol="USD/INR",
        display_name="US Dollar / Indian Rupee",
        asset_category="Forex",
        base_currency="USD",
        quote_currency="INR",
        price_precision=4,
        min_price_increment="0.0001",
        contract_size="100000",
        lot_size="100000",
        min_order_size="0.01",
        max_order_size="200",
        volume_increment="0.01",
        trading_sessions="Mon-Fri 03:30 - 11:30 UTC (NSE/Interbank)",
        market_timezone="Asia/Kolkata",
        trading_calendar="INR_INTERBANK",
        spread_assumption="0.0150",
        commission_rate="0.00015",
        initial_margin_rate="0.02",
        maintenance_margin_rate="0.01",
        volume_type="tick_volume",
        dukascopy_symbol="USD/INR",
        yfinance_ticker="USDINR=X",
    ),
    "USD/CHF": InstrumentSpec(
        symbol="USD/CHF",
        display_name="US Dollar / Swiss Franc",
        asset_category="Forex",
        base_currency="USD",
        quote_currency="CHF",
        price_precision=5,
        min_price_increment="0.00001",
        contract_size="100000",
        lot_size="100000",
        min_order_size="0.01",
        max_order_size="500",
        volume_increment="0.01",
        trading_sessions="Sun 22:00 - Fri 22:00 UTC",
        market_timezone="Europe/Zurich",
        trading_calendar="FX_24X5",
        spread_assumption="0.00014",
        commission_rate="0.0001",
        initial_margin_rate="0.01",
        maintenance_margin_rate="0.005",
        volume_type="tick_volume",
        dukascopy_symbol="USD/CHF",
        yfinance_ticker="USDCHF=X",
    ),
    "NZD/USD": InstrumentSpec(
        symbol="NZD/USD",
        display_name="New Zealand Dollar / US Dollar",
        asset_category="Forex",
        base_currency="NZD",
        quote_currency="USD",
        price_precision=5,
        min_price_increment="0.00001",
        contract_size="100000",
        lot_size="100000",
        min_order_size="0.01",
        max_order_size="500",
        volume_increment="0.01",
        trading_sessions="Sun 22:00 - Fri 22:00 UTC",
        market_timezone="Pacific/Auckland",
        trading_calendar="FX_24X5",
        spread_assumption="0.00015",
        commission_rate="0.0001",
        initial_margin_rate="0.01",
        maintenance_margin_rate="0.005",
        volume_type="tick_volume",
        dukascopy_symbol="NZD/USD",
        yfinance_ticker="NZDUSD=X",
    ),
    "NAS100": InstrumentSpec(
        symbol="NAS100",
        display_name="Nasdaq 100 Index",
        asset_category="Indices",
        base_currency="NDX",
        quote_currency="USD",
        price_precision=2,
        min_price_increment="0.25",
        contract_size="1",
        lot_size="1",
        min_order_size="0.1",
        max_order_size="500",
        volume_increment="0.1",
        trading_sessions="Sun 23:00 - Fri 22:00 UTC (Daily break 22:00-23:00 UTC)",
        market_timezone="America/New_York",
        trading_calendar="CME_INDEX_23X5",
        spread_assumption="1.50",
        commission_rate="0.0001",
        initial_margin_rate="0.02",
        maintenance_margin_rate="0.01",
        volume_type="tick_volume",
        dukascopy_symbol="USATECH.IDX/USD",
        yfinance_ticker="NQ=F",
    ),
}


class InstrumentRegistry:
    """Modular registry allowing additional instruments without modifying replay engine."""

    def __init__(self):
        self._specs: Dict[str, InstrumentSpec] = dict(DEFAULT_INSTRUMENTS)

    def get(self, symbol: str) -> InstrumentSpec:
        norm = symbol.strip().upper().replace("-", "/")
        if norm not in self._specs:
            raise ValueError(f"Unsupported instrument '{symbol}'. Never substituting unrelated symbols.")
        return self._specs[norm]

    def register(self, spec: InstrumentSpec) -> InstrumentSpec:
        norm = spec.symbol.strip().upper()
        self._specs[norm] = spec
        return spec

    def list_all(self) -> List[InstrumentSpec]:
        return list(self._specs.values())


registry = InstrumentRegistry()


def get_instrument(symbol: str) -> InstrumentSpec:
    return registry.get(symbol)


def safe_filename(symbol: str) -> str:
    return symbol.strip().upper().replace("/", "_")
