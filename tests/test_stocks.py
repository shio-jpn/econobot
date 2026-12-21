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


class DeriveTest(unittest.TestCase):
    """2026-12-08: Yahoo が PER・PBR・時価総額・EPS を返さなくなったので、純利益・株数・自己資本と株価から計算する"""
    def _raw(self, cur="USD"):
        q = [["2025-09-30", 10.0], ["2025-12-31", 10.0], ["2026-03-31", 10.0], ["2026-06-30", 10.0], ["2026-09-30", 12.0]]
        return {"quarterlyNetIncome": q, "trailingNetIncome": [["2026-09-30", 42.0]],
                "annualNetIncome": [["2024-12-31", 30.0], ["2025-12-31", 40.0]],
                "quarterlyOrdinarySharesNumber": [["2025-09-30", 2.0], ["2026-09-30", 2.0]],
                "annualOrdinarySharesNumber": [["2024-12-31", 2.0]],
                "quarterlyCommonStockEquity": [["2026-09-30", 100.0]],
                "trailingEnterprisesValueRevenueRatio": [["2025-06-01", 3.0], ["2025-12-01", 4.0], ["2026-06-01", 5.0], ["2026-11-20", 6.0]],
                "_cur": {"quarterlyNetIncome": cur, "quarterlyOrdinarySharesNumber": cur}}

    def _rows(self, last=210.0):
        out = []
        for y in (2025, 2026):
            for m in range(1, 13):
                for d in (5, 25):
                    if y == 2025 or m < 12:
                        out.append([f"{y}-{m:02d}-{d:02d}", 0, 0, 0, 200.0, 0])
        out.append(["2026-12-07", 0, 0, 0, last, 0])
        return out

    def test_pe_pb_mcap(self):
        t = S.derive_ts(self._raw(), self._rows())
        v = S.valuation(t)
        self.assertAlmostEqual(v["mcap"], 420.0)
        self.assertAlmostEqual(v["pe"], 10.0)          # 420 ÷ 42
        self.assertAlmostEqual(v["pb"], 4.2)           # 420 ÷ 100
        self.assertGreaterEqual(v["pe_n"], 8)          # 各月末の点
        self.assertTrue(v["derived"] and v["ps_ev"])
        self.assertEqual(v["ps"], 6.0)
        self.assertAlmostEqual(v["eps_yoy"], 20.0)     # 1株 6 → 5 の前年比

    def test_split_adjusts_shares(self):
        r = self._raw()
        r["annualCashDividendsPaid"] = [["2026-06-30", -20.0]]
        divs = [["2025-06-01", 1.0], ["2025-12-01", 1.0]]          # 1株2(分割後の単位) → 株数10。決算の株数2は分割前
        v = S.valuation(S.derive_ts(r, self._rows(42.0), "USD", [["2026-11-18", 5.0]], divs))
        self.assertAlmostEqual(v["mcap"], 420.0)       # 株数 2 → 10、株価 42
        self.assertAlmostEqual(v["pe"], 10.0)

    def test_split_unknown_not_computed(self):
        v = S.valuation(S.derive_ts(self._raw(), self._rows(42.0), "USD", [["2026-11-18", 5.0]]))
        self.assertIsNone(v["pe"])

    def test_split_straddled_by_share_points(self):
        r = self._raw()
        r["quarterlyOrdinarySharesNumber"] = [["2025-09-30", 10.0], ["2026-09-30", 10.0]]
        r["annualOrdinarySharesNumber"] = [["2024-12-31", 10.0]]
        v = S.valuation(S.derive_ts(r, self._rows(42.0), "USD", [["2026-06-12", 5.0]]))
        self.assertAlmostEqual(v["mcap"], 420.0)       # 分割の前後で株数が跳ねていない → そろっている

    def test_split_already_in_shares_detected_by_dividends(self):
        r = self._raw()
        r["quarterlyOrdinarySharesNumber"] = [["2025-09-30", 10.0], ["2026-09-30", 10.0]]   # すでに分割後の単位
        r["annualOrdinarySharesNumber"] = [["2024-12-31", 10.0]]
        r["annualCashDividendsPaid"] = [["2026-06-30", -20.0]]
        divs = [["2025-06-01", 1.0], ["2025-12-01", 1.0]]                                    # 1株2 → 株数10
        v = S.valuation(S.derive_ts(r, self._rows(42.0), "USD", [["2026-11-18", 5.0]], divs))
        self.assertAlmostEqual(v["mcap"], 420.0)       # 5倍にしない

    def test_outlier_share_count_dropped(self):
        r = self._raw()
        r["quarterlyOrdinarySharesNumber"] = [["2025-09-30", 2.0], ["2026-03-31", 2.0], ["2026-09-30", 0.16]]
        v = S.valuation(S.derive_ts(r, self._rows()))
        self.assertAlmostEqual(v["mcap"], 420.0)

    def test_new_factors_pb_hist_and_growth(self):
        r = self._raw()
        r["quarterlyCommonStockEquity"] = [["2024-12-31", 100.0], ["2025-03-31", 100.0], ["2025-06-30", 100.0], ["2025-09-30", 100.0], ["2026-09-30", 100.0]]
        t = S.derive_ts(r, self._rows(150.0))   # 株価が下がり、PBRは自分の過去で低い位置
        v = S.valuation(t)
        self.assertIsNotNone(v["pb_pct"])
        self.assertIsNotNone(v["ni_growth"])
        jd = S.judge(v, S.indicators(rows()), {}, "半導体")
        keys = {p["key"]: p for p in jd["parts"]}
        self.assertIn("pb_hist", keys)
        self.assertIn("growth", keys)
        self.assertGreater(keys["pb_hist"]["score"], 0)

    def test_falling_profit_penalized(self):
        r = self._raw()
        r["trailingNetIncome"] = [["2026-09-30", 20.0]]
        r["annualNetIncome"] = [["2025-09-30", 40.0]]
        v = S.valuation(S.derive_ts(r, self._rows()))
        self.assertLess(v["ni_growth"], -15)
        jd = S.judge(v, S.indicators(rows()), {}, "半導体")
        g = next(p for p in jd["parts"] if p["key"] == "growth")
        self.assertEqual(g["score"], -1)

    def test_quality_factors_opa_accr(self):
        """2026-12-10 稼ぐ力・利益の質: 同じ市場の中での順位で点数にする。金融と年度違いは除く"""
        ts = {"annualOperatingIncome": [["2025-12-31", 10.0]], "quarterlyTotalAssets": [["2026-09-30", 100.0]],
              "annualNetIncome": [["2025-12-31", 8.0]], "annualOperatingCashFlow": [["2025-12-31", 12.0]]}
        self.assertAlmostEqual(S._opa(ts), 10.0)
        self.assertAlmostEqual(S._accr(ts), -4.0)
        bad = dict(ts, annualOperatingCashFlow=[["2024-12-31", 12.0]])
        self.assertIsNone(S._accr(bad))
        vals = [("us", "半導体", {"opa": float(i), "accr": float(-i)}) for i in range(25)] + [("us", "金融", {"opa": 99.0, "accr": -99.0})]
        S.quality_rank(vals)
        self.assertEqual(vals[24][2]["opa_p"], 100)
        self.assertEqual(vals[24][2]["accr_p"], 100)   # 小さい(現金が利益を上回る)ほど良い
        self.assertEqual(vals[0][2]["opa_p"], 0)
        self.assertIsNone(vals[25][2]["opa_p"])
        few = [("jp", "x", {"opa": 1.0, "accr": 1.0})]
        S.quality_rank(few)
        self.assertIsNone(few[0][2]["opa_p"])
        v = S.valuation(S.derive_ts(self._raw(), self._rows()))
        v.update({"opa": 12.0, "opa_p": 90, "accr": 5.0, "accr_p": 10})
        jd = S.judge(v, S.indicators(rows()), {}, "半導体")
        keys = {p["key"]: p for p in jd["parts"]}
        self.assertEqual(keys["opa"]["score"], 2)
        self.assertEqual(keys["accr"]["score"], -2)

    def test_quality_flags_missing_fundamentals(self):
        good = {"A": {"val": {"pe": 10}, "judge": {"parts": [{"w": 1}] * 7}}, "B": {"val": {"pe": 20}, "judge": {"parts": [{"w": 1}] * 6}}}
        q = S.quality(good)
        self.assertEqual((q["pe_share"], q["factors_med"]), (1.0, 7))
        bad = {"A": {"val": {"pe": None}, "judge": {"parts": [{"w": 1}]}}, "B": {"val": {"pe": None}, "judge": {"parts": [{"w": 1}]}}}
        self.assertEqual(S.quality(bad)["pe_share"], 0.0)

    def test_adr_currency_mismatch_not_computed(self):
        v = S.valuation(S.derive_ts(self._raw("TWD"), self._rows(), "USD"))
        self.assertIsNone(v["pe"])
        self.assertTrue(v["adr"])

    def test_loss_gives_no_pe(self):
        r = self._raw()
        r["trailingNetIncome"] = [["2026-09-30", -5.0]]
        v = S.valuation(S.derive_ts(r, self._rows()))
        self.assertIsNone(v["pe"])
        self.assertTrue(v["loss"])

    def test_single_factor_is_not_judged(self):
        v = S.valuation({"trailingEnterprisesValueEBITDARatio": [["2026-11-20", 10.0]]})
        jd = S.judge(v, S.indicators(rows()), {"ev_ebitda": 20.0}, "半導体")
        self.assertIsNone(jd["label"])


if __name__ == "__main__":
    unittest.main()


class OccFallbackTest(unittest.TestCase):
    """2026-12-22: Nasdaqが返事をしない日はOCCに切り替え、切り替えの前に失敗したSPYなども取り直す"""

    def test_switch_and_retry_first_symbols(self):
        from datetime import datetime as _dt
        txt = ("SYM   \t\t2027\t01\t15\t95\t000\tC P \t100\t900\t1\n"
               "SYM   \t\t2027\t01\t15\t105\t000\tC P \t1200\t50\t1\n")
        syms = ["SPY", "QQQ", "IWM", "AAPL"]
        st = {s: {"mkt": "us", "etf": s != "AAPL", "ind": {"last": 100.0, "vol20": 25.0}} for s in syms}

        def chart(sym, rng="2y"):
            return {}, [["2026-12-21", 20, 20, 20, 20.0, 0]]

        def nasdaq(u):
            raise TimeoutError("timed out")

        def occ(u):
            return txt.replace("SYM", u.rsplit("=", 1)[1])
        S.add_options(st, {}, {}, {}, chart=chart, now=_dt(2026, 12, 22, 7, 40, tzinfo=S.JST), opt_get=nasdaq, occ_get=occ, sleep=0)
        for s in syms:
            self.assertEqual(st[s]["opt"]["src"], "OCC", s)
        self.assertEqual(st["SPY"]["opt"]["near"]["src"], "VIX")
        self.assertIsNone(st["AAPL"]["opt"]["near"])
        self.assertEqual(st["AAPL"]["opt"]["put_wall"], 95)
