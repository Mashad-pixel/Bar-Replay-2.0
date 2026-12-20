import secrets
from typing import Optional
from ...core import config
from ...core.security import generate_token, hash_password, verify_password
from ..connection import adapt_sql, cutoff_param, db_transaction


class UserRepository:
    def register_user(self, username: str, password: str) -> dict:
        uid = f"USR-{secrets.token_hex(6).upper()}"
        pwh = hash_password(password)
        tok = generate_token()
        with db_transaction() as cur:
            cur.execute(adapt_sql("INSERT INTO users (user_id, username, password_hash) VALUES (?, ?, ?)"), (uid, username.strip(), pwh))
            cur.execute(adapt_sql("INSERT INTO auth_sessions (token, user_id) VALUES (?, ?)"), (tok, uid))
        return {"user_id": uid, "username": username.strip(), "token": tok}

    def login_user(self, username: str, password: str) -> Optional[dict]:
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT * FROM users WHERE username = ?"), (username.strip(),))
            row = cur.fetchone()
            if not row or not verify_password(password, row["password_hash"]):
                return None
            tok = generate_token()
            cur.execute(adapt_sql("INSERT INTO auth_sessions (token, user_id) VALUES (?, ?)"), (tok, row["user_id"]))
            return {"user_id": row["user_id"], "username": row["username"], "token": tok}

    def resolve_user(self, token: Optional[str], require_auth: bool = False) -> Optional[str]:
        if token:
            with db_transaction() as cur:
                cur.execute(
                    adapt_sql("SELECT user_id FROM auth_sessions WHERE token = ? AND created_at >= ?"),
                    (token, cutoff_param(config.RETENTION_DAYS)),
                )
                row = cur.fetchone()
                if row:
                    return row["user_id"]
            if require_auth:
                return None
        return None if require_auth else "default_local_user"

    def get_user_by_token(self, token: Optional[str]) -> Optional[dict]:
        if not token:
            return None
        with db_transaction() as cur:
            cur.execute(
                adapt_sql(
                    "SELECT u.user_id, u.username FROM auth_sessions s JOIN users u ON s.user_id = u.user_id "
                    "WHERE s.token = ? AND s.created_at >= ?"
                ),
                (token, cutoff_param(config.RETENTION_DAYS)),
            )
            row = cur.fetchone()
            return dict(row) if row else None

    def purge_expired_tokens(self) -> None:
        """Drops logins older than the retention window (never less than 10 days)."""
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM auth_sessions WHERE created_at < ?"), (cutoff_param(config.RETENTION_DAYS),))

    def revoke_token(self, token: str):
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM auth_sessions WHERE token = ?"), (token,))
