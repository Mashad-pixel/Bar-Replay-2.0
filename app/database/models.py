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
    # Phase 3: price alerts. Prices are TEXT so PostgreSQL never rounds them to float4.
    # Timestamps are BIGINT epoch seconds so responses serialize without datetime handling.
    """CREATE TABLE IF NOT EXISTS price_alerts (
        alert_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        symbol TEXT NOT NULL,
        timeframe TEXT NOT NULL,
        condition_json TEXT NOT NULL,
        status TEXT NOT NULL,
        expires_at BIGINT,
        cooldown_sec BIGINT NOT NULL DEFAULT 0,
        repeat_alert BIGINT NOT NULL DEFAULT 1,
        reference_price TEXT,
        last_fired_at BIGINT,
        fired_count BIGINT NOT NULL DEFAULT 0,
        created_at_ts BIGINT NOT NULL,
        updated_at_ts BIGINT NOT NULL
    )""",
    """CREATE TABLE IF NOT EXISTS alert_events (
        event_id TEXT PRIMARY KEY,
        alert_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        bar_time BIGINT NOT NULL,
        mode TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at_ts BIGINT NOT NULL,
        read_at_ts BIGINT,
        UNIQUE (alert_id, bar_time)
    )""",
    """CREATE TABLE IF NOT EXISTS custom_indicators (
        indicator_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        config_json TEXT NOT NULL,
        created_at_ts BIGINT NOT NULL,
        updated_at_ts BIGINT NOT NULL
    )""",
    "CREATE INDEX IF NOT EXISTS idx_alerts_user ON price_alerts(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_alert_events_user ON alert_events(user_id, created_at_ts)",
    "CREATE INDEX IF NOT EXISTS idx_custom_indicators_user ON custom_indicators(user_id)",
    # Multi-chart workspace layouts. kind = 'saved' (named layout, user-owned until deleted),
    # 'last' (autosaved current workspace) or 'previous' (snapshot taken before a layout load).
    """CREATE TABLE IF NOT EXISTS workspace_layouts (
        layout_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'saved',
        is_default INTEGER NOT NULL DEFAULT 0,
        layout_json TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )""",
    "CREATE INDEX IF NOT EXISTS idx_drawings_user_inst ON chart_drawings(user_id, instrument)",
    "CREATE INDEX IF NOT EXISTS idx_sessions_user ON replay_sessions(user_id)",
    "CREATE INDEX IF NOT EXISTS idx_notes_user_session ON strategy_notes(user_id, session_id)",
    "CREATE INDEX IF NOT EXISTS idx_layouts_user_kind ON workspace_layouts(user_id, kind)",
]
