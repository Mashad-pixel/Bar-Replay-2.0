import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from app.api import dependencies as deps
from app.core import config
from app.database.connection import adapt_sql, db_transaction
from app.database.repository import Repository
from app.main import app


def _pane(pid, symbol="XAU/USD", tf="15m", drawings=None, sync=True):
    return {
        "id": pid, "symbol": symbol, "timeframe": tf, "chart_type": "CANDLES",
        "indicators": [{"id": f"IND-{pid}", "name": "EMA", "params": {"period": 50}, "visible": True}],
        "drawings": drawings or [], "replay_sync": sync, "cursor_ts": None,
    }


def _workspace(layout="2H", n=2, **extra):
    panes = [_pane(f"pane-{i + 1}", symbol=["XAU/USD", "EUR/USD", "USD/JPY", "XAG/USD"][i]) for i in range(n)]
    ws = {"layout": layout, "panes": panes, "splits": {"x": 0.5, "y": 0.5},
          "sync": {"crosshair": True, "time_axis": False, "scroll": False, "replay": True},
          "active_pane_id": "pane-1"}
    ws.update(extra)
    return ws


class _Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.prev_db = config.DB_PATH
        config.DB_PATH = Path(self.tmp.name) / "layouts.db"
        self.repo = Repository()
        self.client = TestClient(app)
        self.alice = self.repo.register_user("alice_layouts", "StrongPass123!")
        self.bob = self.repo.register_user("bob_layouts", "StrongPass456!")

    def tearDown(self):
        config.DB_PATH = self.prev_db
        self.tmp.cleanup()

    def _h(self, user):
        return {"x-auth-token": user["token"]}


class TestLayoutCrud(_Base):
    def test_create_list_get_rename_overwrite_and_delete(self):
        created = self.client.post("/api/workspaces/layouts", json={"name": "  Gold vs EUR  ", "workspace": _workspace()}, headers=self._h(self.alice))
        self.assertEqual(created.status_code, 200, created.text)
        lid = created.json()["layout_id"]
        self.assertEqual(created.json()["name"], "Gold vs EUR")  # whitespace collapsed
        self.assertEqual(created.json()["workspace"]["layout"], "2H")

        listed = self.client.get("/api/workspaces/layouts", headers=self._h(self.alice)).json()
        self.assertEqual([x["layout_id"] for x in listed], [lid])
        self.assertEqual(listed[0]["pane_count"], 2)

        renamed = self.client.put(f"/api/workspaces/layouts/{lid}", json={"name": "Renamed"}, headers=self._h(self.alice))
        self.assertEqual(renamed.json()["name"], "Renamed")
        self.assertEqual(renamed.json()["workspace"]["layout"], "2H")  # rename keeps the workspace

        new_ws = _workspace(layout="4", n=4)
        overwritten = self.client.put(f"/api/workspaces/layouts/{lid}", json={"workspace": new_ws}, headers=self._h(self.alice)).json()
        self.assertEqual(overwritten["workspace"]["layout"], "4")
        self.assertEqual(len(overwritten["workspace"]["panes"]), 4)

        self.assertEqual(self.client.delete(f"/api/workspaces/layouts/{lid}", headers=self._h(self.alice)).status_code, 200)
        self.assertEqual(self.client.get(f"/api/workspaces/layouts/{lid}", headers=self._h(self.alice)).status_code, 404)

    def test_drawings_stay_with_their_own_pane(self):
        d1 = {"id": "DRW-A", "instrument": "XAU/USD", "tool_type": "hline", "p1": {"time": 1, "price": 3000.0}, "color": "#2962ff"}
        d2 = {"id": "DRW-B", "instrument": "XAU/USD", "tool_type": "trendline", "p1": {"time": 1, "price": 1.1}, "color": "#089981"}
        ws = _workspace()
        ws["panes"][0]["drawings"] = [d1]
        ws["panes"][1]["drawings"] = [d2]
        lid = self.client.post("/api/workspaces/layouts", json={"name": "Drawings", "workspace": ws}, headers=self._h(self.alice)).json()["layout_id"]
        back = self.client.get(f"/api/workspaces/layouts/{lid}", headers=self._h(self.alice)).json()["workspace"]
        self.assertEqual([d["id"] for d in back["panes"][0]["drawings"]], ["DRW-A"])
        self.assertEqual([d["id"] for d in back["panes"][1]["drawings"]], ["DRW-B"])

    def test_default_arrangement_is_unique_per_user(self):
        a = self.client.post("/api/workspaces/layouts", json={"name": "One", "workspace": _workspace()}, headers=self._h(self.alice)).json()["layout_id"]
        b = self.client.post("/api/workspaces/layouts", json={"name": "Two", "workspace": _workspace("4", 4)}, headers=self._h(self.alice)).json()["layout_id"]
        self.client.put(f"/api/workspaces/layouts/{a}", json={"is_default": True}, headers=self._h(self.alice))
        self.client.put(f"/api/workspaces/layouts/{b}", json={"is_default": True}, headers=self._h(self.alice))
        default = self.client.get("/api/workspaces/layouts/default", headers=self._h(self.alice)).json()
        self.assertEqual(default["layout_id"], b)
        flags = {x["layout_id"]: x["is_default"] for x in self.client.get("/api/workspaces/layouts", headers=self._h(self.alice)).json()}
        self.assertEqual(flags, {a: False, b: True})

    def test_layout_limit_returns_conflict(self):
        for i in range(50):
            self.repo.create_layout(self.alice["user_id"], f"L{i}", _workspace())
        res = self.client.post("/api/workspaces/layouts", json={"name": "Overflow", "workspace": _workspace()}, headers=self._h(self.alice))
        self.assertEqual(res.status_code, 409)


class TestLayoutIsolation(_Base):
    def test_user_cannot_read_change_or_delete_another_users_layout(self):
        lid = self.client.post("/api/workspaces/layouts", json={"name": "Private", "workspace": _workspace()}, headers=self._h(self.alice)).json()["layout_id"]
        bob = self._h(self.bob)
        self.assertEqual(self.client.get(f"/api/workspaces/layouts/{lid}", headers=bob).status_code, 404)
        self.assertEqual(self.client.put(f"/api/workspaces/layouts/{lid}", json={"name": "Stolen"}, headers=bob).status_code, 404)
        self.assertEqual(self.client.put(f"/api/workspaces/layouts/{lid}", json={"is_default": True}, headers=bob).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/workspaces/layouts/{lid}", headers=bob).status_code, 404)
        self.assertEqual(self.client.get("/api/workspaces/layouts", headers=bob).json(), [])
        # Alice's layout is untouched by Bob's attempts.
        still = self.client.get(f"/api/workspaces/layouts/{lid}", headers=self._h(self.alice)).json()
        self.assertEqual(still["name"], "Private")

    def test_bob_default_does_not_touch_alices_default(self):
        lid = self.client.post("/api/workspaces/layouts", json={"name": "Alice default", "workspace": _workspace()}, headers=self._h(self.alice)).json()["layout_id"]
        self.client.put(f"/api/workspaces/layouts/{lid}", json={"is_default": True}, headers=self._h(self.alice))
        bob_lid = self.client.post("/api/workspaces/layouts", json={"name": "Bob", "workspace": _workspace()}, headers=self._h(self.bob)).json()["layout_id"]
        self.client.put(f"/api/workspaces/layouts/{bob_lid}", json={"is_default": True}, headers=self._h(self.bob))
        self.assertEqual(self.client.get("/api/workspaces/layouts/default", headers=self._h(self.alice)).json()["layout_id"], lid)

    def test_snapshots_are_per_user(self):
        self.client.put("/api/workspaces/snapshots/last", json={"workspace": _workspace("4", 4)}, headers=self._h(self.alice))
        self.assertIsNone(self.client.get("/api/workspaces/snapshots/last", headers=self._h(self.bob)).json()["workspace"])
        self.assertEqual(self.client.get("/api/workspaces/snapshots/last", headers=self._h(self.alice)).json()["workspace"]["layout"], "4")


class TestLayoutValidation(_Base):
    def test_rejects_invalid_workspaces(self):
        h = self._h(self.alice)
        bad = {
            "bad timeframe": _workspace(),
            "bad layout": _workspace(layout="3X"),
            "too many panes for layout": _workspace(layout="2H", n=3),
            "unknown chart type": None,
            "duplicate pane ids": None,
        }
        bad["bad timeframe"]["panes"][0]["timeframe"] = "2D"
        bad["unknown chart type"] = _workspace()
        bad["unknown chart type"]["panes"][0]["chart_type"] = "CANDLESTICK3D"
        bad["duplicate pane ids"] = _workspace()
        bad["duplicate pane ids"]["panes"][1]["id"] = "pane-1"
        for label, ws in bad.items():
            with self.subTest(label):
                res = self.client.post("/api/workspaces/layouts", json={"name": "x", "workspace": ws}, headers=h)
                self.assertEqual(res.status_code, 422, res.text)

    def test_blank_layout_name_is_rejected(self):
        res = self.client.post("/api/workspaces/layouts", json={"name": "   ", "workspace": _workspace()}, headers=self._h(self.alice))
        self.assertEqual(res.status_code, 422)

    def test_unknown_snapshot_kind_is_not_found(self):
        self.assertEqual(self.client.get("/api/workspaces/snapshots/other", headers=self._h(self.alice)).status_code, 404)

    def test_sync_settings_and_splits_are_bounded(self):
        ws = _workspace()
        ws["splits"] = {"x": 0.02, "y": 0.5}
        self.assertEqual(self.client.post("/api/workspaces/layouts", json={"name": "x", "workspace": ws}, headers=self._h(self.alice)).status_code, 422)


class TestSnapshotsAndRetention(_Base):
    def test_last_and_previous_snapshots_round_trip(self):
        h = self._h(self.alice)
        self.client.put("/api/workspaces/snapshots/previous", json={"workspace": _workspace()}, headers=h)
        self.client.put("/api/workspaces/snapshots/previous", json={"workspace": _workspace("4", 4)}, headers=h)
        prev = self.client.get("/api/workspaces/snapshots/previous", headers=h).json()["workspace"]
        self.assertEqual(prev["layout"], "4")  # latest snapshot replaces the older one

    def test_purge_removes_stale_snapshots_but_keeps_saved_layouts(self):
        h = self._h(self.alice)
        lid = self.client.post("/api/workspaces/layouts", json={"name": "Keep me", "workspace": _workspace()}, headers=h).json()["layout_id"]
        self.client.put("/api/workspaces/snapshots/last", json={"workspace": _workspace()}, headers=h)
        with db_transaction() as cur:
            cur.execute(adapt_sql("UPDATE workspace_layouts SET updated_at = datetime('now', '-400 days')"))
        self.repo.purge_stale_snapshots()
        self.assertIsNone(self.client.get("/api/workspaces/snapshots/last", headers=h).json()["workspace"])
        self.assertEqual(self.client.get(f"/api/workspaces/layouts/{lid}", headers=h).json()["name"], "Keep me")


if __name__ == "__main__":
    unittest.main()
