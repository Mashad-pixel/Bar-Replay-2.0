import pandas as pd


def build_1m_dataset(start_ts: int = 1797595200, minutes: int = 300, start_price: float = 3650.0) -> pd.DataFrame:
    rows = []
    px = start_price
    for i in range(minutes):
        t = start_ts + i * 60
        delta = 0.60 if (i % 5 in (0, 1, 2)) else -0.45
        o = round(px, 2)
        c = round(px + delta, 2)
        h = round(max(o, c) + 0.50, 2)
        l = round(min(o, c) - 0.40, 2)
        rows.append({"time": t, "open": o, "high": h, "low": l, "close": c, "volume": 100.0 + (i % 7) * 10.0})
        px = c
    return pd.DataFrame(rows)
