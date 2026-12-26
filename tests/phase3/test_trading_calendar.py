import unittest

from app.trading.calendar import (
    UNASSIGNED,
    available_filters,
    build_daily_stats,
    calendar_day,
    calendar_month,
    parse_day,
    validate_month,
)
from tests.phase3.helpers import trade, utc

CAPITAL = 10_000.0
STRATEGIES = {"T1": "Breakout", "T2": "Breakout", "T3": "Pullback"}


def sample_trades():
    return [
        trade("T1", 100.0, utc(2026, 1, 5, 12)),
        trade("T2", -40.0, utc(2026, 1, 5, 13), instrument="EUR/USD"),
        trade("T3", -200.0, utc(2026, 1, 6, 0, 0, 1)),
    ]


class TestDailyStats(unittest.TestCase):
    def test_day_one_figures_by_hand(self):
        stats = build_daily_stats(sample_trades(), STRATEGIES, CAPITAL)
        d1 = stats["2026-01-05"]
        self.assertEqual(d1["trades"], 2)
        self.assertEqual(d1["wins"], 1)
        self.assertEqual(d1["losses"], 1)
        self.assertEqual(d1["win_rate_pct"], 50.0)
        self.assertEqual(d1["net_pnl"], 60.0)
        self.assertEqual(d1["start_equity"], 10_000.0)
        self.assertAlmostEqual(d1["return_pct"], 0.6)
        # Peak +100 then down to +60: a 40 drawdown.
        self.assertEqual(d1["drawdown_amount"], 40.0)
        self.assertAlmostEqual(d1["drawdown_pct"], 0.4)

    def test_day_two_uses_the_compounded_start_equity(self):
        d2 = build_daily_stats(sample_trades(), STRATEGIES, CAPITAL)["2026-01-06"]
        self.assertEqual(d2["start_equity"], 10_060.0)
        self.assertEqual(d2["net_pnl"], -200.0)
        self.assertAlmostEqual(d2["return_pct"], -200 / 10_060 * 100, places=3)
        self.assertEqual(d2["drawdown_amount"], 200.0)

    def test_utc_midnight_boundary_assigns_trades_to_the_correct_day(self):
        trades = [trade("A", 5, utc(2026, 1, 5, 23, 59, 59)), trade("B", 7, utc(2026, 1, 6, 0, 0, 0))]
        stats = build_daily_stats(trades, {}, CAPITAL)
        self.assertEqual(stats["2026-01-05"]["net_pnl"], 5.0)
        self.assertEqual(stats["2026-01-06"]["net_pnl"], 7.0)

    def test_breakeven_is_not_a_win_or_a_loss(self):
        stats = build_daily_stats([trade("Z", 0.0, utc(2026, 2, 1, 9))], {}, CAPITAL)["2026-02-01"]
        self.assertEqual((stats["wins"], stats["losses"], stats["breakeven"]), (0, 0, 1))
        self.assertEqual(stats["win_rate_pct"], 0.0)

    def test_unassigned_strategy_when_no_journal_note(self):
        self.assertEqual(available_filters(sample_trades(), STRATEGIES)["strategies"], ["Breakout", "Pullback"])
        self.assertIn(UNASSIGNED, available_filters(sample_trades(), {})["strategies"])


class TestFilters(unittest.TestCase):
    def test_instrument_filter_keeps_account_denominator(self):
        stats = build_daily_stats(sample_trades(), STRATEGIES, CAPITAL, instrument="EUR/USD")
        self.assertEqual(list(stats), ["2026-01-05"])
        self.assertEqual(stats["2026-01-05"]["net_pnl"], -40.0)
        self.assertEqual(stats["2026-01-05"]["start_equity"], 10_000.0)

    def test_strategy_filter(self):
        stats = build_daily_stats(sample_trades(), STRATEGIES, CAPITAL, strategy="Breakout")
        self.assertEqual(stats["2026-01-05"]["trades"], 2)
        self.assertNotIn("2026-01-06", stats)

    def test_filters_combine(self):
        stats = build_daily_stats(sample_trades(), STRATEGIES, CAPITAL, instrument="EUR/USD", strategy="Pullback")
        self.assertEqual(stats, {})

    def test_available_filter_values(self):
        f = available_filters(sample_trades(), STRATEGIES)
        self.assertEqual(f["instruments"], ["EUR/USD", "XAU/USD"])


class TestMonthAndDay(unittest.TestCase):
    def test_month_summary_totals_and_extremes(self):
        m = calendar_month(sample_trades(), STRATEGIES, CAPITAL, 2026, 1)
        s = m["summary"]
        self.assertEqual(m["days_in_month"], 31)
        self.assertEqual(s["trades"], 3)
        self.assertEqual(s["wins"], 1)
        self.assertEqual(s["losses"], 2)
        self.assertEqual(s["net_pnl"], -140.0)
        self.assertAlmostEqual(s["return_pct"], -1.4)
        self.assertEqual(s["best_day"], {"date": "2026-01-05", "net_pnl": 60.0})
        self.assertEqual(s["worst_day"], {"date": "2026-01-06", "net_pnl": -200.0})
        self.assertAlmostEqual(s["max_daily_drawdown_pct"], 200 / 10_060 * 100, places=3)
        self.assertEqual(s["trading_days"], 2)

    def test_month_excludes_other_months(self):
        trades = sample_trades() + [trade("F", 999.0, utc(2026, 2, 3, 10))]
        m = calendar_month(trades, STRATEGIES, CAPITAL, 2026, 1)
        self.assertNotIn("2026-02-03", m["days"])
        self.assertEqual(m["summary"]["net_pnl"], -140.0)

    def test_month_start_equity_reflects_earlier_months(self):
        trades = [trade("P", 500.0, utc(2025, 12, 20, 10))] + sample_trades()
        m = calendar_month(trades, STRATEGIES, CAPITAL, 2026, 1)
        self.assertEqual(m["summary"]["start_equity"], 10_500.0)

    def test_day_detail_lists_trades_with_strategy(self):
        d = calendar_day(sample_trades(), STRATEGIES, CAPITAL, "2026-01-05")
        self.assertEqual(d["date"], "2026-01-05")
        self.assertEqual([t["trade_id"] for t in d["trades"]], ["T1", "T2"])
        self.assertEqual(d["trades"][0]["strategy"], "Breakout")
        self.assertEqual(d["stats"]["net_pnl"], 60.0)

    def test_empty_day_is_valid(self):
        d = calendar_day(sample_trades(), STRATEGIES, CAPITAL, "2026-01-10")
        self.assertEqual(d["trades"], [])
        self.assertEqual(d["stats"]["trades"], 0)
        self.assertIsNone(d["stats"]["win_rate_pct"])

    def test_invalid_month_and_day_are_rejected(self):
        with self.assertRaises(ValueError):
            validate_month(2026, 13)
        with self.assertRaises(ValueError):
            validate_month(1500, 1)
        with self.assertRaises(ValueError):
            parse_day("2026-02-30")

    def test_timezone_is_reported_as_utc(self):
        self.assertEqual(calendar_month([], {}, CAPITAL, 2026, 1)["timezone"], "UTC")


if __name__ == "__main__":
    unittest.main()
