import json
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent.parent


class TestDownloadScriptsAndMetadata(unittest.TestCase):
    def test_sequential_download_scripts_flags_and_usdinr_exclusion(self):
        sh_text = (REPO_ROOT / "scripts" / "download_dukascopy.sh").read_text(encoding="utf-8")
        bat_text = (REPO_ROOT / "scripts" / "download_dukascopy.bat").read_text(encoding="utf-8")
        meta = json.loads((REPO_ROOT / "data" / "metadata" / "instruments.json").read_text(encoding="utf-8"))

        expected_nine = ["eurusd", "gbpusd", "usdjpy", "audusd", "usdchf", "nzdusd", "xauusd", "xagusd", "lightcmdusd"]
        for sym_id in expected_nine:
            self.assertIn(sym_id, sh_text, f"Missing {sym_id} in download_dukascopy.sh")
            self.assertIn(sym_id, bat_text, f"Missing {sym_id} in download_dukascopy.bat")

        # Verify resumable cache, retry flags, and output directory flag from dukascopy-node CLI reference
        for flag in ("-t m1", "-f csv", "-v", "-r 3", "-bp 1000", "-fr", "-ch", "-chpath", "-dir"):
            self.assertIn(flag, sh_text)
            self.assertIn(flag, bat_text)

        # Verify scripts run sequentially (no background '&' or Windows 'start /b')
        self.assertNotIn("start /b", bat_text.lower())

        # Verify USD/INR is NOT substituted into dukascopy downloads and is flagged clearly in metadata
        self.assertNotIn("usdinr", sh_text.lower())
        self.assertNotIn("usdinr", bat_text.lower())
        inr = next(i for i in meta["instruments"] if i["symbol"] == "USD/INR")
        self.assertTrue(inr["requires_separate_source"])
        self.assertIsNone(inr["dukascopy_id"])
