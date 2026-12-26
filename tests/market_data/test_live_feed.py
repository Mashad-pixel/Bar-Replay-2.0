import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.core import config
from app.database.repository import Repository
from app.main import app
from app.market_data.data_provider import MarketDataStore
from app.market_data.live_feed import LiveMarketFeed
from app.replay.replay_engine import ReplayEngine
from tests.helpers import build_1m_dataset


class TestLiveChartMode(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = MarketDataStore(data_dir=Path(self.tmp.name))
        self.start_ts = 1797595200  # 2026-12-18 12:00:00 UTC
        self.base_df = build_1m_dataset(self.start_ts, 300)
        self.store.import_dataframe("XAU/USD", self.base_df, provider="unit_test")
        self.last_hist_ts = int(self.base_df["time"].iloc[-1])

    def tearDown(self):
        self.tmp.cleanup()

    def test_live_feed_in_memory_overlay_does_not_mutate_historical_store(self):
        feed = LiveMarketFeed(quote_ttl_sec=0.0, bars_ttl_sec=0.0)
        hist_before = self.store.load_bars("XAU/USD").copy()

        t1 = self.last_hist_ts + 60
        t2 = self.last_hist_ts + 120
        feed.record_tick("XAU/USD", 3670.25, t1 + 5)
        feed.record_tick("XAU/USD", 3672.50, t1 + 25)
        feed.record_tick("XAU/USD", 3669.10, t1 + 45)
        feed.record_tick("XAU/USD", 3671.00, t2 + 10)

        merged = feed.merge_with_dataframe("XAU/USD", self.store.load_bars("XAU/USD"))
        self.assertEqual(len(merged), len(hist_before) + 2)

        bar_t1 = merged.iloc[-2]
        self.assertEqual(int(bar_t1["time"]), t1)
        self.assertAlmostEqual(float(bar_t1["high"]), 3672.50, places=2)
        self.assertAlmostEqual(float(bar_t1["low"]), 3669.10, places=2)
        self.assertAlmostEqual(float(bar_t1["close"]), 3669.10, places=2)

        # Stored historical data remains completely untouched
        hist_after = self.store.load_bars("XAU/USD")
        self.assertEqual(len(hist_after), len(hist_before))
        self.assertEqual(int(hist_after["time"].iloc[-1]), self.last_hist_ts)

    def test_replay_engine_live_start_poll_trading_and_return_to_replay(self):
        feed = LiveMarketFeed(quote_ttl_sec=0.0, bars_ttl_sec=0.0)
        eng = ReplayEngine(self.store, live_feed=feed)

        tick_seq = [
            {
                "symbol": "XAU/USD",
                "price": 3680.00,
                "bid": 3679.88,
                "ask": 3680.12,
                "timestamp": self.last_hist_ts + 60,
                "provider": "mock_free_spot",
                "market_open": True,
            },
            {
                "symbol": "XAU/USD",
                "price": 3685.50,
                "bid": 3685.38,
                "ask": 3685.62,
                "timestamp": self.last_hist_ts + 95,
                "provider": "mock_free_spot",
                "market_open": True,
            },
            {
                "symbol": "XAU/USD",
                "price": 3692.00,
                "bid": 3691.88,
                "ask": 3692.12,
                "timestamp": self.last_hist_ts + 900,
                "provider": "mock_free_spot",
                "market_open": True,
            },
        ]

        def fake_refresh(sym, stored_last_ts=0, force_backfill=False):
            q = dict(tick_seq.pop(0))
            feed.record_tick(sym, q["price"], q["timestamp"])
            return q

        with patch.object(feed, "refresh_live", side_effect=fake_refresh):
            st_start = eng.start_live("XAU/USD", timeframe="15m")
            self.assertEqual(st_start["mode"], "LIVE_MARKET")
            self.assertTrue(st_start["is_live"])
            self.assertAlmostEqual(st_start["current_price"], 3680.00, places=2)

            # Place a LOTS order while in Live Chart mode with a Take Profit at 3690
            eng.trading.place_order(
                symbol="XAU/USD",
                direction="LONG",
                order_type="MARKET",
                sizing_mode="LOTS",
                size_value=eng.trading.account.initial_capital * 0 + 1,  # 1 lot = 100 oz
                leverage=eng.trading.account.initial_capital * 0 + 100,
                mark_price=eng.mark_prices["XAU/USD"],
                replay_ts=eng.clock.current_ts,
                timeframe="15m",
                take_profit=eng.trading.account.initial_capital * 0 + 3690,
            )
            self.assertEqual(len(eng.trading.positions), 1)

            # Poll 1: developing 15m candle updates high/close to 3685.50
            st_poll1 = eng.poll_live(delta_only=True)
            self.assertTrue(st_poll1["is_delta"])
            self.assertTrue(st_poll1["is_live"])
            self.assertAlmostEqual(st_poll1["current_price"], 3685.50, places=2)
            self.assertEqual(len(st_poll1["positions"]), 1)

            # Switch timeframe in live mode without losing open position
            st_tf = eng.switch_timeframe("1m")
            self.assertTrue(st_tf["is_live"])
            self.assertEqual(len(st_tf["positions"]), 1)

            # Poll 2: price reaches 3692.00 -> Take Profit triggers automatically!
            st_poll2 = eng.poll_live(delta_only=True)
            self.assertEqual(len(st_poll2["positions"]), 0)
            self.assertEqual(len(st_poll2["newly_closed_trades"]), 1)
            self.assertEqual(st_poll2["newly_closed_trades"][0]["closing_reason"], "TAKE_PROFIT")

        # Switching back to Historical Bar Replay exits live mode cleanly
        st_replay = eng.start_replay("XAU/USD", mode="FIRST_DAY", timeframe="15m")
        self.assertEqual(st_replay["mode"], "HISTORICAL_REPLAY")
        self.assertFalse(st_replay["is_live"])
        self.assertEqual(st_replay["clock"]["current_ts"], self.start_ts)

    def test_live_api_endpoints(self):
        prev_db = config.DB_PATH
        try:
            config.DB_PATH = Path(self.tmp.name) / "live_api_test.db"
            Repository()
            client = TestClient(app)
            mock_quote = {
                "symbol": "EUR/USD",
                "price": 1.06750,
                "bid": 1.06745,
                "ask": 1.06755,
                "timestamp": 1797631500,
                "provider": "swissquote_spot_bbo",
                "market_open": True,
            }
            with patch("app.market_data.live_feed.live_feed.refresh_live", return_value=mock_quote):
                r1 = client.post("/api/replay/live/start", json={"symbol": "EUR/USD", "timeframe": "15m"})
                self.assertEqual(r1.status_code, 200, r1.text)
                body1 = r1.json()
                self.assertTrue(body1["is_live"])
                self.assertEqual(body1["mode"], "LIVE_MARKET")
                self.assertEqual(body1["live_quote"]["symbol"], "EUR/USD")

                r2 = client.post("/api/replay/live/poll?delta=true")
                self.assertEqual(r2.status_code, 200, r2.text)
                body2 = r2.json()
                self.assertTrue(body2["is_live"])
                self.assertTrue(body2["is_delta"])

                # Replay step/play endpoints are cleanly blocked while Live Chart mode is active
                r_step = client.post("/api/replay/step-forward?delta=true")
                self.assertEqual(r_step.status_code, 400)

                # Saving and restoring a session persists inline drawings and resets out of Live mode
                sample_drw = [{"id": "DRW-1", "instrument": "EUR/USD", "tool_type": "hline", "p1": {"time": 1797631500, "price": 1.0675}}]
                r_save = client.post("/api/sessions/save", json={"name": "EUR Live Test", "drawings": sample_drw})
                self.assertEqual(r_save.status_code, 200, r_save.text)
                sid = r_save.json()["session_id"]

                r_rest = client.post(f"/api/sessions/{sid}/restore")
                self.assertEqual(r_rest.status_code, 200, r_rest.text)
                rest_body = r_rest.json()
                self.assertFalse(rest_body["is_live"])
                self.assertEqual(len(rest_body["restored_drawings"]), 1)

            # Verify /api/markets/live streams all 11 markets (including NAS100) with price, bid/ask, change, and sparkline
            r_all = client.get("/api/markets/live")
            self.assertEqual(r_all.status_code, 200, r_all.text)
            tickers = r_all.json()["tickers"]
            self.assertEqual(len(tickers), 11)
            for tk in tickers:
                self.assertIsNotNone(tk["price"])
                self.assertGreater(tk["price"], 0)
                self.assertGreaterEqual(tk["ask"], tk["bid"])
                self.assertGreaterEqual(len(tk["sparkline"]), 1)
        finally:
            config.DB_PATH = prev_db
