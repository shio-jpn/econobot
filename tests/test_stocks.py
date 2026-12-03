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


class DividendTest(unittest.TestCase):
    def test_div_yield(self):
        rs = rows(300)
        last = rs[-1][4]
        divs = [["2020-01-01", 9.0], [rs[-200][0], 1.0], [rs[-50][0], 1.0]]
        self.assertEqual(S.div_yield(divs, rs), round(2.0 / last * 100, 2))
        self.assertEqual(S.div_yield([], rs), 0)
        self.assertIsNone(S.div_yield(None, rs))
        j = S.judge(S.valuation(ts([20, 21, 22, 23, 24, 25, 26, 27, 22])), S.indicators(rs), {}, "公益", div=4.5)
        self.assertTrue(any(p["key"] == "div" and "減配" in p["text"] for p in j["parts"]))


class HistTest(unittest.TestCase):
    def test_record_and_evaluate(self):
        rs = rows(120)
        closes = {"A": [(r[0], r[4]) for r in rs], "B": [(r[0], r[4] * (1 - 0.002 * i)) for i, r in enumerate(rs)]}
        bench = {"us": [(r[0], r[4]) for r in rs]}
        hist = {"days": {}}
        d0 = rs[10][0]
        hist["days"][d0] = {"A": ["割安", 1.2, closes["A"][10][1] * 1.0], "B": ["割高", -1.1, closes["B"][10][1]], "L": ["割安", 1, 10]}
        tr, per = S.hist_evaluate(hist, {"A": [(c[0], c[1] * (1 + 0.003 * i)) for i, c in enumerate(closes["A"])], "B": closes["B"]}, bench)
        self.assertEqual(tr["h20"]["割安"]["n"], 1)
        self.assertEqual(tr["h20"]["割安"]["hit"], 100)            # 指数を上回った
        self.assertEqual(tr["h20"]["割高"]["hit"], 100)            # 指数を下回った
        self.assertIn("A", per)
        st = {"X": {"judge": {"label": "割安", "score": 1}, "ind": {"date": "2026-11-27", "last": 10}},
              "Y": {"judge": {"label": "割安", "score": 1}, "ind": {"date": "2026-11-27", "last": 5}, "lev": 3}}
        h = S.hist_record({"days": {}}, st)
        self.assertEqual(list(h["days"]["2026-11-27"]), ["X"])     # レバレッジ型は記録しない


class BadTickTest(unittest.TestCase):
    def test_drop_bad_ticks(self):
        rs = rows(40)
        rs[20][4] /= 100   # 誤ったデータ(1/100)
        rs[21][4] /= 100
        rs[30][4] *= 0.62  # レバレッジ型の大きな1日の動き(−38%)は残す
        out = S.drop_bad_ticks(rs)
        self.assertEqual(len(out), 38)
        self.assertIn(rs[30], out)


class EtfTest(unittest.TestCase):
    def _got(self):
        up = S.indicators(rows())
        g = {}
        for i, sym in enumerate(["A1", "A2", "A3", "A4"]):
            val = S.valuation(ts([20, 22, 24, 26, 28, 30, 32, 34, 18 + i], fpe=15, peg=1.0, fcf=3e9, mcap=1e11 * (i + 1)))
            g[sym] = ("名" + sym, "半導体", "us", {"exchangeName": "NMS"}, rows(), up, val)
        return g

    def test_basket_and_leverage(self):
        got = self._got()
        bv = S.basket_valuation(list(got.items()))
        self.assertEqual(bv["n"], 4)
        self.assertTrue(15 < bv["pe"] < 22)
        self.assertEqual(bv["members"][0][0], "A4")                     # 時価総額の大きい順
        chart = lambda s, r="2y": ({"longName": s}, rows(step=-0.1 if s == "BEAR" else 0.2))   # noqa: E731
        etfs = [("IDX", "指数", "半導体株", "semi", 1, None), ("BULL", "3倍", "半導体株の3倍", "semi", 3, "IDX"),
                ("BEAR", "逆3倍", "半導体株の−3倍", "semi", -3, "IDX"), ("GOLD", "金", "金", None, 1, None)]
        docs, idx = S.build_etfs(got, chart=chart, sleep=0, etfs=etfs)
        self.assertIn(docs["IDX"]["judge"]["label"], ("割安", "やや割安"))
        self.assertIsNotNone(docs["BULL"]["judge"]["lev"])
        self.assertIn("長く持つものではありません", docs["BULL"]["judge"]["summary"])
        self.assertIn("インバース", docs["BEAR"]["judge"]["summary"])
        self.assertIn("元の指数は上昇トレンド", docs["BEAR"]["judge"]["summary"])   # 逆型でも値位置は元の指数で書く
        self.assertIsNone(docs["GOLD"]["judge"]["label"])
        self.assertTrue(all(x["etf"] for x in idx))



class UniverseTest(unittest.TestCase):
    """銘柄の一覧(2026-12-01 キオクシアなど主要国内銘柄を追加)"""
    def test_major_jp_names_and_shape(self):
        syms = [x[0] for x in S.UNIVERSE]
        self.assertEqual(len(syms), len(set(syms)))                 # 重複なし
        for s in ("285A.T", "6526.T", "7735.T", "5803.T", "9434.T", "8697.T"):
            self.assertIn(s, syms)
        self.assertTrue(all(len(x) == 4 and x[3] in ("us", "jp") for x in S.UNIVERSE))
        self.assertTrue(all(x[0].endswith(".T") == (x[3] == "jp") for x in S.UNIVERSE))
        jp = {}
        for _, _, sec, m in S.UNIVERSE:
            if m == "jp":
                jp[sec] = jp.get(sec, 0) + 1
        self.assertTrue(all(n >= 3 for n in jp.values()), jp)     # 業種の中央値と比べられる(3社以上)
        self.assertTrue(all(e in S.PEER_NAME for e in S.PEER_ETF.values()))   # 関連ETFは日本語の名前で出す
        self.assertEqual(S.PEER_NAME["1625.T"], "TOPIX電機・精密ETF")

    def test_sector_leaders_added(self):
        """2026-12-03 各業種の主流の銘柄を追加(米国はS&P 100と人気の成長株、日本は建設など)"""
        syms = {x[0] for x in S.UNIVERSE}
        for s in ("LAES", "HOOD", "PYPL", "SNPS", "VRTX", "ETN", "CEG", "EQIX", "SPOT", "GM", "SHW", "EOG", "1801.T", "6869.T", "2413.T"):
            self.assertIn(s, syms)
        us = {}
        for _, _, sec, m in S.UNIVERSE:
            if m == "us":
                us[sec] = us.get(sec, 0) + 1
        self.assertTrue(all(n >= 7 for n in us.values()), us)     # 米国は各業種7社以上
        self.assertEqual(S.PEER_ETF[("jp", "建設")], "1619.T")


if __name__ == "__main__":
    unittest.main()
