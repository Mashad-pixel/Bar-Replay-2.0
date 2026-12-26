import json
import secrets
from typing import List, Optional

from ..connection import adapt_sql, cutoff_param, db_transaction
from ...core import config

MAX_SAVED_LAYOUTS = 50
SNAPSHOT_KINDS = ("last", "previous")


def _layout_from_row(row) -> dict:
    return {
        "layout_id": row["layout_id"],
        "name": row["name"],
        "is_default": bool(row["is_default"]),
        "updated_at": str(row["updated_at"]),
        "workspace": json.loads(row["layout_json"]),
    }


def _meta_from_row(row) -> dict:
    ws = json.loads(row["layout_json"])
    return {
        "layout_id": row["layout_id"],
        "name": row["name"],
        "is_default": bool(row["is_default"]),
        "updated_at": str(row["updated_at"]),
        "layout": ws.get("layout", "1"),
        "pane_count": len(ws.get("panes", [])),
    }


_SELECT = "SELECT layout_id, name, is_default, updated_at, layout_json FROM workspace_layouts"


class LayoutRepository:
    """Saved workspace layouts plus the autosaved 'last' and 'previous' snapshots, all scoped to one user."""

    def list_layouts(self, user_id: str) -> List[dict]:
        with db_transaction() as cur:
            cur.execute(adapt_sql(_SELECT + " WHERE user_id = ? AND kind = 'saved' ORDER BY updated_at DESC"), (user_id,))
            return [_meta_from_row(r) for r in cur.fetchall()]

    def get_layout(self, user_id: str, layout_id: str) -> Optional[dict]:
        with db_transaction() as cur:
            cur.execute(adapt_sql(_SELECT + " WHERE user_id = ? AND layout_id = ? AND kind = 'saved'"), (user_id, layout_id))
            row = cur.fetchone()
            return _layout_from_row(row) if row else None

    def get_default_layout(self, user_id: str) -> Optional[dict]:
        with db_transaction() as cur:
            cur.execute(adapt_sql(_SELECT + " WHERE user_id = ? AND kind = 'saved' AND is_default = 1"), (user_id,))
            row = cur.fetchone()
            return _layout_from_row(row) if row else None

    def create_layout(self, user_id: str, name: str, workspace: dict) -> dict:
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT COUNT(*) AS n FROM workspace_layouts WHERE user_id = ? AND kind = 'saved'"), (user_id,))
            if int(cur.fetchone()["n"]) >= MAX_SAVED_LAYOUTS:
                raise ValueError(f"Layout limit reached ({MAX_SAVED_LAYOUTS}). Delete a layout before saving another.")
            layout_id = f"LAY-{secrets.token_hex(6).upper()}"
            cur.execute(
                adapt_sql(
                    "INSERT INTO workspace_layouts (layout_id, user_id, name, kind, is_default, layout_json, updated_at) "
                    "VALUES (?, ?, ?, 'saved', 0, ?, CURRENT_TIMESTAMP)"
                ),
                (layout_id, user_id, name, json.dumps(workspace)),
            )
        return self.get_layout(user_id, layout_id)

    def update_layout(
        self,
        user_id: str,
        layout_id: str,
        *,
        name: Optional[str] = None,
        workspace: Optional[dict] = None,
        is_default: Optional[bool] = None,
    ) -> Optional[dict]:
        with db_transaction() as cur:
            cur.execute(adapt_sql("SELECT layout_id FROM workspace_layouts WHERE user_id = ? AND layout_id = ? AND kind = 'saved'"), (user_id, layout_id))
            if cur.fetchone() is None:
                return None
            if is_default is True:  # only one default arrangement per user
                cur.execute(adapt_sql("UPDATE workspace_layouts SET is_default = 0 WHERE user_id = ? AND kind = 'saved'"), (user_id,))
            if is_default is not None:
                cur.execute(
                    adapt_sql("UPDATE workspace_layouts SET is_default = ? WHERE user_id = ? AND layout_id = ? AND kind = 'saved'"),
                    (1 if is_default else 0, user_id, layout_id),
                )
            if name is not None:
                cur.execute(
                    adapt_sql("UPDATE workspace_layouts SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND layout_id = ? AND kind = 'saved'"),
                    (name, user_id, layout_id),
                )
            if workspace is not None:
                cur.execute(
                    adapt_sql("UPDATE workspace_layouts SET layout_json = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND layout_id = ? AND kind = 'saved'"),
                    (json.dumps(workspace), user_id, layout_id),
                )
        return self.get_layout(user_id, layout_id)

    def delete_layout(self, user_id: str, layout_id: str) -> bool:
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM workspace_layouts WHERE user_id = ? AND layout_id = ? AND kind = 'saved'"), (user_id, layout_id))
            return cur.rowcount > 0

    def save_snapshot(self, user_id: str, kind: str, workspace: dict) -> None:
        if kind not in SNAPSHOT_KINDS:
            raise ValueError(f"Unknown snapshot kind '{kind}'")
        with db_transaction() as cur:
            cur.execute(adapt_sql("DELETE FROM workspace_layouts WHERE user_id = ? AND kind = ?"), (user_id, kind))
            cur.execute(
                adapt_sql(
                    "INSERT INTO workspace_layouts (layout_id, user_id, name, kind, is_default, layout_json, updated_at) "
                    "VALUES (?, ?, ?, ?, 0, ?, CURRENT_TIMESTAMP)"
                ),
                (f"SNAP-{secrets.token_hex(6).upper()}", user_id, kind, kind, json.dumps(workspace)),
            )

    def load_snapshot(self, user_id: str, kind: str) -> Optional[dict]:
        if kind not in SNAPSHOT_KINDS:
            raise ValueError(f"Unknown snapshot kind '{kind}'")
        with db_transaction() as cur:
            cur.execute(
                adapt_sql("SELECT layout_json FROM workspace_layouts WHERE user_id = ? AND kind = ? AND updated_at >= ?"),
                (user_id, kind, cutoff_param(config.RETENTION_DAYS)),
            )
            row = cur.fetchone()
            return json.loads(row["layout_json"]) if row else None

    def purge_stale_snapshots(self) -> None:
        """Autosave snapshots follow the same retention window as the paper workspace. Saved layouts are kept until deleted."""
        with db_transaction() as cur:
            cur.execute(
                adapt_sql("DELETE FROM workspace_layouts WHERE kind IN ('last', 'previous') AND updated_at < ?"),
                (cutoff_param(config.RETENTION_DAYS),),
            )
