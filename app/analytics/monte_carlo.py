"""Monte Carlo simulation of the open book's future P&L.

The book's per-bar P&L history is built from the same aligned returns used by the
risk attribution: pnl_t = sum_i x_i * r_i,t. Two simulation methods:

  bootstrap  Resample historical per-bar P&L with replacement (keeps fat tails,
             ignores autocorrelation between bars).
  normal     Draw from a normal distribution with the historical volatility.

Both assume zero drift: the history is de-meaned first, so results describe risk
and not an assumed trend. Results are for explanation only, not forecasts.
"""

from typing import Any, Dict, Iterable, Optional, Sequence

import numpy as np

MC_METHODS = ("bootstrap", "normal")
MAX_PATHS = 20_000
MAX_HORIZON = 500
DEFAULT_PATHS = 2_000
DEFAULT_HORIZON = 60
DEFAULT_SEED = 42
PERCENTILES = (5, 25, 50, 75, 95)
LOSS_THRESHOLD_PCTS = (1.0, 5.0, 10.0)


def simulate_pnl_paths(
    pnl_history: np.ndarray,
    horizon: int,
    paths: int,
    method: str = "bootstrap",
    seed: Optional[int] = DEFAULT_SEED,
) -> np.ndarray:
    """Returns a (paths, horizon) array of simulated per-bar USD P&L."""
    if method not in MC_METHODS:
        raise ValueError(f"method must be one of {MC_METHODS}")
    hist = np.asarray(pnl_history, dtype=float)
    hist = hist[np.isfinite(hist)]
    if hist.size < 2:
        raise ValueError("Need at least 2 historical P&L observations")
    if horizon < 1 or horizon > MAX_HORIZON:
        raise ValueError(f"horizon must be between 1 and {MAX_HORIZON}")
    if paths < 1 or paths > MAX_PATHS:
        raise ValueError(f"paths must be between 1 and {MAX_PATHS}")

    demeaned = hist - hist.mean()
    rng = np.random.default_rng(seed)
    if method == "bootstrap":
        idx = rng.integers(0, demeaned.size, size=(paths, horizon))
        return demeaned[idx]
    sigma = float(demeaned.std(ddof=1))
    return rng.normal(0.0, sigma, size=(paths, horizon))


def summarize_paths(
    pnl_paths: np.ndarray,
    equity_usd: Optional[float] = None,
    loss_threshold_pcts: Sequence[float] = LOSS_THRESHOLD_PCTS,
    bins: int = 20,
) -> Dict[str, Any]:
    """Terminal P&L distribution, loss probabilities, expected shortfall and max drawdown."""
    paths, horizon = pnl_paths.shape
    cum = np.cumsum(pnl_paths, axis=1)
    terminal = cum[:, -1]

    # Max drawdown from the starting point (0), including the start.
    with_start = np.concatenate([np.zeros((paths, 1)), cum], axis=1)
    running_peak = np.maximum.accumulate(with_start, axis=1)
    max_dd = (running_peak - with_start).max(axis=1)

    pct_values = np.percentile(terminal, PERCENTILES)
    q5 = pct_values[0]
    tail = terminal[terminal <= q5]
    es_95 = float(-tail.mean()) if tail.size else float(-q5)

    prob_loss_thresholds = {}
    if equity_usd and equity_usd > 0:
        for t in loss_threshold_pcts:
            limit = -(t / 100.0) * equity_usd
            prob_loss_thresholds[f"{t:g}%"] = round(float(np.mean(terminal <= limit)), 4)

    counts, edges = np.histogram(terminal, bins=bins)
    return {
        "paths": int(paths),
        "horizon_bars": int(horizon),
        "terminal_pnl_percentiles": {f"p{p}": round(float(v), 2) for p, v in zip(PERCENTILES, pct_values)},
        "mean_terminal_pnl_usd": round(float(terminal.mean()), 2),
        "var_95_usd": round(float(-q5), 2),
        "expected_shortfall_95_usd": round(es_95, 2),
        "probability_of_loss": round(float(np.mean(terminal < 0)), 4),
        "probability_of_loss_beyond": prob_loss_thresholds,
        "max_drawdown_usd": {
            "median": round(float(np.median(max_dd)), 2),
            "p95": round(float(np.percentile(max_dd, 95)), 2),
        },
        "histogram": {
            "counts": [int(c) for c in counts],
            "edges": [round(float(e), 2) for e in edges],
        },
    }


def run_monte_carlo(
    pnl_history: np.ndarray,
    *,
    horizon: int = DEFAULT_HORIZON,
    paths: int = DEFAULT_PATHS,
    method: str = "bootstrap",
    seed: Optional[int] = DEFAULT_SEED,
    equity_usd: Optional[float] = None,
    loss_threshold_pcts: Iterable[float] = LOSS_THRESHOLD_PCTS,
) -> Dict[str, Any]:
    sims = simulate_pnl_paths(pnl_history, horizon, paths, method=method, seed=seed)
    out = summarize_paths(sims, equity_usd=equity_usd, loss_threshold_pcts=tuple(loss_threshold_pcts))
    out.update({
        "method": method,
        "drift": "zero (history de-meaned)",
        "seed": seed,
        "history_observations": int(np.asarray(pnl_history).size),
        "equity_usd": round(float(equity_usd), 2) if equity_usd is not None else None,
    })
    return out
