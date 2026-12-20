from typing import Any, Dict, List
import numpy as np


def to_series_list(times: np.ndarray, values: np.ndarray) -> List[Dict[str, Any]]:
    return [
        {"time": int(t), "value": None if (v is None or np.isnan(v) or np.isinf(v)) else round(float(v), 6)}
        for t, v in zip(times, values)
    ]
