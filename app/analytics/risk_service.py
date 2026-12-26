"""Connects the risk models to a live replay engine. Route handlers stay thin."""

from typing import Any, Dict, Optional

from .monte_carlo import run_monte_carlo
from .risk_alerts import RiskLimits, build_alerts
from .risk_attribution import compute_risk_attribution, load_book, position_exposures


def _window(eng) -> tuple:
    timeframe = eng.clock.chart_timeframe if eng.clock else ""
    equity = float(eng.trading.equity(eng.mark_prices))
    return timeframe, equity


def attribution_for_engine(eng, lookback: int) -> Dict[str, Any]:
    if eng.clock is None:
        return {"status": "no_replay", "timeframe": "", "observations": 0, "portfolio": None, "positions": [], "correlation": {}, "warnings": []}
    timeframe, equity = _window(eng)
    exposures, warnings = position_exposures(eng.trading.positions, eng.mark_prices)
    closes = eng.get_close_history(sorted(exposures), lookback)
    result = compute_risk_attribution(exposures, closes, equity_usd=equity, lookback=lookback, timeframe=timeframe)
    result["warnings"] = warnings + result["warnings"]
    return result


def alerts_for_engine(eng, lookback: int, limits: RiskLimits) -> Dict[str, Any]:
    attribution = attribution_for_engine(eng, lookback)
    analytics = eng.trading.analytics(eng.mark_prices) if eng.clock else None
    out = build_alerts(attribution, analytics, limits)
    out["timeframe"] = attribution.get("timeframe", "")
    return out


def monte_carlo_for_engine(
    eng,
    lookback: int,
    horizon: int,
    paths: int,
    method: str,
    seed: Optional[int],
) -> Dict[str, Any]:
    if eng.clock is None:
        return {"status": "no_replay", "timeframe": "", "paths": 0}
    timeframe, equity = _window(eng)
    exposures, warnings = position_exposures(eng.trading.positions, eng.mark_prices)
    closes = eng.get_close_history(sorted(exposures), lookback)
    status, extras, book = load_book(exposures, closes, lookback)
    if status != "ok" or book is None:
        return {"status": status, "timeframe": timeframe, "paths": 0, **{k: v for k, v in extras.items() if k != "warnings"}, "warnings": warnings + extras.get("warnings", [])}
    pnl_history = book.returns.to_numpy() @ book.x
    result = run_monte_carlo(pnl_history, horizon=horizon, paths=paths, method=method, seed=seed, equity_usd=equity)
    result.update({"status": "ok", "timeframe": timeframe, "lookback_bars": lookback, "symbols": book.symbols, "warnings": warnings})
    return result
