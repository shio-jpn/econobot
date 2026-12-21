"""オプションの分析(options.py)の試験。通信はせず、作った返事と、大阪取引所の日報の実際の行で確かめる"""
import os
import sys
import unittest
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import options as O  # noqa: E402
import flows  # noqa: E402

TODAY = date(2026, 12, 1)


def nasdaq_js(spot=100.0, exps=(("December 5, 2026", "261205"), ("December 19, 2026", "261219"))):
    """Nasdaq の返事の形(行使価格ごとに c_/p_ の列。満期の見出しの行が先に来る)"""
    rows = []
    for title, code in exps:
        rows.append({"expirygroup": title, "strike": None})
        for k in (90, 95, 100, 105, 110):
            far = code == "261219"
            c = max(spot - k, 0) + (3.0 if far else 1.5)
            p = max(k - spot, 0) + (3.0 if far else 1.5)
            rows.append({"expirygroup": "", "expiryDate": "Dec", "strike": f"{k}.00",
                         "c_Last": f"{c:.2f}", "c_Bid": f"{c - 0.1:.2f}", "c_Ask": f"{c + 0.1:.2f}", "c_Volume": "1,000",
                         "c_Openinterest": "9,000" if k == 110 else "2,000",
                         "p_Last": f"{p:.2f}", "p_Bid": f"{p - 0.1:.2f}", "p_Ask": f"{p + 0.1:.2f}", "p_Volume": "1,500",
                         "p_Openinterest": "12,000" if k == 90 else "3,000",
                         "drillDownURL": f"/market-activity/stocks/mrvl/option-chain/call-put-options/mrvl--{code}c00{k:03d}000"})
    return {"data": {"lastTrade": f"LAST TRADE: ${spot:.2f} (AS OF DEC 1, 2026)", "table": {"rows": rows}}, "status": {"rCode": 200}}


JPX_TXT = """
 202612       12.10            58,000   131368018      675.0000        810.0000     590.0000     590.0000     630.0000        660.0000     430.0000     465.0000    -    215.0000                  145    83,555,000         465.00                  …         4,586
 202612       12.10            60,000   131360018     1,310.0000      1,570.0000   1,310.0000   1,440.0000   1,300.0000      1,390.0000    950.0000    1,075.0000   -    265.0000                  191   228,345,000       1,075.00                  …        18,275
 202612       12.10            62,000   181362018           …             …           …           …           …               …            …            …                …                  …             …       2,200.00                  …         3,354
 202612       12.10            58,000   141368018     2,850.0000      2,850.0000   2,810.0000   2,810.0000   2,775.0000      2,870.0000   2,620.0000   2,865.0000 +     105.0000                 9   25,145,000        2,860.00                  …         3,937
 202612       12.10            60,000   141360018     1,485.0000      1,535.0000   1,300.0000   1,390.0000   1,380.0000      1,620.0000   1,110.0000   1,440.0000   -     40.0000                 306   445,385,000       1,440.00                  …        14,889
 202612       12.10            62,000   141362018      675.0000       675.0000    535.0000    550.0000    585.0000       665.0000   380.0000    580.0000   -     85.0000                 396   224,160,000         580.00                  …         3,884
 202612       12.10         60,000       131360018              1,455.7800     1,455.7800      1,010.0000       1,010.0000                   534    633,360,040
 202701       01.07            60,000   131460018     1,900.0000      1,900.0000   1,900.0000   1,900.0000           …               …            …            …    -    100.0000                 2     3,800,000       2,100.00                  …         1,000
 202701       01.07            60,000   141460018     2,000.0000      2,000.0000   2,000.0000   2,000.0000           …               …            …            …    -    100.0000                 2     4,000,000       2,300.00                  …           900
"""


class NasdaqTest(unittest.TestCase):
    def test_parse_and_analyze(self):
        spot, opts = O.parse_nasdaq(nasdaq_js())
        self.assertEqual(spot, 100.0)
        self.assertEqual(len(opts), 20)
        self.assertEqual({o["exp"] for o in opts}, {"2026-12-05", "2026-12-19"})
        a = O.analyze(opts, spot, TODAY, earn_date="2026-12-10")
        self.assertEqual(a["near"]["exp"], "2026-12-05")
        self.assertAlmostEqual(a["near"]["move"], 3.0, places=2)          # (1.5+1.5)÷100
        self.assertEqual(a["earn_move"]["exp"], "2026-12-19")              # 決算をまたぐ一番近い満期
        self.assertAlmostEqual(a["earn_move"]["move"], 6.0, places=2)
        self.assertEqual(a["put_wall"], 90)                                # 下にあるプットの建玉が最大
        self.assertEqual(a["call_wall"], 110)
        self.assertIsNotNone(a["max_pain"])
        self.assertGreater(a["pc_oi"], 1)
        self.assertIn("gex", a)
        txt = O.words(a)
        self.assertIn("プットウォール 90ドル", txt)
        self.assertIn("決算(12-10)", txt)

    def test_bad_shape_raises(self):
        with self.assertRaises(ValueError):
            O.parse_nasdaq({"data": {"table": {"rows": []}}})


OCC_TXT = """Series Search Results for SPY

\t\tSeries/contract\t\tStrike\t\t\tOpen Interest\t\t\t
ProductSymbol\tyear\tMonth\tDay\tInteger\tDec\tC/P\tCall\tPut\tPosition Limit\t
2SPY  \t\t2026\t12\t05\t100\t000\tC P \t0\t7300\t360000000
SPY   \t\t2026\t12\t05\t95\t000\tC P \t100\t900\t360000000
SPY   \t\t2026\t12\t05\t100\t500\tC P \t500\t500\t360000000
SPY   \t\t2026\t12\t05\t105\t000\tC   \t1200\t0\t360000000
SPY   \t\t2026\t12\t19\t100\t000\tC P \t300\t400\t360000000
"""


class OccTest(unittest.TestCase):
    """2026-12-17〜: Nasdaqが返事をしないため、OCCの建玉(値段なし)で代える"""

    def test_parse_skips_adjusted_and_reads_strike(self):
        opts = O.parse_occ(OCC_TXT, "SPY")
        self.assertEqual(len(opts), 8)
        self.assertIn(100.5, {o["strike"] for o in opts})
        self.assertTrue(all(o["bid"] is None for o in opts))
        with self.assertRaises(ValueError):
            O.parse_occ("Series Search Results for X", "X")

    def test_fetch_maps_class_shares(self):
        urls = []
        O.fetch_occ("SPY", get=lambda u: urls.append(u) or OCC_TXT)
        with self.assertRaises(ValueError):
            O.fetch_occ("BRK-B", get=lambda u: urls.append(u) or OCC_TXT)
        self.assertTrue(urls[1].endswith("symbol=BRKB"))

    def test_analyze_with_vol_index(self):
        a = O.analyze(O.parse_occ(OCC_TXT, "SPY"), 100.0, TODAY, iv_hint=0.2, iv_src="VIX")
        self.assertEqual(a["put_wall"], 95)
        self.assertEqual(a["call_wall"], 105)
        self.assertEqual(a["near"]["src"], "VIX")
        self.assertAlmostEqual(a["near"]["move"], round(0.8 * 0.2 * (4 / 365) ** 0.5 * 100, 2))
        self.assertIsNotNone(a["gex"])
        self.assertIsNone(a["pc_vol"])
        self.assertIn("VIXから", O.words(a))
        b = O.analyze(O.parse_occ(OCC_TXT, "SPY"), 100.0, TODAY, iv_hint=0.3)   # 過去の値動きだけ: 予想変動幅は出さない
        self.assertIsNone(b["near"])
        self.assertIsNotNone(b["gex"])


class ReadingTest(unittest.TestCase):
    def test_reading_has_reasons(self):
        spot, opts = O.parse_nasdaq(nasdaq_js())
        a = O.analyze(opts, spot, TODAY, earn_date="2026-12-10")
        eh = {"n": 5, "avg_abs": 17.59, "max_abs": 32.5, "up": 3, "peer": "SMH", "peers": {"SMH": {"avg_abs": 3.61, "same_dir": 4, "n": 5}}}
        txt = " ".join(O.reading(a, eh))
        self.assertIn("97.00〜103.00ドル", txt)                   # 予想変動幅から目安の範囲
        self.assertIn("プット90ドル(今の値から-10.0%)", txt)
        self.assertIn("ガンマ(推計)はマイナス", txt)
        self.assertIn("0.3倍", txt)                               # 過去の決算との比
        self.assertIn("業種全体の材料", txt)                       # 波及が強い(5回中4回同じ向き)
        jp = " ".join(O.reading({}, {"n": 5, "avg_abs": 8.43, "max_abs": 10.96, "up": 1, "peer": "1625.T",
                                     "peers": {"1625.T": {"avg_abs": 3.51, "same_dir": 5, "n": 5}}}))
        self.assertIn("平均±8.43%", jp)
        self.assertIn("1625.T", jp)


class JpxTest(unittest.TestCase):
    def test_parse_jpx_lines(self):
        opts = O.parse_jpx_text(JPX_TXT)
        self.assertEqual(len(opts), 8)                                    # 立会外の行(建玉の欄が無い)と重複は除く
        p = next(o for o in opts if o["type"] == "put" and o["strike"] == 60000 and o["exp"] == "2026-12-10")
        self.assertEqual(p["oi"], 18275)
        self.assertEqual(p["last"], 1075)                                 # 清算価格
        self.assertEqual(next(o for o in opts if o["month"] == "202701")["exp"], "2027-01-07")
        a = O.analyze([o for o in opts if o["exp"] == "2026-12-10"], 60355.85, TODAY)
        self.assertEqual(a["put_wall"], 60000)
        self.assertAlmostEqual(a["near"]["move"], round((1075 + 1440) / 60355.85 * 100, 2), places=2)


class EarnTest(unittest.TestCase):
    def test_earn_reactions_and_peer(self):
        d0 = date(2025, 1, 1)
        rows, peer, v, pv = [], [], 100.0, 50.0
        jumps = {}
        for q in ("2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31"):
            jumps[(date.fromisoformat(q) + timedelta(days=30)).isoformat()] = 1
        sign = 1
        for i in range(420):
            d = d0 + timedelta(days=i)
            if d.weekday() >= 5:
                continue
            ds = d.isoformat()
            r = 0.002 if i % 2 else -0.002
            pr = 0.001 if i % 2 else -0.001
            if ds in jumps:
                r, pr = 0.10 * sign, 0.03 * sign
                sign = -sign
            v *= 1 + r
            pv *= 1 + pr
            rows.append([ds, v, v, v, v, 1000])
            peer.append((ds, pv))
        eh = O.earn_reactions(rows, ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31"], {"SMH": peer})
        self.assertEqual(eh["n"], 4)
        self.assertAlmostEqual(eh["avg_abs"], 10.0, places=0)
        self.assertEqual(eh["peers"]["SMH"]["same_dir"], 4)
        self.assertAlmostEqual(eh["peers"]["SMH"]["avg_abs"], 3.0, places=0)

    def test_skip_quarter_not_reported_yet(self):
        rows = []
        d, v = date(2026, 1, 1), 100.0
        for i in range(330):
            dd = d + timedelta(days=i)
            if dd.weekday() < 5:
                v *= 1.001 if i % 2 else 0.999
                rows.append([dd.isoformat(), v, v, v, v, 1])
        last = rows[-1][0]
        eh = O.earn_reactions(rows, ["2026-03-31", "2026-06-30", "2026-09-30", "2026-10-31"], {}, next_earn=last)
        self.assertTrue(eh is None or all(x["date"] < "2026-11-15" for x in eh["items"]))


class FlowsTextTest(unittest.TestCase):
    def test_describe_includes_options(self):
        a = O.analyze(O.parse_jpx_text(JPX_TXT), 60355.85, TODAY)
        a["date"] = "2026-12-01"
        uo = {"updated": "2026-12-02T07:44+09:00",
              "market": {"SPY": {"spot": 680, "text": "12-05満期までに±1.2%の値動きを織り込む(IV 14.0%)"}},
              "earnings": [{"sym": "MRVL", "name": "マーベル", "date": "2026-12-02", "when": "引け後", "move": 11.2,
                            "hist_avg": 17.59, "hist_n": 5, "peer": "SMH", "peer_avg": 3.61, "peer_same": 4, "peer_n": 5}]}
        txt = flows.describe({"nikkei_options": a, "us_options": uo, "options": {"items": {"^VIX": {"name": "VIX", "last": 19, "chg1": 0, "pct1y": 50}},
                                                                              "move1d": 1.2, "move1w": 2.6, "move_next": 0.9}}, {})
        self.assertIn("日経225オプション", txt)
        self.assertIn("プットウォール 60000円", txt)
        self.assertIn("SPY(現在 680)", txt)
        self.assertIn("マーベル(MRVL)", txt)
        self.assertIn("SMHは平均 ±3.61%", txt)
        self.assertIn("VIX1D", txt)
        nums = flows.numbers({"us_options": uo}, {})
        self.assertIn(17.59, nums)


if __name__ == "__main__":
    unittest.main()
