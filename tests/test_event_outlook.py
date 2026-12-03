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
        self.assertTrue(jobs["pred_why"].startswith("雇用が予想より強い方向に傾く材料が多い"))
        # 過去の予定・対象外(日銀)・同じ予定の重複は出さない
        self.assertEqual([o["what"] for o in outs], ["米雇用統計", "米労働生産性", "米消費者物価指数(CPI)"])
        self.assertEqual(outs[1]["pred"], "どちらとも言えない")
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
        self.assertEqual(cpi["consensus"][0], {"label": "コアCPI(前月比)", "text": "+0.2%", "prev": "+0.3%"})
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


class LogTest(unittest.TestCase):
    def test_record_then_grade(self):
        outs, log, _ = O.build(CAL[:1], fred_base(), series_base(), [], [], "2026-12-03")
        self.assertEqual(len(log), 1)
        self.assertNotIn("result", log[0])
        # 翌日: 発表日(12/04)の終値が出た → 採点。S&P 500 −0.4% で「下落寄り」は的中
        outs2, log2, summ = O.build([], fred_base(), series_base(), [], log, "2026-12-05")
        r = log2[0]["result"]
        self.assertEqual(r["spx"], -0.4)
        self.assertTrue(r["hit"])
        self.assertEqual((summ["judged"], summ["hit"]), (1, 1))
        # 採点した記録は、後の実行で書き換えない
        _, log3, _ = O.build(CAL[:1], fred_base(), series_base(), [], log2, "2026-12-04")
        self.assertEqual(log3[0]["result"], r)
        outs4, _, _ = O.build([{"date": "2027-01-08", "what": "米雇用統計"}], fred_base(), series_base(), [], log2, "2026-12-05")
        self.assertIn("平均0.40%動いた", outs4[0]["past"])

    def test_fetch_consensus_failure_is_empty(self):
        with mock.patch("urllib.request.urlopen", side_effect=OSError("blocked")):
            self.assertEqual(O.fetch_consensus(), [])


if __name__ == "__main__":
    unittest.main()
