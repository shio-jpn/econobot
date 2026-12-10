"""経済指標の発表の見立て(event_outlook.py)の試験。ネットワークは使わない"""
import json
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import event_outlook as O  # noqa: E402


def monthly(start_y, start_m, vals):
    out, y, m = [], start_y, start_m
    for v in vals:
        out.append((f"{y:04d}-{m:02d}-01", v))
        m += 1
        if m > 12:
            y, m = y + 1, 1
    return out


def daily(vals, start="2026-10-01"):
    from datetime import date, timedelta
    d0 = date.fromisoformat(start)
    return [((d0 + timedelta(days=i)).isoformat(), v) for i, v in enumerate(vals)]


def fred_base(claims_now=19.0, claims_before=21.0, core_step=0.3):
    core, v = [], 300.0
    for _ in range(16):
        core.append(v)
        v *= 1 + core_step / 100
    return {
        "PCEPILFE": monthly(2025, 1, [100 + i * 0.27 for i in range(22)]),     # 前年比 約3.2%
        "UNRATE": monthly(2025, 9, [4.2, 4.2, 4.1, 4.1, 4.2, 4.1, 4.1, 4.2, 4.1, 4.1, 4.2, 4.1, 4.1, 4.1]),
        "PAYEMS": monthly(2026, 6, [159000, 159100, 159250, 159310, 159475]),
        "ICSA": daily([claims_before * 10000] * 52 + [claims_now * 10000] * 4),
        "CPILFESL": monthly(2025, 7, core),
        "CES0500000003": monthly(2025, 1, [35 + i * 0.09 for i in range(22)]),
        "JTSJOL": monthly(2026, 4, [7000, 7100, 7200, 7300, 7400, 7500]),
    }


def series_base(tnx=5.08, oil_now=60.0, oil_before=60.0):
    return {
        "米10年債利回り": {"rows": daily([4.9] * 10 + [tnx] * 20)},
        "WTI原油": {"rows": daily([oil_before] * 10 + [oil_now] * 20)},
        "S&P 500": {"rows": [("2026-12-03", 7400.0), ("2026-12-04", 7370.4)]},
        "ナスダック総合": {"rows": [("2026-12-03", 25000.0), ("2026-12-04", 24800.0)]},
    }


CAL = [{"date": "2026-12-04", "what": "米雇用統計"}, {"date": "2026-12-08", "what": "米労働生産性"},
       {"date": "2026-12-10", "what": "米消費者物価指数(CPI)"}, {"date": "2026-12-10", "what": "米消費者物価指数(CPI)"},
       {"date": "2026-12-01", "what": "米求人件数(JOLTS)"}, {"date": "2026-12-12", "what": "日銀会合"}]


class RegimeTest(unittest.TestCase):
    def test_inflation_regime(self):
        f = O.facts_from(fred_base(), series_base())
        key, why = O.regime(f)
        self.assertEqual(key, "inflation")
        self.assertTrue(any("コアPCE" in w for w in why))
        self.assertTrue(any("5.08%" in w for w in why))

    def test_growth_regime(self):
        fr = fred_base()
        fr["PCEPILFE"] = monthly(2025, 1, [100 + i * 0.15 for i in range(22)])    # 約1.8%
        fr["UNRATE"] = monthly(2025, 9, [4.0] * 12 + [4.2, 4.5])
        key, why = O.regime(O.facts_from(fr, series_base(tnx=4.0)))
        self.assertEqual(key, "growth")
        self.assertTrue(any("失業率" in w for w in why))

    def test_payroll_changes_skip_missing_month(self):
        rows = [("2025-08-01", 100), ("2025-09-01", 110), ("2025-11-01", 130), ("2025-12-01", 135)]
        self.assertEqual(O._changes(rows), [("2025-09-01", 10), ("2025-12-01", 5)])


class OutlookTest(unittest.TestCase):
    def test_strong_jobs_in_inflation_regime_is_bearish(self):
        """申請が少ない(雇用は強め) × インフレの局面 → 強い雇用統計は株に逆風 → 下落寄り"""
        outs, log, summ = O.build(CAL, fred_base(), series_base(), [], [], "2026-12-04")
        jobs = outs[0]
        self.assertEqual((jobs["what"], jobs["lean"], jobs["pred"]), ("米雇用統計", "強めに出やすい", "下落寄り"))
        self.assertEqual(jobs["scen"]["lo"]["dir"], "上昇寄り")
        self.assertIn("新規失業保険申請", " ".join(jobs["trend"]))
        self.assertTrue(jobs["pred_why"].startswith("「雇用が予想より強い」に傾く材料が多い"))
        # 過去の予定・対象外(日銀)・同じ予定の重複は出さない
        self.assertEqual([o["what"] for o in outs], ["米雇用統計", "米消費者物価指数(CPI)"])   # 影響の小さい労働生産性は出さない
        json.dumps({"o": outs, "l": log, "s": summ}, ensure_ascii=False)

    def test_growth_regime_flips_direction(self):
        fr = fred_base()
        fr["PCEPILFE"] = monthly(2025, 1, [100 + i * 0.15 for i in range(22)])
        fr["UNRATE"] = monthly(2025, 9, [4.0] * 12 + [4.2, 4.5])
        outs, _, _ = O.build(CAL[:1], fr, series_base(tnx=4.0), [], [], "2026-12-04")
        self.assertEqual((outs[0]["regime"], outs[0]["pred"]), ("growth", "上昇寄り"))

    def test_cpi_with_consensus(self):
        """コア物価の流れ(前月比0.4%)が予想(0.2%)より高い → 上振れしやすい → インフレの局面では下落寄り"""
        ff = [{"title": "Core CPI m/m", "country": "USD", "date": "2026-12-10T08:30:00-05:00", "forecast": "0.2%", "previous": "0.3%"},
              {"title": "CPI m/m", "country": "USD", "date": "2026-12-10T08:30:00-05:00", "forecast": "0.3%", "previous": "0.4%"},
              {"title": "Non-Farm Employment Change", "country": "USD", "date": "2026-12-04T08:30:00-05:00", "forecast": "50K", "previous": "165K"}]
        outs, _, _ = O.build(CAL, fred_base(core_step=0.4), series_base(), ff, [], "2026-12-04")
        cpi = [o for o in outs if o["what"] == "米消費者物価指数(CPI)"][0]
        self.assertEqual(cpi["consensus"][0], {"label": "コアCPI(前月比)", "text": "+0.2%", "prev": "+0.3%", "value": 0.2})
        self.assertEqual((cpi["lean"], cpi["pred"]), ("上振れしやすい", "下落寄り"))
        jobs = outs[0]
        self.assertEqual(jobs["consensus"][0]["text"], "+5.0万人")
        self.assertEqual(jobs["conf"], "中")      # 申請が少ない + 直近の平均が予想を上回る

    def test_oil_drop_lowers_cpi(self):
        outs, _, _ = O.build(CAL[2:3], fred_base(core_step=0.2), series_base(oil_now=50, oil_before=60), [], [], "2026-12-04")
        self.assertEqual(outs[0]["lean"], "下振れしやすい")
        self.assertIn("原油がこの1か月で16.7%下がり", " ".join(outs[0]["lean_why"]))

    def test_num_parse(self):
        self.assertEqual(O._num("50K"), 5.0)
        self.assertEqual(O._num("-0.1%"), -0.1)
        self.assertEqual(O._num("7.67M"), 7.67)
        self.assertIsNone(O._num(""))
        self.assertIsNone(O._num("n/a"))


BOJ_HTML = """<h2>2026年</h2><table><caption>表 2026年 金融政策決定会合</caption>
<tr><td>10月29日（木）・30日（金）</td><td>10月30日（金）</td><td>12月23日（水）</td></tr>
<tr><td>12月17日（木）・18日（金）</td><td>-</td><td>12月28日（月）</td></tr></table>
<p>2027年 1月27日（水）</p><h2>2027年</h2><table><caption>表 2027年</caption><tr><td>1月21日（木）・22日（金）</td></tr></table>"""
FOMC_HTML = """<h4><a>2026 FOMC Meetings</a></h4>
<div class="fomc-meeting__month col-xs-5"><strong>December</strong></div>
<div class="fomc-meeting__date col-xs-4">8-9</div>
<h4><a>2027 FOMC Meetings</a></h4>
<div class="fomc-meeting__month col-xs-5"><strong>Jan/Feb</strong></div>
<div class="fomc-meeting__date col-xs-4">31-1</div>
<div class="fomc-meeting__month col-xs-5"><strong>March</strong></div>
<div class="fomc-meeting__date col-xs-4">16-17*</div>
<div class="fomc-meeting__month col-xs-5"><strong>April</strong></div>
<div class="fomc-meeting__date col-xs-4">5 (notation vote)</div>"""


class ScheduleTest(unittest.TestCase):
    def test_parse_boj(self):
        self.assertEqual(O.parse_boj(BOJ_HTML), ["2026-10-30", "2026-12-18", "2027-01-22"])

    def test_parse_fomc(self):
        self.assertEqual(O.parse_fomc(FOMC_HTML), ["2026-12-09", "2027-02-01", "2027-03-17"])

    def test_jp_cpi_rule_and_ff(self):
        from datetime import date
        cal = O.jp_cpi_dates(date(2026, 12, 4), months=1)
        self.assertEqual([(c["date"], c["what"]) for c in cal], [("2026-12-18", "日本の消費者物価(全国)"), ("2026-12-25", "日本の消費者物価(東京都区部)")])
        ff = [{"title": "Tokyo Core CPI y/y", "country": "JPY", "date": "2026-12-24T18:30:00-05:00", "forecast": "2.1%", "previous": "2.3%"}]
        sch = O.schedules(date(2026, 12, 4), BOJ_HTML, FOMC_HTML, ff)
        tk = [c for c in sch if c["what"] == "日本の消費者物価(東京都区部)"][0]
        self.assertEqual(tk["date"], "2026-12-25")         # 米東部 12/24 18:30 = 日本 12/25 8:30
        self.assertIn("予定の一覧で確認", tk["src"])
        self.assertNotIn("2026-10-30", [c["date"] for c in sch])
        self.assertTrue(all(c.get("time") for c in sch))       # ニュースの「今後の予定」に時刻を出す

    def test_boj_and_fomc_outlook(self):
        series = series_base()
        series["ドル円"] = {"rows": daily([150.0] * 70 + [160.5] * 5)}
        series["日経平均"] = {"rows": [("2026-12-17", 61000.0), ("2026-12-18", 60500.0)]}
        cal = [{"date": "2026-12-09", "what": "FOMC(米国の金融政策)"}, {"date": "2026-12-18", "what": "日銀の金融政策決定会合"}]
        ff = [{"title": "BOJ Policy Rate", "country": "JPY", "date": "2026-12-17T22:00:00-05:00", "forecast": "1.00%", "previous": "0.75%"}]
        outs, log, _ = O.build(cal, fred_base(), series, ff, [], "2026-12-12")
        boj = outs[0]
        self.assertEqual((boj["what"], boj["mkt"], boj["lean"], boj["pred"]), ("日銀の金融政策決定会合", "jp", "タカ派寄り", "下落寄り"))
        self.assertEqual(boj["consensus"][0]["text"], "1%")
        self.assertTrue(any("利上げを予想" in w for w in boj["lean_why"]))
        _, log2, _ = O.build([], fred_base(), series, ff, log, "2026-12-19")
        self.assertEqual((log2[0]["result"]["index"], log2[0]["result"]["hit"]), ("日経平均", True))
        fed, _, _ = O.build(cal[:1], fred_base(), series, [], [], "2026-12-04")
        self.assertEqual((fed[0]["lean"], fed[0]["pred"]), ("タカ派寄り", "下落寄り"))


class SurpriseTest(unittest.TestCase):
    def test_jobs_surprise_separates_lean_from_price(self):
        """2026-12-07: 株価の向きは当たっても、雇用が予想より弱かった(見込み「強め」は外れ)ことを分けて記録する"""
        log = [{"date": "2026-12-04", "what": "米雇用統計", "mkt": "us", "pred": "下落寄り", "lean": "強めに出やすい",
                "consensus": ["雇用者数の増減 +9.2万人", "失業率 4.1%"],
                "result": {"index": "S&P 500", "chg": -1.47, "hit": True}}]
        fred = {"PAYEMS": monthly(2026, 9, [159000, 159165, 159140])}     # 11月分 −2.5万人
        O.add_surprise(log, fred, "2026-12-05")
        r = log[0]["result"]
        self.assertEqual((r["surprise"], r["lean_hit"]), ("予想より弱い", False))
        self.assertIn("−", r["actual"].replace("-", "−"))
        s = O.log_summary(log)
        self.assertEqual((s["hit"], s["lean_judged"], s["lean_hit"]), (1, 1, 0))

    def test_waits_for_reference_month(self):
        log = [{"date": "2026-12-04", "what": "米雇用統計", "lean": "強めに出やすい", "cons_vals": {"雇用者数の増減": 9.2},
                "result": {"chg": -1.0, "hit": True}}]
        O.add_surprise(log, {"PAYEMS": monthly(2026, 8, [158900, 159000, 159165])}, "2026-12-05")   # まだ10月分まで
        self.assertNotIn("surprise", log[0]["result"])

    def test_cpi_surprise(self):
        core = monthly(2026, 9, [300.0, 300.9, 301.2])        # 11月分 +0.1%
        log = [{"date": "2026-12-10", "what": "米消費者物価指数(CPI)", "lean": "上振れしやすい", "cons_vals": {"コアCPI(前月比)": 0.2},
                "result": {"chg": 0.5, "hit": False}}]
        O.add_surprise(log, {"CPILFESL": core}, "2026-12-11")
        self.assertEqual((log[0]["result"]["surprise"], log[0]["result"]["lean_hit"]), ("予想より低い", False))


class BriefTest(unittest.TestCase):
    def test_brief_and_later(self):
        """2026-12-04 Shio「こういう見込みも欲しい」: 一覧にひと目で分かる見込み(理由 + 株価への効き方)と、その先の予定"""
        outs, _, _ = O.build(CAL, fred_base(), series_base(), [], [], "2026-12-04")
        self.assertEqual(outs[0]["brief"][-1], "強い結果は利下げを遠ざけるので、株価には逆風")
        self.assertIn("新規失業保険申請", outs[0]["brief"][0])
        self.assertLessEqual(len(outs[0]["brief"]), 3)
        cal = CAL + [{"date": "2026-12-18", "what": "日銀の金融政策決定会合"}, {"date": "2026-12-17", "what": "米輸出入物価"}]
        self.assertEqual(O.later_events(cal, "2026-12-04"), [{"date": "2026-12-18", "what": "日銀の金融政策決定会合", "from": "2026-12-11"}])

    def test_brief_neutral(self):
        self.assertEqual(O.brief_lines("price", "inflation", 0, []), ["上振れ・下振れのどちらに傾く材料も少ない", "予想どおりなら、株価の反応は小さめ"])


class LogTest(unittest.TestCase):
    def test_record_then_grade(self):
        outs, log, _ = O.build(CAL[:1], fred_base(), series_base(), [], [], "2026-12-03")
        self.assertEqual(len(log), 1)
        self.assertNotIn("result", log[0])
        # 翌日: 発表日(12/04)の終値が出た → 採点。S&P 500 −0.4% で「下落寄り」は的中
        outs2, log2, summ = O.build([], fred_base(), series_base(), [], log, "2026-12-05")
        r = log2[0]["result"]
        self.assertEqual((r["index"], r["chg"]), ("S&P 500", -0.4))
        self.assertTrue(r["hit"])
        self.assertEqual((summ["judged"], summ["hit"]), (1, 1))
        # 採点した記録は、後の実行で書き換えない
        _, log3, _ = O.build(CAL[:1], fred_base(), series_base(), [], log2, "2026-12-04")
        self.assertEqual(log3[0]["result"], r)
        outs4, _, _ = O.build([{"date": "2027-01-08", "what": "米雇用統計"}], fred_base(), series_base(), [], log2, "2026-12-05", window=40)
        self.assertIn("S&P 500は平均0.40%動いた", outs4[0]["past"])
        # 発表まで7日より先の予定は出さない(2026-12-04 Shio「1週間前くらいからでよい」)
        self.assertEqual(O.build([{"date": "2026-12-14", "what": "米雇用統計"}], fred_base(), series_base(), [], [], "2026-12-05")[0], [])

    def test_fetch_consensus_failure_is_empty(self):
        with mock.patch("urllib.request.urlopen", side_effect=OSError("blocked")):
            self.assertEqual(O.fetch_consensus(), [])



class BojCrossMonthTest(unittest.TestCase):
    def test_meeting_across_months(self):
        import event_outlook as EO
        html = "<p>2027年 表</p><td>4月30日（金）・5月1日（土）</td><td>6月16日（水）・17日（木）</td><p>2028年 表</p>"
        self.assertEqual(EO.parse_boj(html), ["2027-05-01", "2027-06-17"])
        html2 = "<p>2027年 表</p><td>12月31日（金）・1日（土）</td><p>2028年 表</p>"
        self.assertEqual(EO.parse_boj(html2), ["2028-01-01"])

if __name__ == "__main__":
    unittest.main()
