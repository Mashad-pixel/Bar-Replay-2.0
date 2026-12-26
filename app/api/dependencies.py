import json
import logging
from decimal import Decimal
from typing import Dict, Optional
from fastapi import Header, HTTPException
from ..core.config import REQUIRE_AUTH
from ..database.repository import Repository
from ..price_alerts.service import AlertService
from ..market_data.data_provider import MarketDataStore
from ..replay.replay_engine import ReplayEngine

log = logging.getLogger("replaydesk.persistence")

# Ten instruments at roughly 15 MB each. Multi-chart panes and comparisons can touch several at once,
# and a smaller cache would reload parquet files on every replay tick.
store = MarketDataStore(max_cached=10)
repo = Repository()
alert_service = AlertService(repo)
_engines: Dict[str, ReplayEngine] = {}
_last_saved: Dict[str, str] = {}


def get_engine(user_id: str) -> ReplayEngine:
    if user_id not in _engines:
        eng = ReplayEngine(store, initial_capital=Decimal("100000"))
        try:
            blob = repo.load_user_state(user_id)
            if blob:
                eng.restore_persistent_blob(blob)
                _last_saved[user_id] = json.dumps(blob, sort_keys=True)
        except Exception:
            log.exception("Could not restore saved workspace for %s; starting fresh", user_id)
            eng = ReplayEngine(store, initial_capital=Decimal("100000"))
        _engines[user_id] = eng
    return _engines[user_id]


def persist_user(user_id: str, force: bool = False) -> bool:
    """Writes the user's workspace to the database when it changed. Never raises."""
    eng = _engines.get(user_id)
    if eng is None:
        return False
    try:
        blob = eng.export_persistent_blob()
        if blob is None:
            return False
        payload = json.dumps(blob, sort_keys=True)
        if not force and _last_saved.get(user_id) == payload:
            return False
        repo.save_user_state(user_id, blob)
        _last_saved[user_id] = payload
        return True
    except Exception:
        log.exception("Autosave failed for %s", user_id)
        return False


def persist_all(force: bool = False) -> int:
    return sum(1 for uid in list(_engines.keys()) if persist_user(uid, force=force))


def resolve_uid(x_auth_token: Optional[str] = Header(default=None)) -> str:
    uid = repo.resolve_user(x_auth_token, require_auth=REQUIRE_AUTH)
    if not uid:
        raise HTTPException(status_code=401, detail="Authentication required. Sign in via /api/auth/login or /api/auth/register.")
    return uid
