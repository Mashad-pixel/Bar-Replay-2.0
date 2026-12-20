import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = Path(os.environ.get("REPLAYDESK_DATA_DIR", BASE_DIR / "data"))
DATA_DIR.mkdir(parents=True, exist_ok=True)

DB_PATH = Path(os.environ.get("REPLAYDESK_DB_PATH", BASE_DIR / "replaydesk_master.db"))
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()

# User data retention: logins, paper accounts, positions, trades, sessions, drawings and notes are kept for at
# least 10 days (the floor can never be configured lower). Default is 30 days of inactivity.
MIN_RETENTION_DAYS = 10
try:
    RETENTION_DAYS = max(MIN_RETENTION_DAYS, int(os.environ.get("REPLAYDESK_RETENTION_DAYS", "30")))
except ValueError:
    RETENTION_DAYS = 30
AUTOSAVE_INTERVAL_SEC = 5

REQUIRE_AUTH = os.environ.get("REQUIRE_AUTH", "false").strip().lower() in ("1", "true", "yes")
_raw_origins = os.environ.get(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,http://127.0.0.1:8000,http://localhost:4173,http://127.0.0.1:4173",
)
ALLOWED_ORIGINS = [o.strip() for o in _raw_origins.split(",") if o.strip()]


def is_postgres() -> bool:
    return DATABASE_URL.startswith("postgres://") or DATABASE_URL.startswith("postgresql://")
