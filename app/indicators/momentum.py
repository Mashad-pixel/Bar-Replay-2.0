from typing import Any, Dict
import numpy as np
import pandas as pd
from .helpers import to_series_list


def compute_momentum(ind: str, times: np.ndarray, h: pd.Series, l: pd.Series, c: pd.Series, params: Dict[str, Any], visible: bool):
    if ind == "RSI":
        p = max(2, int(params.get("period", 14)))
        d = c.diff()
        ag = d.clip(lower=0.0).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
        al = (-d).clip(lower=0.0).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
        rsi = (100.0 - 100.0 / (1.0 + ag / al.replace(0, np.nan))).where(al != 0, 100.0).where(ag.notna(), np.nan)
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "oscillator", "series": {"rsi": to_series_list(times, rsi.to_numpy())}}
    if ind == "STOCH_RSI":
        rp, sp = max(2, int(params.get("rsi_period", 14))), max(2, int(params.get("stoch_period", 14)))
        ks, ds = max(1, int(params.get("k_smooth", 3))), max(1, int(params.get("d_smooth", 3)))
        d = c.diff()
        ag = d.clip(lower=0.0).ewm(alpha=1.0 / rp, min_periods=rp, adjust=False).mean()
        al = (-d).clip(lower=0.0).ewm(alpha=1.0 / rp, min_periods=rp, adjust=False).mean()
        rsi = (100.0 - 100.0 / (1.0 + ag / al.replace(0, np.nan))).where(al != 0, 100.0).where(ag.notna(), np.nan)
        raw = 100.0 * (rsi - rsi.rolling(sp, min_periods=sp).min()) / (rsi.rolling(sp, min_periods=sp).max() - rsi.rolling(sp, min_periods=sp).min()).replace(0, np.nan)
        k_l = raw.rolling(ks, min_periods=ks).mean()
        d_l = k_l.rolling(ds, min_periods=ds).mean()
        return {"name": ind, "params": {"rsi_period": rp, "stoch_period": sp, "k_smooth": ks, "d_smooth": ds}, "visible": visible, "pane": "oscillator", "series": {"k": to_series_list(times, k_l.to_numpy()), "d": to_series_list(times, d_l.to_numpy())}}
    if ind == "MACD":
        f, s, sig = max(2, int(params.get("fast", 12))), max(3, int(params.get("slow", 26))), max(2, int(params.get("signal", 9)))
        m = c.ewm(span=f, adjust=False, min_periods=f).mean() - c.ewm(span=s, adjust=False, min_periods=s).mean()
        sg = m.ewm(span=sig, adjust=False, min_periods=sig).mean()
        return {"name": ind, "params": {"fast": f, "slow": s, "signal": sig}, "visible": visible, "pane": "oscillator", "series": {"macd": to_series_list(times, m.to_numpy()), "signal": to_series_list(times, sg.to_numpy()), "histogram": to_series_list(times, (m - sg).to_numpy())}}
    if ind == "STOCHASTIC":
        kp, dp = max(2, int(params.get("k_period", 14))), max(1, int(params.get("d_period", 3)))
        lo, hi = l.rolling(kp, min_periods=kp).min(), h.rolling(kp, min_periods=kp).max()
        k = 100.0 * (c - lo) / (hi - lo).replace(0, np.nan)
        return {"name": ind, "params": {"k_period": kp, "d_period": dp}, "visible": visible, "pane": "oscillator", "series": {"k": to_series_list(times, k.to_numpy()), "d": to_series_list(times, k.rolling(dp, min_periods=dp).mean().to_numpy())}}
    if ind == "CCI":
        p = max(2, int(params.get("period", 20)))
        tp = (h + l + c) / 3.0
        ma = tp.rolling(p, min_periods=p).mean()
        mad = tp.rolling(p, min_periods=p).apply(lambda x: np.mean(np.abs(x - np.mean(x))), raw=True)
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "oscillator", "series": {"cci": to_series_list(times, ((tp - ma) / (0.015 * mad.replace(0, np.nan))).to_numpy())}}
    if ind == "ROC":
        p = max(1, int(params.get("period", 12)))
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "oscillator", "series": {"roc": to_series_list(times, (((c - c.shift(p)) / c.shift(p).replace(0, np.nan)) * 100.0).to_numpy())}}
    if ind == "MOMENTUM":
        p = max(1, int(params.get("period", 10)))
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "oscillator", "series": {"momentum": to_series_list(times, (c - c.shift(p)).to_numpy())}}
    return None
