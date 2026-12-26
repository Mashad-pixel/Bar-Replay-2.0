"""Evidence-based risk alerts for the open book.

Every alert names the metric, its value, the limit it was compared with, and the
symbols involved. Nothing is generated from language models or guesses.

Severity:
  warning   value above the limit
  critical  value above 1.5x the limit
  info      the risk model could not run, so only that fact is reported
"""

from dataclasses import asdict, dataclass, replace
from typing import Any, Dict, List, Optional

CRITICAL_MULTIPLIER = 1.5


@dataclass(frozen=True)
class RiskLimits:
    max_symbol_exposure_share_pct: float = 60.0   # one symbol's share of gross exposure
    max_symbol_risk_share_pct: float = 70.0       # one symbol's share of 1-bar risk
    max_var_pct_equity: float = 1.0               # one-bar 95% VaR as % of equity
    max_gross_leverage: float = 5.0               # gross exposure / equity
    max_realized_drawdown_pct: float = 10.0       # max drawdown of closed-trade equity curve
    max_pair_correlation: float = 0.9             # same-direction pairs this correlated = stacked risk

    def overridden(self, **kwargs: Optional[float]) -> "RiskLimits":
        clean = {k: v for k, v in kwargs.items() if v is not None}
        return replace(self, **clean) if clean else self


def _severity(value: float, limit: float) -> Optional[str]:
    if value <= limit:
        return None
    return "critical" if value > limit * CRITICAL_MULTIPLIER else "warning"


def _alert(id_: str, severity: str, title: str, detail: str, value: float, limit: float, symbols: List[str]) -> Dict[str, Any]:
    return {
        "id": id_,
        "severity": severity,
        "title": title,
        "detail": detail,
        "value": round(value, 3),
        "limit": round(limit, 3),
        "symbols": symbols,
    }


def build_alerts(
    attribution: Dict[str, Any],
    analytics: Optional[Dict[str, Any]],
    limits: RiskLimits,
) -> Dict[str, Any]:
    """Turns an attribution result (plus realized analytics) into a list of alerts."""
    alerts: List[Dict[str, Any]] = []
    status = attribution.get("status")
    if status == "no_positions":
        pass  # an empty book has no risk to report
    elif status != "ok" or not attribution.get("portfolio"):
        alerts.append(_alert(
            "risk_model_unavailable", "info", "Risk model not running",
            f"Risk metrics need price history for the open symbols (status: {status}).",
            0.0, 0.0, list(attribution.get("missing_symbols", [])),
        ))
    else:
        portfolio = attribution["portfolio"]
        positions = attribution["positions"]
        equity = portfolio.get("equity_usd")

        for p in positions:
            sev = _severity(p["share_of_gross_exposure_pct"], limits.max_symbol_exposure_share_pct)
            if sev:
                alerts.append(_alert(
                    f"exposure_concentration:{p['symbol']}", sev,
                    f"{p['symbol']} dominates exposure",
                    f"{p['symbol']} is {p['share_of_gross_exposure_pct']:.1f}% of gross exposure (limit {limits.max_symbol_exposure_share_pct:g}%).",
                    p["share_of_gross_exposure_pct"], limits.max_symbol_exposure_share_pct, [p["symbol"]],
                ))
            sev = _severity(p["risk_contribution_pct"], limits.max_symbol_risk_share_pct)
            if sev:
                alerts.append(_alert(
                    f"risk_concentration:{p['symbol']}", sev,
                    f"{p['symbol']} dominates risk",
                    f"{p['symbol']} carries {p['risk_contribution_pct']:.1f}% of one-bar risk (limit {limits.max_symbol_risk_share_pct:g}%).",
                    p["risk_contribution_pct"], limits.max_symbol_risk_share_pct, [p["symbol"]],
                ))

        var_pct = portfolio.get("var_95_pct_equity")
        if var_pct is not None:
            sev = _severity(var_pct, limits.max_var_pct_equity)
            if sev:
                alerts.append(_alert(
                    "var_limit", sev, "One-bar VaR above limit",
                    f"95% one-bar VaR is {var_pct:.3f}% of equity (limit {limits.max_var_pct_equity:g}%).",
                    var_pct, limits.max_var_pct_equity, [],
                ))

        if equity and equity > 0:
            leverage = portfolio["gross_exposure_usd"] / equity
            sev = _severity(leverage, limits.max_gross_leverage)
            if sev:
                alerts.append(_alert(
                    "gross_leverage", sev, "Gross leverage above limit",
                    f"Gross exposure is {leverage:.2f}x equity (limit {limits.max_gross_leverage:g}x).",
                    leverage, limits.max_gross_leverage, [],
                ))

        corr = attribution.get("correlation", {})
        directions = {p["symbol"]: p["direction"] for p in positions}
        symbols = sorted(directions)
        for i, a in enumerate(symbols):
            for b in symbols[i + 1:]:
                c = corr.get(a, {}).get(b)
                if c is None or directions[a] != directions[b]:
                    continue  # opposite-direction pairs are hedges, not stacked risk
                sev = _severity(c, limits.max_pair_correlation)
                if sev:
                    side = directions[a]
                    alerts.append(_alert(
                        f"stacked_exposure:{a}|{b}", sev, "Stacked exposure",
                        f"{side} {a} and {side} {b} move together (correlation {c:.2f}, limit {limits.max_pair_correlation:g}), so they act like one larger position.",
                        c, limits.max_pair_correlation, [a, b],
                    ))

    if analytics:
        dd = float(analytics.get("risk", {}).get("max_drawdown_pct", 0.0) or 0.0)
        sev = _severity(dd, limits.max_realized_drawdown_pct)
        if sev:
            alerts.append(_alert(
                "realized_drawdown", sev, "Realized drawdown above limit",
                f"Closed-trade equity fell {dd:.2f}% from its peak (limit {limits.max_realized_drawdown_pct:g}%).",
                dd, limits.max_realized_drawdown_pct, [],
            ))

    order = {"critical": 0, "warning": 1, "info": 2}
    alerts.sort(key=lambda a: (order[a["severity"]], a["id"]))
    counts = {"critical": 0, "warning": 0, "info": 0}
    for a in alerts:
        counts[a["severity"]] += 1
    return {"status": "ok", "alerts": alerts, "counts": counts, "limits": asdict(limits)}
