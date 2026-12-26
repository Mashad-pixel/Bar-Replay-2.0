from typing import Optional
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from ...indicators.indicator_engine import SUPPORTED_INDICATORS
from ...market_data.instruments import registry
from ...market_data.live_feed import live_feed
from ...market_data.live_news import live_news
from ...market_data.live_sync import compute_t_minus_1_3y_window, sync_instrument_3y_to_yesterday
from ..dependencies import store

router = APIRouter(prefix="/api", tags=["market_data"])


@router.get("/instruments")
def list_instruments():
    return [{**spec.to_dict(), "availability": store.get_availability(spec.symbol)} for spec in registry.list_all()]


@router.get("/markets/live")
def list_live_markets():
    return {"tickers": live_feed.get_all_market_tickers(store)}


@router.get("/news/live")
def list_live_news(
    limit: int = Query(24, ge=1, le=60),
    symbol: Optional[str] = Query(default=None),
    today_only: bool = Query(default=False),
    force: bool = Query(default=False),
):
    return {"items": live_news.get_headlines(limit=limit, symbol=symbol, today_only=today_only, force=force)}


@router.get("/indicators/supported")
def list_indicators():
    return {"indicators": SUPPORTED_INDICATORS}


@router.post("/data/import-csv")
@router.post("/data/import-file")
async def import_historical_file(
    symbol: str = Query(...),
    incremental: bool = Query(False),
    source_timezone: str = Query("UTC"),
    file: UploadFile = File(...),
):
    try:
        raw = await file.read()
        fname = (file.filename or "").lower()
        if fname.endswith(".parquet") or fname.endswith(".pq"):
            report = store.import_parquet_bytes(symbol, raw, provider=f"parquet:{file.filename}", incremental=incremental)
        else:
            report = store.import_csv_bytes(symbol, raw, provider=f"csv:{file.filename}", source_timezone=source_timezone, incremental=incremental)
        return {"status": "imported", "quality_report": report.to_dict()}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/data/sync-real")
def sync_real_3y_t1(symbol: Optional[str] = Query(default=None), mode: str = Query(default="fast"), years: int = Query(default=3, ge=1, le=5)):
    targets = [symbol] if symbol else [s.symbol for s in registry.list_all()]
    results = [sync_instrument_3y_to_yesterday(store, sym, mode=mode, years=years) for sym in targets]
    s_dt, e_dt = compute_t_minus_1_3y_window(years=years)
    return {"window_start": s_dt.strftime("%Y-%m-%d"), "window_end_t1": e_dt.strftime("%Y-%m-%d"), "results": results}
