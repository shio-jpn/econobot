"""銘柄の割安・割高の判断(stocks.py)の試験。通信はせず、作ったデータで確かめる"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import stocks as S  # noqa: E402


def rows(n=300, start=100.0, step=0.2):
    out, p = [], start
    for i in range(n):
        p = p + step + (0.5 if i % 7 == 0 else -0.3 if i % 5 == 0 else 0)
        out.append([f"2025-{1 + i // 28 % 12:02d}-{1 + i % 28:02d}", p - 0.5, p + 1, p - 1, p, 1000 + i])
    return out


def ts(pe_hist, fpe=None, peg=None, fcf=None, mcap=1e11):
    return {"trailingPeRatio": [[f"2024-0{i % 9 + 1}-01", v] for i, v in enumerate(pe_hist)],
            "trailingForwardPeRatio": [["2026-11-20", fpe]] if fpe else [], "trailingPegRatio": [["2026-11-20", peg]] if peg else [],
            "trailingMarketCap": [["2026-11-20", mcap]], "annualFreeCashFlow": [["2026-01-31", fcf]] if fcf is not None else [],
            "trailingPsRatio": [[f"2024-0{i % 9 + 1}-01", v / 5] for i, v in enumerate(pe_hist)]}


class StocksTest(unittest.TestCase):
    def test_indicators(self):
        ind = S.indicators(rows())
        self.assertGreater(ind["d200"], 0)
        self.assertTrue(ind["s200_up"])
        self.assertTrue(0 <= ind["pos52"] <= 100)
        self.assertIsNotNone(ind["rsi"])
        self.assertIsNotNone(ind["atr"])

    def test_cheap_vs_rich(self):
        up = S.indicators(rows())
        cheap = S.judge(S.valuation(ts([40, 38, 35, 33, 30, 28, 26, 25, 15], fpe=10, peg=0.6, fcf=8e9)), up, {"pe": 30, "ev_ebitda": None, "pb": None}, "半導体")
        rich = S.judge(S.valuation(ts([20, 22, 21, 23, 24, 25, 26, 27, 45], fpe=50, peg=4, fcf=5e8)), up, {"pe": 25, "ev_ebitda": None, "pb": None}, "半導体")
        self.assertIn(cheap["label"], ("割安", "やや割安"))
        self.assertIn(rich["label"], ("割高", "やや割高"))
        self.assertIn("最も低い", cheap["parts"][0]["text"])
        self.assertIn("上昇トレンド", rich["summary"])            # 割高でも勢いが支えている、と書き分ける

    def test_value_trap_and_bad_peg(self):
        down = S.indicators(rows(step=-0.15, start=200))
        j = S.judge(S.valuation(ts([40, 38, 35, 33, 30, 28, 26, 25, 15], fpe=10, peg=19, fcf=8e9)), down, {"pe": 30}, "半導体")
        self.assertIn("バリュートラップ", j["summary"])
        self.assertFalse(any(p["key"] == "peg" for p in j["parts"]))   # 10を超えるPEGは使わない

    def test_no_data(self):
        j = S.judge(S.valuation({}), S.indicators(rows()), {}, "半導体")
        self.assertIsNone(j["label"])
        self.assertIn("判断できません", j["summary"])

    def test_build_and_write(self):
        import tempfile, json
        uni = [("AAA", "エー", "半導体", "us"), ("BBB", "ビー", "半導体", "us"), ("CCC", "シー", "半導体", "us")]
        chart = lambda s, r="2y": ({"longName": s, "currency": "USD"}, rows())   # noqa: E731
        tsf = lambda s: ts([20, 21, 22, 23, 24, 25, 26, 27, 20 + len(s)], fpe=18, peg=1.2, fcf=4e9)   # noqa: E731
        st, idx = S.build(uni, chart=chart, ts=tsf, sleep=0)
        self.assertEqual(len(st), 3)
        self.assertEqual(st["AAA"]["sec"]["pe"], 23.0)
        with tempfile.TemporaryDirectory() as d:
            S.write(d, st, idx)
            ix = json.load(open(os.path.join(d, "index.json"), encoding="utf-8"))
            self.assertEqual(ix["n"], 3)
            self.assertTrue(os.path.exists(os.path.join(d, "s", "AAA.json")))


if __name__ == "__main__":
    unittest.main()
