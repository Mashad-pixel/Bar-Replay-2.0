from typing import Any, Dict
import numpy as np
import pandas as pd
from .helpers import to_series_list


def compute_trend(ind: str, times: np.ndarray, h: pd.Series, l: pd.Series, c: pd.Series, params: Dict[str, Any], visible: bool):
    if ind == "SMA":
        p = max(1, int(params.get("period", 20)))
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "overlay", "series": {"sma": to_series_list(times, c.rolling(p, min_periods=p).mean().to_numpy())}}
    if ind == "EMA":
        p = max(1, int(params.get("period", 20)))
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "overlay", "series": {"ema": to_series_list(times, c.ewm(span=p, adjust=False, min_periods=p).mean().to_numpy())}}
    if ind == "WMA":
        p = max(1, int(params.get("period", 20)))
        w = np.arange(1, p + 1, dtype=float)
        res = c.rolling(p).apply(lambda x: np.dot(x, w) / w.sum(), raw=True)
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "overlay", "series": {"wma": to_series_list(times, res.to_numpy())}}
    if ind == "ADX":
        p = max(2, int(params.get("period", 14)))
        up_m, dn_m = h.diff(), -l.diff()
        p_dm = np.where((up_m > dn_m) & (up_m > 0), up_m, 0.0)
        m_dm = np.where((dn_m > up_m) & (dn_m > 0), dn_m, 0.0)
        tr = pd.concat([(h - l), (h - c.shift(1)).abs(), (l - c.shift(1)).abs()], axis=1).max(axis=1)
        atr = tr.ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean().replace(0, np.nan)
        p_di = 100.0 * pd.Series(p_dm).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean() / atr
        m_di = 100.0 * pd.Series(m_dm).ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean() / atr
        dx = 100.0 * (p_di - m_di).abs() / (p_di + m_di).replace(0, np.nan)
        adx = dx.ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
        return {"name": ind, "params": {"period": p}, "visible": visible, "pane": "oscillator", "series": {"adx": to_series_list(times, adx.to_numpy()), "plus_di": to_series_list(times, p_di.to_numpy()), "minus_di": to_series_list(times, m_di.to_numpy())}}
    if ind == "SUPERTREND":
        p = max(2, int(params.get("period", 10)))
        mult = float(params.get("mult", 3.0))
        hl2 = (h + l) / 2.0
        tr = pd.concat([(h - l), (h - c.shift(1)).abs(), (l - c.shift(1)).abs()], axis=1).max(axis=1)
        atr = tr.ewm(alpha=1.0 / p, min_periods=p, adjust=False).mean()
        upper = np.array((hl2 + mult * atr).to_numpy(), dtype=float, copy=True)
        lower = np.array((hl2 - mult * atr).to_numpy(), dtype=float, copy=True)
        close_arr = np.array(c.to_numpy(), dtype=float, copy=True)
        st = np.full(len(close_arr), np.nan)
        direction = np.ones(len(close_arr), dtype=int)
        for i in range(1, len(close_arr)):
            if np.isnan(upper[i]) or np.isnan(lower[i]):
                continue
            if not np.isnan(upper[i - 1]):
                upper[i] = min(upper[i], upper[i - 1]) if close_arr[i - 1] <= upper[i - 1] else upper[i]
            if not np.isnan(lower[i - 1]):
                lower[i] = max(lower[i], lower[i - 1]) if close_arr[i - 1] >= lower[i - 1] else lower[i]
            if direction[i - 1] == 1:
                direction[i] = -1 if close_arr[i] < lower[i] else 1
            else:
                direction[i] = 1 if close_arr[i] > upper[i] else -1
            st[i] = lower[i] if direction[i] == 1 else upper[i]
        return {"name": ind, "params": {"period": p, "mult": mult}, "visible": visible, "pane": "overlay", "series": {"supertrend": to_series_list(times, st)}}
    if ind == "PSAR":
        step, max_step = float(params.get("step", 0.02)), float(params.get("max_step", 0.2))
        highs = np.array(h.to_numpy(), dtype=float, copy=True)
        lows = np.array(l.to_numpy(), dtype=float, copy=True)
        psar = np.full(len(highs), np.nan)
        if len(highs) >= 2:
            bull, af, ep, sar = True, step, highs[0], lows[0]
            psar[0] = sar
            for i in range(1, len(highs)):
                sar = sar + af * (ep - sar)
                if bull:
                    if lows[i] < sar:
                        bull, sar, ep, af = False, ep, lows[i], step
                    elif highs[i] > ep:
                        ep, af = highs[i], min(af + step, max_step)
                else:
                    if highs[i] > sar:
                        bull, sar, ep, af = True, ep, highs[i], step
                    elif lows[i] < ep:
                        ep, af = lows[i], min(af + step, max_step)
                psar[i] = sar
        return {"name": ind, "params": {"step": step, "max_step": max_step}, "visible": visible, "pane": "overlay", "series": {"psar": to_series_list(times, psar)}}
    if ind == "ICHIMOKU":
        tenkan = (h.rolling(9).max() + l.rolling(9).min()) / 2.0
        kijun = (h.rolling(26).max() + l.rolling(26).min()) / 2.0
        span_a = ((tenkan + kijun) / 2.0).shift(26)
        span_b = ((h.rolling(52).max() + l.rolling(52).min()) / 2.0).shift(26)
        return {"name": ind, "params": {"tenkan": 9, "kijun": 26, "senkou_b": 52}, "visible": visible, "pane": "overlay", "series": {"tenkan": to_series_list(times, tenkan.to_numpy()), "kijun": to_series_list(times, kijun.to_numpy()), "span_a": to_series_list(times, span_a.to_numpy()), "span_b": to_series_list(times, span_b.to_numpy())}}
    return None
