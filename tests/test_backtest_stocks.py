"""判断の規則の検証(backtest_stocks.py)の試験。通信はせず、作った観測で集計を確かめる"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import backtest_stocks as B  # noqa: E402


class BacktestTest(unittest.TestCase):
    def test_spearman(self):
        xs = list(range(20))
        self.assertEqual(B.spearman(xs, [x * 2 for x in xs]), 1.0)
        self.assertEqual(B.spearman(xs, [-x for x in xs]), -1.0)
        self.assertIsNone(B.spearman([1, 2], [1, 2]))

    def test_val_at_uses_only_past(self):
        ts = {"trailingPeRatio": [["2024-01-01", 10], ["2024-04-01", 20], ["2024-07-01", 30], ["2024-10-01", 40], ["2025-01-01", 50]]}
        v = B.val_at(ts, "2024-10-01")
        self.assertEqual(v["pe"], 40)          # 2025-01-01 の値は使わない(先読みしない)
        self.assertEqual(v["pe_n"], 4)

    def test_summarize(self):
        obs = []
        for i in range(40):
            cheap = i % 2 == 0
            obs.append({"sym": f"S{i}", "date": f"2025-01-{i % 28 + 1:02d}", "label": "割安" if cheap else "割高", "score": 1.5 if cheap else -1.5,
                        "parts": {"pe_hist": 2 if cheap else -2}, "ex20": 1.0 if cheap else -1.0, "ex60": 2.0 if cheap else -2.0})
        r = B.summarize(obs)
        self.assertEqual(r["labels"]["割安"]["ex60"]["hit"], 100)
        self.assertEqual(r["factors"]["pe_hist"]["ex60"]["spread"], 4.0)
        self.assertGreater(r["score_ic"]["ex60"], 0.9)


if __name__ == "__main__":
    unittest.main()
