import tempfile
import unittest
from pathlib import Path

from app.market_data.data_provider import MarketDataStore
from app.replay.candle_aggregation import aggregate_candles_strict
from app.indicators.indicator_engine import SUPPORTED_INDICATORS, compute_indicator
from tests.helpers import build_1m_dataset


class TestIndicators(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.tmp_path = Path(self.tmp.name)
        self.store = MarketDataStore(data_dir=self.tmp_path)
        self.start_ts = 1797595200
        self.df_1m = build_1m_dataset(self.start_ts, 240)
        self.store.import_dataframe("XAU/USD", self.df_1m, provider="unit_test")

    def tearDown(self):
        self.tmp.cleanup()

    def test_all_21_indicators_zero_lookahead(self):
        t_cut = self.start_ts + 160 * 60
        c1, _ = aggregate_candles_strict(self.store.get_bars_up_to("XAU/USD", t_cut), "1m", t_cut)
        df_mut = self.df_1m.copy()
        df_mut.loc[df_mut["time"] > t_cut, ["open", "high", "low", "close"]] = 99999.0
        s2 = MarketDataStore(data_dir=self.tmp_path / "mut")
        s2.import_dataframe("XAU/USD", df_mut, provider="mut")
        c2, _ = aggregate_candles_strict(s2.get_bars_up_to("XAU/USD", t_cut), "1m", t_cut)

        for ind in SUPPORTED_INDICATORS:
            self.assertEqual(compute_indicator(c1, ind)["series"], compute_indicator(c2, ind)["series"], f"Lookahead in {ind}")
