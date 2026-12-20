SCHEMA_STATEMENTS = [
    """CREATE TABLE IF NOT EXISTS users (
        user_id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""",
    """CREATE TABLE IF NOT EXISTS auth_sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""",
    """CREATE TABLE IF NOT EXISTS replay_sessions (
        session_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        symbol TEXT NOT NULL,
        current_ts BIGINT NOT NULL,
        state_json TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""",
    """CREATE TABLE IF NOT EXISTS chart_drawings (
        drawing_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        instrument TEXT NOT NULL,
        tool_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""",
    """CREATE TABLE IF NOT EXISTS strategy_notes (
        note_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        session_id TEXT,
        instrument TEXT NOT NULL,
        strategy_name TEXT,
        replay_ts BIGINT,
        trade_id TEXT,
        drawing_id TEXT,
        market_conditions TEXT,
        observations TEXT,
        mistakes TEXT,
        lessons TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""",
    """CREATE TABLE IF NOT EXISTS user_state (
        user_id TEXT PRIMARY KEY,
        state_json TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""",
    "CREATE INDEX IF NOT EXISTS idx_drawings_user_inst ON chart_drawings(user_id, instrument)",
    "CREATE INDEX IF NOT EXISTS idx_sessions_user ON replay_sessions(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_notes_user_session ON strategy_notes(user_id, session_id)",
]
