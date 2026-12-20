import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "historical" / "raw"
OUT = ROOT / "data" / "historical" / "processed"

TIMEFRAMES = {
    "1m": 60_000,
    "5m": 5 * 60_000,
    "15m": 15 * 60_000,
    "30m": 30 * 60_000,
    "45m": 45 * 60_000,
    "1h": 60 * 60_000,
    "2h": 2 * 60 * 60_000,
    "4h": 4 * 60 * 60_000,
    "1W": 7 * 24 * 60 * 60_000,
}

def bucket_start(timestamp, duration, timeframe):
    if timeframe == "1W":
        # Monday 00:00 UTC week boundary
        return ((timestamp + 3 * 86_400_000) // duration) * duration - 3 * 86_400_000
    return (timestamp // duration) * duration

def write_candle(writer, candle):
    if candle is not None:
        writer.writerow([
            candle["timestamp"],
            candle["open"],
            candle["high"],
            candle["low"],
            candle["close"],
            candle["volume"],
        ])

def process_file(path):
    symbol = path.name.split("-")[0].upper()
    if symbol == "LIGHTCMDUSD":
        symbol = "USOIL"

    writers = {}
    handles = {}
    current = {}
    counts = {tf: 0 for tf in TIMEFRAMES}
    last_timestamp = None
    input_rows = 0
    duplicate_rows = 0

    try:
        for tf in TIMEFRAMES:
            output_path = OUT / f"{symbol}_{tf}.csv"
            handle = output_path.open("w", newline="", encoding="utf-8")
            writer = csv.writer(handle)
            writer.writerow(["timestamp", "open", "high", "low", "close", "volume"])
            handles[tf] = handle
            writers[tf] = writer

        with path.open("r", newline="", encoding="utf-8-sig") as source:
            reader = csv.DictReader(source)
            required = {"timestamp", "open", "high", "low", "close", "volume"}
            if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
                raise ValueError(f"{path.name}: unexpected CSV columns: {reader.fieldnames}")

            for row in reader:
                try:
                    ts = int(row["timestamp"])
                    o = float(row["open"])
                    h = float(row["high"])
                    l = float(row["low"])
                    c = float(row["close"])
                    v = float(row["volume"])
                except (TypeError, ValueError, KeyError) as exc:
                    raise ValueError(f"{path.name}: invalid row near input row {input_rows + 2}: {row}") from exc

                input_rows += 1

                if last_timestamp is not None:
                    if ts == last_timestamp:
                        duplicate_rows += 1
                        continue
                    if ts < last_timestamp:
                        raise ValueError(f"{path.name}: timestamps are not ascending at row {input_rows + 1}")
                last_timestamp = ts

                if min(o, h, l, c) <= 0 or h < max(o, c, l) or l > min(o, c, h) or v < 0:
                    raise ValueError(f"{path.name}: invalid OHLCV values at row {input_rows + 1}")

                for tf, duration in TIMEFRAMES.items():
                    bucket = bucket_start(ts, duration, tf)
                    candle = current.get(tf)

                    if candle is None or candle["timestamp"] != bucket:
                        write_candle(writers[tf], candle)
                        current[tf] = {
                            "timestamp": bucket,
                            "open": o,
                            "high": h,
                            "low": l,
                            "close": c,
                            "volume": v,
                        }
                        counts[tf] += 1
                    else:
                        candle["high"] = max(candle["high"], h)
                        candle["low"] = min(candle["low"], l)
                        candle["close"] = c
                        candle["volume"] += v

        for tf in TIMEFRAMES:
            write_candle(writers[tf], current.get(tf))

    finally:
        for handle in handles.values():
            handle.close()

    return {
        "symbol": symbol,
        "source_file": path.name,
        "input_rows": input_rows,
        "duplicate_rows_skipped": duplicate_rows,
        "candles": counts,
    }

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    files = sorted(RAW.glob("*.csv"))
    if not files:
        raise SystemExit(f"No CSV files found in {RAW}")

    results = []
    for path in files:
        print(f"Processing {path.name} ...")
        results.append(process_file(path))

    manifest = {
        "source": "Dukascopy historical bid candles",
        "price_side": "bid",
        "time_unit": "Unix milliseconds",
        "timeframes": list(TIMEFRAMES.keys()),
        "instruments": results,
    }
    (OUT / "manifest.json").write_text(
        json.dumps(manifest, indent=2),
        encoding="utf-8",
    )

    print("\nPROCESSING COMPLETE")
    for item in results:
        print(
            f'{item["symbol"]}: {item["input_rows"]:,} source rows; '
            f'{item["duplicate_rows_skipped"]:,} duplicate rows skipped'
        )
        print("  " + ", ".join(
            f'{tf}={count:,}' for tf, count in item["candles"].items()
        ))
    print(f"\nProcessed files: {OUT}")

if __name__ == "__main__":
    main()
