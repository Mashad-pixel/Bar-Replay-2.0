import mimetypes
from pathlib import Path
from fastapi import FastAPI

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from .core.config import ALLOWED_ORIGINS
from .api.routes import auth, market_data, replay, trading, workspace

app = FastAPI(
    title="ReplayDesk API",
    version="7.0.0",
    description="Modular Historical Market Replay & Leveraged Paper Trading Simulator API",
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


@app.get("/api/health")
def health():
    return {"status": "ok", "version": "7.1.0", "mode": "HISTORICAL_REPLAY_AND_FREE_LIVE"}


# Serve built React production UI from frontend/dist at / (mounted last so /api routes take priority)
_FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if _FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=_FRONTEND_DIST, html=True), name="frontend")
