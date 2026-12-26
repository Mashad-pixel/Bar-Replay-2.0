import asyncio
import logging
import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, Request
from starlette.concurrency import run_in_threadpool

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from .core.config import ALLOWED_ORIGINS, AUTOSAVE_INTERVAL_SEC, REQUIRE_AUTH
from .api.dependencies import persist_all, persist_user, repo
from .api.routes import alerts, analysis, auth, backtest, calendar, chart_panes, compare, custom_indicators, layouts, market_data, replay, trading, workspace

log = logging.getLogger("replaydesk.persistence")


async def _autosave_loop():
    while True:
        await asyncio.sleep(AUTOSAVE_INTERVAL_SEC)
        try:
            await asyncio.to_thread(persist_all)
        except Exception:
            log.exception("Autosave loop error")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        repo.purge_expired_tokens()
        repo.purge_stale_state()
        repo.purge_stale_snapshots()
    except Exception:
        log.exception("Retention cleanup failed")
    task = asyncio.create_task(_autosave_loop())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.to_thread(persist_all, True)


app = FastAPI(
    title="ReplayDesk API",
    version="7.0.0",
    description="Modular Historical Market Replay & Leveraged Paper Trading Simulator API",
    lifespan=lifespan,
)

app.add_middleware(GZipMiddleware, minimum_size=1000)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(market_data.router)
app.include_router(replay.router)
app.include_router(trading.router)
app.include_router(workspace.router)
app.include_router(backtest.router)
app.include_router(alerts.router)
app.include_router(analysis.router)
app.include_router(calendar.router)
app.include_router(custom_indicators.router)
app.include_router(layouts.router)
app.include_router(chart_panes.router)
app.include_router(compare.router)


# Trades, orders, positions and account resets are saved the moment they happen (not just on the 5s autosave tick).
_SAVE_NOW_PREFIXES = ("/api/orders", "/api/positions", "/api/account")


@app.middleware("http")
async def save_after_trading_changes(request: Request, call_next):
    response = await call_next(request)
    if request.method in ("POST", "PATCH", "PUT", "DELETE") and request.url.path.startswith(_SAVE_NOW_PREFIXES) and response.status_code < 400:
        try:
            uid = repo.resolve_user(request.headers.get("x-auth-token"), require_auth=REQUIRE_AUTH)
            if uid:
                await run_in_threadpool(persist_user, uid)
        except Exception:
            log.exception("Immediate save failed")
    return response


@app.get("/api/health")
def health():
    return {"status": "ok", "version": "7.1.0", "mode": "HISTORICAL_REPLAY_AND_FREE_LIVE"}


# Serve built React production UI from frontend/dist at / (mounted last so /api routes take priority)
_FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=_FRONTEND_DIST, html=True), name="frontend")
