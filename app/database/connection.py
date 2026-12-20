import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from ..core import config
from .models import SCHEMA_STATEMENTS


def cutoff_param(days: int):
    """UTC timestamp `days` ago, in the format the active database compares against CURRENT_TIMESTAMP."""
    dt = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=days)
    return dt if config.is_postgres() else dt.strftime("%Y-%m-%d %H:%M:%S")


def adapt_sql(sql: str) -> str:
    return sql.replace("?", "%s") if config.is_postgres() else sql


@contextmanager
def db_transaction():
    """Transactional context manager supporting SQLite (local) and PostgreSQL (production)."""
    if config.is_postgres():
        import psycopg
        from psycopg.rows import dict_row
        conn = psycopg.connect(config.DATABASE_URL, row_factory=dict_row)
        try:
            with conn.cursor() as cur:
                yield cur
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()
    else:
        db_file = Path(config.DB_PATH)
        db_file.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(db_file)
        conn.row_factory = sqlite3.Row
        try:
            cur = conn.cursor()
            yield cur
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()


def init_db():
    with db_transaction() as cur:
        for stmt in SCHEMA_STATEMENTS:
            cur.execute(stmt)
