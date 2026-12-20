from decimal import Decimal
from typing import Dict, Optional
from fastapi import Header, HTTPException
from ..core.config import REQUIRE_AUTH
from ..database.repository import Repository
from ..market_data.data_provider import MarketDataStore
from ..replay.replay_engine import ReplayEngine

store = MarketDataStore()
repo = Repository()
_engines: Dict[str, ReplayEngine] = {}


def get_engine(user_id: str) -> ReplayEngine:
    if user_id not in _engines:
        _engines[user_id] = ReplayEngine(store, initial_capital=Decimal("100000"))
    return _engines[user_id]


def resolve_uid(x_auth_token: Optional[str] = Header(default=None)) -> str:
    uid = repo.resolve_user(x_auth_token, require_auth=REQUIRE_AUTH)
    if not uid:
        raise HTTPException(status_code=401, detail="Authentication required. Sign in via /api/auth/login or /api/auth/register.")
    return uid
