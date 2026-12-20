from typing import Any, Dict
import numpy as np
import pandas as pd
from .helpers import to_series_list


def compute_volume(ind: str, times: np.ndarray, h: pd.Series, l: pd.Series, c: pd.Series, v: pd.Series, params: Dict[str, Any], visible: bool):
    if ind == "VOLUME":
        return {"name": ind, "params": {}, "visible": visible, "pane": "volume", "series": {"volume": to_series_list(times, v.to_numpy())}}
    if ind == "OBV":
        obv = (np.sign(c.diff().fillna(0.0)) * v).cumsum()
        return {"name": ind, "params": {}, "visible": visible, "pane": "oscillator", "series": {"obv": to_series_list(times, obv.to_numpy())}}
    if ind == "VWAP":
        tp = (h + l + c) / 3.0
        days = times // 86400
        vals = np.full(len(times), np.nan)
        cpv, cv, last_d = 0.0, 0.0, -1
        for i in range(len(times)):
            if days[i] != last_d:
                cpv, cv, last_d = 0.0, 0.0, days[i]
            vi = float(v.iloc[i])
            if vi > 0:
                cpv += float(tp.iloc[i]) * vi
                cv += vi
                vals[i] = cpv / cv
        return {"name": ind, "params": {}, "visible": visible, "pane": "overlay", "series": {"vwap": to_series_list(times, vals)}}
    return None
