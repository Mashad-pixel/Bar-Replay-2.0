"""Portfolio risk attribution for open paper positions.

Model (parametric, variance-covariance):
  - Each symbol has a signed USD exposure x_i (LONG positive, SHORT negative,
    same-symbol positions netted).
  - S is the sample covariance of per-bar simple returns of the symbols' closes,
    measured on the chart timeframe and only over bars visible at the replay clock.
  - One-bar profit-and-loss volatility of the book is sigma_p = sqrt(x' S x).
  - Euler's theorem splits sigma_p exactly into per-symbol contributions
    x_i * (S x)_i / sigma_p, which sum to sigma_p.
  - One-bar 95% VaR = 1.645 * sigma_p (normal assumption, zero mean).

All volatilities and VaR figures are USD per one bar of the chart timeframe.
This explains where existing risk comes from. It is not a forecast and not a
margin or liquidation rule.
"""

import math
from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Mapping, Optional, Tuple

import numpy as np
import pandas as pd

from ..market_data.instruments import get_instrument

Z_95 = 1.6448536269514722
DEFAULT_LOOKBACK = 200
MIN_LOOKBACK = 30
MAX_LOOKBACK = 2000
MIN_OBSERVATIONS = 30
METHOD = "parametric variance-covariance, normal assumption"


@dataclass
class AlignedBook:
    symbols: List[str]
    x: np.ndarray          # signed USD exposure per symbol, same order as symbols
    returns: pd.DataFrame  # per-bar simple returns, columns = symbols, inner-joined on time


def position_notional_usd(base_currency: str, quote_currency: str, base_units: float, mark_price: float) -> float:
    """USD value of a position at the mark price.

    USD-base pairs (USD/JPY, USD/INR, USD/CHF) are sized in USD already.
    USD-quote instruments are base units times price.
    Anything else cannot be valued in USD without an extra FX feed, so it raises.
    """
    if base_currency == "USD":
        return abs(float(base_units))
    if quote_currency == "USD":
        return abs(float(base_units) * float(mark_price))
    raise ValueError(f"Cannot value {base_currency}/{quote_currency} in USD for risk attribution")


def position_exposures(positions: Iterable[Any], mark_prices: Mapping[str, Any]) -> Tuple[Dict[str, float], List[str]]:
    """Signed USD exposure per symbol for open positions, plus warnings for any skipped position."""
    exposures: Dict[str, float] = {}
    warnings: List[str] = []
    for p in positions:
        spec = get_instrument(p.symbol)
        mark = float(mark_prices.get(p.symbol, p.entry_price))
        try:
            notional = position_notional_usd(spec.base_currency, spec.quote_currency, float(p.base_units), mark)
        except ValueError as exc:
            warnings.append(str(exc))
            continue
        sign = 1.0 if p.direction == "LONG" else -1.0
        exposures[p.symbol] = exposures.get(p.symbol, 0.0) + sign * notional
    return exposures, warnings


def load_book(
    exposures: Mapping[str, float],
    closes: Mapping[str, pd.Series],
    lookback: int = DEFAULT_LOOKBACK,
    min_observations: int = MIN_OBSERVATIONS,
) -> Tuple[str, Dict[str, Any], Optional[AlignedBook]]:
    """Aligns closes into per-bar returns for the book. Returns (status, extras, book).

    status is "ok" with a populated book, or one of no_positions, missing_history,
    insufficient_data with explanatory extras and book=None.
    """
    live = {s: float(x) for s, x in exposures.items() if abs(float(x)) > 1e-12}
    if not live:
        return "no_positions", {}, None

    symbols = sorted(live)
    missing = [s for s in symbols if s not in closes or len(closes[s]) < 2]
    if missing:
        return "missing_history", {"missing_symbols": missing}, None

    prices = pd.concat([closes[s].astype("float64").rename(s) for s in symbols], axis=1, join="inner")
    prices = prices.sort_index().replace([np.inf, -np.inf], np.nan).dropna().tail(lookback + 1)
    returns = prices.pct_change().replace([np.inf, -np.inf], np.nan).dropna()
    n_obs = int(len(returns))
    if n_obs < min_observations:
        return "insufficient_data", {"observations": n_obs, "warnings": [f"Need at least {min_observations} aligned bars, have {n_obs}."]}, None

    x = np.array([live[s] for s in symbols], dtype=float)
    return "ok", {}, AlignedBook(symbols=symbols, x=x, returns=returns)


def _empty_result(status: str, timeframe: str, warnings: List[str], **extra: Any) -> Dict[str, Any]:
    out: Dict[str, Any] = {
        "status": status,
        "method": METHOD,
        "timeframe": timeframe,
        "observations": 0,
        "portfolio": None,
        "positions": [],
        "correlation": {},
        "warnings": warnings,
    }
    out.update(extra)
    return out


def compute_risk_attribution(
    exposures: Mapping[str, float],
    closes: Mapping[str, pd.Series],
    *,
    equity_usd: Optional[float] = None,
    lookback: int = DEFAULT_LOOKBACK,
    timeframe: str = "",
    min_observations: int = MIN_OBSERVATIONS,
) -> Dict[str, Any]:
    """Decomposes the book's one-bar risk by symbol.

    exposures: signed USD exposure per symbol (see position_exposures).
    closes: close-price series per symbol, indexed by bar time, oldest first.
    """
    warnings: List[str] = []
    status, extras, book = load_book(exposures, closes, lookback, min_observations)
    if status != "ok":
        return _empty_result(status, timeframe, list(extras.pop("warnings", [])), **extras)
    assert book is not None
    symbols, x, returns = book.symbols, book.x, book.returns
    n_obs = int(len(returns))

    cov = np.atleast_2d(np.cov(returns.to_numpy(), rowvar=False, ddof=1))
    sx = cov @ x
    var_p = max(float(x @ sx), 0.0)
    sigma_p = math.sqrt(var_p)

    if sigma_p > 0:
        component = x * sx / sigma_p
    else:
        component = np.zeros_like(x)
        warnings.append("Portfolio volatility is zero over the window, so risk shares are undefined.")
    standalone = np.abs(x) * np.sqrt(np.clip(np.diag(cov), 0.0, None))

    gross = float(np.abs(x).sum())
    net = float(x.sum())
    diversification = float(standalone.sum() / sigma_p) if sigma_p > 0 else None

    rows = []
    for i, s in enumerate(symbols):
        share = float(component[i] / sigma_p) if sigma_p > 0 else 0.0
        rows.append({
            "symbol": s,
            "direction": "LONG" if x[i] > 0 else "SHORT",
            "exposure_usd": round(float(x[i]), 2),
            "share_of_gross_exposure_pct": round(abs(float(x[i])) / gross * 100.0, 2) if gross > 0 else 0.0,
            "standalone_volatility_usd": round(float(standalone[i]), 2),
            "risk_contribution_usd": round(float(component[i]), 2),
            "risk_contribution_pct": round(share * 100.0, 2),
        })
    rows.sort(key=lambda r: abs(r["risk_contribution_pct"]), reverse=True)

    correlation: Dict[str, Dict[str, Optional[float]]] = {}
    if len(symbols) >= 2:
        corr = returns.corr()
        for a in symbols:
            correlation[a] = {}
            for b in symbols:
                v = corr.loc[a, b]
                correlation[a][b] = None if pd.isna(v) else round(float(v), 3)

    var_95 = Z_95 * sigma_p
    portfolio = {
        "gross_exposure_usd": round(gross, 2),
        "net_exposure_usd": round(net, 2),
        "volatility_usd": round(sigma_p, 2),
        "var_95_usd": round(var_95, 2),
        "var_95_pct_equity": round(var_95 / equity_usd * 100.0, 3) if equity_usd and equity_usd > 0 else None,
        "diversification_ratio": round(diversification, 3) if diversification is not None else None,
        "equity_usd": round(float(equity_usd), 2) if equity_usd is not None else None,
    }
    return {
        "status": "ok",
        "method": METHOD,
        "timeframe": timeframe,
        "lookback_bars": int(lookback),
        "observations": n_obs,
        "portfolio": portfolio,
        "positions": rows,
        "correlation": correlation,
        "warnings": warnings,
    }
