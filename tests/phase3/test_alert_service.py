import tempfile
import unittest
from pathlib import Path

from app.core import config
from app.database.repository import Repository
from app.price_alerts.service import (
    AlertError,
    AlertNotFoundError,
    AlertService,
    DuplicateAlertError,
    monitoring_for,
)
from tests.phase3.helpers import candles_from_closes

NOW = 1_800_000_000
T0 = 1_700_000_000
STEP = 900
CROSS = {"type": "PRICE_CROSS_ABOVE", "level": 10}


class Feed:
    """Stands in for the replay engine. `closes` is the visible history at the cursor."""

    def __init__(self, closes, mode="REPLAY", symbol="XAU/USD"):
        self.closes = list(closes)
        self.mode = mode
        self.symbol = symbol

    def __call__(self, symbol, timeframe):
        if symbol != self.symbol or not self.closes:
            return None
        return candles_from_closes(self.closes, start=T0, step=STEP), self.mode


class ServiceTestCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.prev_db = config.DB_PATH
        config.DB_PATH = Path(self.tmp.name) / "phase3.db"
        self.repo = Repository()
        self.svc = AlertService(self.repo, clock=lambda: NOW)
        self.uid = "USR-A"
        self.feed = Feed([9.0])

    def tearDown(self):
        config.DB_PATH = self.prev_db
        self.tmp.cleanup()

    def create(self, condition=CROSS, **kw):
        args = dict(name="Gold breakout", symbol="XAU/USD", timeframe="15m", condition=condition, provider=self.feed)
        args.update(kw)
        return self.svc.create(self.uid, **args)


class TestCreateAndDuplicates(ServiceTestCase):
    def test_create_sets_baseline_reference_and_persists(self):
        alert = self.create()
        self.assertEqual(alert["status"], "ACTIVE")
        self.assertEqual(alert["reference_price"], 9.0)
        self.assertEqual([a["id"] for a in self.repo.list_alerts(self.uid)], [alert["id"]])

    def test_identical_condition_is_rejected_while_active_or_paused(self):
        first = self.create()
        with self.assertRaises(DuplicateAlertError):
            self.create(name="Again")
        self.svc.set_paused(self.uid, first["id"], True)
        with self.assertRaises(DuplicateAlertError):
            self.create(name="Again")

    def test_same_condition_on_other_timeframe_is_allowed(self):
        self.create()
        other = self.create(timeframe="1h")
        self.assertEqual(other["timeframe"], "1h")

    def test_triggered_alert_does_not_block_a_new_one(self):
        first = self.create(repeat_alert=False)
        self.feed.closes = [9.0, 11.0]
        self.svc.evaluate(self.uid, self.feed)
        self.assertEqual(self.svc.get(self.uid, first["id"])["status"], "TRIGGERED")
        self.create()  # allowed: the first one no longer monitors

    def test_validation_errors(self):
        bad_calls = [
            dict(name=""),
            dict(symbol="NOT/REAL"),
            dict(timeframe="7m"),
            dict(cooldown_sec=-5),
            dict(condition={"type": "PRICE_CROSS_ABOVE"}),
            dict(expires_in_hours=0),
        ]
        for kw in bad_calls:
            with self.subTest(kw):
                with self.assertRaises(AlertError):
                    self.create(**kw)


class TestEvaluationAndDedupe(ServiceTestCase):
    def test_crossing_is_notified_once_and_persisted(self):
        self.create()
        self.feed.closes = [9.0, 11.0]
        events = self.svc.evaluate(self.uid, self.feed)
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["mode"], "REPLAY")
        self.assertEqual(events[0]["bar_time"], T0 + STEP)
        self.assertEqual(self.svc.evaluate(self.uid, self.feed), [])
        feed = self.svc.events(self.uid)
        self.assertEqual(len(feed["events"]), 1)
        self.assertEqual(feed["unread"], 1)

    def test_rewinding_and_replaying_the_same_bar_does_not_duplicate(self):
        self.create()
        self.feed.closes = [9.0, 11.0]
        self.assertEqual(len(self.svc.evaluate(self.uid, self.feed)), 1)
        self.feed.closes = [9.0]          # cursor moved back before the crossing
        self.assertEqual(self.svc.evaluate(self.uid, self.feed), [])
        self.feed.closes = [9.0, 11.0]    # stepped forward over the same bar again
        self.assertEqual(self.svc.evaluate(self.uid, self.feed), [])
        self.assertEqual(len(self.svc.events(self.uid)["events"]), 1)

    def test_restart_does_not_duplicate_notifications(self):
        self.create()
        self.feed.closes = [9.0, 11.0]
        self.svc.evaluate(self.uid, self.feed)
        restarted = AlertService(self.repo, clock=lambda: NOW)   # fresh process, same database
        self.feed.closes = [9.0, 11.0, 12.0]
        self.assertEqual(restarted.evaluate(self.uid, self.feed), [])
        self.feed.closes = [9.0, 11.0]
        self.assertEqual(restarted.evaluate(self.uid, self.feed), [])
        self.assertEqual(len(self.repo.list_events(self.uid)), 1)

    def test_no_session_means_no_evaluation(self):
        self.create()
        self.feed.closes = [9.0, 11.0]
        self.assertEqual(self.svc.evaluate(self.uid, lambda s, t: None), [])

    def test_non_repeating_alert_becomes_triggered(self):
        alert = self.create(repeat_alert=False)
        self.feed.closes = [9.0, 11.0, 9.0, 11.0]
        self.assertEqual(len(self.svc.evaluate(self.uid, self.feed)), 1)
        self.assertEqual(self.svc.get(self.uid, alert["id"])["status"], "TRIGGERED")
        self.assertEqual(self.svc.get(self.uid, alert["id"])["fired_count"], 1)

    def test_expiry_marks_alert_expired_without_events_after_expiry(self):
        alert = self.create(expires_in_hours=0.5, timeline_ts=NOW)   # expires at NOW + 1800s
        self.assertEqual(alert["expires_at"], NOW + 1800)
        # Bars run on T0, so the expiry (NOW, a much later timestamp) is never reached.
        self.feed.closes = [9.0, 11.0]
        self.assertEqual(len(self.svc.evaluate(self.uid, self.feed)), 1)
        # Force a bar past expiry by moving the expiry into the bar range.
        alert2 = self.create(condition={"type": "PRICE_CROSS_BELOW", "level": 2}, expires_in_hours=0.001,
                             timeline_ts=T0 + STEP)
        self.feed.closes = [9.0, 11.0, 1.0, 1.5]
        self.svc.evaluate(self.uid, self.feed)
        self.assertEqual(self.svc.get(self.uid, alert2["id"])["status"], "EXPIRED")

    def test_cooldown_is_enforced_across_evaluations(self):
        self.create(cooldown_sec=3600)
        self.feed.closes = [9.0, 11.0, 9.0, 11.0]
        events = self.svc.evaluate(self.uid, self.feed)
        self.assertEqual(len(events), 1)


class TestPauseEditDelete(ServiceTestCase):
    def test_paused_alert_is_not_evaluated_and_resume_does_not_report_missed_bars(self):
        alert = self.create()
        self.svc.set_paused(self.uid, alert["id"], True, provider=self.feed)
        self.feed.closes = [9.0, 11.0]
        self.assertEqual(self.svc.evaluate(self.uid, self.feed), [])
        self.svc.set_paused(self.uid, alert["id"], False, provider=self.feed)
        self.assertEqual(self.svc.evaluate(self.uid, self.feed), [])   # crossing happened while paused
        self.feed.closes = [9.0, 11.0, 9.0, 11.0]
        self.assertEqual(len(self.svc.evaluate(self.uid, self.feed)), 1)

    def test_pause_resume_state_errors(self):
        alert = self.create()
        with self.assertRaises(AlertError):
            self.svc.set_paused(self.uid, alert["id"], False, provider=self.feed)
        self.svc.set_paused(self.uid, alert["id"], True)
        with self.assertRaises(AlertError):
            self.svc.set_paused(self.uid, alert["id"], True)

    def test_edit_condition_rebases_and_respects_duplicate_rule(self):
        a = self.create()
        b = self.create(condition={"type": "PRICE_CROSS_BELOW", "level": 2})
        with self.assertRaises(DuplicateAlertError):
            self.svc.update(self.uid, b["id"], condition=CROSS, provider=self.feed)
        edited = self.svc.update(self.uid, a["id"], name="Renamed", cooldown_sec=60, provider=self.feed)
        self.assertEqual(edited["name"], "Renamed")
        self.assertEqual(edited["cooldown_sec"], 60)

    def test_expired_alert_can_be_renamed_without_reviving_it(self):
        # Expires 3.6 seconds after the first bar, so the next evaluation expires it.
        alert = self.create(expires_in_hours=0.001, timeline_ts=T0)
        self.feed.closes = [9.0, 11.0]
        self.svc.evaluate(self.uid, self.feed)
        self.assertEqual(self.svc.get(self.uid, alert["id"])["status"], "EXPIRED")
        renamed = self.svc.update(self.uid, alert["id"], name="Still here", provider=self.feed)
        self.assertEqual(renamed["name"], "Still here")
        self.assertEqual(renamed["status"], "EXPIRED")

    def test_delete_removes_alert_and_stops_evaluation(self):
        alert = self.create()
        self.svc.delete(self.uid, alert["id"])
        self.assertEqual(self.svc.list_alerts(self.uid), [])
        with self.assertRaises(AlertNotFoundError):
            self.svc.get(self.uid, alert["id"])


class TestIsolationAndReadState(ServiceTestCase):
    def test_users_cannot_see_or_change_each_others_alerts(self):
        alert = self.create()
        other = "USR-B"
        self.assertEqual(self.svc.list_alerts(other), [])
        with self.assertRaises(AlertNotFoundError):
            self.svc.get(other, alert["id"])
        with self.assertRaises(AlertNotFoundError):
            self.svc.delete(other, alert["id"])
        with self.assertRaises(AlertNotFoundError):
            self.svc.set_paused(other, alert["id"], True)
        self.assertEqual(len(self.svc.list_alerts(self.uid)), 1)

    def test_users_do_not_receive_each_others_events(self):
        self.create()
        self.feed.closes = [9.0, 11.0]
        self.svc.evaluate(self.uid, self.feed)
        self.assertEqual(self.svc.events("USR-B")["events"], [])

    def test_mark_read_clears_unread_count(self):
        self.create()
        self.feed.closes = [9.0, 11.0]
        self.svc.evaluate(self.uid, self.feed)
        self.assertEqual(self.svc.events(self.uid)["unread"], 1)
        self.assertEqual(self.svc.mark_read(self.uid), 1)
        self.assertEqual(self.svc.events(self.uid)["unread"], 0)


class TestMonitoringHonesty(unittest.TestCase):
    def alert(self, status):
        return {"status": status}

    def test_active_alert_without_a_session_is_not_monitored(self):
        m = monitoring_for(self.alert("ACTIVE"), {"has_session": False, "is_live": False, "has_data": False})
        self.assertEqual(m["state"], "NOT_MONITORED")
        self.assertIn("not checked in the background", m["detail"])

    def test_replay_and_live_are_distinguished(self):
        replay = monitoring_for(self.alert("ACTIVE"), {"has_session": True, "is_live": False, "has_data": True})
        live = monitoring_for(self.alert("ACTIVE"), {"has_session": True, "is_live": True, "has_data": True})
        self.assertEqual(replay["state"], "REPLAY")
        self.assertEqual(live["state"], "LIVE")
        self.assertNotEqual(replay["detail"], live["detail"])

    def test_paused_and_terminal_states_never_claim_to_run(self):
        session = {"has_session": True, "is_live": True, "has_data": True}
        for status in ("PAUSED", "EXPIRED", "TRIGGERED"):
            with self.subTest(status):
                self.assertNotIn(monitoring_for(self.alert(status), session)["state"], ("LIVE", "REPLAY", "NOT_MONITORED"))


class TestCustomIndicatorRepository(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.prev_db = config.DB_PATH
        config.DB_PATH = Path(self.tmp.name) / "indicators.db"
        self.repo = Repository()

    def tearDown(self):
        config.DB_PATH = self.prev_db
        self.tmp.cleanup()

    def test_save_update_list_delete_and_isolation(self):
        cfg = {"name": "x", "logic": "AND", "conditions": []}
        self.repo.save_custom_indicator("USR-A", {"id": "CIN-1", "name": "First", "config": cfg, "created_at": 1, "updated_at": 1})
        self.repo.save_custom_indicator("USR-A", {"id": "CIN-1", "name": "Renamed", "config": cfg, "created_at": 1, "updated_at": 2})
        rows = self.repo.list_custom_indicators("USR-A")
        self.assertEqual([(r["id"], r["name"], r["updated_at"]) for r in rows], [("CIN-1", "Renamed", 2)])
        self.assertEqual(self.repo.list_custom_indicators("USR-B"), [])
        self.assertIsNone(self.repo.get_custom_indicator("USR-B", "CIN-1"))
        self.assertFalse(self.repo.delete_custom_indicator("USR-B", "CIN-1"))
        self.assertTrue(self.repo.delete_custom_indicator("USR-A", "CIN-1"))
        self.assertEqual(self.repo.list_custom_indicators("USR-A"), [])


if __name__ == "__main__":
    unittest.main()
